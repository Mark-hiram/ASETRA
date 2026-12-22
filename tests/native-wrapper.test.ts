import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';
import express from 'express';
import type { NextFunction, Response } from 'express';
import type { AuthRequest } from '../src/middleware/auth.ts';
import {
  HANDOFF_TTL_MS,
  NativeAuthHandoffStore,
  createNativeAuthRouter,
  validateGoogleIdTokenConsistency,
} from '../src/server/routes/nativeAuth.ts';
import { getElectronAuthRequestFromUrl } from '../src/lib/nativeAuth.ts';
import { IOS_CAMERA_USAGE_DESCRIPTION } from '../capacitor.config.ts';

const require = createRequire(import.meta.url);
const electronSecurity = require('../electron/security.cjs') as {
  buildAllowedHosts: (appUrl: string, firebaseAuthDomain?: string) => { appOrigin: string; authHosts: Set<string> };
  buildSystemBrowserAuthUrl: (appUrl: string, state: string) => string;
  createAuthState: () => string;
  findAuthCallbackInArgv: (argv: string[]) => string | null;
  isAllowedIpcSender: (senderUrl: string, appOrigin: string) => boolean;
  isAllowedNavigationUrl: (rawUrl: string, allowList: { appOrigin: string; authHosts: Set<string> }) => boolean;
  isSafeExternalUrl: (rawUrl: string) => boolean;
  parseAuthCallbackUrl: (
    rawUrl: string,
    options?: { expectedState?: string | null; expiresAt?: number }
  ) =>
    | { ok: true; kind: 'code'; code: string; state: string }
    | { ok: true; kind: 'error'; error: string; state: string }
    | { ok: false; error: string };
  resolveAppUrl: (rawValue?: string, fallback?: string) => { url: string; origin: string; hostname: string };
};

function makeFakeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = Buffer.from('signature-placeholder-for-unit-test').toString('base64url');
  return `${header}.${body}.${sig}`;
}

describe('Native wrapper security: Electron navigation allow-list', () => {
  const allowList = electronSecurity.buildAllowedHosts(
    'https://asetra.example.com',
    'asetra-prod.firebaseapp.com'
  );

  it('allows only HTTPS remote URLs and loopback HTTP dev URLs', () => {
    assert.equal(electronSecurity.resolveAppUrl('https://asetra.example.com/').origin, 'https://asetra.example.com');
    assert.equal(electronSecurity.resolveAppUrl('http://localhost:3000').origin, 'http://localhost:3000');
    assert.equal(electronSecurity.resolveAppUrl('http://127.0.0.1:3000').origin, 'http://127.0.0.1:3000');
    assert.throws(() => electronSecurity.resolveAppUrl('http://asetra.example.com'));
    assert.throws(() => electronSecurity.resolveAppUrl('file:///etc/passwd'));
    assert.throws(() => electronSecurity.resolveAppUrl('javascript:alert(1)'));
    assert.throws(() => electronSecurity.resolveAppUrl('https://user:pass@asetra.example.com'));
  });

  it('permits navigation strictly to the app origin and Google/Firebase auth domains', () => {
    assert.equal(electronSecurity.isAllowedNavigationUrl('https://asetra.example.com/dashboard', allowList), true);
    assert.equal(electronSecurity.isAllowedNavigationUrl('https://asetra.example.com/platform?tab=billing', allowList), true);
    assert.equal(electronSecurity.isAllowedNavigationUrl('https://accounts.google.com/o/oauth2/v2/auth', allowList), true);
    assert.equal(electronSecurity.isAllowedNavigationUrl('https://oauth2.googleapis.com/token', allowList), true);
    assert.equal(electronSecurity.isAllowedNavigationUrl('https://identitytoolkit.googleapis.com/v1/accounts', allowList), true);
    assert.equal(electronSecurity.isAllowedNavigationUrl('https://asetra-prod.firebaseapp.com/__/auth/handler', allowList), true);
  });

  it('blocks arbitrary external sites, spoofed subdomains, downgrade HTTP, credentials, and dangerous schemes', () => {
    assert.equal(electronSecurity.isAllowedNavigationUrl('https://evil.example.net', allowList), false);
    assert.equal(electronSecurity.isAllowedNavigationUrl('https://accounts.google.com.evil.net/login', allowList), false);
    assert.equal(electronSecurity.isAllowedNavigationUrl('https://other-project.firebaseapp.com/__/auth/handler', allowList), false);
    assert.equal(electronSecurity.isAllowedNavigationUrl('https://asetra.example.com.evil.net/', allowList), false);
    assert.equal(electronSecurity.isAllowedNavigationUrl('http://accounts.google.com/o/oauth2/v2/auth', allowList), false);
    assert.equal(electronSecurity.isAllowedNavigationUrl('https://user:pass@asetra.example.com/', allowList), false);
    assert.equal(electronSecurity.isAllowedNavigationUrl('file:///C:/Windows/System32/cmd.exe', allowList), false);
    assert.equal(electronSecurity.isAllowedNavigationUrl('javascript:alert(1)', allowList), false);
    assert.equal(electronSecurity.isAllowedNavigationUrl('data:text/html,<script>alert(1)</script>', allowList), false);
    assert.equal(electronSecurity.isAllowedNavigationUrl('not-a-url', allowList), false);
  });

  it('only hands safe http(s) URLs to shell.openExternal()', () => {
    assert.equal(electronSecurity.isSafeExternalUrl('https://support.google.com/accounts'), true);
    assert.equal(electronSecurity.isSafeExternalUrl('http://example.com/docs'), true);
    assert.equal(electronSecurity.isSafeExternalUrl('javascript:alert(1)'), false);
    assert.equal(electronSecurity.isSafeExternalUrl('file:///etc/passwd'), false);
    assert.equal(electronSecurity.isSafeExternalUrl('data:text/plain,hi'), false);
    assert.equal(electronSecurity.isSafeExternalUrl('ms-msdt:/id PCWDiagnostic'), false);
    assert.equal(electronSecurity.isSafeExternalUrl('https://user:pass@example.com'), false);
  });

  it('validates IPC sender origin strictly against the configured app origin', () => {
    assert.equal(electronSecurity.isAllowedIpcSender('https://asetra.example.com/dashboard', allowList.appOrigin), true);
    assert.equal(electronSecurity.isAllowedIpcSender('https://accounts.google.com/', allowList.appOrigin), false);
    assert.equal(electronSecurity.isAllowedIpcSender('https://evil.example.net/', allowList.appOrigin), false);
    assert.equal(electronSecurity.isAllowedIpcSender('file:///app/index.html', allowList.appOrigin), false);
  });
});

