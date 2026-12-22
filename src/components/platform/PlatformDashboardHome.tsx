import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Building2,
  CalendarPlus,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Database,
  Eye,
  FileText,
  HardDrive,
  KeyRound,
  Layers,
  Lock,
  Package,
  Play,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { SUBSCRIPTION_PLANS } from '../../shared/asetra';
import {
  computeRowChangeIds,
  useDashboardFirstEntrance,
  useDashboardReducedMotion,
} from '../../lib/dashboardMotion';
import type {
  PlatformAuditLogRecord,
  PlatformCommandSection,
  PlatformOrganisationSummary,
  PlatformOverviewPayload,
  PlatformSupportInspectionPayload,
  PlatformSupportSessionRecord,
} from '../../types/client';
import {
  AnimatedListRow,
  AnimatedNumber,
  AnimatedProgressBar,
  DashboardEntranceCard,
  DashboardEntranceSection,
  SkeletonShimmer,
} from '../DashboardMotionPrimitives';
import { MobileRecordCard, ResponsiveModal } from '../MobilePrimitives';
import { StatusLabel, formatDateTime } from './PlatformVisuals';

const LazyAnimatedPlanDonut = React.lazy(() =>
  import('../DashboardMotionCharts').then((m) => ({ default: m.AnimatedPlanDonut }))
);

export interface PlatformDashboardHomeProps {
  overview: PlatformOverviewPayload | null;
  organisations: PlatformOrganisationSummary[];
  recentAuditLogs: PlatformAuditLogRecord[];
  supportSessions: PlatformSupportSessionRecord[];
  activeSupportInspection: PlatformSupportInspectionPayload | null;
  loadingOverview: boolean;
  loadingOrganisations: boolean;
  loadingAuditLogs: boolean;
  loadingSupportSessions: boolean;
  overviewError: string | null;
  organisationsError: string | null;
  auditLogsError: string | null;
  supportSessionsError: string | null;
  onRetryCore: () => void;
  onRetryAuditLogs: () => void;
  onNavigateSection: (section: PlatformCommandSection) => void;
  onSaveOrgGovernance: (
    orgId: number,
    payload: {
      status: string;
      reason: string;
      suspensionReason: string;
      subscriptionPlan: string;
      maxAssetsLimit: number | null;
      maxUsersLimit: number | null;
    }
  ) => Promise<boolean>;
  onUpdatePlan: (orgId: number, subscriptionPlan: string) => Promise<void>;
  onInspectSupportSession: (sessionId: number) => Promise<boolean>;
  onEndSupportSession: (sessionId: number) => Promise<boolean>;
  onClearSupportInspection: () => void;
}

type OrgSortKey = 'name' | 'plan' | 'status' | 'users' | 'assets' | 'lastActivity';

const PAGE_SIZE = 25;

function getPlanLimits(
  plan: string,
  customAssets: number | null | undefined,
  customUsers: number | null | undefined
): {
  usersLimit: number | null;
  assetsLimit: number | null;
  branchesLimit: number | null;
} {
  const defaultAssets = plan === 'enterprise' ? null : plan === 'professional' ? 10000 : 500;
  const defaultUsers = plan === 'enterprise' ? null : plan === 'professional' ? 100 : 10;
  const branchesLimit = plan === 'enterprise' ? null : plan === 'professional' ? 15 : 1;
  return {
    usersLimit: customUsers ?? defaultUsers,
    assetsLimit: customAssets ?? defaultAssets,
    branchesLimit,
  };
}

function SectionSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="p-5 space-y-3" aria-busy="true" aria-label="Loading section">
      {Array.from({ length: rows }).map((_, i) => (
        <SkeletonShimmer key={i} dark className="h-9 w-full border border-slate-800/80" />
      ))}
    </div>
  );
}

function SectionErrorBox({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="m-5 p-4 rounded-md bg-rose-500/10 border border-rose-500/35 flex flex-wrap items-center justify-between gap-3 text-xs text-rose-100"
    >
      <div className="flex items-center gap-2">
        <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
        <span>{message}</span>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-100 font-medium cursor-pointer transition-colors motion-reduce:transition-none"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Retry
        </button>
      )}
    </div>
  );
}

