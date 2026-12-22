import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  GoogleAuthProvider,
  getRedirectResult,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithCredential,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import type { User } from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase';
import { apiRequest } from '../lib/api';
import {
  clearElectronAuthParamsFromUrl,
  completeElectronBrowserHandoff,
  getElectronAuthRequestFromUrl,
  isCapacitorNative,
  isElectronWrapper,
  redeemElectronAuthCode,
  signInWithCapacitorGoogle,
} from '../lib/nativeAuth';
import type { NativeAuthCallbackPayload } from '../lib/nativeAuth';
import { clearAllOfflineData } from '../lib/offlineDb';
import type { AuthUser, OrgMembershipSummary } from '../types/client';

export function toFriendlyAuthError(
  err: unknown,
  context: 'signin' | 'reauth' | 'session' = 'signin'
): string {
  const errObj = err as { code?: unknown; status?: unknown; message?: unknown } | null;
  const code = typeof errObj?.code === 'string' ? errObj.code : '';

  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return context === 'reauth'
      ? 'Re-authentication was cancelled before completing.'
      : 'Sign-in was cancelled before completing.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Sign-in popup was blocked by your browser. Please allow popups and try again.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error while verifying your account. Please check your connection and try again.';
  }
  if (code === 'auth/account-exists-with-different-credential') {
    return 'This email uses a different sign-in method. Please continue with Google.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many sign-in attempts. Please wait a moment and try again.';
  }
  if (code === 'auth/user-disabled') {
    return 'This account has been disabled.';
  }
  if (
    code === 'auth/internal-error' ||
    code === 'auth/insufficient-permission' ||
    errObj?.status === 503
  ) {
    return 'Authentication verification service is temporarily unavailable. Please try again shortly.';
  }
  if (errObj?.status === 403) {
    return 'Access denied';
  }
  if (context === 'session') {
    return 'Unable to verify session with server. Please try again.';
  }
  if (context === 'reauth') {
    return 'Re-authentication failed. Please try again.';
  }
  return 'Google Sign-In failed. Please try again.';
}

export interface PlatformPublicStatus {
  maintenanceMode: boolean;
  allowPublicOrgRegistration: boolean;
  platformNotice: string;
  supportEmail: string;
}