describe('Native wrapper security: asetra:// auth callback parsing', () => {
  const state = electronSecurity.createAuthState();
  const validCode = electronSecurity.createAuthState();

  it('builds a safe system-browser launch URL with native_auth=electron and state', () => {
    const launchUrl = electronSecurity.buildSystemBrowserAuthUrl('https://asetra.example.com', state);
    const parsed = new URL(launchUrl);
    assert.equal(parsed.origin, 'https://asetra.example.com');
    assert.equal(parsed.searchParams.get('native_auth'), 'electron');
    assert.equal(parsed.searchParams.get('state'), state);
    assert.deepEqual(getElectronAuthRequestFromUrl(parsed.search), { state });
    assert.equal(getElectronAuthRequestFromUrl('?native_auth=electron&state=short'), null);
    assert.equal(getElectronAuthRequestFromUrl('?native_auth=other&state=' + state), null);
  });

  it('accepts valid code callback when state matches and is unexpired', () => {
    const url = `asetra://auth-callback?code=${validCode}&state=${state}`;
    const result = electronSecurity.parseAuthCallbackUrl(url, {
      expectedState: state,
      expiresAt: Date.now() + 60_000,
    });
    assert.deepEqual(result, { ok: true, kind: 'code', code: validCode, state });
  });

  it('accepts allow-listed errors and sanitizes unknown error values', () => {
    const cancelled = electronSecurity.parseAuthCallbackUrl(
      `asetra://auth-callback?error=access_denied&state=${state}`,
      { expectedState: state }
    );
    assert.deepEqual(cancelled, { ok: true, kind: 'error', error: 'access_denied', state });

    const unknown = electronSecurity.parseAuthCallbackUrl(
      `asetra://auth-callback?error=${encodeURIComponent('<script>alert(1)</script>')}&state=${state}`,
      { expectedState: state }
    );
    assert.deepEqual(unknown, { ok: true, kind: 'error', error: 'auth_failed', state });
  });

  it('rejects wrong protocol, host, path, mismatched/expired state, duplicate params, and raw tokens', () => {
    assert.deepEqual(
      electronSecurity.parseAuthCallbackUrl(`https://auth-callback?code=${validCode}&state=${state}`),
      { ok: false, error: 'invalid_protocol' }
    );
    assert.deepEqual(
      electronSecurity.parseAuthCallbackUrl(`asetra://other-host?code=${validCode}&state=${state}`),
      { ok: false, error: 'invalid_host' }
    );
    assert.deepEqual(
      electronSecurity.parseAuthCallbackUrl(`asetra://auth-callback/evil?code=${validCode}&state=${state}`),
      { ok: false, error: 'invalid_path' }
    );
    assert.deepEqual(
      electronSecurity.parseAuthCallbackUrl(`asetra://auth-callback?code=${validCode}&state=${state}`, {
        expectedState: electronSecurity.createAuthState(),
      }),
      { ok: false, error: 'state_mismatch' }
    );
    assert.deepEqual(
      electronSecurity.parseAuthCallbackUrl(`asetra://auth-callback?code=${validCode}&state=${state}`, {
        expectedState: state,
        expiresAt: Date.now() - 1000,
      }),
      { ok: false, error: 'state_expired' }
    );
    assert.deepEqual(
      electronSecurity.parseAuthCallbackUrl(`asetra://auth-callback?id_token=abc.def.ghi&state=${state}`, {
        expectedState: state,
      }),
      { ok: false, error: 'raw_token_rejected' }
    );
    assert.deepEqual(
      electronSecurity.parseAuthCallbackUrl(`asetra://auth-callback?state=${state}#access_token=secret`, {
        expectedState: state,
      }),
      { ok: false, error: 'raw_token_rejected' }
    );
    assert.deepEqual(
      electronSecurity.parseAuthCallbackUrl(`asetra://auth-callback?code=${validCode}&code=${validCode}&state=${state}`),
      { ok: false, error: 'invalid_parameters' }
    );
    assert.deepEqual(
      electronSecurity.parseAuthCallbackUrl(`asetra://auth-callback?code=${validCode}&state=too-short`),
      { ok: false, error: 'invalid_state' }
    );
    assert.equal(
      electronSecurity.findAuthCallbackInArgv(['ASETRA.exe', '--flag', `asetra://auth-callback?code=${validCode}&state=${state}`]),
      `asetra://auth-callback?code=${validCode}&state=${state}`
    );
    assert.equal(electronSecurity.findAuthCallbackInArgv(['ASETRA.exe', 'https://evil.test']), null);
  });
});

