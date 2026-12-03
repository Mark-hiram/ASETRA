import React from 'react';
import { ArrowRight, Building2, ClipboardCheck, LogOut, ShieldCheck, Wrench } from 'lucide-react';
import type { AuthUser } from '../types/client';

interface WelcomeViewProps {
  user: AuthUser;
  organisationName?: string | null;
  onEnterWorkspace: () => void;
  onSignOut: () => Promise<void>;
}

function extractFirstName(user: AuthUser): string {
  const full = (user.fullName || '').trim();
  if (full) {
    const first = full.split(/\s+/)[0];
    if (first) return first;
  }
  const local = (user.email || '').split('@')[0] || 'there';
  const cleaned = local.split(/[._-]/)[0] || local;
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

export const WelcomeView: React.FC<WelcomeViewProps> = ({
  user,
  organisationName,
  onEnterWorkspace,
  onSignOut,
}) => {
  const firstName = extractFirstName(user);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top Bar */}
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="text-lg font-bold tracking-tight text-[#0F1E36] font-display">
              ASETRA
            </span>
            <span className="hidden sm:inline text-xs text-slate-400">|</span>
            <span className="hidden sm:inline text-xs font-medium text-slate-500">
              Asset Management & Accountability
            </span>
          </div>

          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-[#0F1E36] border border-slate-300 rounded-md hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </header>

      {/* Main Welcome Canvas */}
      <main className="flex-1 flex items-center justify-center px-6 py-10 sm:py-16">
        <div className="max-w-5xl w-full bg-white border border-slate-200 rounded-lg overflow-hidden shadow-sm grid grid-cols-1 lg:grid-cols-12">
          {/* Primary Welcome Copy */}
          <div className="lg:col-span-7 p-8 sm:p-12 flex flex-col justify-between">
            <div>
              <p className="text-sm font-medium text-teal-700">
                Hello, {firstName}
              </p>

              <h1 className="mt-2 text-3xl sm:text-4xl font-bold tracking-tight text-[#0F1E36] font-display leading-tight">
                Welcome to ASETRA
              </h1>

              <p className="mt-3 text-base sm:text-lg font-semibold text-slate-700">
                Every Asset. Every Location. Every Responsibility.
              </p>

              <p className="mt-5 text-sm sm:text-base text-slate-600 leading-relaxed max-w-xl">
                Your organisation&apos;s assets, maintenance activities and accountability records
                are all in one place. We&apos;re glad to have you with us. Let&apos;s make asset
                management smarter, simpler and more accountable.
              </p>
            </div>

            <div className="mt-9 pt-7 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center gap-4 justify-between">
              <button
                type="button"
                onClick={onEnterWorkspace}
                className="inline-flex items-center justify-center gap-2.5 px-6 py-3 bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold rounded-md transition-colors cursor-pointer"
              >
                <span>Enter your workspace</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              {organisationName && (
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <Building2 className="w-4 h-4 text-slate-400 shrink-0" />
                  <span className="truncate max-w-[220px]">{organisationName}</span>
                </div>
              )}
            </div>
          </div>

          {/* Right Brand Context Panel */}
          <div className="lg:col-span-5 bg-[#0F1E36] text-white p-8 sm:p-10 flex flex-col justify-between border-t lg:border-t-0 lg:border-l border-slate-200">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-teal-300">
                Connected Institutional Operations
              </div>
              <p className="mt-2 text-sm text-slate-300 leading-relaxed">
                A unified register across facilities, teams, preventive upkeep, and physical
                verification.
              </p>
            </div>

            <div className="mt-8 space-y-5">
              <div className="flex items-start gap-3.5">
                <div className="w-8 h-8 rounded-md bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-4 h-4 text-teal-300" />
                </div>
                <div>
                  <div className="text-sm font-semibold text-white">Verified Custody & IDs</div>
                  <p className="mt-0.5 text-xs text-slate-300 leading-relaxed">
                    Structured asset identifiers, QR labels, and complete handover accountability.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3.5">
                <div className="w-8 h-8 rounded-md bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
                  <Wrench className="w-4 h-4 text-teal-300" />
                </div>
                <div>
                  <div className="text-sm font-semibold text-white">Maintenance Readiness</div>
                  <p className="mt-0.5 text-xs text-slate-300 leading-relaxed">
                    Preventive schedules, fault reporting, work orders, and lifecycle tracking.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3.5">
                <div className="w-8 h-8 rounded-md bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
                  <ClipboardCheck className="w-4 h-4 text-teal-300" />
                </div>
                <div>
                  <div className="text-sm font-semibold text-white">Audit & Financial Clarity</div>
                  <p className="mt-0.5 text-xs text-slate-300 leading-relaxed">
                    Physical verification campaigns paired with transparent audit histories.
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-8 pt-5 border-t border-white/10 text-[11px] text-slate-400">
              Signed in as <span className="text-slate-200 font-medium">{user.email}</span>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