export const PlatformDashboardHome: React.FC<PlatformDashboardHomeProps> = ({
  overview,
  organisations,
  recentAuditLogs,
  supportSessions,
  activeSupportInspection,
  loadingOverview,
  loadingOrganisations,
  loadingAuditLogs,
  loadingSupportSessions,
  overviewError,
  organisationsError,
  auditLogsError,
  supportSessionsError,
  onRetryCore,
  onRetryAuditLogs,
  onNavigateSection,
  onSaveOrgGovernance,
  onUpdatePlan,
  onInspectSupportSession,
  onEndSupportSession,
  onClearSupportInspection,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [sortKey, setSortKey] = useState<OrgSortKey>('name');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);

  const [viewOrg, setViewOrg] = useState<PlatformOrganisationSummary | null>(null);
  const [statusModalOrg, setStatusModalOrg] = useState<PlatformOrganisationSummary | null>(null);
  const [statusReason, setStatusReason] = useState('');
  const [statusFormError, setStatusFormError] = useState<string | null>(null);
  const [submittingStatus, setSubmittingStatus] = useState(false);

  const [planModalOrg, setPlanModalOrg] = useState<PlatformOrganisationSummary | null>(null);
  const [nextPlanValue, setNextPlanValue] = useState<string>('starter');
  const [updatingPlan, setUpdatingPlan] = useState(false);

  const prefersReducedMotion = useDashboardReducedMotion();
  const shouldAnimateEntrance = useDashboardFirstEntrance(
    'platform-dashboard',
    Boolean(overview)
  );

  // Track previous org row fingerprints to briefly highlight added/changed rows on refetch.
  const prevOrgMapRef = useRef<Map<string | number, string>>(new Map());
  const [changedOrgIds, setChangedOrgIds] = useState<Set<string | number>>(() => new Set());

  useEffect(() => {
    const nextRows = organisations.map((row) => ({
      id: row.organisation.id,
      fingerprint: `${row.organisation.name}|${row.organisation.subscriptionPlan}|${
        row.organisation.status || 'active'
      }|${row.membersCount}|${row.assetsCount}|${row.lastActivityAt ?? ''}`,
    }));

    const changedIds = computeRowChangeIds(prevOrgMapRef.current, nextRows);
    const nextMap = new Map<string | number, string>();
    for (const row of nextRows) {
      nextMap.set(row.id, row.fingerprint);
    }
    prevOrgMapRef.current = nextMap;

    if (changedIds.size === 0 || prefersReducedMotion) {
      return;
    }

    setChangedOrgIds(changedIds);
    const timer = window.setTimeout(() => {
      setChangedOrgIds(new Set());
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [organisations, prefersReducedMotion]);

  const handleSort = (key: OrgSortKey) => {
    setPage(1);
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'users' || key === 'assets' || key === 'lastActivity' ? 'desc' : 'asc');
    }
  };

  const renderSortIcon = (key: OrgSortKey) => {
    if (sortKey !== key) return <ArrowUpDown className="w-3 h-3 text-slate-400" />;
    return sortDir === 'asc' ? (
      <ArrowUp className="w-3 h-3 text-amber-400" />
    ) : (
      <ArrowDown className="w-3 h-3 text-amber-400" />
    );
  };

  const filteredAndSortedOrgs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = organisations.filter((row) => {
      if (!q) return true;
      const org = row.organisation;
      return (
        org.name.toLowerCase().includes(q) ||
        org.slug.toLowerCase().includes(q) ||
        org.subscriptionPlan.toLowerCase().includes(q) ||
        (org.status || 'active').toLowerCase().includes(q) ||
        (org.country || '').toLowerCase().includes(q)
      );
    });

    const sorted = [...filtered].sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'name') {
        cmp = a.organisation.name.localeCompare(b.organisation.name);
      } else if (sortKey === 'plan') {
        cmp = (a.organisation.subscriptionPlan || '').localeCompare(
          b.organisation.subscriptionPlan || ''
        );
      } else if (sortKey === 'status') {
        cmp = (a.organisation.status || 'active').localeCompare(
          b.organisation.status || 'active'
        );
      } else if (sortKey === 'users') {
        cmp = a.membersCount - b.membersCount;
      } else if (sortKey === 'assets') {
        cmp = a.assetsCount - b.assetsCount;
      } else if (sortKey === 'lastActivity') {
        const aTime = a.lastActivityAt ? new Date(a.lastActivityAt).getTime() : 0;
        const bTime = b.lastActivityAt ? new Date(b.lastActivityAt).getTime() : 0;
        cmp = aTime - bTime;
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });

    return sorted;
  }, [organisations, searchQuery, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredAndSortedOrgs.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedOrgs = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredAndSortedOrgs.slice(start, start + PAGE_SIZE);
  }, [filteredAndSortedOrgs, safePage]);

  const nearLimitOrganisations = useMemo(() => {
    return organisations
      .map((row) => {
        const org = row.organisation;
        const plan = org.subscriptionPlan || 'starter';
        const limits = getPlanLimits(plan, org.maxAssetsLimit, org.maxUsersLimit);
        const warnings: Array<{ resource: string; used: number; limit: number; pct: number }> = [];

        if (limits.usersLimit !== null && limits.usersLimit > 0) {
          const pct = Math.round((row.membersCount / limits.usersLimit) * 100);
          if (pct >= 75) {
            warnings.push({ resource: 'Users', used: row.membersCount, limit: limits.usersLimit, pct });
          }
        }
        if (limits.assetsLimit !== null && limits.assetsLimit > 0) {
          const pct = Math.round((row.assetsCount / limits.assetsLimit) * 100);
          if (pct >= 75) {
            warnings.push({ resource: 'Assets', used: row.assetsCount, limit: limits.assetsLimit, pct });
          }
        }
        if (limits.branchesLimit !== null && limits.branchesLimit > 0) {
          const pct = Math.round((row.branchesCount / limits.branchesLimit) * 100);
          if (pct >= 75) {
            warnings.push({
              resource: 'Branches',
              used: row.branchesCount,
              limit: limits.branchesLimit,
              pct,
            });
          }
        }

        return { row, warnings };
      })
      .filter((entry) => entry.warnings.length > 0);
  }, [organisations]);

  const activeSupportSessions = useMemo(
    () =>
      supportSessions.filter(
        (s) => s.status === 'active' && new Date(s.expiresAt).getTime() > Date.now()
      ),
    [supportSessions]
  );

  const openStatusActionModal = (row: PlatformOrganisationSummary) => {
    setStatusModalOrg(row);
    setStatusReason('');
    setStatusFormError(null);
  };

  const handleConfirmStatusAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!statusModalOrg) return;
    const trimmed = statusReason.trim();
    if (trimmed.length < 5) {
      setStatusFormError('Please provide a reason of at least 5 characters.');
      return;
    }
    const isCurrentlySuspended = statusModalOrg.organisation.status === 'suspended';
    const nextStatus = isCurrentlySuspended ? 'active' : 'suspended';
    setSubmittingStatus(true);
    setStatusFormError(null);
    const ok = await onSaveOrgGovernance(statusModalOrg.organisation.id, {
      status: nextStatus,
      reason: trimmed,
      suspensionReason: nextStatus === 'suspended' ? trimmed : '',
      subscriptionPlan: statusModalOrg.organisation.subscriptionPlan || 'starter',
      maxAssetsLimit: statusModalOrg.organisation.maxAssetsLimit ?? null,
      maxUsersLimit: statusModalOrg.organisation.maxUsersLimit ?? null,
    });
    setSubmittingStatus(false);
    if (ok) {
      setStatusModalOrg(null);
      setStatusReason('');
    }
  };

  const openPlanModal = (row: PlatformOrganisationSummary) => {
    setPlanModalOrg(row);
    setNextPlanValue(row.organisation.subscriptionPlan || 'starter');
  };

  const handleConfirmPlanChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!planModalOrg) return;
    setUpdatingPlan(true);
    await onUpdatePlan(planModalOrg.organisation.id, nextPlanValue);
    setUpdatingPlan(false);
    setPlanModalOrg(null);
  };

  const latestJob = overview?.recentJobs?.[0] ?? null;
  const planCounts = useMemo(() => {
    const map: Record<string, number> = { starter: 0, professional: 0, enterprise: 0 };
    if (overview?.stats.planBreakdown) {
      for (const [k, v] of Object.entries(overview.stats.planBreakdown)) {
        map[k] = v;
      }
    } else {
      for (const row of organisations) {
        const p = row.organisation.subscriptionPlan || 'starter';
        map[p] = (map[p] || 0) + 1;
      }
    }
    return map;
  }, [overview?.stats.planBreakdown, organisations]);

  return (
    <div className="space-y-6">
      {overview?.health.revocationCheckWarningInProduction && (
        <div
          role="alert"
          className="p-4 rounded-lg bg-amber-500/15 border border-amber-500/45 flex items-start gap-3 text-xs text-amber-100"
        >
          <AlertTriangle className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold text-amber-200">
              Production Security Warning: Token Revocation Check Disabled
            </div>
            <p className="mt-1 text-amber-100/90 leading-relaxed">
              <code className="font-mono">FIREBASE_CHECK_REVOKED</code> is not set to{' '}
              <code className="font-mono">&quot;true&quot;</code> in production. Enable{' '}
              <code className="font-mono">FIREBASE_CHECK_REVOKED=true</code> for full revocation
              enforcement across all sessions.
            </p>
          </div>
        </div>
      )}

      {(overview?.stats.pendingUpgradeRequests ?? 0) > 0 && (
        <div
          role="status"
          className="p-4 rounded-lg bg-amber-500/12 border border-amber-500/40 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-100"
        >
          <div className="flex items-center gap-2.5">
            <Layers className="w-4 h-4 text-amber-300 shrink-0" />
            <span>
              <strong className="text-amber-200 font-semibold">
                {overview!.stats.pendingUpgradeRequests} pending plan upgrade request
                {overview!.stats.pendingUpgradeRequests === 1 ? '' : 's'}
              </strong>{' '}
              awaiting Platform Admin approval or decline.
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigateSection('subscriptions')}
            className="min-h-[36px] px-3 py-1.5 text-xs font-semibold text-[#060D1A] bg-amber-400 hover:bg-amber-300 rounded-md cursor-pointer shrink-0"
          >
            Review Requests →
          </button>
        </div>
      )}

      {/* 1. Summary Cards */}
      <DashboardEntranceSection
        index={0}
        enabled={shouldAnimateEntrance}
        ariaLabelledBy="platform-summary-heading"
        className="space-y-3"
      >
        <div className="flex items-center justify-between">
          <h2 id="platform-summary-heading" className="text-sm font-semibold text-white font-display">
            Platform Summary
          </h2>
          {overview && (
            <span className="text-xs font-mono text-slate-300 tabular-nums">
              Updated {formatDateTime(overview.health.serverTimestamp)}
            </span>
          )}
        </div>

        {overviewError && !overview ? (
          <div className="bg-[#0C182B] border border-slate-800 rounded-lg">
            <SectionErrorBox message={overviewError} onRetry={onRetryCore} />
          </div>
        ) : loadingOverview && !overview ? (
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-3.5" aria-busy="true" aria-label="Loading summary metrics">
            {Array.from({ length: 5 }).map((_, i) => (
              <div
                key={i}
                className="bg-[#0C182B] border border-slate-800 rounded-lg p-3.5 sm:p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <SkeletonShimmer dark className="h-3.5 w-24" />
                  <SkeletonShimmer dark className="h-4 w-4 rounded-sm" />
                </div>
                <SkeletonShimmer dark className="h-7 w-16" />
                <SkeletonShimmer dark className="h-3 w-28" />
              </div>
            ))}
          </div>
        ) : overview ? (
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-3.5">
            <DashboardEntranceCard
              index={0}
              enabled={shouldAnimateEntrance}
              dark
              className="bg-[#0C182B] border border-slate-800 rounded-lg p-3.5 sm:p-4"
            >
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span>Total Organisations</span>
                <Building2 className="w-4 h-4 text-amber-400 shrink-0" />
              </div>
              <div className="mt-2 text-xl sm:text-2xl font-bold font-mono tabular-nums text-white">
                <AnimatedNumber
                  value={overview.stats.totalOrganisations}
                  counterKey="platform:total-orgs"
                  loading={loadingOverview}
                />
              </div>
              <div className="mt-1 text-xs text-slate-300 font-mono tabular-nums">
                {overview.stats.onboardingOrganisations} onboarding
              </div>
            </DashboardEntranceCard>

            <DashboardEntranceCard
              index={1}
              enabled={shouldAnimateEntrance}
              dark
              className="bg-[#0C182B] border border-slate-800 rounded-lg p-3.5 sm:p-4"
            >
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span>Active vs Suspended</span>
                <Activity className="w-4 h-4 text-teal-400 shrink-0" />
              </div>
              <div className="mt-2 flex items-baseline gap-2 font-mono tabular-nums">
                <span className="text-xl sm:text-2xl font-bold text-emerald-300">
                  <AnimatedNumber
                    value={overview.stats.activeOrganisations}
                    counterKey="platform:active-orgs"
                    loading={loadingOverview}
                  />
                </span>
                <span className="text-slate-400 text-sm">/</span>
                <span
                  className={`text-lg sm:text-xl font-bold ${
                    overview.stats.suspendedOrganisations > 0 ? 'text-rose-300' : 'text-slate-200'
                  }`}
                >
                  <AnimatedNumber
                    value={overview.stats.suspendedOrganisations}
                    counterKey="platform:suspended-orgs"
                    loading={loadingOverview}
                    flashTone={overview.stats.suspendedOrganisations > 0 ? 'amber' : 'teal'}
                  />
                </span>
              </div>
              <div className="mt-1 text-xs text-slate-300">Active / Suspended orgs</div>
            </DashboardEntranceCard>

            <DashboardEntranceCard
              index={2}
              enabled={shouldAnimateEntrance}
              dark
              className="bg-[#0C182B] border border-slate-800 rounded-lg p-3.5 sm:p-4"
            >
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span>Total Users</span>
                <Users className="w-4 h-4 text-teal-400 shrink-0" />
              </div>
              <div className="mt-2 text-xl sm:text-2xl font-bold font-mono tabular-nums text-white">
                <AnimatedNumber
                  value={overview.stats.totalUsers}
                  counterKey="platform:total-users"
                  loading={loadingOverview}
                />
              </div>
              <div className="mt-1 text-xs text-slate-300">Registered accounts</div>
            </DashboardEntranceCard>

            <DashboardEntranceCard
              index={3}
              enabled={shouldAnimateEntrance}
              dark
              className="bg-[#0C182B] border border-slate-800 rounded-lg p-3.5 sm:p-4"
            >
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span>Total Assets</span>
                <Package className="w-4 h-4 text-teal-400 shrink-0" />
              </div>
              <div className="mt-2 text-xl sm:text-2xl font-bold font-mono tabular-nums text-white">
                <AnimatedNumber
                  value={overview.stats.totalAssets}
                  counterKey="platform:total-assets"
                  loading={loadingOverview}
                />
              </div>
              <div className="mt-1 text-xs text-slate-300 font-mono tabular-nums">
                {overview.stats.totalWorkOrders.toLocaleString()} work orders
              </div>
            </DashboardEntranceCard>

            <DashboardEntranceCard
              index={4}
              enabled={shouldAnimateEntrance}
              dark
              className="col-span-2 lg:col-span-1 bg-[#0C182B] border border-slate-800 rounded-lg p-3.5 sm:p-4"
            >
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span>Added This Month</span>
                <CalendarPlus className="w-4 h-4 text-amber-400 shrink-0" />
              </div>
              <div className="mt-2 text-xl sm:text-2xl font-bold font-mono tabular-nums text-amber-300">
                <AnimatedNumber
                  value={overview.stats.assetsAddedThisMonth ?? 0}
                  counterKey="platform:assets-this-month"
                  loading={loadingOverview}
                  flashTone="amber"
                />
              </div>
              <div className="mt-1 text-xs text-slate-300">New assets (UTC month)</div>
            </DashboardEntranceCard>
          </div>
        ) : (
          <div className="bg-[#0C182B] border border-slate-800 rounded-lg p-6 text-center text-xs text-slate-300">
            No platform summary telemetry returned.
          </div>
        )}
      </DashboardEntranceSection>

      {/* 2. Organisations Table */}
      <DashboardEntranceSection
        index={1}
        enabled={shouldAnimateEntrance}
        ariaLabelledBy="platform-orgs-heading"
        className="bg-[#0C182B] border border-slate-800 rounded-lg overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-800 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <h2 id="platform-orgs-heading" className="text-sm font-bold text-white font-display">
              Organisations Directory
            </h2>
            <p className="text-xs text-slate-300 mt-0.5">
              Tenant subscriptions, user and asset counts, recent audit activity, and governance actions.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 w-full md:w-auto">
            <div className="relative min-w-0 flex-1 sm:flex-initial">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                aria-label="Search organisations"
                placeholder="Search name, slug, plan, status…"
                className="w-full sm:w-64 min-h-[44px] sm:min-h-0 bg-[#081221] border border-slate-700 rounded-md pl-9 pr-3 py-1.5 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-400"
              />
            </div>
            <button
              type="button"
              onClick={() => onNavigateSection('organisations')}
              className="min-h-[44px] sm:min-h-0 px-3 py-1.5 text-xs font-medium text-amber-300 hover:text-amber-200 border border-amber-500/35 bg-amber-500/10 rounded-md cursor-pointer transition-colors motion-reduce:transition-none"
            >
              Full Tenant Controls →
            </button>
          </div>
        </div>

        {organisationsError ? (
          <SectionErrorBox message={organisationsError} onRetry={onRetryCore} />
        ) : loadingOrganisations && organisations.length === 0 ? (
          <SectionSkeleton rows={4} />
        ) : (
          <>
            {/* Mobile stacked card directory (< md) */}
            <div className="md:hidden divide-y divide-slate-800/80">
              {pagedOrgs.map((row, idx) => {
                const org = row.organisation;
                const isSuspended = org.status === 'suspended';
                return (
                  <AnimatedListRow
                    key={org.id}
                    index={idx}
                    enabled={shouldAnimateEntrance}
                    page={safePage}
                    flashing={changedOrgIds.has(org.id)}
                  >
                    <MobileRecordCard
                      dark
                    code={`${org.slug}${org.country ? ` · ${org.country}` : ''}`}
                    title={org.name}
                    subtitle={
                      <span className="capitalize text-teal-300 font-medium">
                        {org.subscriptionPlan || 'starter'} plan
                      </span>
                    }
                    badge={
                      isSuspended ? (
                        <StatusLabel tone="rose" label="Suspended" icon="bad" />
                      ) : org.status === 'onboarding' ? (
                        <StatusLabel tone="amber" label="Onboarding" icon="warn" />
                      ) : (
                        <StatusLabel tone="emerald" label="Active" icon="ok" />
                      )
                    }
                    summaryFields={[
                      { label: 'Users', value: row.membersCount.toLocaleString() },
                      { label: 'Assets', value: row.assetsCount.toLocaleString() },
                    ]}
                    detailFields={[
                      {
                        label: 'Last Activity',
                        value: row.lastActivityAt ? formatDateTime(row.lastActivityAt) : 'No activity',
                      },
                      { label: 'Branches', value: row.branchesCount },
                      { label: 'Open Work Orders', value: row.openWorkOrdersCount },
                      {
                        label: 'Asset Value',
                        value: `${org.currency} ${row.totalAssetValue.toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}`,
                      },
                    ]}
                    actions={
                      <>
                        <button
                          type="button"
                          onClick={() => setViewOrg(row)}
                          className="min-h-[44px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-200 border border-slate-700 hover:border-slate-500 rounded hover:bg-white/5 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          View
                        </button>
                        <button
                          type="button"
                          onClick={() => openStatusActionModal(row)}
                          className={`min-h-[44px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium border rounded cursor-pointer ${
                            isSuspended
                              ? 'text-emerald-200 border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20'
                              : 'text-rose-200 border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20'
                          }`}
                        >
                          {isSuspended ? 'Reactivate' : 'Suspend'}
                        </button>
                        <button
                          type="button"
                          onClick={() => openPlanModal(row)}
                          className="min-h-[44px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-amber-200 border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 rounded cursor-pointer"
                        >
                          Change Plan
                        </button>
                      </>
                    }
                    />
                  </AnimatedListRow>
                );
              })}
            </div>

            {/* Tablet & desktop table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#081221] border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-300">
                  <tr>
                    <th className="px-4 py-3 font-semibold">
                      <button
                        type="button"
                        onClick={() => handleSort('name')}
                        className="inline-flex items-center gap-1.5 hover:text-white cursor-pointer"
                      >
                        <span>Name</span>
                        {renderSortIcon('name')}
                      </button>
                    </th>
                    <th className="px-4 py-3 font-semibold">
                      <button
                        type="button"
                        onClick={() => handleSort('plan')}
                        className="inline-flex items-center gap-1.5 hover:text-white cursor-pointer"
                      >
                        <span>Plan</span>
                        {renderSortIcon('plan')}
                      </button>
                    </th>
                    <th className="px-4 py-3 font-semibold">
                      <button
                        type="button"
                        onClick={() => handleSort('status')}
                        className="inline-flex items-center gap-1.5 hover:text-white cursor-pointer"
                      >
                        <span>Status</span>
                        {renderSortIcon('status')}
                      </button>
                    </th>
                    <th className="px-4 py-3 font-semibold text-right">
                      <button
                        type="button"
                        onClick={() => handleSort('users')}
                        className="inline-flex items-center justify-end gap-1.5 hover:text-white cursor-pointer"
                      >
                        <span>Users</span>
                        {renderSortIcon('users')}
                      </button>
                    </th>
                    <th className="px-4 py-3 font-semibold text-right">
                      <button
                        type="button"
                        onClick={() => handleSort('assets')}
                        className="inline-flex items-center justify-end gap-1.5 hover:text-white cursor-pointer"
                      >
                        <span>Assets</span>
                        {renderSortIcon('assets')}
                      </button>
                    </th>
                    <th className="px-4 py-3 font-semibold">
                      <button
                        type="button"
                        onClick={() => handleSort('lastActivity')}
                        className="inline-flex items-center gap-1.5 hover:text-white cursor-pointer"
                      >
                        <span>Last Activity</span>
                        {renderSortIcon('lastActivity')}
                      </button>
                    </th>
                    <th className="px-4 py-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {pagedOrgs.map((row, idx) => {
                    const org = row.organisation;
                    const isSuspended = org.status === 'suspended';
                    return (
                      <AnimatedListRow
                        key={org.id}
                        as="tr"
                        index={idx}
                        enabled={shouldAnimateEntrance}
                        page={safePage}
                        flashing={changedOrgIds.has(org.id)}
                        className="hover:bg-[#102038]/55 transition-colors motion-reduce:transition-none"
                      >
                        <td className="px-4 py-3">
                          <div className="font-semibold text-white">{org.name}</div>
                          <div className="text-[11px] font-mono text-slate-300 mt-0.5">
                            {org.slug}
                            {org.country ? ` · ${org.country}` : ''}
                          </div>
                        </td>
                        <td className="px-4 py-3 capitalize font-medium text-teal-300">
                          {org.subscriptionPlan || 'starter'}
                        </td>
                        <td className="px-4 py-3">
                          {isSuspended ? (
                            <StatusLabel tone="rose" label="Suspended" icon="bad" />
                          ) : org.status === 'onboarding' ? (
                            <StatusLabel tone="amber" label="Onboarding" icon="warn" />
                          ) : (
                            <StatusLabel tone="emerald" label="Active" icon="ok" />
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-100">
                          {row.membersCount.toLocaleString()}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-100">
                          {row.assetsCount.toLocaleString()}
                        </td>
                        <td className="px-4 py-3 font-mono text-[11px] text-slate-300 whitespace-nowrap">
                          {row.lastActivityAt ? formatDateTime(row.lastActivityAt) : 'No activity'}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                          <button
                            type="button"
                            onClick={() => setViewOrg(row)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-200 border border-slate-700 hover:border-slate-500 rounded hover:bg-white/5 cursor-pointer"
                          >
                            <Eye className="w-3 h-3" />
                            View
                          </button>
                          <button
                            type="button"
                            onClick={() => openStatusActionModal(row)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium border rounded cursor-pointer ${
                              isSuspended
                                ? 'text-emerald-200 border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20'
                                : 'text-rose-200 border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20'
                            }`}
                          >
                            {isSuspended ? 'Reactivate' : 'Suspend'}
                          </button>
                          <button
                            type="button"
                            onClick={() => openPlanModal(row)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-amber-200 border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 rounded cursor-pointer"
                          >
                            Change Plan
                          </button>
                        </td>
                      </AnimatedListRow>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {filteredAndSortedOrgs.length === 0 ? (
              <div className="py-10 px-4 text-center text-xs text-slate-300">
                {organisations.length === 0
                  ? 'No organisations have been created yet.'
                  : 'No organisations match your search filter.'}
              </div>
            ) : (
              <div className="px-4 sm:px-5 py-3 border-t border-slate-800 bg-[#081221] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-slate-300">
                <div className="font-mono tabular-nums">
                  Showing {(safePage - 1) * PAGE_SIZE + 1}–
                  {Math.min(safePage * PAGE_SIZE, filteredAndSortedOrgs.length)} of{' '}
                  {filteredAndSortedOrgs.length} organisations
                </div>
                <div className="flex items-center justify-between sm:justify-end gap-2">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1 px-3 py-1.5 border border-slate-700 rounded text-slate-200 hover:bg-white/5 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Previous
                  </button>
                  <span className="font-mono tabular-nums px-2">
                    Page {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1 px-3 py-1.5 border border-slate-700 rounded text-slate-200 hover:bg-white/5 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                  >
                    Next
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </DashboardEntranceSection>

      {/* 3. Subscription & Usage + 4. System Health */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Subscription & Usage */}
        <DashboardEntranceSection
          index={2}
          enabled={shouldAnimateEntrance}
          ariaLabelledBy="platform-sub-usage-heading"
          className="bg-[#0C182B] border border-slate-800 rounded-lg overflow-hidden flex flex-col"
        >
          <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-amber-400" />
              <h2 id="platform-sub-usage-heading" className="text-sm font-bold text-white font-display">
                Subscription &amp; Usage
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigateSection('subscriptions')}
              className="text-xs text-amber-300 hover:underline cursor-pointer"
            >
              Manage Subscriptions →
            </button>
          </div>

          {overviewError && !overview ? (
            <SectionErrorBox message={overviewError} onRetry={onRetryCore} />
          ) : loadingOverview || loadingOrganisations ? (
            <SectionSkeleton rows={3} />
          ) : (
            <div className="p-4 sm:p-5 space-y-5 flex-1">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
                {SUBSCRIPTION_PLANS.map((plan) => {
                  const cnt = planCounts[plan.value] || 0;
                  return (
                    <div
                      key={plan.value}
                      className="bg-[#081221] border border-slate-800 rounded-md p-3 transition-transform duration-150 ease-out hover:-translate-y-0.5 hover:border-teal-500/40"
                    >
                      <div className="text-xs font-medium text-slate-300">{plan.label}</div>
                      <div className="mt-1 text-xl font-bold font-mono tabular-nums text-white">
                        <AnimatedNumber
                          value={cnt}
                          counterKey={`platform:plan:${plan.value}`}
                          loading={loadingOverview || loadingOrganisations}
                        />
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-400">{plan.assetLimit}</div>
                    </div>
                  );
                })}
              </div>

              <div className="bg-[#081221] border border-slate-800 rounded-md p-3.5">
                <Suspense
                  fallback={
                    <div className="flex items-center gap-4">
                      <SkeletonShimmer dark className="w-24 h-24 rounded-full shrink-0" />
                      <div className="flex-1 space-y-2">
                        <SkeletonShimmer dark className="h-4 w-full" />
                        <SkeletonShimmer dark className="h-4 w-full" />
                        <SkeletonShimmer dark className="h-4 w-full" />
                      </div>
                    </div>
                  }
                >
                  <LazyAnimatedPlanDonut
                    planBreakdown={planCounts}
                    totalOrganisations={
                      overview?.stats.totalOrganisations ?? organisations.length
                    }
                  />
                </Suspense>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-white">
                    Organisations Near Plan Limits (&ge;75%)
                  </span>
                  <span className="font-mono text-[11px] text-slate-300">
                    Storage telemetry: Not configured
                  </span>
                </div>

                {nearLimitOrganisations.length === 0 ? (
                  <div className="bg-[#081221] border border-slate-800 rounded-md p-4 text-xs text-slate-300 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>No organisations are currently approaching their user, asset, or branch limits.</span>
                  </div>
                ) : (
                  <div className="space-y-2 max-h-56 overflow-y-auto">
                    {nearLimitOrganisations.map(({ row, warnings }) => (
                      <div
                        key={row.organisation.id}
                        className="bg-[#081221] border border-slate-800 rounded-md p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-white">
                            {row.organisation.name}
                          </span>
                          <span className="capitalize font-mono text-[11px] text-amber-300">
                            {row.organisation.subscriptionPlan}
                          </span>
                        </div>
                        <div className="space-y-1.5 text-[11px] font-mono tabular-nums text-slate-200">
                          {warnings.map((w) => (
                            <div key={w.resource} className="space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span>{w.resource}</span>
                                <strong className={w.pct >= 95 ? 'text-rose-300' : 'text-amber-300'}>
                                  {w.used}/{w.limit} ({w.pct}%)
                                </strong>
                              </div>
                              <AnimatedProgressBar
                                pct={w.pct}
                                tone={w.pct >= 95 ? 'rose' : 'amber'}
                                limitAlert={w.pct >= 80}
                                heightClass="h-1.5"
                                trackClass="bg-slate-800"
                              />
                            </div>
                          ))}
                          <div className="text-slate-400">Storage: Not configured</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </DashboardEntranceSection>

        {/* System Health */}
        <DashboardEntranceSection
          index={3}
          enabled={shouldAnimateEntrance}
          ariaLabelledBy="platform-health-heading"
          className="bg-[#0C182B] border border-slate-800 rounded-lg overflow-hidden flex flex-col"
        >
          <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Server className="w-4 h-4 text-teal-400" />
              <h2 id="platform-health-heading" className="text-sm font-bold text-white font-display">
                System Health
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigateSection('infrastructure')}
              className="text-xs text-amber-300 hover:underline cursor-pointer"
            >
              Diagnostics →
            </button>
          </div>

          {overviewError && !overview ? (
            <SectionErrorBox message={overviewError} onRetry={onRetryCore} />
          ) : loadingOverview && !overview ? (
            <SectionSkeleton rows={4} />
          ) : overview ? (
            <div className="p-5 divide-y divide-slate-800/80 text-xs flex-1">
              <div className="pb-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-slate-200">
                  <Activity className="w-4 h-4 text-teal-400 shrink-0" />
                  <span>API Service</span>
                </div>
                <div className="text-right font-mono tabular-nums">
                  <StatusLabel
                    tone={
                      overview.apiTelemetry && overview.apiTelemetry.status5xx > 0 ? 'amber' : 'emerald'
                    }
                    label={
                      overview.apiTelemetry?.availabilityPercent != null
                        ? `${overview.apiTelemetry.availabilityPercent}% availability`
                        : 'Operational'
                    }
                    icon="ok"
                    heartbeat={!(overview.apiTelemetry && overview.apiTelemetry.status5xx > 0)}
                    pulseDot={Boolean(overview.apiTelemetry && overview.apiTelemetry.status5xx > 0)}
                  />
                  {overview.apiTelemetry && (
                    <div className="text-[11px] text-slate-300 mt-1">
                      {overview.apiTelemetry.totalRequests} reqs · avg{' '}
                      {overview.apiTelemetry.avgLatencyMs}ms
                    </div>
                  )}
                </div>
              </div>

              <div className="py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-slate-200">
                  <Database className="w-4 h-4 text-teal-400 shrink-0" />
                  <span>PostgreSQL Database</span>
                </div>
                <div className="text-right font-mono tabular-nums">
                  <StatusLabel
                    tone={overview.health.databaseStatus === 'healthy' ? 'emerald' : 'rose'}
                    label={
                      overview.health.databaseStatus === 'healthy' ? 'Healthy' : 'Degraded'
                    }
                    icon={overview.health.databaseStatus === 'healthy' ? 'ok' : 'bad'}
                    heartbeat={overview.health.databaseStatus === 'healthy'}
                    pulseDot={overview.health.databaseStatus !== 'healthy'}
                  />
                  <div className="text-[11px] text-slate-300 mt-1">
                    Latency {overview.health.databaseLatencyMs} ms
                  </div>
                </div>
              </div>

              <div className="py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-slate-200">
                  <Play className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>Background Jobs</span>
                </div>
                <div className="text-right">
                  {latestJob ? (
                    <>
                      <StatusLabel
                        tone={
                          latestJob.status === 'failed'
                            ? 'rose'
                            : latestJob.status === 'warning'
                            ? 'amber'
                            : 'emerald'
                        }
                        label={`${latestJob.jobType} (${latestJob.status})`}
                        icon={latestJob.status === 'failed' ? 'bad' : 'ok'}
                        heartbeat={latestJob.status !== 'failed' && latestJob.status !== 'warning'}
                        pulseDot={latestJob.status === 'failed' || latestJob.status === 'warning'}
                      />
                      <div className="text-[11px] font-mono text-slate-300 mt-1">
                        {formatDateTime(latestJob.createdAt)}
                      </div>
                    </>
                  ) : (
                    <span className="text-slate-300 font-mono">No jobs recorded</span>
                  )}
                </div>
              </div>

              <div className="py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-slate-200">
                  <HardDrive className="w-4 h-4 text-slate-300 shrink-0" />
                  <span>Last Backup Status</span>
                </div>
                <div className="text-right">
                  <StatusLabel
                    tone={overview.health.backups?.configured ? 'emerald' : 'slate'}
                    label={
                      overview.health.backups?.lastBackupAt
                        ? formatDateTime(overview.health.backups.lastBackupAt)
                        : overview.health.backups?.statusLabel || 'Not configured'
                    }
                    icon={overview.health.backups?.configured ? 'ok' : 'info'}
                  />
                </div>
              </div>

              <div className="pt-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-slate-200">
                  <ShieldCheck className="w-4 h-4 text-teal-400 shrink-0" />
                  <span>Token Revocation Check</span>
                </div>
                <div className="text-right">
                  <StatusLabel
                    tone={overview.health.firebaseTokenRevocationChecked ? 'emerald' : 'amber'}
                    label={
                      overview.health.firebaseTokenRevocationChecked
                        ? 'Enabled'
                        : overview.health.revocationCheckWarningInProduction
                        ? 'Disabled (Production Warning)'
                        : 'Disabled'
                    }
                    icon={overview.health.firebaseTokenRevocationChecked ? 'ok' : 'warn'}
                    heartbeat={Boolean(overview.health.firebaseTokenRevocationChecked)}
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="p-6 text-center text-xs text-slate-300">
              System health data unavailable.
            </div>
          )}
        </DashboardEntranceSection>
      </div>

      {/* 5. Recent Platform Audit Log + 6. Support Access & 7. Ownership/Recovery */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Recent Platform Audit Log (Last 20 entries) */}
        <DashboardEntranceSection
          index={4}
          enabled={shouldAnimateEntrance}
          ariaLabelledBy="platform-recent-audit-heading"
          className="lg:col-span-2 bg-[#0C182B] border border-slate-800 rounded-lg overflow-hidden"
        >
          <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-amber-400" />
              <h2 id="platform-recent-audit-heading" className="text-sm font-bold text-white font-display">
                Recent Platform Audit Log (Last 20)
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigateSection('audit_logs')}
              className="text-xs text-amber-300 hover:underline cursor-pointer shrink-0"
            >
              View Full Audit Log →
            </button>
          </div>

          {auditLogsError ? (
            <SectionErrorBox message={auditLogsError} onRetry={onRetryAuditLogs} />
          ) : loadingAuditLogs && recentAuditLogs.length === 0 ? (
            <SectionSkeleton rows={5} />
          ) : recentAuditLogs.length === 0 ? (
            <div className="py-10 px-4 text-center text-xs text-slate-300">
              No platform audit log entries recorded yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-800/80 max-h-[420px] overflow-y-auto">
              {recentAuditLogs.slice(0, 20).map((entry, idx) => (
                <AnimatedListRow
                  key={entry.id}
                  index={idx}
                  enabled={shouldAnimateEntrance}
                  className="px-5 py-3 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 text-xs hover:bg-[#102038]/40"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] text-amber-300">{entry.action}</span>
                      <span className="text-slate-500">·</span>
                      <span className="font-mono text-[11px] text-slate-300">
                        {entry.actorEmail}
                      </span>
                    </div>
                    <div className="text-slate-100">{entry.summary}</div>
                    {entry.reason && (
                      <div className="text-[11px] text-slate-300">Reason: {entry.reason}</div>
                    )}
                  </div>
                  <div className="text-[11px] font-mono text-slate-300 whitespace-nowrap shrink-0">
                    {formatDateTime(entry.createdAt)}
                  </div>
                </AnimatedListRow>
              ))}
            </div>
          )}
        </DashboardEntranceSection>

        {/* Right Column: 6. Support Access + 7. Ownership and Recovery */}
        <div className="space-y-5">
          {/* Support Access */}
          <DashboardEntranceSection
            index={5}
            enabled={shouldAnimateEntrance}
            ariaLabelledBy="platform-support-access-heading"
            className="bg-[#0C182B] border border-slate-800 rounded-lg overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-teal-400" />
                <h2 id="platform-support-access-heading" className="text-sm font-bold text-white font-display">
                  Support Access
                </h2>
              </div>
              <span className="font-mono text-xs tabular-nums text-slate-300">
                {activeSupportSessions.length} active
              </span>
            </div>

            {supportSessionsError ? (
              <SectionErrorBox message={supportSessionsError} onRetry={onRetryCore} />
            ) : loadingSupportSessions && supportSessions.length === 0 ? (
              <SectionSkeleton rows={2} />
            ) : activeSupportSessions.length === 0 ? (
              <div className="p-5 text-center space-y-2 text-xs text-slate-300">
                <div>No active Support Access sessions.</div>
                <button
                  type="button"
                  onClick={() => onNavigateSection('organisations')}
                  className="text-amber-300 hover:underline cursor-pointer"
                >
                  Open Organisation Management to start a session →
                </button>
              </div>
            ) : (
              <div className="p-4 space-y-2.5">
                {activeSupportSessions.map((session) => {
                  const targetOrg = organisations.find(
                    (o) => o.organisation.id === session.organisationId
                  );
                  return (
                    <div
                      key={session.id}
                      className="bg-[#081221] border border-slate-800 rounded-md p-3 space-y-2 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-semibold text-white">
                          {targetOrg?.organisation.name || `Organisation #${session.organisationId}`}
                        </div>
                        <span className="font-mono text-[11px] text-amber-300 whitespace-nowrap">
                          Expires {formatDateTime(session.expiresAt)}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-300">Reason: {session.reason}</div>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => onInspectSupportSession(session.id)}
                          className="min-h-[44px] sm:min-h-0 px-3 py-1.5 text-xs sm:text-[11px] font-medium text-teal-200 border border-teal-500/40 rounded hover:bg-teal-500/15 cursor-pointer"
                        >
                          Inspect
                        </button>
                        <button
                          type="button"
                          onClick={() => onEndSupportSession(session.id)}
                          className="min-h-[44px] sm:min-h-0 px-3 py-1.5 text-xs sm:text-[11px] font-medium text-rose-200 border border-rose-500/40 rounded hover:bg-rose-500/15 cursor-pointer"
                        >
                          End Session
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </DashboardEntranceSection>

          {/* Ownership and Recovery */}
          <DashboardEntranceSection
            index={6}
            enabled={shouldAnimateEntrance}
            ariaLabelledBy="platform-recovery-heading"
            className="bg-[#0C182B] border border-slate-800 rounded-lg overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-amber-400" />
                <h2 id="platform-recovery-heading" className="text-sm font-bold text-white font-display">
                  Ownership &amp; Recovery
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigateSection('users')}
                className="text-xs text-amber-300 hover:underline cursor-pointer"
              >
                Access Control →
              </button>
            </div>

            {overviewError && !overview ? (
              <SectionErrorBox message={overviewError} onRetry={onRetryCore} />
            ) : loadingOverview && !overview ? (
              <SectionSkeleton rows={3} />
            ) : overview?.recoveryStatus ? (
              <div className="p-5 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-200">Recovery Email</span>
                  <StatusLabel
                    tone={overview.recoveryStatus.recoveryEmailConfigured ? 'emerald' : 'amber'}
                    label={
                      overview.recoveryStatus.recoveryEmailConfigured
                        ? 'Configured'
                        : 'Not configured'
                    }
                    icon={overview.recoveryStatus.recoveryEmailConfigured ? 'ok' : 'warn'}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-200">Recovery Code</span>
                  <StatusLabel
                    tone={overview.recoveryStatus.recoveryCodeConfigured ? 'emerald' : 'slate'}
                    label={
                      overview.recoveryStatus.recoveryCodeConfigured
                        ? 'Configured'
                        : 'Not configured'
                    }
                    icon={overview.recoveryStatus.recoveryCodeConfigured ? 'ok' : 'info'}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-200">Bootstrap Identity</span>
                  <StatusLabel
                    tone={overview.recoveryStatus.bootstrapEmailConfigured ? 'emerald' : 'slate'}
                    label={
                      overview.recoveryStatus.bootstrapEmailConfigured
                        ? 'Configured'
                        : 'Not configured'
                    }
                    icon={overview.recoveryStatus.bootstrapEmailConfigured ? 'ok' : 'info'}
                  />
                </div>
                <p className="pt-2 border-t border-slate-800 text-[11px] text-slate-300 leading-relaxed">
                  Configuration flags only. Secret values and recovery credentials are never exposed.
                </p>
              </div>
            ) : (
              <div className="p-5 text-center text-xs text-slate-300">
                Recovery configuration status unavailable.
              </div>
            )}
          </DashboardEntranceSection>
        </div>
      </div>

      {/* View Organisation Detail Modal */}
      {viewOrg && (
        <ResponsiveModal
          dark
          onClose={() => setViewOrg(null)}
          title={viewOrg.organisation.name}
          subtitle={`${viewOrg.organisation.slug} · ${viewOrg.organisation.type}`}
          maxWidthClass="sm:max-w-lg"
        >
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-[#081221] border border-slate-800 rounded-md p-3.5">
              <div>
                <div className="text-[11px] text-slate-300">Status</div>
                <div className="mt-1 font-semibold capitalize text-white">
                  {viewOrg.organisation.status || 'active'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-300">Plan</div>
                <div className="mt-1 font-semibold capitalize text-teal-300">
                  {viewOrg.organisation.subscriptionPlan || 'starter'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-300">Users</div>
                <div className="mt-1 font-mono tabular-nums font-semibold text-white">
                  {viewOrg.membersCount}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-300">Assets</div>
                <div className="mt-1 font-mono tabular-nums font-semibold text-white">
                  {viewOrg.assetsCount}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-300">Branches</div>
                <div className="mt-1 font-mono tabular-nums font-semibold text-white">
                  {viewOrg.branchesCount}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-300">Asset Value</div>
                <div className="mt-1 font-mono tabular-nums font-semibold text-white">
                  {viewOrg.organisation.currency}{' '}
                  {viewOrg.totalAssetValue.toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </div>
              </div>
            </div>

            <div className="space-y-1.5 text-slate-200">
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Last Audit Activity</span>
                <span className="font-mono text-right">
                  {viewOrg.lastActivityAt ? formatDateTime(viewOrg.lastActivityAt) : 'No activity'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-300">Open Work Orders</span>
                <span className="font-mono tabular-nums">{viewOrg.openWorkOrdersCount}</span>
              </div>
              {viewOrg.organisation.suspensionReason && (
                <div className="p-2.5 rounded bg-rose-500/10 border border-rose-500/30 text-rose-200">
                  Suspension reason: {viewOrg.organisation.suspensionReason}
                </div>
              )}
            </div>

            <div className="sticky bottom-0 -mx-4 sm:-mx-6 px-4 sm:px-6 py-3 bg-[#081221] border-t border-slate-800 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <button
                type="button"
                onClick={() => setViewOrg(null)}
                className="min-h-[44px] sm:min-h-0 px-3.5 py-2 text-xs font-medium text-slate-200 border border-slate-700 rounded-md hover:bg-slate-800 cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  setViewOrg(null);
                  onNavigateSection('organisations');
                }}
                className="min-h-[44px] sm:min-h-0 px-3.5 py-2 text-xs font-medium text-amber-300 border border-amber-500/40 rounded-md hover:bg-amber-500/10 cursor-pointer"
              >
                Open in Organisation Management
              </button>
            </div>
          </div>
        </ResponsiveModal>
      )}

      {/* Suspend / Reactivate Organisation Modal (Reason Required) */}
      {statusModalOrg && (
        <ResponsiveModal
          dark
          onClose={() => setStatusModalOrg(null)}
          title={
            statusModalOrg.organisation.status === 'suspended'
              ? 'Reactivate Organisation'
              : 'Suspend Organisation'
          }
          maxWidthClass="sm:max-w-md"
        >
          <form onSubmit={handleConfirmStatusAction} className="space-y-4 text-xs">
            <p className="text-slate-200 leading-relaxed">
              {statusModalOrg.organisation.status === 'suspended'
                ? `Restore workspace access for "${statusModalOrg.organisation.name}".`
                : `Lock workspace access for "${statusModalOrg.organisation.name}". Organisation users will see the suspension notice.`}
            </p>

            <div>
              <label
                htmlFor="platform-org-status-reason"
                className="block font-medium text-amber-300 mb-1"
              >
                Reason * (minimum 5 characters)
              </label>
              <input
                id="platform-org-status-reason"
                type="text"
                required
                minLength={5}
                maxLength={300}
                value={statusReason}
                onChange={(e) => setStatusReason(e.target.value)}
                placeholder="Enter governance reason for the audit log…"
                className="w-full min-h-[44px] sm:min-h-0 bg-[#081221] border border-slate-700 rounded-md px-3 py-2 text-white focus:outline-none focus:border-amber-400"
              />
            </div>

            {statusFormError && (
              <div className="p-2.5 rounded bg-rose-500/15 border border-rose-500/35 text-rose-200">
                {statusFormError}
              </div>
            )}

            <div className="sticky bottom-0 -mx-4 sm:-mx-6 px-4 sm:px-6 py-3 bg-[#081221] border-t border-slate-800 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <button
                type="button"
                onClick={() => setStatusModalOrg(null)}
                className="min-h-[44px] sm:min-h-0 px-4 py-2 font-medium text-slate-300 border border-slate-700 rounded-md hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingStatus}
                className={`min-h-[44px] sm:min-h-0 px-4 py-2 font-semibold rounded-md disabled:opacity-50 cursor-pointer ${
                  statusModalOrg.organisation.status === 'suspended'
                    ? 'bg-emerald-500 hover:bg-emerald-400 text-[#060D1A]'
                    : 'bg-rose-600 hover:bg-rose-500 text-white'
                }`}
              >
                {submittingStatus
                  ? 'Saving…'
                  : statusModalOrg.organisation.status === 'suspended'
                  ? 'Confirm Reactivation'
                  : 'Confirm Suspension'}
              </button>
            </div>
          </form>
        </ResponsiveModal>
      )}

      {/* Change Plan Modal */}
      {planModalOrg && (
        <ResponsiveModal
          dark
          onClose={() => setPlanModalOrg(null)}
          title="Change Subscription Plan"
          subtitle={planModalOrg.organisation.name}
          maxWidthClass="sm:max-w-md"
        >
          <form onSubmit={handleConfirmPlanChange} className="space-y-4 text-xs">
            <div className="text-slate-200">
              Organisation:{' '}
              <strong className="text-white">{planModalOrg.organisation.name}</strong>
            </div>
            <div>
              <label
                htmlFor="platform-org-plan-select"
                className="block font-medium text-slate-200 mb-1"
              >
                Subscription Tier
              </label>
              <select
                id="platform-org-plan-select"
                value={nextPlanValue}
                onChange={(e) => setNextPlanValue(e.target.value)}
                className="w-full min-h-[44px] sm:min-h-0 bg-[#081221] border border-slate-700 rounded-md px-3 py-2 text-white focus:outline-none focus:border-amber-400"
              >
                {SUBSCRIPTION_PLANS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label} — {p.assetLimit} ({p.branchLimit})
                  </option>
                ))}
              </select>
            </div>

            <div className="sticky bottom-0 -mx-4 sm:-mx-6 px-4 sm:px-6 py-3 bg-[#081221] border-t border-slate-800 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <button
                type="button"
                onClick={() => setPlanModalOrg(null)}
                className="min-h-[44px] sm:min-h-0 px-4 py-2 font-medium text-slate-300 border border-slate-700 rounded-md hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={updatingPlan}
                className="min-h-[44px] sm:min-h-0 px-4 py-2 font-semibold bg-amber-400 hover:bg-amber-300 text-[#060D1A] rounded-md disabled:opacity-50 cursor-pointer"
              >
                {updatingPlan ? 'Updating…' : 'Update Plan'}
              </button>
            </div>
          </form>
        </ResponsiveModal>
      )}

      {/* Support Access Inspection Snapshot Modal on Home */}
      {activeSupportInspection && (
        <ResponsiveModal
          dark
          onClose={onClearSupportInspection}
          title={activeSupportInspection.organisation.name}
          subtitle={`SUPPORT ACCESS SESSION #${activeSupportInspection.session.id} (READ-ONLY)`}
          maxWidthClass="sm:max-w-2xl"
        >
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-3 gap-3 bg-[#081221] border border-slate-800 rounded-md p-3.5">
              <div>
                <div className="text-[11px] text-slate-300">Assets</div>
                <div className="font-mono tabular-nums text-white font-bold mt-0.5">
                  {activeSupportInspection.metrics.assetsCount}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-300">Users</div>
                <div className="font-mono tabular-nums text-white font-bold mt-0.5">
                  {activeSupportInspection.metrics.membersCount}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-300">Open Work Orders</div>
                <div className="font-mono tabular-nums text-white font-bold mt-0.5">
                  {activeSupportInspection.metrics.openWorkOrdersCount}
                </div>
              </div>
            </div>

            <div className="border border-slate-800 rounded-md overflow-hidden">
              <div className="px-4 py-2 bg-[#081221] border-b border-slate-800 font-semibold text-white">
                Recent Assets Sample
              </div>
              <div className="divide-y divide-slate-800/80 max-h-56 overflow-y-auto">
                {activeSupportInspection.recentAssets.length === 0 ? (
                  <div className="p-4 text-center text-slate-300">No assets recorded.</div>
                ) : (
                  activeSupportInspection.recentAssets.map((a) => (
                    <div key={a.id} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-mono text-teal-300 mr-2">{a.assetCode}</span>
                        <span className="text-white break-words">{a.name}</span>
                      </div>
                      <span className="font-mono text-[11px] text-slate-300 shrink-0">
                        {a.status} · {a.condition}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="sticky bottom-0 -mx-4 sm:-mx-6 px-4 sm:px-6 py-3 bg-[#081221] border-t border-slate-800 flex justify-end">
              <button
                type="button"
                onClick={onClearSupportInspection}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-2 text-xs font-medium text-slate-200 border border-slate-700 rounded-md hover:bg-slate-800 cursor-pointer"
              >
                Close Snapshot
              </button>
            </div>
          </div>
        </ResponsiveModal>
      )}
    </div>
  );
};