describe('Native auth handoff store and server routes', () => {
  it('validates Google ID token claims consistency against signed-in account', () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const valid = makeFakeJwt({
      iss: 'https://accounts.google.com',
      email: 'alice@example.com',
      email_verified: true,
      exp: nowSec + 300,
    });
    assert.deepEqual(validateGoogleIdTokenConsistency(valid, 'alice@example.com', nowSec), { ok: true });

    const wrongEmail = makeFakeJwt({
      iss: 'https://accounts.google.com',
      email: 'mallory@example.com',
      email_verified: true,
      exp: nowSec + 300,
    });
    assert.equal(validateGoogleIdTokenConsistency(wrongEmail, 'alice@example.com', nowSec).ok, false);

    const unverified = makeFakeJwt({
      iss: 'https://accounts.google.com',
      email: 'alice@example.com',
      email_verified: false,
      exp: nowSec + 300,
    });
    assert.equal(validateGoogleIdTokenConsistency(unverified, 'alice@example.com', nowSec).ok, false);

    const wrongIss = makeFakeJwt({
      iss: 'https://evil.example.com',
      email: 'alice@example.com',
      email_verified: true,
      exp: nowSec + 300,
    });
    assert.equal(validateGoogleIdTokenConsistency(wrongIss, 'alice@example.com', nowSec).ok, false);

    const expired = makeFakeJwt({
      iss: 'https://accounts.google.com',
      email: 'alice@example.com',
      email_verified: true,
      exp: nowSec - 10,
    });
    assert.equal(validateGoogleIdTokenConsistency(expired, 'alice@example.com', nowSec).ok, false);
  });

  it('enforces single-use, TTL expiry, and state match in handoff store', () => {
    const store = new NativeAuthHandoffStore();
    const state = electronSecurity.createAuthState();
    const t0 = 1_000_000;

    const issued = store.issue({ googleIdToken: 'fake-google-id-token', uid: 'uid-1', state, now: t0 });
    assert.deepEqual(
      store.redeem({ code: issued.code, state, now: t0 + 1000 }),
      { ok: true, googleIdToken: 'fake-google-id-token', uid: 'uid-1' }
    );
    // Replay fails (strictly single-use)
    assert.deepEqual(
      store.redeem({ code: issued.code, state, now: t0 + 2000 }),
      { ok: false, error: 'invalid_or_expired' }
    );

    // Mismatched state destroys the code
    const issued2 = store.issue({ googleIdToken: 'tok-2', uid: 'uid-2', state, now: t0 });
    assert.deepEqual(
      store.redeem({ code: issued2.code, state: electronSecurity.createAuthState(), now: t0 + 1000 }),
      { ok: false, error: 'state_mismatch' }
    );
    assert.deepEqual(
      store.redeem({ code: issued2.code, state, now: t0 + 2000 }),
      { ok: false, error: 'invalid_or_expired' }
    );

    // Expired code fails
    const issued3 = store.issue({ googleIdToken: 'tok-3', uid: 'uid-3', state, now: t0 });
    assert.deepEqual(
      store.redeem({ code: issued3.code, state, now: t0 + HANDOFF_TTL_MS + 1 }),
      { ok: false, error: 'invalid_or_expired' }
    );
  });

  it('requires Google sign-in on /handoff and redeems code once via HTTP without raw token in callback URL', async () => {
    const app = express();
    app.use(express.json());
    const authStub = (req: AuthRequest, _res: Response, next: NextFunction) => {
      const provider = String(req.headers['x-test-provider'] || 'google.com');
      req.authUser = {
        id: 1,
        uid: 'uid-google-1',
        email: 'admin@example.com',
        fullName: 'Test Admin',
        avatarUrl: '',
        isPlatformSuperAdmin: false,
        signInProvider: provider,
        emailVerified: true,
      };
      next();
    };
    app.use('/api/auth/native', createNativeAuthRouter({ requireGoogleAuthMiddleware: authStub }));

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const state = electronSecurity.createAuthState();
      const googleIdToken = makeFakeJwt({
        iss: 'https://accounts.google.com',
        email: 'admin@example.com',
        email_verified: true,
        exp: Math.floor(Date.now() / 1000) + 300,
      });

      const nonGoogle = await fetch(`${baseUrl}/api/auth/native/handoff`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-test-provider': 'password' },
        body: JSON.stringify({ state, googleIdToken }),
      });
      assert.equal(nonGoogle.status, 403);

      const handoff = await fetch(`${baseUrl}/api/auth/native/handoff`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-test-provider': 'google.com' },
        body: JSON.stringify({ state, googleIdToken }),
      });
      assert.equal(handoff.status, 200);
      assert.equal(handoff.headers.get('cache-control'), 'no-store');
      const handoffData = (await handoff.json()) as { code: string; callbackUrl: string };
      assert.equal(handoffData.callbackUrl.includes(googleIdToken), false);
      const parsedCb = electronSecurity.parseAuthCallbackUrl(handoffData.callbackUrl, {
        expectedState: state,
      });
      assert.equal(parsedCb.ok, true);

      const redeem = await fetch(`${baseUrl}/api/auth/native/redeem`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: handoffData.code, state }),
      });
      assert.equal(redeem.status, 200);
      assert.equal(((await redeem.json()) as { googleIdToken: string }).googleIdToken, googleIdToken);

      const replay = await fetch(`${baseUrl}/api/auth/native/redeem`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: handoffData.code, state }),
      });
      assert.equal(replay.status, 401);
    } finally {
      await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    }
  });
});

