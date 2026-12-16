import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowRight, CheckCircle2, Lock } from 'lucide-react';
import { IctBackground } from './IctBackground';

interface GoodbyeViewProps {
  onSignInAgain: () => Promise<void>;
  onReturnToOverview: () => void;
  sessionExpiredNotice?: string | null;
}

export const GoodbyeView: React.FC<GoodbyeViewProps> = ({
  onSignInAgain,
  onReturnToOverview,
  sessionExpiredNotice,
}) => {
  const prefersReducedMotion = useReducedMotion();

  return (
    <div className="min-h-[100dvh] relative overflow-hidden bg-[#081221] text-white flex flex-col justify-between">
      <IctBackground variant="hero" />

      {/* Header */}
      <header className="relative z-10 border-b border-white/10 pt-safe">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onReturnToOverview}
            className="min-h-[44px] inline-flex items-center text-lg font-bold tracking-tight text-white font-display cursor-pointer"
          >
            ASETRA
          </button>

          <button
            type="button"
            onClick={onSignInAgain}
            className="min-h-[44px] px-4 py-2 text-xs font-semibold text-[#060D1A] bg-teal-500 hover:bg-teal-400 rounded-md transition-colors cursor-pointer"
          >
            Sign in again
          </button>
        </div>
      </header>

      {/* Main Goodbye Canvas — zero user or organisation data */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 sm:px-6 py-6 sm:py-10">
        <motion.div
          initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.35 }}
          className="max-w-lg w-full bg-[#0C182B]/95 border border-slate-700/80 rounded-lg shadow-2xl overflow-hidden backdrop-blur-xs"
        >
          <div className="bg-[#0F1E36] border-b border-slate-800 px-5 py-5 sm:px-8 sm:py-6">
            <div className="flex items-center gap-2 text-teal-300 text-xs font-medium">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Session Closed Securely</span>
            </div>
            <h1 className="mt-2 text-xl sm:text-3xl font-bold tracking-tight font-display text-white">
              Thank You for Using ASETRA
            </h1>
          </div>

          <div className="p-5 sm:p-8 space-y-5 sm:space-y-6">
            {sessionExpiredNotice && (
              <div
                role="status"
                className="p-3.5 bg-amber-500/15 border border-amber-500/35 rounded-md text-xs text-amber-200"
              >
                {sessionExpiredNotice}
              </div>
            )}

            <p className="text-sm sm:text-base text-slate-200 leading-relaxed">
              Your session has ended. Thank you for making asset accountability a priority. We look
              forward to welcoming you back.
            </p>

            <div className="pt-4 border-t border-slate-800">
              <p className="text-xs font-semibold tracking-wide text-teal-300">
                Every Asset. Every Location. Every Responsibility.
              </p>
              <div className="mt-2 flex items-start gap-2 text-xs text-slate-300">
                <Lock className="w-3.5 h-3.5 text-teal-400 shrink-0 mt-0.5" />
                <span>Authentication tokens and cached workspace records have been cleared.</span>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
              <button
                type="button"
                onClick={onSignInAgain}
                className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-teal-500 hover:bg-teal-400 text-[#060D1A] text-sm font-semibold rounded-md transition-colors cursor-pointer"
              >
                <span>Sign in again</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onReturnToOverview}
                className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center px-4 py-2.5 border border-slate-600 text-slate-100 hover:bg-white/5 text-sm font-medium rounded-md transition-colors cursor-pointer"
              >
                Return to Welcome
              </button>
            </div>
          </div>
        </motion.div>
      </main>

      <footer className="relative z-10 border-t border-white/10 py-4 pb-safe">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-300 text-center sm:text-left">
          <span>ASETRA · Smart Asset Management, Maintenance & Accountability System</span>
          <span>Every Asset. Every Location. Every Responsibility.</span>
        </div>
      </footer>
    </div>
  );
};
