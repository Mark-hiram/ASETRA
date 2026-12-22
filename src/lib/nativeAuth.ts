import { apiRequest } from './api';

export interface NativeAuthCallbackPayload {
  ok: boolean;
  kind?: 'code' | 'error';
  code?: string;
  state?: string;
  error?: string;
}

export interface AsetraElectronBridge {
  isElectron: true;
  platform: string;
  startGoogleSignIn: () => Promise<{ started: boolean }>;
  consumePendingAuthCallback: () => Promise<NativeAuthCallbackPayload | null>;
  onAuthCallback: (cb: (payload: NativeAuthCallbackPayload) => void) => () => void;
  openExternal: (url: string) => Promise<boolean>;
  retryConnection?: () => Promise<boolean>;
  getWrapperInfo?: () => Promise<{ appUrl: string; appOrigin: string; isOffline: boolean }>;
}

interface CapacitorFirebaseAuthPlugin {
  signInWithGoogle: () => Promise<{
    credential?: {
      idToken?: string;
    };
  }>;
  signOut?: () => Promise<void>;
}

interface CapacitorBridge {
  isNativePlatform?: () => boolean;
  Plugins?: {
    FirebaseAuthentication?: CapacitorFirebaseAuthPlugin;
  };
}

declare global {
  interface Window {
    asetraNative?: AsetraElectronBridge;
    Capacitor?: CapacitorBridge;
  }
}

const STATE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{24,128}$/;

export function isElectronWrapper(): boolean {
  return typeof window !== 'undefined' && Boolean(window.asetraNative?.isElectron);
}

export function isCapacitorNative(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Boolean(window.Capacitor?.isNativePlatform?.());
  } catch {
    return false;
  }
}

/**
 * Detects whether the current system-browser tab was launched by the Electron
 * desktop wrapper to complete Google sign-in outside the embedded webview.
 */
export function getElectronAuthRequestFromUrl(
  search?: string
): { state: string } | null {
  const rawSearch =
    search !== undefined
      ? search
      : typeof window !== 'undefined'
        ? window.location.search
        : '';
  if (!rawSearch) return null;
  const params = new URLSearchParams(rawSearch);
  if (params.get('native_auth') !== 'electron') return null;
  const state = (params.get('state') || '').trim();
  if (!STATE_TOKEN_PATTERN.test(state)) return null;
  return { state };
}

export async function completeElectronBrowserHandoff(params: {
  firebaseIdToken: string;
  googleIdToken: string;
  state: string;
}): Promise<{ callbackUrl: string; expiresInSeconds: number }> {
  return apiRequest<{ callbackUrl: string; expiresInSeconds: number }>(
    '/api/auth/native/handoff',
    {
      method: 'POST',
      token: params.firebaseIdToken,
      body: {
        googleIdToken: params.googleIdToken,
        state: params.state,
      },
    }
  );
}

export async function redeemElectronAuthCode(params: {
  code: string;
  state: string;
}): Promise<{ googleIdToken: string }> {
  const res = await fetch('/api/auth/native/redeem', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      code: params.code,
      state: params.state,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    googleIdToken?: string;
    error?: string;
  };
  if (!res.ok || !data.googleIdToken) {
    throw new Error(data.error || `Sign-in code exchange failed (${res.status}).`);
  }
  return { googleIdToken: data.googleIdToken };
}

export async function signInWithCapacitorGoogle(): Promise<string> {
  const plugin = window.Capacitor?.Plugins?.FirebaseAuthentication;
  if (!plugin || typeof plugin.signInWithGoogle !== 'function') {
    throw new Error('Native Google Sign-In plugin is unavailable.');
  }
  const result = await plugin.signInWithGoogle();
  const idToken = result?.credential?.idToken;
  if (!idToken) {
    throw new Error('Google Sign-In did not return an ID token.');
  }
  return idToken;
}

export function clearElectronAuthParamsFromUrl(): void {
  if (typeof window === 'undefined' || !window.history?.replaceState) return;
  const url = new URL(window.location.href);
  url.searchParams.delete('native_auth');
  url.searchParams.delete('state');
  window.history.replaceState({}, document.title, url.pathname + url.search + url.hash);
}
