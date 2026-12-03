import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import type { User } from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase';
import { apiRequest } from '../lib/api';
import { clearAllOfflineData } from '../lib/offlineDb';
import type { AuthUser, OrgMembershipSummary } from '../types/client';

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
  getToken: () => Promise<string>;
  refreshSession: (preferredOrgId?: number) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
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

const WELCOME_KEY_PREFIX = 'asetra_welcomed:';

function readWelcomeSeen(uid: string): boolean {
  try {
    return typeof sessionStorage !== 'undefined' && sessionStorage.getItem(`${WELCOME_KEY_PREFIX}${uid}`) === '1';
  } catch {
    return false;
  }
}

function writeWelcomeSeen(uid: string): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(`${WELCOME_KEY_PREFIX}${uid}`, '1');
    }
  } catch {
    // ignore storage errors in private contexts
  }
}

function clearWelcomeFlags(): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    const keys: string[] = [];
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith(WELCOME_KEY_PREFIX)) {
        keys.push(k);
      }
    }
    keys.forEach((k) => sessionStorage.removeItem(k));
  } catch {
    // ignore storage errors
  }
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [idToken, setIdToken] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [memberships, setMemberships] = useState<OrgMembershipSummary[]>([]);
  const [platformStatus, setPlatformStatus] = useState<PlatformPublicStatus | null>(null);
  const [activeOrgIdState, setActiveOrgIdState] = useState<number | null>(null);
  const [showWelcome, setShowWelcome] = useState<boolean>(false);
  const [showGoodbye, setShowGoodbye] = useState<boolean>(false);
  const [sessionExpiredMessage, setSessionExpiredMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const cleaningUpRef = useRef<boolean>(false);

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
        setShowWelcome(false);
        clearWelcomeFlags();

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
      setShowWelcome(!readWelcomeSeen(data.user.uid));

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
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setIdToken(null);
        setAuthUser(null);
        setMemberships([]);
        setPlatformStatus(null);
        setActiveOrgIdState(null);
        setShowWelcome(false);
        setLoading(false);
        return;
      }

      setLoading(true);
      setAuthError(null);
      try {
        await bootstrapBackendSession(user);
      } catch (err: any) {
        await clearAllOfflineData().catch(() => {});
        setAuthUser(null);
        setMemberships([]);
        setIdToken(null);
        setShowWelcome(false);
        setAuthError(err?.message || 'Unable to verify session with server.');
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

  const getToken = useCallback(async () => {
    if (auth.currentUser) {
      try {
        const fresh = await auth.currentUser.getIdToken();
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
  }, [idToken, performSecureCleanup]);

  const refreshSession = useCallback(
    async (preferredOrgId?: number) => {
      if (!auth.currentUser) return;
      await bootstrapBackendSession(auth.currentUser, preferredOrgId);
    },
    [bootstrapBackendSession]
  );

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    setSessionExpiredMessage(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
      setShowGoodbye(false);
    } catch (err: any) {
      if (err?.code === 'auth/popup-closed-by-user') {
        setAuthError('Sign-in was cancelled before completing.');
      } else {
        setAuthError(err?.message || 'Google Sign-In failed. Please try again.');
      }
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    await performSecureCleanup({ showGoodbyeScreen: true, expiryNotice: null });
  }, [performSecureCleanup]);

  const dismissWelcome = useCallback(() => {
    if (authUser?.uid) {
      writeWelcomeSeen(authUser.uid);
    }
    setShowWelcome(false);
  }, [authUser]);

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
        signOutUser,
        showWelcome,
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
