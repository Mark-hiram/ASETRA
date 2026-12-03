import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import type { User } from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase';
import { apiRequest } from '../lib/api';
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
  const [loading, setLoading] = useState<boolean>(true);
  const [authError, setAuthError] = useState<string | null>(null);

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
        setLoading(false);
        return;
      }

      setLoading(true);
      setAuthError(null);
      try {
        await bootstrapBackendSession(user);
      } catch (err: any) {
        setAuthError(err?.message || 'Unable to verify session with server.');
      } finally {
        setLoading(false);
      }
    });

    return () => unsubscribe();
  }, [bootstrapBackendSession]);

  const getToken = useCallback(async () => {
    if (auth.currentUser) {
      const fresh = await auth.currentUser.getIdToken();
      setIdToken(fresh);
      return fresh;
    }
    if (idToken) return idToken;
    throw new Error('Not authenticated.');
  }, [idToken]);

  const refreshSession = useCallback(
    async (preferredOrgId?: number) => {
      if (!auth.currentUser) return;
      await bootstrapBackendSession(auth.currentUser, preferredOrgId);
    },
    [bootstrapBackendSession]
  );

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err: any) {
      if (err?.code === 'auth/popup-closed-by-user') {
        setAuthError('Sign-in was cancelled before completing.');
      } else {
        setAuthError(err?.message || 'Google Sign-In failed. Please try again.');
      }
    }
  }, []);

  const signOutUser = useCallback(async () => {
    await signOut(auth);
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