interface AuthContextValue {
  firebaseUser: User | null;
  authUser: AuthUser | null;
  memberships: OrgMembershipSummary[];
  activeOrg: OrgMembershipSummary | null;
  platformStatus: PlatformPublicStatus | null;
  setActiveOrgId: (orgId: number) => void;
  getToken: (forceRefresh?: boolean) => Promise<string>;
  refreshSession: (preferredOrgId?: number) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  reauthenticateWithGoogle: () => Promise<boolean>;
  signOutUser: () => Promise<void>;
  showWelcome: boolean;
  dismissWelcome: () => void;
  showGoodbye: boolean;
  dismissGoodbye: () => void;
  sessionExpiredMessage: string | null;
  loading: boolean;
  authError: string | null;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [idToken, setIdToken] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [memberships, setMemberships] = useState<OrgMembershipSummary[]>([]);
  const [platformStatus, setPlatformStatus] = useState<PlatformPublicStatus | null>(null);
  const [activeOrgIdState, setActiveOrgIdState] = useState<number | null>(null);
  const [showGoodbye, setShowGoodbye] = useState<boolean>(false);
  const [sessionExpiredMessage, setSessionExpiredMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const cleaningUpRef = useRef<boolean>(false);
  const signInInFlightRef = useRef<boolean>(false);

  const performSecureCleanup = useCallback(
    async (opts?: { showGoodbyeScreen?: boolean; expiryNotice?: string | null }) => {
      if (cleaningUpRef.current) return;
      cleaningUpRef.current = true;
      try {
        setIdToken(null);
        setAuthUser(null);
        setMemberships([]);
        setPlatformStatus(null);
        setActiveOrgIdState(null);

        if (opts?.showGoodbyeScreen) {
          setShowGoodbye(true);
          setSessionExpiredMessage(opts.expiryNotice ?? null);
        }

        await clearAllOfflineData().catch(() => {});
        await signOut(auth).catch(() => {});
      } finally {
        cleaningUpRef.current = false;
      }
    },
    []
  );

  const bootstrapBackendSession = useCallback(
    async (user: User, preferredOrgId?: number) => {
      const freshToken = await user.getIdToken();
      setIdToken(freshToken);
      const data = await apiRequest<{
        user: AuthUser;
        memberships: OrgMembershipSummary[];
        platformStatus?: PlatformPublicStatus;
      }>('/api/me', { token: freshToken });

      setAuthUser(data.user);
      setMemberships(data.memberships);
      setPlatformStatus(data.platformStatus ?? null);
      setShowGoodbye(false);
      setSessionExpiredMessage(null);

      if (data.memberships.length > 0) {
        setActiveOrgIdState((prev) => {
          const targetId = preferredOrgId ?? prev;
          if (targetId && data.memberships.some((m) => m.organisation.id === targetId)) {
            return targetId;
          }
          return data.memberships[0].organisation.id;
        });
      } else {
        setActiveOrgIdState(null);
      }
    },
    []
  );

  useEffect(() => {
    getRedirectResult(auth).catch((err) => {
      setAuthError(toFriendlyAuthError(err, 'signin'));
    });
  }, []);

  // Electron desktop wrapper: receive single-use code from asetra://auth-callback
  // and exchange it for a real Google-provider Firebase session.
  useEffect(() => {
    if (!isElectronWrapper() || !window.asetraNative) return;
    let active = true;

    const handleCallback = async (payload: NativeAuthCallbackPayload | null) => {
      if (!active || !payload) return;
      if (!payload.ok || payload.kind === 'error') {
        setAuthError(
          payload.error === 'cancelled' || payload.error === 'access_denied'
            ? 'Sign-in was cancelled before completing.'
            : 'Google Sign-In failed. Please try again.'
        );
        return;
      }
      if (!payload.code || !payload.state) return;
      setLoading(true);
      setAuthError(null);
      try {
        const { googleIdToken } = await redeemElectronAuthCode({
          code: payload.code,
          state: payload.state,
        });
        const credential = GoogleAuthProvider.credential(googleIdToken);
        await signInWithCredential(auth, credential);
        setShowGoodbye(false);
      } catch (err: unknown) {
        setAuthError(toFriendlyAuthError(err, 'signin'));
        setLoading(false);
      }
    };

    const unsubscribe = window.asetraNative.onAuthCallback((payload) => {
      void handleCallback(payload);
    });
    void window.asetraNative.consumePendingAuthCallback().then((pending) => {
      if (pending) void handleCallback(pending);
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setIdToken(null);
        setAuthUser(null);
        setMemberships([]);
        setPlatformStatus(null);
        setActiveOrgIdState(null);
        setLoading(false);
        return;
      }

      setLoading(true);
      setAuthError(null);
      try {
        await bootstrapBackendSession(user);
      } catch (err: unknown) {
        await clearAllOfflineData().catch(() => {});
        setAuthUser(null);
        setMemberships([]);
        setIdToken(null);
        setAuthError(toFriendlyAuthError(err, 'session'));
      } finally {
        setLoading(false);
      }
    });

    return () => unsubscribe();
  }, [bootstrapBackendSession]);

  useEffect(() => {
    const handleSessionExpired = () => {
      if (!auth.currentUser && !authUser) return;
      performSecureCleanup({
        showGoodbyeScreen: true,
        expiryNotice: 'Your authentication session expired or was revoked. Please sign in again.',
      });
    };

    window.addEventListener('asetra:session-expired', handleSessionExpired);
    return () => window.removeEventListener('asetra:session-expired', handleSessionExpired);
  }, [authUser, performSecureCleanup]);

  const getToken = useCallback(
    async (forceRefresh = false) => {
      if (auth.currentUser) {
        try {
          const fresh = await auth.currentUser.getIdToken(forceRefresh);
          setIdToken(fresh);
          return fresh;
        } catch (err: any) {
          const code = err?.code || '';
          if (
            code === 'auth/id-token-expired' ||
            code === 'auth/id-token-revoked' ||
            code === 'auth/user-token-expired'
          ) {
            await performSecureCleanup({
              showGoodbyeScreen: true,
              expiryNotice: 'Your authentication token expired. Please sign in again.',
            });
          }
          throw err;
        }
      }
      if (idToken) return idToken;
      throw new Error('Not authenticated.');
    },
    [idToken, performSecureCleanup]
  );

