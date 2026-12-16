import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowRight, Building2, Mail } from 'lucide-react';
import { IctBackground } from './IctBackground';

interface SignInViewProps {
  onSignIn: () => Promise<void>;
  onRegisterOrganisation?: () => Promise<void>;
  authError: string | null;
  pendingVerifyToken?: string | null;
}

export const SignInView: React.FC<SignInViewProps> = ({
  onSignIn,
  onRegisterOrganisation,
  authError,
  pendingVerifyToken,
}) => {
  const prefersReducedMotion = useReducedMotion();

  const reveal = (delaySeconds: number) =>
    prefersReducedMotion
      ? { initial: false, animate: { opacity: 1, y: 0 }, transition: { duration: 0 } }
      : {
          initial: { opacity: 0, y: 12 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.42, delay: delaySeconds, ease: [0.22, 1, 0.36, 1] as const },
        };

  return (
    <div className="min-h-[100dvh] relative overflow-hidden bg-[#081221] text-white flex flex-col justify-between">
      <IctBackground variant="hero" />

      {/* Minimal Top Brand Bar */}
      <header className="relative z-10 px-4 sm:px-6 h-14 pt-safe flex items-center justify-between max-w-6xl w-full mx-auto">
        <div className="flex items-center gap-2.5">
          <svg
            aria-hidden="true"
            viewBox="0 0 32 32"
            className="w-6 h-6 shrink-0"
            fill="none"
          >
            <polygon
              points="16,2 28,9 28,23 16,30 4,23 4,9"
              stroke="#14b8a6"
              strokeWidth="2"
              fill="rgba(20, 184, 166, 0.12)"
            />
            <path d="M16 8 L22 21 H18.8 L16 14.5 L13.2 21 H10 L16 8 Z" fill="#ffffff" />
          </svg>
          <span className="text-sm font-bold tracking-wider font-display text-white">ASETRA</span>
        </div>

        <span className="text-[11px] font-mono text-slate-300 hidden sm:inline">
          Enterprise Asset Governance
        </span>
      </header>

      {/* Center Single-Viewport Welcome Sequence */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 sm:px-6 py-4">
        <div className="max-w-xl w-full text-center flex flex-col items-center">
          {/* 1. Emblem */}
          <motion.div
            {...(prefersReducedMotion
              ? { initial: false, animate: { opacity: 1, scale: 1 }, transition: { duration: 0 } }
              : {
                  initial: { opacity: 0, scale: 0.92 },
                  animate: { opacity: 1, scale: 1 },
                  transition: { duration: 0.4, ease: [0.22, 1, 0.36, 1] as const },
                })}
            className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl bg-[#0F1E36]/90 border border-teal-500/35 flex items-center justify-center shadow-lg shadow-black/30"
          >
            <svg aria-hidden="true" viewBox="0 0 36 36" className="w-8 h-8" fill="none">
              <polygon
                points="18,3 31,10.5 31,25.5 18,33 5,25.5 5,10.5"
                stroke="#14b8a6"
                strokeWidth="2"
                fill="rgba(20, 184, 166, 0.10)"
              />
              <path d="M18 10 L25 24 H21.4 L18 16.5 L14.6 24 H11 L18 10 Z" fill="#ffffff" />
              <circle cx="18" cy="24" r="1.8" fill="#2dd4bf" />
            </svg>
          </motion.div>

          {/* 2. Welcome Heading */}
          <motion.h1
            {...reveal(0.08)}
            className="mt-4 sm:mt-5 text-2xl sm:text-5xl font-bold tracking-tight font-display text-white [text-wrap:balance]"
          >
            Welcome to ASETRA
          </motion.h1>

          {/* 3. Motto */}
          <motion.p
            {...reveal(0.16)}
            className="mt-2 sm:mt-2.5 text-sm sm:text-base font-medium text-teal-300 tracking-wide"
          >
            Every Asset. Every Location. Every Responsibility.
          </motion.p>

          {/* 4. Value Statement */}
          <motion.p
            {...reveal(0.24)}
            className="mt-3 sm:mt-4 text-sm sm:text-base text-slate-200 leading-relaxed max-w-lg"
          >
            Role-governed asset tracking, preventive maintenance, custody audits, and financial
            intelligence isolated for your institution.
          </motion.p>

          {pendingVerifyToken && (
            <motion.div
              {...reveal(0.28)}
              className="mt-4 w-full max-w-md px-3.5 py-2.5 bg-teal-500/15 border border-teal-400/35 rounded-md text-xs text-teal-100"
            >
              Sign in with Google to verify asset QR token{' '}
              <span className="font-mono font-semibold">{pendingVerifyToken.slice(0, 12)}…</span>
            </motion.div>
          )}

          {authError && (
            <motion.div
              {...reveal(0.28)}
              role="alert"
              className="mt-4 w-full max-w-md px-3.5 py-2.5 bg-rose-500/15 border border-rose-400/40 rounded-md text-xs text-rose-100"
            >
              {authError}
            </motion.div>
          )}

          {/* 5. Primary & Secondary Actions */}
          <motion.div
            {...reveal(0.32)}
            className="mt-6 sm:mt-7 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 w-full sm:w-auto"
          >
            <button
              type="button"
              onClick={onSignIn}
              className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2.5 px-6 py-3 rounded-md bg-teal-500 hover:bg-teal-400 text-[#060D1A] text-sm font-semibold shadow-lg shadow-teal-950/40 transition-all duration-150 sm:hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#081221] cursor-pointer"
            >
              <svg aria-hidden="true" className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                <path
                  fill="currentColor"
                  d="M21.35 11.1h-9.17v2.92h5.27c-.45 2.38-2.42 3.89-5.27 3.89a5.88 5.88 0 0 1 0-11.76c1.5 0 2.86.54 3.92 1.44l2.22-2.22A8.93 8.93 0 0 0 12.18 3a9 9 0 1 0 0 18c5.19 0 8.64-3.65 8.64-8.79 0-.6-.07-1.06-.15-1.11z"
                />
              </svg>
              <span>Continue with Google</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>

            <button
              type="button"
              onClick={onRegisterOrganisation ?? onSignIn}
              className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-md bg-[#0F1E36]/90 hover:bg-[#172b4d] text-slate-100 border border-slate-500 hover:border-teal-400/60 text-sm font-medium transition-all duration-150 sm:hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#081221] cursor-pointer"
            >
              <Building2 className="w-4 h-4 text-teal-300 shrink-0" />
              <span>Register your organisation</span>
            </button>
          </motion.div>
        </div>
      </main>

      {/* Compact Footer */}
      <footer className="relative z-10 border-t border-white/10 px-4 sm:px-6 py-3.5 pb-safe">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-slate-300">
          <a
            href="mailto:support@asetra.app"
            className="inline-flex items-center gap-1.5 font-mono text-slate-200 hover:text-teal-300 transition-colors focus-visible:outline-none focus-visible:underline"
          >
            <Mail className="w-3.5 h-3.5 text-teal-400" />
            <span>support@asetra.app</span>
          </a>
          <span>© {new Date().getFullYear()} ASETRA. All rights reserved.</span>
        </div>
      </footer>
    </div>
  );
};
