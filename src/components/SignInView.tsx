import React from 'react';
import { Building2, QrCode, ShieldCheck, Layers, ArrowRight, CheckCircle2 } from 'lucide-react';
import { SUBSCRIPTION_PLANS } from '../shared/asetra';

interface SignInViewProps {
  onSignIn: () => Promise<void>;
  authError: string | null;
  pendingVerifyToken?: string | null;
}

export const SignInView: React.FC<SignInViewProps> = ({
  onSignIn,
  authError,
  pendingVerifyToken,
}) => {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top Bar Contract: 3 zones */}
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="text-lg font-bold tracking-tight text-[#0F1E36] whitespace-nowrap shrink-0 font-display"
          >
            ASETRA
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a
              href="#capabilities"
              className="hover:text-[#0F1E36] transition-colors whitespace-nowrap shrink-0"
            >
              Capabilities
            </a>
            <a
              href="#sectors"
              className="hover:text-[#0F1E36] transition-colors whitespace-nowrap shrink-0"
            >
              Sectors
            </a>
            <a
              href="#plans"
              className="hover:text-[#0F1E36] transition-colors whitespace-nowrap shrink-0"
            >
              Plans
            </a>
            <a
              href="#security"
              className="hover:text-[#0F1E36] transition-colors whitespace-nowrap shrink-0"
            >
              Security
            </a>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={onSignIn}
              className="px-4 py-2 text-sm font-medium text-white bg-[#0F1E36] hover:bg-[#172b4d] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign In
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero Split */}
        <section id="top" className="bg-white border-b border-slate-200">
          <div className="max-w-7xl mx-auto px-6 py-14 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            <div className="lg:col-span-7 flex flex-col justify-center">
              <p className="text-xs font-medium tracking-wide text-teal-700 mb-3">
                Every Asset · Every Location · Every Responsibility
              </p>
              <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight text-[#0F1E36] leading-[1.15] max-w-2xl [text-wrap:balance]">
                Institutional asset control built for multi-site accountability.
              </h1>
              <p className="mt-5 text-base text-slate-600 leading-relaxed max-w-xl">
                ASETRA gives schools, hospitals, universities, NGOs, government institutions, and
                private enterprises an isolated, role-governed register for physical assets,
                hierarchical locations, and verifiable QR identification.
              </p>

              {pendingVerifyToken && (
                <div className="mt-6 p-4 bg-teal-50 border border-teal-200 rounded-md text-sm text-teal-900">
                  Sign in with your authorised Google account to verify asset QR token{' '}
                  <span className="font-mono font-medium">{pendingVerifyToken.slice(0, 12)}…</span>
                </div>
              )}

              {authError && (
                <div
                  role="alert"
                  className="mt-6 p-4 bg-red-50 border border-red-200 rounded-md text-sm text-red-800"
                >
                  {authError}
                </div>
              )}

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={onSignIn}
                  className="inline-flex items-center gap-2.5 px-6 py-3 bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold rounded-md transition-colors cursor-pointer"
                >
                  <span>Continue with Google</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <a
                  href="#capabilities"
                  className="inline-flex items-center px-5 py-3 border border-slate-300 text-slate-700 hover:bg-slate-50 text-sm font-medium rounded-md transition-colors"
                >
                  Explore Phase 1 Foundation
                </a>
              </div>

              <div className="mt-10 pt-8 border-t border-slate-200 grid grid-cols-2 sm:grid-cols-3 gap-6 text-sm">
                <div>
                  <div className="font-mono text-lg font-semibold text-[#0F1E36] tabular-nums">
                    10 Roles
                  </div>
                  <div className="text-slate-500 text-xs mt-1">
                    Server-enforced RBAC
                  </div>
                </div>
                <div>
                  <div className="font-mono text-lg font-semibold text-[#0F1E36] tabular-nums">
                    QR + ID
                  </div>
                  <div className="text-slate-500 text-xs mt-1">
                    Printable & verifiable labels
                  </div>
                </div>
                <div>
                  <div className="font-mono text-lg font-semibold text-[#0F1E36] tabular-nums">
                    Multi-Tenant
                  </div>
                  <div className="text-slate-500 text-xs mt-1">
                    Strict PostgreSQL isolation
                  </div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="relative h-full min-h-[320px] rounded-lg overflow-hidden border border-slate-200 bg-[#0F1E36]">
                <img
                  src="/src/assets/images/asetra_enterprise_facility_1796225796376.jpg"
                  alt="Modern institutional campus managed by ASETRA"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#081221]/85 via-[#081221]/25 to-transparent" />
                <div className="absolute bottom-0 left-0 right-0 p-6 text-white">
                  <p className="text-xs font-medium text-teal-300">
                    Multi-Organisation Architecture
                  </p>
                  <p className="mt-1 text-sm text-slate-100 leading-snug">
                    Each organisation operates within an isolated tenant boundary with dedicated
                    branches, buildings, departments, and audit trails.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Capabilities */}
        <section id="capabilities" className="max-w-7xl mx-auto px-6 py-16">
          <div className="max-w-2xl">
            <h2 className="text-2xl font-bold text-[#0F1E36] tracking-tight">
              Phase 1 Core Capabilities
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Built on PostgreSQL and Drizzle ORM with server-side authorisation and live QR label
              generation.
            </p>
          </div>

          <div className="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            <div className="bg-white border border-slate-200 rounded-lg p-6">
              <Building2 className="w-5 h-5 text-teal-700 mb-3" />
              <h3 className="text-base font-semibold text-[#0F1E36]">
                Tenant & Site Hierarchy
              </h3>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Isolate every organisation and structure sites by branch, building, floor, room, and
                department.
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-6">
              <Layers className="w-5 h-5 text-teal-700 mb-3" />
              <h3 className="text-base font-semibold text-[#0F1E36]">
                Asset Register & Categories
              </h3>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Capture serial numbers, warranties, purchase costs, custodians, and lifecycle
                events.
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-6">
              <QrCode className="w-5 h-5 text-teal-700 mb-3" />
              <h3 className="text-base font-semibold text-[#0F1E36]">
                Unique Asset IDs & QR Tags
              </h3>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Auto-generate structured asset codes and printable SVG/PNG QR tags for instant
                verification.
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-6">
              <ShieldCheck className="w-5 h-5 text-teal-700 mb-3" />
              <h3 className="text-base font-semibold text-[#0F1E36]">
                Role-Governed Security
              </h3>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Enforce permissions across 10 enterprise roles with immutable audit logging on
                mutations.
              </p>
            </div>
          </div>
        </section>

        {/* Sectors & Plans */}
        <section id="sectors" className="bg-white border-y border-slate-200">
          <div className="max-w-7xl mx-auto px-6 py-14 grid grid-cols-1 lg:grid-cols-12 gap-10">
            <div className="lg:col-span-5">
              <h2 className="text-2xl font-bold text-[#0F1E36] tracking-tight">
                Designed for Diverse Institutions
              </h2>
              <p className="mt-3 text-sm text-slate-600 leading-relaxed">
                Configure your asset prefix, currency, branch topology, and category depreciation
                policies for your sector on day one.
              </p>
              <ul className="mt-6 space-y-2.5 text-sm text-slate-700">
                {[
                  'Schools & Universities (labs, ICT, classrooms, fleet)',
                  'Hospitals & Clinics (biomedical devices, wards, warranties)',
                  'Government Ministries & Agencies (multi-branch accountability)',
                  'NGOs & Non-Profits (donor-tracked field equipment)',
                  'Private Companies (offices, machinery, facilities)',
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div id="plans" className="lg:col-span-7">
              <h3 className="text-lg font-semibold text-[#0F1E36] mb-4">
                Subscription Architecture
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {SUBSCRIPTION_PLANS.map((plan) => (
                  <div
                    key={plan.value}
                    className="border border-slate-200 rounded-lg p-5 bg-slate-50/70 flex flex-col justify-between"
                  >
                    <div>
                      <div className="text-xs font-medium text-teal-700">{plan.audience}</div>
                      <div className="mt-1 text-lg font-bold text-[#0F1E36]">{plan.label}</div>
                      <p className="mt-2 text-xs text-slate-600 leading-relaxed">{plan.summary}</p>
                    </div>
                    <div className="mt-4 pt-3 border-t border-slate-200 text-xs text-slate-700 space-y-1 font-mono tabular-nums">
                      <div>{plan.assetLimit}</div>
                      <div className="text-slate-500">{plan.branchLimit}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Security */}
        <section id="security" className="max-w-7xl mx-auto px-6 py-12">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6 border border-slate-200 bg-white rounded-lg p-6">
            <div>
              <h2 className="text-base font-semibold text-[#0F1E36]">
                Verified Backend Security & Tenant Isolation
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Every API call validates your authenticated token, verifies active organisation
                membership, and logs sensitive changes server-side.
              </p>
            </div>
            <button
              type="button"
              onClick={onSignIn}
              className="px-5 py-2.5 bg-[#0F1E36] hover:bg-[#172b4d] text-white text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign In to Launch Workspace
            </button>
          </div>
        </section>
      </main>

      <footer className="bg-white border-t border-slate-200 py-6">
        <div className="max-w-7xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
          <span>ASETRA · Smart Asset Management, Maintenance & Accountability System</span>
          <span>Every Asset. Every Location. Every Responsibility.</span>
        </div>
      </footer>
    </div>
  );
};
