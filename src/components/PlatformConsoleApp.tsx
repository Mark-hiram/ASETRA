import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, KeyRound, LogOut, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { IctBackground, IctTerminalLoader } from './IctBackground';
import { PlatformAdminView } from './PlatformAdminView';

const IDLE_TIMEOUT_MS = 30 * 60 * 1000;

export const PlatformConsoleApp: React.FC = () => {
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
  const lastActivityRef = useRef<number>(Date.now());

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
    }
  }, [firebaseUser, getToken]);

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
        label="Verifying Platform Console Session"
        sublabel="Authenticating sole Platform Super Administrator identity…"
      />
    );
  }

  if (!firebaseUser || !authUser) {
    return (
      <div className="min-h-[100dvh] relative overflow-hidden bg-[#081221] text-white flex flex-col justify-between">
        <IctBackground variant="hero" />

        <header className="relative z-10 border-b border-white/10 px-6 h-16 flex items-center justify-between max-w-5xl w-full mx-auto">
          <div className="text-sm font-bold tracking-wider font-display text-white">
            ASETRA PLATFORM CONSOLE
          </div>
          <a
            href="/"
            className="inline-flex items-center gap-1.5 text-xs text-slate-300 hover:text-white transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Organisation Workspace</span>
          </a>
        </header>

        <main className="relative z-10 flex-1 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#0C182B]/95 border border-slate-700/80 rounded-lg p-7 shadow-2xl space-y-5 text-center">
            <div className="mx-auto w-11 h-11 rounded-lg bg-teal-500/15 border border-teal-500/35 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5 text-teal-400" />
            </div>
            <div>
              <h1 className="text-xl font-bold font-display text-white">
                Platform Administration Console
              </h1>
              <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">
                Restricted entry point for the designated Platform Super Administrator. Sessions
                automatically expire after 30 minutes of inactivity.
              </p>
            </div>

            {idleExpired && (
              <div
                role="status"
                className="p-3 rounded bg-amber-500/15 border border-amber-500/35 text-xs text-amber-200"
              >
                Your Platform Console session closed after 30 minutes of inactivity. Sign in again
                to continue.
              </div>
            )}

            {authError && (
              <div
                role="alert"
                className="p-3 rounded bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200"
              >
                {authError}
              </div>
            )}

            <button
              type="button"
              onClick={signInWithGoogle}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-md bg-teal-500 hover:bg-teal-400 text-[#060D1A] text-sm font-semibold transition-colors cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
              <span>Continue with Google</span>
            </button>
          </div>
        </main>

        <footer className="relative z-10 border-t border-white/10 px-6 py-4 text-center text-[11px] text-slate-400">
          ASETRA Control Plane · Sole-Owner Governance Isolation
        </footer>
      </div>
    );
  }

  if (gateState === 'denied' || !authUser.isPlatformSuperAdmin) {
    return (
      <div className="min-h-[100dvh] relative overflow-hidden bg-[#081221] text-white flex items-center justify-center p-6">
        <IctBackground variant="hero" />
        <div className="relative z-10 max-w-md w-full bg-[#0C182B]/95 border border-rose-500/40 rounded-lg p-7 text-center space-y-4 shadow-2xl">
          <ShieldAlert className="w-10 h-10 text-rose-400 mx-auto" />
          <h1 className="text-lg font-bold font-display text-white">Access denied</h1>
          <p className="text-xs text-slate-400 leading-relaxed">
            This account does not hold Platform Super Administrator authorization. All access attempts
            are recorded in the platform security audit log.
          </p>
          <div className="flex flex-col sm:flex-row gap-2.5 pt-2 justify-center">
            <a
              href="/"
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-200 border border-slate-700 rounded-md hover:bg-white/5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Return to Application</span>
            </a>
            <button
              type="button"
              onClick={signOutUser}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-rose-200 bg-rose-600/25 border border-rose-500/40 rounded-md hover:bg-rose-600/35 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <PlatformAdminView onRequireReauth={() => setShowReauthModal(true)} />

      {showReauthModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#0C182B] border border-amber-500/40 rounded-lg max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-2.5 text-amber-300">
              <KeyRound className="w-5 h-5 shrink-0" />
              <h2 className="text-base font-bold text-white font-display">
                Fresh Authentication Required
              </h2>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Sensitive platform operations require Google re-authentication within the last 15
              minutes. Confirm your sole owner identity to proceed.
            </p>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setShowReauthModal(false)}
                className="px-4 py-2 text-xs font-medium text-slate-300 border border-slate-700 rounded-md hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={reauthing}
                onClick={handleReauthClick}
                className="px-4 py-2 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-[#060D1A] rounded-md disabled:opacity-50 cursor-pointer"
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
