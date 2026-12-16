import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, KeyRound, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { getPlatformPathForSection, getPlatformSectionFromPath } from '../lib/platformRouting';
import type { PlatformCommandSection } from '../types/client';
import { IctBackground, IctTerminalLoader } from './IctBackground';
import { PlatformAdminView } from './PlatformAdminView';

const IDLE_TIMEOUT_MS = 30 * 60 * 1000;

export interface PlatformLoginScreenProps {
  onGoogleSignIn: () => void;
  authError?: string | null;
  idleExpired?: boolean;
}

export const PlatformLoginScreen: React.FC<PlatformLoginScreenProps> = ({
  onGoogleSignIn,
  authError = null,
  idleExpired = false,
}) => {
  return (
    <div className="min-h-[100dvh] relative overflow-hidden bg-[#081221] text-white flex flex-col justify-between">
      <IctBackground variant="hero" />

      <header className="relative z-10 border-b border-white/10 px-4 sm:px-6 h-14 sm:h-16 pt-safe flex items-center justify-between max-w-5xl w-full mx-auto">
        <div className="text-sm font-bold tracking-wider font-display text-white">
          ASETRA Platform Console
        </div>
      </header>

      <main className="relative z-10 flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="max-w-md w-full bg-[#0C182B]/95 border border-slate-700/80 rounded-lg p-5 sm:p-7 shadow-2xl space-y-5 text-center">
          <div className="mx-auto w-11 h-11 rounded-lg bg-amber-500/15 border border-amber-500/35 flex items-center justify-center">
            <ShieldCheck className="w-5 h-5 text-amber-300" />
          </div>
          <div>
            <h1 className="text-xl font-bold font-display text-white">
              ASETRA Platform Console
            </h1>
            <p className="mt-1.5 text-xs sm:text-sm text-slate-200 leading-relaxed">
              Sign in with Google to continue. Sessions expire after 30 minutes of inactivity.
            </p>
          </div>

          {idleExpired && (
            <div
              role="status"
              className="p-3 rounded bg-amber-500/15 border border-amber-500/35 text-xs text-amber-200"
            >
              Your session closed after 30 minutes of inactivity. Sign in again to continue.
            </div>
          )}

          {authError && (
            <div
              role="alert"
              className="p-3 rounded bg-rose-500/15 border border-rose-500/35 text-xs text-rose-100"
            >
              {authError}
            </div>
          )}

          <button
            type="button"
            onClick={onGoogleSignIn}
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-md bg-amber-400 hover:bg-amber-300 text-[#060D1A] text-sm font-semibold transition-colors cursor-pointer"
          >
            <KeyRound className="w-4 h-4" />
            <span>Continue with Google</span>
          </button>
        </div>
      </main>

      <footer className="relative z-10 border-t border-white/10 px-4 sm:px-6 py-4 pb-safe text-center text-[11px] text-slate-300">
        ASETRA Platform Console
      </footer>
    </div>
  );
};

export interface PlatformConsoleAppProps {
  onConsoleAccessDenied?: () => void;
}

export const PlatformConsoleApp: React.FC<PlatformConsoleAppProps> = ({
  onConsoleAccessDenied,
}) => {
  const {
    firebaseUser,
    authUser,
    loading,
    authError,
    getToken,
    signInWithGoogle,
    reauthenticateWithGoogle,
    signOutUser,
  } = useAuth();

  const [gateState, setGateState] = useState<'idle' | 'checking' | 'granted' | 'denied'>('idle');
  const [idleExpired, setIdleExpired] = useState(false);
  const [showReauthModal, setShowReauthModal] = useState(false);
  const [reauthing, setReauthing] = useState(false);
  const [initialSection] = useState<PlatformCommandSection>(() =>
    typeof window === 'undefined' ? 'overview' : getPlatformSectionFromPath(window.location.pathname)
  );
  const lastActivityRef = useRef<number>(Date.now());

  const handleSectionChange = useCallback((nextSection: PlatformCommandSection) => {
    if (typeof window === 'undefined') return;
    const nextPath = getPlatformPathForSection(nextSection);
    if (window.location.pathname !== nextPath) {
      window.history.pushState({ platformSection: nextSection }, '', nextPath);
    }
  }, []);

  const verifyConsoleAccess = useCallback(async () => {
    if (!firebaseUser) {
      setGateState('idle');
      return;
    }
    setGateState('checking');
    try {
      const token = await getToken();
      await apiRequest<{ authenticated: boolean }>('/api/platform/auth/login', {
        method: 'POST',
        token,
      });
      lastActivityRef.current = Date.now();
      setIdleExpired(false);
      setGateState('granted');
    } catch {
      setGateState('denied');
      onConsoleAccessDenied?.();
    }
  }, [firebaseUser, getToken, onConsoleAccessDenied]);

  useEffect(() => {
    if (loading) return;
    if (!firebaseUser) {
      setGateState('idle');
      return;
    }
    verifyConsoleAccess();
  }, [loading, firebaseUser, verifyConsoleAccess]);

  // Enforce 30-minute idle auto-sign-out while Console session is active
  useEffect(() => {
    if (gateState !== 'granted') return;

    const recordActivity = () => {
      lastActivityRef.current = Date.now();
    };

    const events: Array<keyof WindowEventMap> = [
      'mousemove',
      'keydown',
      'mousedown',
      'touchstart',
      'scroll',
    ];
    events.forEach((ev) => window.addEventListener(ev, recordActivity, { passive: true }));

    const intervalId = window.setInterval(() => {
      if (Date.now() - lastActivityRef.current >= IDLE_TIMEOUT_MS) {
        setIdleExpired(true);
        setGateState('idle');
        signOutUser();
      }
    }, 15_000);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, recordActivity));
      window.clearInterval(intervalId);
    };
  }, [gateState, signOutUser]);

  const handleReauthClick = async () => {
    setReauthing(true);
    const ok = await reauthenticateWithGoogle();
    setReauthing(false);
    if (ok) {
      lastActivityRef.current = Date.now();
      setShowReauthModal(false);
    }
  };

  if (loading || gateState === 'checking') {
    return (
      <IctTerminalLoader
        variant="dark"
        label="Verifying Session"
        sublabel="Please wait…"
      />
    );
  }

  if (!firebaseUser || !authUser) {
    return (
      <PlatformLoginScreen
        onGoogleSignIn={signInWithGoogle}
        authError={authError}
        idleExpired={idleExpired}
      />
    );
  }

  if (gateState === 'denied' || !authUser.isPlatformSuperAdmin) {
    return (
      <div className="min-h-[100dvh] relative overflow-hidden bg-[#081221] text-white flex items-center justify-center p-6">
        <IctBackground variant="hero" />
        <div className="relative z-10 max-w-md w-full bg-[#0C182B]/95 border border-rose-500/40 rounded-lg p-7 text-center space-y-4 shadow-2xl">
          <ShieldAlert className="w-10 h-10 text-rose-400 mx-auto" />
          <h1 className="text-lg font-bold font-display text-white">Access denied</h1>
          <div className="flex flex-col sm:flex-row gap-2.5 pt-2 justify-center">
            <a
              href="/"
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-200 border border-slate-700 rounded-md hover:bg-white/5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Return to Application</span>
            </a>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <PlatformAdminView
        initialSection={initialSection}
        onSectionChange={handleSectionChange}
        onRequireReauth={() => setShowReauthModal(true)}
        shortcutsDisabled={showReauthModal}
      />

      {showReauthModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-stretch sm:items-center justify-center sm:p-4">
          <div className="bg-[#0C182B] border border-amber-500/40 sm:rounded-lg max-w-md w-full min-h-[100dvh] sm:min-h-0 p-5 sm:p-6 pt-safe pb-safe flex flex-col justify-between sm:block space-y-4 shadow-2xl">
            <div className="space-y-3">
              <div className="flex items-center gap-2.5 text-amber-300">
                <KeyRound className="w-5 h-5 shrink-0" />
                <h2 className="text-base font-bold text-white font-display">
                  Fresh Authentication Required
                </h2>
              </div>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                Sensitive platform operations require Google re-authentication within the last 15
                minutes. Confirm your sole owner identity to proceed.
              </p>
            </div>
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setShowReauthModal(false)}
                className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-xs font-medium text-slate-300 border border-slate-700 rounded-md hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={reauthing}
                onClick={handleReauthClick}
                className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-[#060D1A] rounded-md disabled:opacity-50 cursor-pointer"
              >
                {reauthing ? 'Verifying…' : 'Re-authenticate with Google'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default PlatformConsoleApp;