describe('Native wrapper packaging configuration', () => {
  it('enforces hardened Electron preferences, icons, scripts, docs, and Capacitor camera text', () => {
    const mainSrc = fs.readFileSync(path.resolve('electron/main.cjs'), 'utf8');
    assert.ok(mainSrc.includes('contextIsolation: true'));
    assert.ok(mainSrc.includes('nodeIntegration: false'));
    assert.ok(mainSrc.includes('sandbox: true'));
    assert.ok(mainSrc.includes('ELECTRON_APP_URL'));
    assert.ok(mainSrc.includes("loadFile(offlinePagePath)"));
    assert.ok(fs.existsSync(path.resolve('electron/icon.ico')));
    assert.ok(fs.existsSync(path.resolve('electron/icon.png')));
    assert.ok(fs.existsSync(path.resolve('electron/electron-builder.yml')));
    assert.ok(fs.existsSync(path.resolve('docs/NATIVE_BUILD.md')));

    const pkg = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    assert.ok(pkg.scripts['electron:dev']);
    assert.ok(pkg.scripts['electron:build']);
    assert.ok(pkg.scripts['cap:sync']);
    assert.ok(pkg.scripts['cap:open:ios']);
    assert.equal(pkg.scripts.build.includes('electron'), false);
    assert.equal(pkg.scripts.build.includes('cap'), false);
    assert.equal(pkg.scripts.start.includes('electron'), false);
    assert.equal(pkg.scripts.start.includes('cap'), false);

    assert.match(IOS_CAMERA_USAGE_DESCRIPTION, /QR/i);
    assert.match(IOS_CAMERA_USAGE_DESCRIPTION, /gesture/i);
    const plistSnippet = fs.readFileSync(path.resolve('capacitor/ios-Info.plist.fragment.xml'), 'utf8');
    assert.ok(plistSnippet.includes('NSCameraUsageDescription'));
    assert.match(plistSnippet, /QR/i);
    assert.match(plistSnippet, /gesture/i);
  });
});
