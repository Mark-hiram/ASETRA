import React, { useState } from 'react';
import { X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { ORGANISATION_TYPES, SUBSCRIPTION_PLANS } from '../shared/asetra';
import { BackButton } from './BackButton';

interface RegisterOrgModalProps {
  isOnboarding: boolean;
  onClose?: () => void;
}

export const RegisterOrgModal: React.FC<RegisterOrgModalProps> = ({ isOnboarding, onClose }) => {
  const { getToken, refreshSession, authUser, signOutUser } = useAuth();
  const [step, setStep] = useState<1 | 2>(1);
  const [name, setName] = useState('');
  const [type, setType] = useState<string>('company');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [email, setEmail] = useState(authUser?.email || '');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [country, setCountry] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [assetIdPrefix, setAssetIdPrefix] = useState('AST');
  const [subscriptionPlan, setSubscriptionPlan] = useState('starter');
  const [seedStarterStructure, setSeedStarterStructure] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleAdvanceToStep2 = () => {
    setError(null);
    if (name.trim().length < 2) {
      setError('Organisation name must be at least 2 characters.');
      return;
    }
    if (!/^[A-Za-z0-9]{2,6}$/.test(assetIdPrefix.trim())) {
      setError('Asset ID prefix must be 2 to 6 alphanumeric characters.');
      return;
    }
    setStep(2);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (step === 1) {
      handleAdvanceToStep2();
      return;
    }

    setError(null);
    setSubmitting(true);

    try {
      const token = await getToken();
      const res = await apiRequest<{ organisation: { id: number } }>('/api/organisations', {
        method: 'POST',
        token,
        body: {
          name,
          type,
          registrationNumber,
          email,
          phone,
          address,
          country,
          currency,
          assetIdPrefix,
          subscriptionPlan,
          seedStarterStructure,
        },
      });
      await refreshSession(res.organisation.id);
      if (onClose) onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to register organisation.');
    } finally {
      setSubmitting(false);
    }
  };

  const formContent = (
    <form onSubmit={handleSubmit} className="space-y-5">
      {/* Step Header & Contextual Back */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
        <div className="flex items-center gap-3">
          {step === 2 && (
            <BackButton
              onClick={() => {
                setError(null);
                setStep(1);
              }}
              label="Back"
              destinationHint="Step 1: Identity & Prefix"
            />
          )}
          <div className="text-xs font-medium text-slate-600">
            <span className="font-semibold text-[#0F1E36]">Step {step} of 2</span>
            <span className="mx-1.5 text-slate-300">·</span>
            <span>
              {step === 1
                ? 'Organisation Identity & Currency'
                : 'Contact Details, Plan & Initial Structure'}
            </span>
          </div>
        </div>
        <div className="text-xs font-mono text-teal-700 tabular-nums">{step}/2</div>
      </div>

      {error && (
        <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-md text-sm text-red-800">
          {error}
        </div>
      )}

      {step === 1 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Organisation Name *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. St. Jude Regional Hospital"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Organisation Sector *
            </label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
            >
              {ORGANISATION_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Registration / Charter No.
            </label>
            <input
              type="text"
              value={registrationNumber}
              onChange={(e) => setRegistrationNumber(e.target.value)}
              placeholder="Optional official ID"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Asset ID Prefix *
            </label>
            <input
              type="text"
              required
              maxLength={6}
              value={assetIdPrefix}
              onChange={(e) => setAssetIdPrefix(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
              placeholder="AST"
              className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
            />
            <p className="mt-1 text-xs text-slate-500 font-mono">
              Sample: {assetIdPrefix || 'AST'}-HQ-{new Date().getFullYear()}-0001
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Reporting Currency *
            </label>
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
            >
              <option value="USD">USD ($)</option>
              <option value="EUR">EUR (€)</option>
              <option value="GBP">GBP (£)</option>
              <option value="KES">KES (KSh)</option>
              <option value="NGN">NGN (₦)</option>
              <option value="ZAR">ZAR (R)</option>
              <option value="CAD">CAD ($)</option>
            </select>
          </div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Official Email
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="assets@organisation.org"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Phone Number
              </label>
              <input
                type="tel"
                inputMode="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+1 555 010 200"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Country</label>
              <input
                type="text"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                placeholder="e.g. United Kingdom"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Subscription Plan
              </label>
              <select
                value={subscriptionPlan}
                onChange={(e) => setSubscriptionPlan(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
              >
                {SUBSCRIPTION_PLANS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label} ({p.assetLimit})
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Headquarters Street Address
              </label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Street, suite, postal code"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
              />
            </div>
          </div>

          <label className="flex items-start gap-3 p-3.5 bg-slate-50 border border-slate-200 rounded-md cursor-pointer">
            <input
              type="checkbox"
              checked={seedStarterStructure}
              onChange={(e) => setSeedStarterStructure(e.target.checked)}
              className="mt-0.5 h-4 w-4 text-teal-600 rounded border-slate-300"
            />
            <span className="text-xs text-slate-700 leading-relaxed">
              <strong className="font-semibold text-slate-900 block">
                Initialize starter branch, departments, and asset categories
              </strong>
              Creates Headquarters (HQ), Administration Block, 3 core departments (OPS, ICT, FIN),
              and 4 standard asset categories so you can register assets immediately.
            </span>
          </label>
        </>
      )}

      <div className="sticky bottom-0 bg-white flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2.5 pt-3 pb-safe border-t border-slate-200">
        <div className="flex flex-wrap items-center gap-2">
          {step === 2 && (
            <BackButton
              onClick={() => {
                setError(null);
                setStep(1);
              }}
              label="Previous Step"
              destinationHint="Step 1"
            />
          )}
          {!isOnboarding && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="flex-1 sm:flex-none min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
          )}
        </div>

        {step === 1 ? (
          <button
            type="button"
            onClick={handleAdvanceToStep2}
            className="w-full sm:w-auto min-h-[44px] px-5 py-2 text-sm font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-md transition-colors cursor-pointer"
          >
            Continue to Step 2
          </button>
        ) : (
          <button
            type="submit"
            disabled={submitting}
            className="w-full sm:w-auto min-h-[44px] px-5 py-2 text-sm font-semibold text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-60 rounded-md transition-colors cursor-pointer"
          >
            {submitting ? 'Provisioning Tenant…' : 'Register Organisation'}
          </button>
        )}
      </div>
    </form>
  );

  if (isOnboarding) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        <header className="bg-white border-b border-slate-200 px-6 h-16 flex items-center justify-between">
          <div className="text-lg font-bold tracking-tight text-[#0F1E36] font-display">ASETRA</div>
          <div className="flex items-center gap-4 text-sm">
            <span className="text-slate-600 hidden sm:inline">{authUser?.email}</span>
            <button
              type="button"
              onClick={signOutUser}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              Sign Out
            </button>
          </div>
        </header>

        <main className="flex-1 max-w-2xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-12">
          <div className="bg-white border border-slate-200 rounded-lg p-5 sm:p-8">
            <p className="text-xs font-medium text-teal-700">Tenant Provisioning</p>
            <h1 className="mt-1 text-xl sm:text-2xl font-bold text-[#0F1E36]">
              Register Your Organisation
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              Your account ({authUser?.email}) will be assigned as the{' '}
              <span className="font-medium text-slate-900">Organisation Administrator</span> with
              isolated data storage for your institution.
            </p>
            <div className="mt-6">{formContent}</div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-stretch sm:items-center justify-center sm:p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 sm:rounded-lg max-w-2xl w-full min-h-[100dvh] sm:min-h-0 sm:max-h-[90dvh] flex flex-col p-4 sm:p-6 pt-safe pb-safe overflow-y-auto">
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-200">
          <div className="flex items-start gap-3 min-w-0">
            {onClose && <BackButton onClick={onClose} label="Back" destinationHint="Workspace" />}
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-[#0F1E36] truncate">Register New Organisation</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Creates a completely isolated tenant workspace in PostgreSQL.
              </p>
            </div>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-slate-500 hover:text-slate-800 rounded-md hover:bg-slate-100 cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
        <div className="mt-5 flex-1">{formContent}</div>
      </div>
    </div>
  );
};
