import React from 'react';
import { ArrowRight, CheckCircle2, Lock } from 'lucide-react';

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
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Header */}
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onReturnToOverview}
            className="text-lg font-bold tracking-tight text-[#0F1E36] font-display cursor-pointer"
          >
            ASETRA
          </button>

          <button
            type="button"
            onClick={onSignInAgain}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#0F1E36] hover:bg-[#172b4d] rounded-md transition-colors cursor-pointer"
          >
            Sign in again
          </button>
        </div>
      </header>

      {/* Main Goodbye Canvas — zero user or organisation data */}
      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="max-w-lg w-full bg-white border border-slate-200 rounded-lg shadow-sm overflow-hidden">
          <div className="bg-[#0F1E36] px-8 py-6 text-white">
            <div className="flex items-center gap-2.5 text-teal-300 text-xs font-medium">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Session Closed Securely</span>
            </div>
            <h1 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight font-display">
              Thank You for Using ASETRA
            </h1>
          </div>

          <div className="p-8 space-y-6">
            {sessionExpiredNotice && (
              <div
                role="status"
                className="p-3.5 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-900"
              >
                {sessionExpiredNotice}
              </div>
            )}

            <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
              Your session has ended. Thank you for making asset accountability a priority. We look
              forward to welcoming you back.
            </p>

            <div className="pt-4 border-t border-slate-200">
              <p className="text-xs font-semibold tracking-wide text-teal-700">
                Every Asset. Every Location. Every Responsibility.
              </p>
              <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
                <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>Authentication tokens and cached workspace records have been cleared.</span>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
              <button
                type="button"
                onClick={onSignInAgain}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold rounded-md transition-colors cursor-pointer"
              >
                <span>Sign in again</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onReturnToOverview}
                className="inline-flex items-center justify-center px-4 py-2.5 border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-medium rounded-md transition-colors cursor-pointer"
              >
                ASETRA Overview
              </button>
            </div>
          </div>
        </div>
      </main>

      <footer className="bg-white border-t border-slate-200 py-5">
        <div className="max-w-5xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <span>ASETRA · Smart Asset Management, Maintenance & Accountability System</span>
          <span>Every Asset. Every Location. Every Responsibility.</span>
        </div>
      </footer>
    </div>
  );
};
