import crypto from 'node:crypto';
import { Router } from 'express';
import type { RequestHandler, Response } from 'express';
import { z } from 'zod';
import { createRequireAuth } from '../../middleware/auth.ts';
import type { AuthRequest } from '../../middleware/auth.ts';

export const STATE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{24,128}$/;
export const AUTH_CODE_PATTERN = /^[A-Za-z0-9_-]{24,128}$/;
export const HANDOFF_TTL_MS = 60 * 1000;
const MAX_STORE_SIZE = 500;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 20;

const handoffBodySchema = z
  .object({
    state: z.string().trim().regex(STATE_TOKEN_PATTERN, 'Invalid state token.'),
    googleIdToken: z
      .string()
      .trim()
      .min(20, 'Google ID token is required.')
      .max(8192, 'Google ID token is too large.'),
  })
  .strict();

const redeemBodySchema = z
  .object({
    code: z.string().trim().regex(AUTH_CODE_PATTERN, 'Invalid authorization code.'),
    state: z.string().trim().regex(STATE_TOKEN_PATTERN, 'Invalid state token.'),
  })
  .strict();

interface StoredHandoff {
  googleIdToken: string;
  uid: string;
  state: string;
  expiresAt: number;
}

function hashCode(rawCode: string): string {
  return crypto.createHash('sha256').update(rawCode, 'utf8').digest('hex');
}

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Performs structural and claim-consistency checks on a Google OAuth ID token
 * before storing it in the short-lived handoff store. Full cryptographic
 * verification is performed by Firebase Auth during signInWithCredential and
 * by firebase-admin verifyIdToken on every API call.
 */
export function validateGoogleIdTokenConsistency(
  googleIdToken: string,
  expectedEmail: string,
  nowSec = Math.floor(Date.now() / 1000)
): { ok: true } | { ok: false; error: string } {
  const segments = googleIdToken.split('.');
  if (segments.length !== 3 || segments.some((s) => !/^[A-Za-z0-9_-]+$/.test(s))) {
    return { ok: false, error: 'Malformed Google ID token.' };
  }
  let payload: Record<string, unknown>;
  try {
    const json = Buffer.from(segments[1], 'base64url').toString('utf8');
    payload = JSON.parse(json) as Record<string, unknown>;
  } catch {
    return { ok: false, error: 'Unable to parse Google ID token.' };
  }

  const iss = typeof payload.iss === 'string' ? payload.iss : '';
  if (iss !== 'https://accounts.google.com' && iss !== 'accounts.google.com') {
    return { ok: false, error: 'Token issuer must be Google.' };
  }

  const exp = typeof payload.exp === 'number' ? payload.exp : 0;
  if (!Number.isFinite(exp) || exp <= nowSec) {
    return { ok: false, error: 'Google ID token has expired.' };
  }

  const tokenEmail = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  if (!tokenEmail || tokenEmail !== expectedEmail.trim().toLowerCase()) {
    return { ok: false, error: 'Google ID token does not match the signed-in account.' };
  }

  if (payload.email_verified !== true) {
    return { ok: false, error: 'Verified Google email is required.' };
  }

  return { ok: true };
}

export class NativeAuthHandoffStore {
  private entries = new Map<string, StoredHandoff>();

  private prune(now: number) {
    for (const [key, entry] of this.entries.entries()) {
      if (entry.expiresAt <= now) {
        this.entries.delete(key);
      }
    }
    while (this.entries.size >= MAX_STORE_SIZE) {
      const oldestKey = this.entries.keys().next().value;
      if (!oldestKey) break;
      this.entries.delete(oldestKey);
    }
  }

  issue(input: { googleIdToken: string; uid: string; state: string; now?: number }): {
    code: string;
    expiresAt: number;
  } {
    const now = input.now ?? Date.now();
    this.prune(now);

    const code = crypto.randomBytes(32).toString('base64url');
    const expiresAt = now + HANDOFF_TTL_MS;
    this.entries.set(hashCode(code), {
      googleIdToken: input.googleIdToken,
      uid: input.uid,
      state: input.state,
      expiresAt,
    });
    return { code, expiresAt };
  }

