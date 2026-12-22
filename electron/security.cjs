'use strict';

const crypto = require('node:crypto');

const NATIVE_AUTH_PROTOCOL = 'asetra';
const NATIVE_AUTH_CALLBACK_HOST = 'auth-callback';
const STATE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{24,128}$/;
const AUTH_CODE_PATTERN = /^[A-Za-z0-9_-]{24,128}$/;
const AUTH_STATE_TTL_MS = 5 * 60 * 1000;

const FORBIDDEN_CALLBACK_PARAMS = new Set([
  'id_token',
  'access_token',
  'refresh_token',
  'custom_token',
  'token',
  'password',
  'secret',
]);

const ALLOWED_CALLBACK_ERRORS = new Set([
  'access_denied',
  'cancelled',
  'auth_failed',
  'invalid_request',
  'provider_not_allowed',
  'unverified_email',
]);

const GOOGLE_AUTH_HOSTS = Object.freeze([
  'accounts.google.com',
  'oauth2.googleapis.com',
  'identitytoolkit.googleapis.com',
  'securetoken.googleapis.com',
  'apis.google.com',
  'www.googleapis.com',
  'accounts.youtube.com',
  'ssl.gstatic.com',
]);

/**
 * Validates and resolves the Electron app URL from ELECTRON_APP_URL or config fallback.
 * Remote URLs must use HTTPS; HTTP is only permitted for loopback dev servers.
 */
function resolveAppUrl(rawValue, fallback = 'https://asetra.app') {
  const candidate = String(rawValue || fallback || '').trim();
  if (!candidate) {
    throw new Error('ELECTRON_APP_URL is empty.');
  }
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error(`Invalid ELECTRON_APP_URL: "${candidate}".`);
  }
  if (parsed.username || parsed.password) {
    throw new Error('ELECTRON_APP_URL must not contain embedded credentials.');
  }
  const hostname = parsed.hostname.toLowerCase();
  const isLoopback = hostname === 'localhost' || hostname === '127.0.0.1';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) {
    throw new Error('ELECTRON_APP_URL must use https:// (http:// is allowed only for localhost/127.0.0.1).');
  }
  return {
    url: parsed.toString(),
    origin: parsed.origin,
    hostname,
  };
}

/**
 * Builds the strict navigation allow-list for the configured app origin
 * plus Google/Firebase auth hostnames (including the project's authDomain).
 */
function buildAllowedHosts(appOriginOrUrl, firebaseAuthDomain = '') {
  const resolved = resolveAppUrl(appOriginOrUrl);
  const authHosts = new Set(GOOGLE_AUTH_HOSTS);

  const normalizedDomain = String(firebaseAuthDomain || '').trim().toLowerCase();
  if (normalizedDomain && /^[a-z0-9.-]+$/.test(normalizedDomain)) {
    authHosts.add(normalizedDomain);
  }

  return {
    appOrigin: resolved.origin,
    authHosts,
  };
}

/**
 * Returns true strictly when a URL may load inside the Electron BrowserWindow.
 * All other http(s) URLs must open in the system browser; other schemes are blocked.
 */
function isAllowedNavigationUrl(rawUrl, allowList) {
  if (!rawUrl || typeof rawUrl !== 'string' || !allowList) return false;
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.username || parsed.password) return false;
  if (parsed.origin === allowList.appOrigin) return true;
  if (parsed.protocol === 'https:' && allowList.authHosts.has(parsed.hostname.toLowerCase())) {
    return true;
  }
  return false;
}

/**
 * Returns true strictly when a URL is safe to hand off to shell.openExternal().
 */
function isSafeExternalUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.username || parsed.password) return false;
  return parsed.protocol === 'https:' || parsed.protocol === 'http:';
}

function isAllowedIpcSender(senderUrl, appOrigin) {
  if (!senderUrl || typeof senderUrl !== 'string' || !appOrigin) return false;
  try {
    const parsed = new URL(senderUrl);
    return parsed.origin === appOrigin;
  } catch {
    return false;
  }
}