  const refreshSession = useCallback(
    async (preferredOrgId?: number) => {
      if (!auth.currentUser) return;
      await bootstrapBackendSession(auth.currentUser, preferredOrgId);
    },
    [bootstrapBackendSession]
  );

  const signInWithGoogle = useCallback(async () => {
    if (signInInFlightRef.current) return;
    signInInFlightRef.current = true;
    setAuthError(null);
    setSessionExpiredMessage(null);
    try {
      // Electron wrapper: launch Google OAuth in the system browser (Google blocks embedded webviews)
      if (isElectronWrapper() && window.asetraNative) {
        await window.asetraNative.startGoogleSignIn();
        return;
      }

      // Capacitor iOS/Android wrapper: use native Firebase Authentication Google sign-in plugin
      if (isCapacitorNative()) {
        const googleIdToken = await signInWithCapacitorGoogle();
        const credential = GoogleAuthProvider.credential(googleIdToken);
        await signInWithCredential(auth, credential);
        setShowGoodbye(false);
        return;
      }

      // Existing web sign-in (unchanged)
      const result = await signInWithPopup(auth, googleAuthProvider);
      setShowGoodbye(false);

      // If this browser tab was opened by the Electron desktop wrapper, hand off a single-use code back to asetra://auth-callback
      const electronAuthReq = getElectronAuthRequestFromUrl();
      if (electronAuthReq) {
        const oauthCredential = GoogleAuthProvider.credentialFromResult(result);
        const googleIdToken = oauthCredential?.idToken;
        if (!googleIdToken) {
          throw new Error('Google Sign-In did not return an ID token for desktop handoff.');
        }
        const firebaseIdToken = await result.user.getIdToken();
        const { callbackUrl } = await completeElectronBrowserHandoff({
          firebaseIdToken,
          googleIdToken,
          state: electronAuthReq.state,
        });
        clearElectronAuthParamsFromUrl();
        window.location.assign(callbackUrl);
      }
    } catch (err: any) {
      if (err?.code === 'auth/popup-blocked') {
        try {
          await signInWithRedirect(auth, googleAuthProvider);
          return;
        } catch (redirectErr) {
          setAuthError(toFriendlyAuthError(redirectErr, 'signin'));
          return;
        }
      }
      setAuthError(toFriendlyAuthError(err, 'signin'));
    } finally {
      signInInFlightRef.current = false;
    }
  }, []);

  const reauthenticateWithGoogle = useCallback(async (): Promise<boolean> => {
    if (!auth.currentUser) return false;
    setAuthError(null);
    try {
      await reauthenticateWithPopup(auth.currentUser, googleAuthProvider);
      const fresh = await auth.currentUser.getIdToken(true);
      setIdToken(fresh);
      return true;
    } catch (err: any) {
      setAuthError(toFriendlyAuthError(err, 'reauth'));
      return false;
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    await performSecureCleanup({ showGoodbyeScreen: true, expiryNotice: null });
  }, [performSecureCleanup]);

  const dismissWelcome = useCallback(() => {}, []);

  const dismissGoodbye = useCallback(() => {
    setShowGoodbye(false);
    setSessionExpiredMessage(null);
  }, []);

  const activeOrg =
    memberships.find((m) => m.organisation.id === activeOrgIdState) ?? memberships[0] ?? null;

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        authUser,
        memberships,
        activeOrg,
        platformStatus,
        setActiveOrgId: setActiveOrgIdState,
        getToken,
        refreshSession,
        signInWithGoogle,
        reauthenticateWithGoogle,
        signOutUser,
        showWelcome: false,
        dismissWelcome,
        showGoodbye,
        dismissGoodbye,
        sessionExpiredMessage,
        loading,
        authError,
        clearAuthError: () => setAuthError(null),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
