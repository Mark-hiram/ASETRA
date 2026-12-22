import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Clock,
  FileText,
  HardDrive,
  History,
  Info,
  Package,
  Printer,
  RefreshCw,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import {
  convertUsdCentsToCurrencyCents,
  formatCentsUsd,
  formatRateDateLabel,
  formatStorageBytes,
  getSubscriptionPlanRank,
  hasPermission,
} from '../shared/asetra';
import type {
  BillingSummaryResponse,
  SubscriptionInvoiceItem,
  SubscriptionPlanItem,
} from '../types/client';
import { MobileRecordCard, ResponsiveModal } from './MobilePrimitives';

function statusBadgeStyle(status: string): string {
  switch (status) {
    case 'active':
    case 'approved':
    case 'recorded_paid':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'trial':
      return 'bg-teal-50 text-teal-800 border-teal-200';
    case 'grace':
    case 'pending':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'suspended':
    case 'declined':
    case 'void':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

function formatDateLabel(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toISOString().slice(0, 10);
}

export const BillingView: React.FC<{
  initialSummary?: BillingSummaryResponse | null;
  onSummaryUpdated?: (summary: BillingSummaryResponse) => void;
}> = ({ initialSummary = null, onSummaryUpdated }) => {
  const { activeOrg, getToken } = useAuth();
  const [summary, setSummary] = useState<BillingSummaryResponse | null>(initialSummary);
  const [loading, setLoading] = useState(!initialSummary);
  const [error, setError] = useState<string | null>(null);
  const [priceDisplayCycle, setPriceDisplayCycle] = useState<'monthly' | 'annual'>('monthly');

  // Request upgrade modal
  const [requestModalOpen, setRequestModalOpen] = useState(false);
  const [requestedPlanCode, setRequestedPlanCode] = useState<'starter' | 'professional' | 'enterprise'>('professional');
  const [requestedCycle, setRequestedCycle] = useState<'monthly' | 'annual'>('monthly');
  const [requestNotes, setRequestNotes] = useState('');
  const [submittingRequest, setSubmittingRequest] = useState(false);
  const [requestFeedback, setRequestFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Invoice receipt preview modal
  const [previewInvoice, setPreviewInvoice] = useState<SubscriptionInvoiceItem | null>(null);

  const canRequestUpgrade = hasPermission(activeOrg?.role, 'org:update');

  const fetchBillingSummary = useCallback(async () => {
    if (!activeOrg) return;
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const data = await apiRequest<BillingSummaryResponse>('/api/billing/summary', {
        token,
        organisationId: activeOrg.organisation.id,
      });
      setSummary(data);
      onSummaryUpdated?.(data);
    } catch (err: any) {
      setError(err?.message || 'Unable to load subscription and billing details.');
    } finally {
      setLoading(false);
    }
  }, [activeOrg, getToken, onSummaryUpdated]);

  useEffect(() => {
    void fetchBillingSummary();
  }, [fetchBillingSummary]);

  const openUpgradeModal = (planCode: 'starter' | 'professional' | 'enterprise') => {
    const currentRank = getSubscriptionPlanRank(summary?.subscription.planCode);
    const higherPlans = (summary?.plans || []).filter(
      (p) => getSubscriptionPlanRank(p.code) > currentRank
    );
    const chosen =
      higherPlans.find((p) => p.code === planCode)?.code ??
      higherPlans[0]?.code ??
      planCode;
    setRequestedPlanCode(chosen);
    setRequestedCycle(priceDisplayCycle);
    setRequestNotes('');
    setRequestFeedback(null);
    setRequestModalOpen(true);
  };

  const handleSubmitUpgradeRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg || !canRequestUpgrade) return;
    const currentRank = getSubscriptionPlanRank(summary?.subscription.planCode);
    if (getSubscriptionPlanRank(requestedPlanCode) <= currentRank) {
      setRequestFeedback({
        type: 'error',
        text: 'Please choose a plan tier above your current plan.',
      });
      return;
    }
    setSubmittingRequest(true);
    setRequestFeedback(null);
    try {
      const token = await getToken();
      await apiRequest('/api/billing/upgrade-requests', {
        method: 'POST',
        token,
        organisationId: activeOrg.organisation.id,
        body: {
          requestedPlanCode,
          billingCycle: requestedCycle,
          notes: requestNotes.trim(),
        },
      });
      setRequestFeedback({
        type: 'success',
        text: 'Your plan upgrade request has been logged for Platform Administration review.',
      });
      setRequestModalOpen(false);
      await fetchBillingSummary();
    } catch (err: any) {
      setRequestFeedback({
        type: 'error',
        text: err?.message || 'Failed to submit upgrade request.',
      });
    } finally {
      setSubmittingRequest(false);
    }
  };

  if (loading && !summary) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
        Loading subscription plan, live resource quotas, and manual billing ledger…
      </div>
    );
  }

  if (error && !summary) {
    return (
      <div className="bg-white border border-rose-200 rounded-lg p-6 space-y-3">
        <div className="flex items-center gap-2 text-rose-700 text-sm font-semibold">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>Unable to load Subscription & Billing</span>
        </div>
        <p className="text-xs text-slate-600">{error}</p>
        <button
          type="button"
          onClick={() => void fetchBillingSummary()}
          className="min-h-[44px] sm:min-h-0 px-3.5 py-2 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-md cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!summary) return null;

  const { subscription: sub, plans, upgradeRequests, invoices, history } = summary;
  const pendingRequestsCount = upgradeRequests.filter((r) => r.status === 'pending').length;
  const currentPlanRank = getSubscriptionPlanRank(sub.planCode);
  const upgradeablePlans = plans.filter((p) => getSubscriptionPlanRank(p.code) > currentPlanRank);
  const localCurrency = (summary.organisationCurrency || 'USD').toUpperCase();
  const localFxRate =
    localCurrency !== 'USD' && summary.organisationExchangeRate
      ? Number(summary.organisationExchangeRate.ratePerUsd)
      : null;
  const hasLocalFx = Boolean(localFxRate && Number.isFinite(localFxRate) && localFxRate > 0);
  const formatApproxLocalPrice = (usdCents: number): string | null => {
    if (!hasLocalFx || !localFxRate) return null;
    const localCents = convertUsdCentsToCurrencyCents(usdCents, localFxRate, localCurrency);
    return `approx. ${formatCentsUsd(localCents, localCurrency)}`;
  };

  const usageMeters: Array<{
    key: 'users' | 'assets' | 'branches' | 'storage';
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    usedLabel: string;
    limitLabel: string;
    percent: number | null;
    extraNote?: string;
  }> = [
    {
      key: 'users',
      label: 'Team Members (Active + Invited)',
      icon: Users,
      usedLabel: String(sub.usage.usersCount),
      limitLabel: sub.limits.maxUsers === null ? 'Unlimited' : String(sub.limits.maxUsers),
      percent: sub.percentages.users,
      extraNote:
        sub.usage.invitedUsersCount > 0
          ? `${sub.usage.activeUsersCount} active · ${sub.usage.invitedUsersCount} invited`
          : undefined,
    },
    {
      key: 'assets',
      label: 'Tracked Assets',
      icon: Package,
      usedLabel: String(sub.usage.assetsCount),
      limitLabel: sub.limits.maxAssets === null ? 'Unlimited' : String(sub.limits.maxAssets),
      percent: sub.percentages.assets,
    },
    {
      key: 'branches',
      label: 'Organisation Branches',
      icon: Building2,
      usedLabel: String(sub.usage.branchesCount),
      limitLabel: sub.limits.maxBranches === null ? 'Unlimited' : String(sub.limits.maxBranches),
      percent: sub.percentages.branches,
    },
    {
      key: 'storage',
      label: 'Attachment & Evidence Storage',
      icon: HardDrive,
      usedLabel: formatStorageBytes(sub.usage.storageBytes),
      limitLabel:
        sub.limits.maxStorageBytes === null
          ? 'Unlimited'
          : formatStorageBytes(sub.limits.maxStorageBytes),
      percent: sub.percentages.storage,
    },
  ];

  const getRecommendedUpgradePlan = (): 'professional' | 'enterprise' => {
    if (sub.planCode === 'starter') return 'professional';
    return 'enterprise';
  };

  return (
    <div className="space-y-6">
      {/* Header & Manual Payment Notice */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-bold text-[#0F1E36] font-display">
                {sub.planName} Plan
              </h1>
              <span
                className={`inline-flex items-center px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide border rounded ${statusBadgeStyle(
                  sub.status
                )}`}
              >
                {sub.status}
              </span>
              <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-medium bg-slate-100 text-slate-700 border border-slate-200 rounded capitalize">
                {sub.billingCycle} cycle
              </span>
            </div>
            <p className="text-xs text-slate-600 max-w-2xl">
              Manage plan capacity, inspect live usage across users, assets, branches, and stored
              attachments, and review manual invoices recorded by Platform Administration.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void fetchBillingSummary()}
              className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            {canRequestUpgrade && upgradeablePlans.length > 0 && (
              <button
                type="button"
                onClick={() => openUpgradeModal(getRecommendedUpgradePlan())}
                className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-md cursor-pointer"
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
                <span>Request Upgrade</span>
              </button>
            )}
          </div>
        </div>

        {/* Manual / Offline Billing Notice */}
        <div className="bg-slate-50 border border-slate-200 rounded-md p-3 flex items-start gap-2.5 text-xs text-slate-700">
          <Info className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold text-[#0F1E36]">
              No online payment connected — manual billing & platform approval only.
            </span>{' '}
            Submit an upgrade or renewal request below; the Platform Super Admin activates plan
            changes and records offline invoices once settlement is verified.
          </div>
        </div>

        {/* Status Timeline Dates */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 text-xs">
          <div className="border border-slate-200 rounded-md p-3 bg-slate-50/50">
            <div className="text-[11px] text-slate-500">Current Period</div>
            <div className="font-semibold text-[#0F1E36] mt-0.5 font-mono tabular-nums">
              {formatDateLabel(sub.currentPeriodStart)} → {formatDateLabel(sub.currentPeriodEnd)}
            </div>
          </div>
          <div className="border border-slate-200 rounded-md p-3 bg-slate-50/50">
            <div className="text-[11px] text-slate-500">Trial Window</div>
            <div className="font-semibold text-[#0F1E36] mt-0.5 font-mono tabular-nums">
              {sub.trialEndsAt
                ? `${formatDateLabel(sub.trialEndsAt)}${
                    sub.daysUntilTrialEnds !== null
                      ? sub.daysUntilTrialEnds >= 0
                        ? ` (${sub.daysUntilTrialEnds}d left)`
                        : ' (expired)'
                      : ''
                  }`
                : 'Not on trial'}
            </div>
          </div>
          <div className="border border-slate-200 rounded-md p-3 bg-slate-50/50">
            <div className="text-[11px] text-slate-500">Grace Deadline</div>
            <div className="font-semibold text-[#0F1E36] mt-0.5 font-mono tabular-nums">
              {sub.graceEndsAt
                ? `${formatDateLabel(sub.graceEndsAt)}${
                    sub.daysUntilGraceEnds !== null
                      ? sub.daysUntilGraceEnds >= 0
                        ? ` (${sub.daysUntilGraceEnds}d left)`
                        : ' (expired)'
                      : ''
                  }`
                : 'None active'}
            </div>
          </div>
        </div>

        {/* Actionable Status Warnings */}
        {sub.isWriteLocked && (
          <div className="bg-rose-50 border border-rose-200 rounded-md p-3.5 flex items-start gap-2.5 text-xs text-rose-900">
            <ShieldAlert className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="font-semibold">Workspace Read-Only Mode Active</div>
              <p>
                {sub.writeLockReason ||
                  'Your subscription is suspended or past its grace period. All existing records remain readable and exportable, but creating or modifying assets, maintenance, or users is paused until reactivated.'}
              </p>
            </div>
          </div>
        )}

        {!sub.isWriteLocked && sub.status === 'grace' && (
          <div className="bg-amber-50 border border-amber-200 rounded-md p-3.5 flex items-start gap-2.5 text-xs text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold">Grace Period Active:</span>{' '}
              {sub.overLimitResources.length > 0
                ? `Current usage exceeds plan limits for ${sub.overLimitResources.join(', ')}. Existing records are preserved safely, and new additions to exceeded resources are paused until limits or plan tier are updated.`
                : `Your grace period ends on ${formatDateLabel(
                    sub.graceEndsAt
                  )}. Request a renewal or upgrade to keep write access uninterrupted.`}
            </div>
          </div>
        )}

        {requestFeedback && (
          <div
            className={`rounded-md p-3 text-xs border flex items-center gap-2 ${
              requestFeedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {requestFeedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{requestFeedback.text}</span>
          </div>
        )}
      </div>

      {/* Live Resource Quotas & Storage */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[#0F1E36] font-display">
              Plan Capacity & Live Usage
            </h2>
            <p className="text-xs text-slate-500">
              Enforced transactionally across users, assets, branches, and uploaded photos/files.
            </p>
          </div>
          {(sub.customOverrides.maxUsers !== null ||
            sub.customOverrides.maxAssets !== null ||
            sub.customOverrides.maxBranches !== null ||
            sub.customOverrides.maxStorageBytes !== null) && (
            <span className="px-2 py-0.5 text-[11px] font-medium bg-indigo-50 text-indigo-700 border border-indigo-200 rounded">
              Custom Platform Overrides Applied
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {usageMeters.map((meter) => {
            const Icon = meter.icon;
            const pct = meter.percent;
            const isOver = pct !== null && pct >= 100;
            const isNear = pct !== null && pct >= 80 && pct < 100;
            const barClass = isOver
              ? 'bg-rose-600'
              : isNear
              ? 'bg-amber-500'
              : 'bg-teal-600';

            return (
              <div
                key={meter.key}
                className={`border rounded-md p-3.5 space-y-2 ${
                  isOver
                    ? 'border-rose-200 bg-rose-50/40'
                    : isNear
                    ? 'border-amber-200 bg-amber-50/40'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0F1E36]">
                    <Icon className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <span>{meter.label}</span>
                  </div>
                  {pct !== null && (
                    <span
                      className={`text-[11px] font-mono font-semibold tabular-nums ${
                        isOver
                          ? 'text-rose-700'
                          : isNear
                          ? 'text-amber-700'
                          : 'text-slate-600'
                      }`}
                    >
                      {pct}%
                    </span>
                  )}
                </div>

                <div className="text-base font-bold text-[#0F1E36] font-mono tabular-nums">
                  {meter.usedLabel}{' '}
                  <span className="text-xs font-normal text-slate-500">/ {meter.limitLabel}</span>
                </div>

                {pct !== null ? (
                  <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all ${barClass}`}
                      style={{ width: `${Math.min(100, pct)}%` }}
                    />
                  </div>
                ) : (
                  <div className="text-[11px] text-emerald-700 font-medium">
                    Unlimited capacity on this plan
                  </div>
                )}

                {meter.extraNote && (
                  <div className="text-[11px] text-slate-500">{meter.extraNote}</div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Plan Comparison */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-[#0F1E36] font-display">
              Available Subscription Tiers
            </h2>
            <p className="text-xs text-slate-500">
              Compare limits across plans. Plan changes are fulfilled via Platform Admin review.
            </p>
          </div>
          <div className="inline-flex items-center p-1 bg-slate-100 border border-slate-200 rounded-md self-start">
            <button
              type="button"
              onClick={() => setPriceDisplayCycle('monthly')}
              className={`min-h-[36px] px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                priceDisplayCycle === 'monthly'
                  ? 'bg-white text-[#0F1E36] shadow-xs'
                  : 'text-slate-600 hover:text-[#0F1E36]'
              }`}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setPriceDisplayCycle('annual')}
              className={`min-h-[36px] px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                priceDisplayCycle === 'annual'
                  ? 'bg-white text-[#0F1E36] shadow-xs'
                  : 'text-slate-600 hover:text-[#0F1E36]'
              }`}
            >
              Annual (2 months free)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {plans.map((plan: SubscriptionPlanItem) => {
            const isCurrent = plan.code === sub.planCode;
            const priceCents =
              priceDisplayCycle === 'annual' ? plan.annualPriceCents : plan.monthlyPriceCents;
            return (
              <div
                key={plan.code}
                className={`border rounded-lg p-4 flex flex-col justify-between gap-4 ${
                  isCurrent
                    ? 'border-teal-600 bg-teal-50/25 ring-1 ring-teal-600/20'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-base font-bold text-[#0F1E36] font-display">
                        {plan.name}
                      </h3>
                      {plan.audience && (
                        <div className="text-[11px] text-teal-700 font-medium">
                          {plan.audience}
                        </div>
                      )}
                    </div>
                    {isCurrent && (
                      <span className="px-2 py-0.5 text-[10px] font-semibold uppercase bg-teal-600 text-white rounded">
                        Current
                      </span>
                    )}
                  </div>

                  <div className="space-y-0.5">
                    <div className="text-2xl font-bold text-[#0F1E36] font-mono tabular-nums">
                      {formatCentsUsd(priceCents)}
                      <span className="text-xs font-normal text-slate-500">
                        /{priceDisplayCycle === 'annual' ? 'year' : 'month'}
                      </span>
                    </div>
                    {hasLocalFx && formatApproxLocalPrice(priceCents) && (
                      <div className="text-xs font-mono text-teal-800">
                        {formatApproxLocalPrice(priceCents)}/
                        {priceDisplayCycle === 'annual' ? 'year' : 'month'}
                        {summary.organisationExchangeRate?.updatedAt && (
                          <span className="text-[10px] font-sans text-slate-500">
                            {' '}
                            (rate {formatRateDateLabel(summary.organisationExchangeRate.updatedAt)})
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <p className="text-xs text-slate-600 leading-relaxed">{plan.description}</p>

                  <ul className="space-y-1.5 pt-2 border-t border-slate-100 text-xs text-slate-700">
                    <li className="flex items-center justify-between">
                      <span className="text-slate-500">Team Users</span>
                      <span className="font-semibold font-mono">
                        {plan.maxUsers === null ? 'Unlimited' : plan.maxUsers.toLocaleString()}
                      </span>
                    </li>
                    <li className="flex items-center justify-between">
                      <span className="text-slate-500">Tracked Assets</span>
                      <span className="font-semibold font-mono">
                        {plan.maxAssets === null ? 'Unlimited' : plan.maxAssets.toLocaleString()}
                      </span>
                    </li>
                    <li className="flex items-center justify-between">
                      <span className="text-slate-500">Branches</span>
                      <span className="font-semibold font-mono">
                        {plan.maxBranches === null ? 'Unlimited' : plan.maxBranches.toLocaleString()}
                      </span>
                    </li>
                    <li className="flex items-center justify-between">
                      <span className="text-slate-500">Attachment Storage</span>
                      <span className="font-semibold font-mono">
                        {plan.maxStorageBytes === null
                          ? 'Unlimited'
                          : formatStorageBytes(plan.maxStorageBytes)}
                      </span>
                    </li>
                  </ul>
                </div>

                {canRequestUpgrade && getSubscriptionPlanRank(plan.code) > currentPlanRank && (
                  <button
                    type="button"
                    onClick={() => openUpgradeModal(plan.code)}
                    className="w-full min-h-[44px] px-3 py-2 text-xs font-semibold rounded-md cursor-pointer transition-colors text-white bg-[#0F1E36] hover:bg-[#1a2f52]"
                  >
                    {`Request ${plan.name}`}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Upgrade Requests */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 sm:p-6 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-teal-700" />
            <h2 className="text-sm font-bold text-[#0F1E36] font-display">
              Plan Upgrade & Change Requests
            </h2>
          </div>
          {pendingRequestsCount > 0 && (
            <span className="px-2 py-0.5 text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 rounded">
              {pendingRequestsCount} Pending
            </span>
          )}
        </div>

        {upgradeRequests.length === 0 ? (
          <p className="text-xs text-slate-500">
            No plan upgrade requests submitted yet. Use &ldquo;Request Upgrade&rdquo; above to
            request a higher tier or renewal.
          </p>
        ) : (
          <>
            <div className="md:hidden divide-y divide-slate-200 border border-slate-200 rounded-md overflow-hidden">
              {upgradeRequests.map((reqItem) => (
                <MobileRecordCard
                  key={reqItem.id}
                  code={`REQ-${reqItem.id}`}
                  title={`${reqItem.currentPlanCode} → ${reqItem.requestedPlanCode}`}
                  subtitle={`${reqItem.billingCycle} · ${reqItem.requestedByEmail}`}
                  badge={
                    <span
                      className={`inline-flex px-2 py-0.5 text-[10px] font-semibold uppercase border rounded ${statusBadgeStyle(
                        reqItem.status
                      )}`}
                    >
                      {reqItem.status}
                    </span>
                  }
                  summaryFields={[
                    { label: 'Submitted', value: formatDateLabel(reqItem.createdAt) },
                    {
                      label: 'Resolved',
                      value: reqItem.resolvedAt ? formatDateLabel(reqItem.resolvedAt) : 'Pending',
                    },
                  ]}
                  detailFields={[
                    { label: 'Request Notes', value: reqItem.notes || '—' },
                    { label: 'Platform Decision Note', value: reqItem.resolutionReason || '—' },
                  ]}
                />
              ))}
            </div>

            <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-md">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">Requested Plan</th>
                    <th className="px-3 py-2.5 font-semibold">Cycle</th>
                    <th className="px-3 py-2.5 font-semibold">Requested By</th>
                    <th className="px-3 py-2.5 font-semibold">Status</th>
                    <th className="px-3 py-2.5 font-semibold">Notes & Decision</th>
                    <th className="px-3 py-2.5 font-semibold">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {upgradeRequests.map((reqItem) => (
                    <tr key={reqItem.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2.5 font-medium text-[#0F1E36] capitalize">
                        {reqItem.currentPlanCode} → {reqItem.requestedPlanCode}
                      </td>
                      <td className="px-3 py-2.5 capitalize">{reqItem.billingCycle}</td>
                      <td className="px-3 py-2.5 text-slate-600">{reqItem.requestedByEmail}</td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`inline-flex px-2 py-0.5 text-[10px] font-semibold uppercase border rounded ${statusBadgeStyle(
                            reqItem.status
                          )}`}
                        >
                          {reqItem.status}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 max-w-md">
                        <div>{reqItem.notes || '—'}</div>
                        {reqItem.resolutionReason && (
                          <div className="text-[11px] text-[#0F1E36] mt-0.5">
                            Platform: {reqItem.resolutionReason}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-mono tabular-nums text-slate-500">
                        {formatDateLabel(reqItem.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Manual Billing Ledger / Invoices */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 sm:p-6 space-y-3">
        <div className="flex items-center gap-2">
          <FileText className="w-4 h-4 text-teal-700" />
          <h2 className="text-sm font-bold text-[#0F1E36] font-display">
            Manual Invoices & Payment Receipts
          </h2>
        </div>

        {invoices.length === 0 ? (
          <p className="text-xs text-slate-500">
            No manual invoices recorded for your organisation yet. Invoices recorded by Platform
            Administration will appear here with printable receipts.
          </p>
        ) : (
          <>
            <div className="md:hidden divide-y divide-slate-200 border border-slate-200 rounded-md overflow-hidden">
              {invoices.map((inv) => (
                <div key={inv.id} className={inv.status === 'void' ? 'opacity-60 bg-slate-50' : ''}>
                  <MobileRecordCard
                    code={inv.invoiceNumber}
                    title={`${inv.planCode.toUpperCase()} (${inv.billingCycle})`}
                    subtitle={`${inv.periodStart} → ${inv.periodEnd}${
                      inv.lastEditedAt ? ` · Updated on ${formatDateLabel(inv.lastEditedAt)}` : ''
                    }`}
                    badge={
                      <span
                        className={`inline-flex px-2 py-0.5 text-[10px] font-semibold uppercase border rounded ${statusBadgeStyle(
                          inv.status
                        )}`}
                      >
                        {inv.status.replace('_', ' ')}
                      </span>
                    }
                    summaryFields={[
                      { label: 'Amount', value: formatCentsUsd(inv.amountCents, inv.currency) },
                      { label: 'Issued', value: inv.issuedDate },
                    ]}
                    detailFields={[
                      { label: 'Due Date', value: inv.dueDate || '—' },
                      { label: 'Paid Date', value: inv.paidDate || '—' },
                      { label: 'Reference', value: inv.paymentReference || '—' },
                      { label: 'Record Mode', value: inv.paymentMethodNote },
                    ]}
                    actions={
                    <button
                      type="button"
                      onClick={() => setPreviewInvoice(inv)}
                      className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F1E36] bg-slate-50 border border-slate-300 rounded-md cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>View Receipt</span>
                    </button>
                  }
                  />
                </div>
              ))}
            </div>

            <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-md">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">Invoice #</th>
                    <th className="px-3 py-2.5 font-semibold">Plan & Cycle</th>
                    <th className="px-3 py-2.5 font-semibold">Billing Period</th>
                    <th className="px-3 py-2.5 font-semibold">Amount</th>
                    <th className="px-3 py-2.5 font-semibold">Status</th>
                    <th className="px-3 py-2.5 font-semibold">Issued / Paid</th>
                    <th className="px-3 py-2.5 font-semibold text-right">Receipt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {invoices.map((inv) => (
                    <tr
                      key={inv.id}
                      className={
                        inv.status === 'void'
                          ? 'bg-slate-50/80 text-slate-400 opacity-65'
                          : 'hover:bg-slate-50/70'
                      }
                    >
                      <td className="px-3 py-2.5 font-mono font-semibold text-[#0F1E36]">
                        <div>{inv.invoiceNumber}</div>
                        {inv.lastEditedAt && (
                          <div className="text-[10px] font-sans font-normal text-slate-500 mt-0.5">
                            Updated on {formatDateLabel(inv.lastEditedAt)}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 capitalize">
                        {inv.planCode} · {inv.billingCycle}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-600">
                        <div>
                          {inv.periodStart} → {inv.periodEnd}
                        </div>
                        {inv.dueDate && (
                          <div className="text-[10px] text-slate-500">Due {inv.dueDate}</div>
                        )}
                      </td>
                      <td
                        className={`px-3 py-2.5 font-mono font-semibold ${
                          inv.status === 'void' ? 'line-through text-slate-500' : 'text-[#0F1E36]'
                        }`}
                      >
                        {formatCentsUsd(inv.amountCents, inv.currency)}
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`inline-flex px-2 py-0.5 text-[10px] font-semibold uppercase border rounded ${statusBadgeStyle(
                            inv.status
                          )}`}
                        >
                          {inv.status.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-600">
                        {inv.issuedDate}
                        {inv.paidDate ? ` (paid ${inv.paidDate})` : ''}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => setPreviewInvoice(inv)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#0F1E36] border border-slate-300 hover:bg-slate-100 rounded cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>View Receipt</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Subscription History Timeline */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 sm:p-6 space-y-3">
        <div className="flex items-center gap-2">
          <History className="w-4 h-4 text-teal-700" />
          <h2 className="text-sm font-bold text-[#0F1E36] font-display">
            Subscription History
          </h2>
        </div>

        {history.length === 0 ? (
          <p className="text-xs text-slate-500">No subscription events recorded yet.</p>
        ) : (
          <div className="divide-y divide-slate-200 border border-slate-200 rounded-md">
            {history.map((entry) => (
              <div
                key={entry.id}
                className="p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="font-semibold text-[#0F1E36]">
                    {entry.eventType.replace(/_/g, ' ')}
                    {entry.previousPlanCode || entry.newPlanCode
                      ? ` · ${entry.previousPlanCode || '—'} → ${entry.newPlanCode || '—'}`
                      : ''}
                    {entry.previousStatus !== entry.newStatus && entry.newStatus
                      ? ` (${entry.previousStatus || '—'} → ${entry.newStatus})`
                      : ''}
                  </div>
                  {entry.reason && <div className="text-slate-600">{entry.reason}</div>}
                </div>
                <div className="text-[11px] text-slate-500 sm:text-right shrink-0">
                  <div>{entry.actorEmail}</div>
                  <div className="font-mono">{formatDateLabel(entry.createdAt)}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Request Upgrade Modal (Manual Billing Only — No Payment Inputs) */}
      <ResponsiveModal
        open={requestModalOpen}
        onClose={() => setRequestModalOpen(false)}
        title="Request Subscription Upgrade"
        subtitle="Reviewed manually by Platform Administration — no online payment details required."
      >
        <form onSubmit={(e) => void handleSubmitUpgradeRequest(e)} className="space-y-4">
          <div className="bg-slate-50 border border-slate-200 rounded-md p-3 text-xs text-slate-700">
            Current plan: <strong className="uppercase">{sub.planCode}</strong> ({sub.status}).
            Submitting this request notifies the Platform Super Admin and logs an audit entry.
          </div>

          {upgradeablePlans.length === 0 ? (
            <div className="bg-teal-50 border border-teal-200 rounded-md p-3 text-xs text-teal-800">
              Your organisation is already on the highest available plan tier ({sub.planCode.toUpperCase()}).
            </div>
          ) : (
            <div>
              <label className="block text-xs font-semibold text-[#0F1E36] mb-1.5">
                Requested Plan Tier
              </label>
              <select
                value={requestedPlanCode}
                onChange={(e) =>
                  setRequestedPlanCode(e.target.value as 'starter' | 'professional' | 'enterprise')
                }
                className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm border border-slate-300 rounded-md bg-white text-[#0F1E36] focus:outline-none focus:border-teal-600"
              >
                {upgradeablePlans.map((p) => {
                  const localMonthly = formatApproxLocalPrice(p.monthlyPriceCents);
                  const localAnnual = formatApproxLocalPrice(p.annualPriceCents);
                  return (
                    <option key={p.code} value={p.code}>
                      {p.name} — {formatCentsUsd(p.monthlyPriceCents)}/mo
                      {localMonthly ? ` (${localMonthly})` : ''} or{' '}
                      {formatCentsUsd(p.annualPriceCents)}/yr
                      {localAnnual ? ` (${localAnnual})` : ''}
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[#0F1E36] mb-1.5">
              Preferred Billing Cycle
            </label>
            <select
              value={requestedCycle}
              onChange={(e) => setRequestedCycle(e.target.value as 'monthly' | 'annual')}
              className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm border border-slate-300 rounded-md bg-white text-[#0F1E36] focus:outline-none focus:border-teal-600"
            >
              <option value="monthly">Monthly Billing</option>
              <option value="annual">Annual Billing (12 months)</option>
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-semibold text-[#0F1E36]">
                Justification / Rollout Notes
              </label>
              <span className="text-[11px] font-mono tabular-nums text-slate-400">
                {requestNotes.length}/500
              </span>
            </div>
            <textarea
              rows={3}
              value={requestNotes}
              onChange={(e) => setRequestNotes(e.target.value)}
              maxLength={500}
              placeholder="e.g., Expanding to 3 new regional branches and onboarding 25 staff custodians."
              className="w-full px-3 py-2 text-base sm:text-sm border border-slate-300 rounded-md bg-white text-[#0F1E36] focus:outline-none focus:border-teal-600"
            />
          </div>

          {requestFeedback?.type === 'error' && (
            <div className="bg-rose-50 border border-rose-200 rounded-md p-2.5 text-xs text-rose-700">
              {requestFeedback.text}
            </div>
          )}

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setRequestModalOpen(false)}
              className="min-h-[44px] px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submittingRequest || upgradeablePlans.length === 0}
              className="min-h-[44px] px-4 py-2 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-50 rounded-md cursor-pointer"
            >
              {submittingRequest ? 'Submitting Request…' : 'Submit Upgrade Request'}
            </button>
          </div>
        </form>
      </ResponsiveModal>

      {/* Print-Ready Manual Invoice Receipt Modal */}
      <ResponsiveModal
        open={Boolean(previewInvoice)}
        onClose={() => setPreviewInvoice(null)}
        title={previewInvoice ? `Invoice ${previewInvoice.invoiceNumber}` : 'Invoice Receipt'}
        subtitle="Manually recorded platform invoice"
        maxWidthClass="sm:max-w-xl"
      >
        {previewInvoice && (
          <div className="space-y-4 text-xs">
            <div className="border-2 border-dashed border-amber-400 bg-amber-50 text-amber-900 rounded-md px-3 py-2 text-center font-bold tracking-wide uppercase">
              MANUALLY RECORDED — NO ONLINE PAYMENT
            </div>

            <div className="border border-slate-200 rounded-md p-4 space-y-3 bg-white">
              <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
                <div>
                  <div className="text-base font-bold text-[#0F1E36] font-display">ASETRA</div>
                  <div className="text-[11px] text-slate-500">
                    Enterprise Asset & Accountability Platform
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-mono font-bold text-sm text-[#0F1E36]">
                    {previewInvoice.invoiceNumber}
                  </div>
                  <span
                    className={`inline-flex mt-1 px-2 py-0.5 text-[10px] font-semibold uppercase border rounded ${statusBadgeStyle(
                      previewInvoice.status
                    )}`}
                  >
                    {previewInvoice.status.replace('_', ' ')}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="text-slate-500">Organisation</div>
                  <div className="font-semibold text-[#0F1E36]">
                    {activeOrg?.organisation.name || `Org #${previewInvoice.organisationId}`}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Plan & Billing Cycle</div>
                  <div className="font-semibold text-[#0F1E36] capitalize">
                    {previewInvoice.planCode} ({previewInvoice.billingCycle})
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Service Period</div>
                  <div className="font-mono text-[#0F1E36]">
                    {previewInvoice.periodStart} → {previewInvoice.periodEnd}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Amount ({previewInvoice.currency})</div>
                  <div className="font-mono font-bold text-base text-[#0F1E36]">
                    {formatCentsUsd(previewInvoice.amountCents, previewInvoice.currency)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Issued Date</div>
                  <div className="font-mono">{previewInvoice.issuedDate}</div>
                </div>
                <div>
                  <div className="text-slate-500">Paid Date</div>
                  <div className="font-mono">{previewInvoice.paidDate || 'Unpaid / Pending'}</div>
                </div>
                {previewInvoice.dueDate && (
                  <div>
                    <div className="text-slate-500">Due Date</div>
                    <div className="font-mono">{previewInvoice.dueDate}</div>
                  </div>
                )}
                {previewInvoice.paymentReference && (
                  <div>
                    <div className="text-slate-500">Payment Reference</div>
                    <div className="font-mono">{previewInvoice.paymentReference}</div>
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-slate-100 space-y-1">
                <div className="text-slate-500">Settlement Method</div>
                <div className="font-medium text-[#0F1E36]">
                  {previewInvoice.paymentMethodNote}
                </div>
                {previewInvoice.lastEditedAt && (
                  <div className="text-[11px] text-slate-500 pt-1">
                    Updated on {formatDateLabel(previewInvoice.lastEditedAt)}
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-500">
                Recorded manually by {previewInvoice.recordedByEmail || 'Platform Administration'}
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <button
                type="button"
                onClick={() => setPreviewInvoice(null)}
                className="min-h-[44px] px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F1E36] hover:bg-[#1a2f52] rounded-md cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Receipt</span>
              </button>
            </div>
          </div>
        )}
      </ResponsiveModal>
    </div>
  );
};