function constantTimeEquals(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function createAuthState() {
  return crypto.randomBytes(32).toString('base64url');
}

function buildSystemBrowserAuthUrl(appUrl, state) {
  const resolved = resolveAppUrl(appUrl);
  if (!STATE_TOKEN_PATTERN.test(String(state || ''))) {
    throw new Error('Invalid OAuth state nonce.');
  }
  const target = new URL(resolved.origin);
  target.pathname = '/';
  target.searchParams.set('native_auth', 'electron');
  target.searchParams.set('state', state);
  return target.toString();
}

/**
 * Parses and strictly validates an asetra://auth-callback deep link.
 * Only accepts single-use opaque authorization codes or allow-listed errors,
 * never raw tokens or mismatched CSRF state.
 */
function parseAuthCallbackUrl(rawUrl, options = {}) {
  if (!rawUrl || typeof rawUrl !== 'string' || rawUrl.length > 2048) {
    return { ok: false, error: 'invalid_url' };
  }

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, error: 'invalid_url' };
  }

  if (parsed.protocol !== `${NATIVE_AUTH_PROTOCOL}:`) {
    return { ok: false, error: 'invalid_protocol' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'invalid_url' };
  }
  if (parsed.hostname.toLowerCase() !== NATIVE_AUTH_CALLBACK_HOST) {
    return { ok: false, error: 'invalid_host' };
  }
  if (parsed.pathname && parsed.pathname !== '/') {
    return { ok: false, error: 'invalid_path' };
  }

  // Reject any forbidden raw credential/token in query or hash fragment
  const lowerHash = parsed.hash ? parsed.hash.slice(1).toLowerCase() : '';
  if (lowerHash) {
    const hashParams = new URLSearchParams(lowerHash);
    for (const key of hashParams.keys()) {
      if (FORBIDDEN_CALLBACK_PARAMS.has(key)) {
        return { ok: false, error: 'raw_token_rejected' };
      }
    }
    return { ok: false, error: 'unexpected_fragment' };
  }

  for (const key of parsed.searchParams.keys()) {
    if (FORBIDDEN_CALLBACK_PARAMS.has(key.toLowerCase())) {
      return { ok: false, error: 'raw_token_rejected' };
    }
  }

  // Reject duplicate critical params
  const states = parsed.searchParams.getAll('state');
  const codes = parsed.searchParams.getAll('code');
  const errors = parsed.searchParams.getAll('error');

  if (states.length !== 1 || codes.length > 1 || errors.length > 1) {
    return { ok: false, error: 'invalid_parameters' };
  }

  const state = states[0];
  if (!STATE_TOKEN_PATTERN.test(state)) {
    return { ok: false, error: 'invalid_state' };
  }

  if (options.expectedState !== undefined && options.expectedState !== null) {
    if (options.expiresAt && Date.now() > options.expiresAt) {
      return { ok: false, error: 'state_expired' };
    }
    if (!constantTimeEquals(state, String(options.expectedState))) {
      return { ok: false, error: 'state_mismatch' };
    }
  }

  if (errors.length === 1) {
    if (codes.length > 0) {
      return { ok: false, error: 'invalid_parameters' };
    }
    const rawErr = errors[0].trim().toLowerCase();
    const safeErr = ALLOWED_CALLBACK_ERRORS.has(rawErr) ? rawErr : 'auth_failed';
    return { ok: true, kind: 'error', error: safeErr, state };
  }

  if (codes.length !== 1 || !AUTH_CODE_PATTERN.test(codes[0])) {
    return { ok: false, error: 'missing_or_invalid_code' };
  }

  return { ok: true, kind: 'code', code: codes[0], state };
}

/**
 * Extracts an asetra://auth-callback deep link argument from process.argv
 * (used on Windows single-instance launches).
 */
function findAuthCallbackInArgv(argv) {
  if (!Array.isArray(argv)) return null;
  const prefix = `${NATIVE_AUTH_PROTOCOL}://`;
  for (const arg of argv) {
    if (typeof arg === 'string' && arg.toLowerCase().startsWith(prefix)) {
      return arg;
    }
  }
  return null;
}

module.exports = {
  AUTH_STATE_TTL_MS,
  GOOGLE_AUTH_HOSTS,
  NATIVE_AUTH_CALLBACK_HOST,
  NATIVE_AUTH_PROTOCOL,
  buildAllowedHosts,
  buildSystemBrowserAuthUrl,
  constantTimeEquals,
  createAuthState,
  findAuthCallbackInArgv,
  isAllowedIpcSender,
  isAllowedNavigationUrl,
  isSafeExternalUrl,
  parseAuthCallbackUrl,
  resolveAppUrl,
};