  redeem(input: { code: string; state: string; now?: number }):
    | { ok: true; googleIdToken: string; uid: string }
    | { ok: false; error: 'invalid_or_expired' | 'state_mismatch' } {
    const now = input.now ?? Date.now();
    const key = hashCode(input.code);
    const entry = this.entries.get(key);
    if (!entry) {
      return { ok: false, error: 'invalid_or_expired' };
    }

    // Always delete immediately so codes are strictly single-use
    this.entries.delete(key);

    if (entry.expiresAt <= now) {
      return { ok: false, error: 'invalid_or_expired' };
    }

    if (!constantTimeEquals(entry.state, input.state)) {
      return { ok: false, error: 'state_mismatch' };
    }

    return { ok: true, googleIdToken: entry.googleIdToken, uid: entry.uid };
  }
}

function createSimpleRateLimiter(maxRequests: number, windowMs: number): RequestHandler {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  return (req, res, next) => {
    const now = Date.now();
    const ip = String(req.ip || req.socket?.remoteAddress || 'unknown');
    const existing = buckets.get(ip);

    if (!existing || existing.resetAt <= now) {
      if (buckets.size > 2000) {
        for (const [k, v] of buckets.entries()) {
          if (v.resetAt <= now) buckets.delete(k);
        }
      }
      buckets.set(ip, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }

    if (existing.count >= maxRequests) {
      res.status(429).json({ error: 'Too many sign-in handoff requests. Please wait a minute.' });
      return;
    }
    existing.count += 1;
    next();
  };
}

export interface NativeAuthRouterOptions {
  requireGoogleAuthMiddleware?: RequestHandler;
  store?: NativeAuthHandoffStore;
}

export function createNativeAuthRouter(options: NativeAuthRouterOptions = {}) {
  const router = Router();
  const store = options.store ?? new NativeAuthHandoffStore();
  const googleAuthGuard =
    options.requireGoogleAuthMiddleware ?? createRequireAuth({ requireGoogleProvider: true });
  const rateLimit = createSimpleRateLimiter(RATE_LIMIT_MAX_REQUESTS, RATE_LIMIT_WINDOW_MS);

  // Step 1 (system browser): authenticated Google user exchanges Google ID token for a single-use code
  router.post('/handoff', rateLimit, googleAuthGuard, (req: AuthRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (req.authUser.signInProvider !== 'google.com' || req.authUser.emailVerified !== true) {
      res.status(403).json({ error: 'Google sign-in with a verified email is required.' });
      return;
    }

    const parsed = handoffBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid handoff request.' });
      return;
    }

    const tokenCheck = validateGoogleIdTokenConsistency(
      parsed.data.googleIdToken,
      req.authUser.email
    );
    if (!tokenCheck.ok) {
      res.status(400).json({ error: tokenCheck.error });
      return;
    }

    const issued = store.issue({
      googleIdToken: parsed.data.googleIdToken,
      uid: req.authUser.uid,
      state: parsed.data.state,
    });

    const callbackUrl = new URL('asetra://auth-callback');
    callbackUrl.searchParams.set('code', issued.code);
    callbackUrl.searchParams.set('state', parsed.data.state);

    res.status(200).json({
      code: issued.code,
      expiresInSeconds: Math.floor(HANDOFF_TTL_MS / 1000),
      callbackUrl: callbackUrl.toString(),
    });
  });

  // Step 2 (Electron wrapper): redeems the single-use code + matching CSRF state for the Google ID token
  router.post('/redeem', rateLimit, (req, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const parsed = redeemBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid redeem request.' });
      return;
    }

    const result = store.redeem({
      code: parsed.data.code,
      state: parsed.data.state,
    });
    if (!result.ok) {
      res.status(401).json({
        error:
          result.error === 'state_mismatch'
            ? 'Sign-in state verification failed.'
            : 'Sign-in code is invalid or expired. Please try signing in again.',
      });
      return;
    }

    res.status(200).json({ googleIdToken: result.googleIdToken });
  });

  return router;
}
