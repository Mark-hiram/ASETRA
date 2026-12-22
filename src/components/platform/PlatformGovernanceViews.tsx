import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Building2,
  CheckCircle2,
  Clock,
  FileText,
  Filter,
  History,
  KeyRound,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Trash2,
} from 'lucide-react';
import {
  ALLOWED_INVOICE_CURRENCIES,
  BILLING_CYCLES,
  INVOICE_PAYMENT_METHODS,
  INVOICE_STATUSES,
  ORGANISATION_STATUSES,
  ORGANISATION_TYPES,
  SUBSCRIPTION_PLANS,
  SUBSCRIPTION_STATUSES,
  convertUsdCentsToCurrencyCents,
  formatAmountInputValue,
  formatCentsUsd,
  formatFxBreakdownLine,
  formatRateDateLabel,
  formatStorageBytes,
  getCurrencyDecimals,
  getPaymentMethodLabel,
  getRoleLabel,
  isExchangeRateStale,
} from '../../shared/asetra';
import type {
  BillingCycleType,
  EditManualInvoiceInput,
  InvoiceRevisionItem,
  InvoiceStatusType,
  PlatformAuditLogRecord,
  PlatformBillingOverviewPayload,
  PlatformBillingTenantRow,
  PlatformExchangeRateItem,
  PlatformOrganisationSummary,
  PlatformSecurityPayload,
  PlatformSupportInspectionPayload,
  PlatformSupportSessionRecord,
  PlatformUsersPayload,
  SubscriptionInvoiceItem,
  SubscriptionStatusType,
  SubscriptionUpgradeRequestItem,
} from '../../types/client';
import { MobileFilterSheet, MobileRecordCard, ResponsiveModal } from '../MobilePrimitives';
import {
  EmptyStateRow,
  QuotaMeter,
  StatusLabel,
  formatDateTime,
} from './PlatformVisuals';

function effectiveLimit(plan: string, custom: number | null, kind: 'assets' | 'users'): number | null {
  if (custom != null) return custom;
  if (plan === 'enterprise') return null;
  if (plan === 'professional') return kind === 'assets' ? 10000 : 100;
  return kind === 'assets' ? 500 : 10;
}

/* ============================================================================
   2. Organisation Management
   ============================================================================ */
export interface CreatePlatformOrgInput {
  name: string;
  type: string;
  country: string;
  currency: string;
  assetIdPrefix: string;
  subscriptionPlan: string;
  adminEmail: string;
  seedStarterStructure: boolean;
  reason: string;
}

export const OrganisationsSection: React.FC<{
  organisations: PlatformOrganisationSummary[];
  supportSessions: PlatformSupportSessionRecord[];
  activeSupportInspection: PlatformSupportInspectionPayload | null;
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
  onCreateOrganisation: (payload: CreatePlatformOrgInput) => Promise<boolean>;
  onDeleteOrganisation: (
    orgId: number,
    payload: { confirmName: string; reason: string }
  ) => Promise<boolean>;
  onStartSupportSession: (payload: {
    organisationId: number;
    reason: string;
    durationMinutes: number;
  }) => Promise<boolean>;
  onInspectSupportSession: (sessionId: number) => Promise<boolean>;
  onEndSupportSession: (sessionId: number) => Promise<boolean>;
  onClearSupportInspection: () => void;
}> = ({
  organisations,
  supportSessions,
  activeSupportInspection,
  onSaveOrgGovernance,
  onCreateOrganisation,
  onDeleteOrganisation,
  onStartSupportSession,
  onInspectSupportSession,
  onEndSupportSession,
  onClearSupportInspection,
}) => {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [planFilter, setPlanFilter] = useState('all');
  const [selectedRow, setSelectedRow] = useState<PlatformOrganisationSummary | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [form, setForm] = useState({
    status: 'active',
    reason: '',
    suspensionReason: '',
    subscriptionPlan: 'starter',
    maxAssetsLimit: '',
    maxUsersLimit: '',
  });

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creatingOrg, setCreatingOrg] = useState(false);
  const [createForm, setCreateForm] = useState<CreatePlatformOrgInput>({
    name: '',
    type: 'company',
    country: '',
    currency: 'USD',
    assetIdPrefix: 'AST',
    subscriptionPlan: 'starter',
    adminEmail: '',
    seedStarterStructure: true,
    reason: 'Platform administrator tenant provisioning',
  });

  const [deleteTarget, setDeleteTarget] = useState<PlatformOrganisationSummary | null>(null);
  const [deleteConfirmName, setDeleteConfirmName] = useState('');
  const [deleteReason, setDeleteReason] = useState('');
  const [deletingOrg, setDeletingOrg] = useState(false);

  const [supportTarget, setSupportTarget] = useState<PlatformOrganisationSummary | null>(null);
  const [supportReason, setSupportReason] = useState('');
  const [supportDuration, setSupportDuration] = useState(30);
  const [startingSupport, setStartingSupport] = useState(false);

  const openGovernanceDrawer = (row: PlatformOrganisationSummary) => {
    setSelectedRow(row);
    setFormError(null);
    setForm({
      status: row.organisation.status || 'active',
      reason: '',
      suspensionReason: row.organisation.suspensionReason || '',
      subscriptionPlan: row.organisation.subscriptionPlan || 'starter',
      maxAssetsLimit:
        row.organisation.maxAssetsLimit != null ? String(row.organisation.maxAssetsLimit) : '',
      maxUsersLimit:
        row.organisation.maxUsersLimit != null ? String(row.organisation.maxUsersLimit) : '',
    });
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return organisations.filter((row) => {
      if (statusFilter !== 'all' && row.organisation.status !== statusFilter) return false;
      if (planFilter !== 'all' && row.organisation.subscriptionPlan !== planFilter) return false;
      if (!q) return true;
      return (
        row.organisation.name.toLowerCase().includes(q) ||
        row.organisation.slug.toLowerCase().includes(q) ||
        row.organisation.email.toLowerCase().includes(q) ||
        row.organisation.country.toLowerCase().includes(q)
      );
    });
  }, [organisations, query, statusFilter, planFilter]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRow) return;
    const isSuspending = form.status === 'suspended';
    const isReactivating =
      selectedRow.organisation.status === 'suspended' && form.status === 'active';
    const effectiveReason = (form.reason || form.suspensionReason).trim();

    if ((isSuspending || isReactivating) && effectiveReason.length < 5) {
      setFormError(
        `A written justification (minimum 5 characters) is required when ${
          isSuspending ? 'suspending' : 'reactivating'
        } an organisation.`
      );
      return;
    }

    setFormError(null);
    setSaving(true);
    const ok = await onSaveOrgGovernance(selectedRow.organisation.id, {
      status: form.status,
      reason: effectiveReason,
      suspensionReason: isSuspending ? form.suspensionReason.trim() || effectiveReason : '',
      subscriptionPlan: form.subscriptionPlan,
      maxAssetsLimit: form.maxAssetsLimit.trim() ? Number(form.maxAssetsLimit) : null,
      maxUsersLimit: form.maxUsersLimit.trim() ? Number(form.maxUsersLimit) : null,
    });
    setSaving(false);
    if (ok) setSelectedRow(null);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingOrg(true);
    const ok = await onCreateOrganisation(createForm);
    setCreatingOrg(false);
    if (ok) {
      setShowCreateModal(false);
      setCreateForm({
        name: '',
        type: 'company',
        country: '',
        currency: 'USD',
        assetIdPrefix: 'AST',
        subscriptionPlan: 'starter',
        adminEmail: '',
        seedStarterStructure: true,
        reason: 'Platform administrator tenant provisioning',
      });
    }
  };

  const handleDeleteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteTarget) return;
    setDeletingOrg(true);
    const ok = await onDeleteOrganisation(deleteTarget.organisation.id, {
      confirmName: deleteConfirmName.trim(),
      reason: deleteReason.trim(),
    });
    setDeletingOrg(false);
    if (ok) {
      setDeleteTarget(null);
      setDeleteConfirmName('');
      setDeleteReason('');
      setSelectedRow(null);
    }
  };

  const handleStartSupport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supportTarget) return;
    setStartingSupport(true);
    const ok = await onStartSupportSession({
      organisationId: supportTarget.organisation.id,
      reason: supportReason.trim(),
      durationMinutes: supportDuration,
    });
    setStartingSupport(false);
    if (ok) {
      setSupportTarget(null);
      setSupportReason('');
    }
  };

  const activeSupportSessions = supportSessions.filter(
    (s) => s.status === 'active' && new Date(s.expiresAt).getTime() > Date.now()
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 bg-[#0C182B] border border-slate-800 rounded-lg p-4">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 flex-1">
          <div className="relative flex-1 min-w-0 sm:max-w-sm">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search organisation, slug, country, email…"
              className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md pl-9 pr-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-teal-400"
            />
          </div>
          <MobileFilterSheet
            dark
            title="Filter Organisations"
            activeFilterCount={(statusFilter !== 'all' ? 1 : 0) + (planFilter !== 'all' ? 1 : 0)}
            onReset={() => {
              setStatusFilter('all');
              setPlanFilter('all');
            }}
          >
            <Filter className="hidden md:block w-3.5 h-3.5 text-slate-400 shrink-0" />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="bg-[#060D1A] border border-slate-700 rounded-md px-2.5 py-2 text-xs text-slate-200 focus:outline-none focus:border-teal-400"
            >
              <option value="all">All statuses</option>
              {ORGANISATION_STATUSES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
            <select
              value={planFilter}
              onChange={(e) => setPlanFilter(e.target.value)}
              className="bg-[#060D1A] border border-slate-700 rounded-md px-2.5 py-2 text-xs text-slate-200 focus:outline-none focus:border-teal-400"
            >
              <option value="all">All plans</option>
              {SUBSCRIPTION_PLANS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </MobileFilterSheet>
        </div>
        <div className="flex flex-wrap items-center justify-between lg:justify-end gap-3">
          <span className="text-xs font-mono tabular-nums text-slate-400">
            {filtered.length} / {organisations.length} tenants
          </span>
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-teal-500 hover:bg-teal-400 text-[#060D1A] rounded-md cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Create Organisation
          </button>
        </div>
      </div>

      {activeSupportSessions.length > 0 && (
        <div className="bg-[#0C182B] border border-cyan-500/40 rounded-lg p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-cyan-300">
              <KeyRound className="w-4 h-4 shrink-0" />
              <span>Active Time-Bound Support Access Sessions ({activeSupportSessions.length})</span>
            </div>
            <span className="text-[11px] font-mono text-slate-400">
              Read-only diagnostic mode · Audited as &ldquo;Platform support&rdquo;
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {activeSupportSessions.map((session) => {
              const targetOrg = organisations.find((o) => o.organisation.id === session.organisationId);
              return (
                <div
                  key={session.id}
                  className="bg-[#081221] border border-slate-800 rounded-md px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-white truncate">
                      {targetOrg?.organisation.name || `Organisation #${session.organisationId}`}
                    </div>
                    <div className="text-[11px] text-slate-400 break-words">
                      Reason: {session.reason} · Expires {formatDateTime(session.expiresAt)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onInspectSupportSession(session.id)}
                      className="min-h-[44px] sm:min-h-0 px-3 py-1.5 text-xs sm:text-[11px] font-semibold text-cyan-300 border border-cyan-500/40 rounded hover:bg-cyan-500/10 cursor-pointer"
                    >
                      Inspect Snapshot
                    </button>
                    <button
                      type="button"
                      onClick={() => onEndSupportSession(session.id)}
                      className="min-h-[44px] sm:min-h-0 px-3 py-1.5 text-xs sm:text-[11px] font-medium text-rose-300 border border-rose-500/40 rounded hover:bg-rose-500/10 cursor-pointer"
                    >
                      End
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="bg-[#0C182B] border border-slate-800 rounded-lg overflow-hidden">
        {/* Mobile stacked tenant governance cards */}
        <div className="md:hidden divide-y divide-slate-800/80">
          {filtered.map((row) => {
            const org = row.organisation;
            const assetCap = effectiveLimit(org.subscriptionPlan, org.maxAssetsLimit ?? null, 'assets');
            const userCap = effectiveLimit(org.subscriptionPlan, org.maxUsersLimit ?? null, 'users');
            const health = row.healthIndicator ?? (org.status === 'suspended' ? 'suspended' : 'healthy');
            return (
              <MobileRecordCard
                key={org.id}
                dark
                code={`${org.slug} · ${org.type}${org.country ? ` · ${org.country}` : ''}`}
                title={org.name}
                subtitle={
                  <span className="capitalize text-cyan-300 font-medium">
                    {org.subscriptionPlan} tier · {health === 'suspended' ? 'Locked' : health === 'attention' ? 'Attention' : 'Nominal'}
                  </span>
                }
                badge={
                  org.status === 'suspended' ? (
                    <StatusLabel tone="rose" label="Suspended" icon="bad" />
                  ) : org.status === 'onboarding' ? (
                    <StatusLabel tone="amber" label="Onboarding" icon="warn" />
                  ) : (
                    <StatusLabel tone="emerald" label="Active" icon="ok" />
                  )
                }
                summaryFields={[
                  { label: 'Assets', value: `${row.assetsCount} / ${assetCap ?? '∞'}` },
                  { label: 'Users', value: `${row.membersCount} / ${userCap ?? '∞'}` },
                ]}
                detailFields={[
                  { label: 'Branches', value: `${row.branchesCount} branch(es)` },
                  {
                    label: 'Memberships',
                    value: `${row.activeMembersCount ?? row.membersCount} active · ${row.invitedMembersCount ?? 0} invited`,
                  },
                  {
                    label: 'Asset Value',
                    value: `${org.currency} ${row.totalAssetValue.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}`,
                  },
                  {
                    label: 'Admins / Open WO',
                    value: `${row.adminCount ?? 0} admin(s) · ${row.openWorkOrdersCount} open WO`,
                  },
                ]}
                actions={
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setSupportTarget(row);
                        setSupportReason('');
                        setSupportDuration(30);
                      }}
                      className="min-h-[44px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-cyan-300 border border-cyan-500/35 bg-cyan-500/10 hover:bg-cyan-500/20 rounded cursor-pointer"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      Support Access
                    </button>
                    <button
                      type="button"
                      onClick={() => openGovernanceDrawer(row)}
                      className="min-h-[44px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-teal-300 border border-teal-500/40 bg-teal-500/10 hover:bg-teal-500/20 rounded cursor-pointer"
                    >
                      <Sliders className="w-3.5 h-3.5" />
                      Govern
                    </button>
                  </>
                }
              />
            );
          })}
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#081221] border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium">Organisation</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Health</th>
                <th className="px-4 py-3 font-medium">Plan & Quotas</th>
                <th className="px-4 py-3 font-medium">Footprint</th>
                <th className="px-4 py-3 font-medium text-right">Asset Value</th>
                <th className="px-4 py-3 font-medium text-right">Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {filtered.map((row) => {
                const org = row.organisation;
                const assetCap = effectiveLimit(org.subscriptionPlan, org.maxAssetsLimit ?? null, 'assets');
                const userCap = effectiveLimit(org.subscriptionPlan, org.maxUsersLimit ?? null, 'users');
                const health = row.healthIndicator ?? (org.status === 'suspended' ? 'suspended' : 'healthy');

                return (
                  <tr key={org.id} className="hover:bg-[#102038]/60 transition-colors">
                    <td className="px-4 py-3.5">
                      <div className="font-semibold text-white">{org.name}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5 flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-cyan-300">{org.slug}</span>
                        <span>·</span>
                        <span className="capitalize">{org.type}</span>
                        {org.country && (
                          <>
                            <span>·</span>
                            <span>{org.country}</span>
                          </>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      {org.status === 'suspended' ? (
                        <StatusLabel tone="rose" label="Suspended" icon="bad" />
                      ) : org.status === 'onboarding' ? (
                        <StatusLabel tone="amber" label="Onboarding" icon="warn" />
                      ) : (
                        <StatusLabel tone="emerald" label="Active" icon="ok" />
                      )}
                      {org.suspensionReason && (
                        <div className="text-[11px] text-rose-300/90 mt-1 max-w-[180px] truncate">
                          {org.suspensionReason}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      {health === 'suspended' ? (
                        <StatusLabel tone="rose" label="Locked" />
                      ) : health === 'attention' ? (
                        <StatusLabel tone="amber" label="Attention" icon="warn" />
                      ) : (
                        <StatusLabel tone="teal" label="Nominal" icon="ok" />
                      )}
                      <div className="text-[11px] text-slate-400 mt-1 font-mono tabular-nums">
                        {row.adminCount ?? 0} admin(s) · {row.openWorkOrdersCount} open WO
                      </div>
                    </td>
                    <td className="px-4 py-3.5 min-w-[200px] space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="capitalize font-semibold text-cyan-300">
                          {org.subscriptionPlan}
                        </span>
                        <span className="text-slate-400 font-mono tabular-nums">
                          {row.assetsCount}/{assetCap ?? '∞'} assets · {row.membersCount}/{userCap ?? '∞'} users
                        </span>
                      </div>
                      <QuotaMeter label="Asset capacity" used={row.assetsCount} limit={assetCap} />
                    </td>
                    <td className="px-4 py-3.5 text-slate-300 font-mono tabular-nums">
                      <div>{row.branchesCount} branch(es)</div>
                      <div className="text-[11px] text-slate-400">
                        {row.activeMembersCount ?? row.membersCount} active · {row.invitedMembersCount ?? 0} invited
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-white font-medium">
                      {org.currency} {row.totalAssetValue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td className="px-4 py-3.5 text-right whitespace-nowrap space-x-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSupportTarget(row);
                          setSupportReason('');
                          setSupportDuration(30);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-cyan-300 hover:text-white border border-cyan-500/35 bg-cyan-500/10 hover:bg-cyan-500/20 rounded cursor-pointer"
                      >
                        <KeyRound className="w-3 h-3" />
                        Support Access
                      </button>
                      <button
                        type="button"
                        onClick={() => openGovernanceDrawer(row)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-teal-300 border border-teal-500/40 bg-teal-500/10 hover:bg-teal-500/20 rounded cursor-pointer"
                      >
                        <Sliders className="w-3 h-3" />
                        Govern
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {filtered.length === 0 && (
          <EmptyStateRow message="No organisations match the active search or filter criteria." />
        )}
      </div>

      {/* Organisation Profile & Governance Modal */}
      {selectedRow && (
        <ResponsiveModal
          dark
          onClose={() => setSelectedRow(null)}
          title={selectedRow.organisation.name}
          subtitle={`ID #${selectedRow.organisation.id} · ${selectedRow.organisation.slug} · Last audit: ${formatDateTime(selectedRow.lastActivityAt)}`}
          maxWidthClass="sm:max-w-xl"
        >
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-[#081221] border border-slate-800 rounded-md p-3 text-xs">
              <div>
                <div className="text-[11px] text-slate-400">Assets</div>
                <div className="font-mono tabular-nums text-white font-semibold mt-0.5">
                  {selectedRow.assetsCount}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Members</div>
                <div className="font-mono tabular-nums text-white font-semibold mt-0.5">
                  {selectedRow.membersCount}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Org Admins</div>
                <div className="font-mono tabular-nums text-white font-semibold mt-0.5">
                  {selectedRow.adminCount ?? 0}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Open WOs</div>
                <div className="font-mono tabular-nums text-white font-semibold mt-0.5">
                  {selectedRow.openWorkOrdersCount}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Tenant Lifecycle Status
                </label>
                <select
                  value={form.status}
                  onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}
                  className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-xs text-white focus:outline-none focus:border-teal-400"
                >
                  {ORGANISATION_STATUSES.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Subscription Tier
                </label>
                <select
                  value={form.subscriptionPlan}
                  onChange={(e) => setForm((f) => ({ ...f, subscriptionPlan: e.target.value }))}
                  className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-xs text-white focus:outline-none focus:border-teal-400"
                >
                  {SUBSCRIPTION_PLANS.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label} ({p.assetLimit})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {(form.status === 'suspended' ||
              (selectedRow.organisation.status === 'suspended' && form.status === 'active')) && (
              <div>
                <label className="block text-xs font-medium text-amber-300 mb-1">
                  {form.status === 'suspended'
                    ? 'Suspension Justification * (min 5 chars, displayed to tenant)'
                    : 'Reactivation Justification * (min 5 chars, recorded in audit log)'}
                </label>
                <input
                  type="text"
                  required
                  minLength={5}
                  maxLength={300}
                  value={form.status === 'suspended' ? form.suspensionReason || form.reason : form.reason}
                  onChange={(e) => {
                    const val = e.target.value;
                    setForm((f) => ({
                      ...f,
                      reason: val,
                      suspensionReason: f.status === 'suspended' ? val : f.suspensionReason,
                    }));
                  }}
                  placeholder={
                    form.status === 'suspended'
                      ? 'e.g. Compliance verification pending or billing hold'
                      : 'e.g. Billing hold cleared and admin verification completed'
                  }
                  className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-amber-500/40 rounded-md px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
                />
              </div>
            )}

            {formError && (
              <div className="p-2.5 rounded bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200">
                {formError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Custom Asset Quota Override
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  value={form.maxAssetsLimit}
                  onChange={(e) => setForm((f) => ({ ...f, maxAssetsLimit: e.target.value }))}
                  placeholder="Blank = plan default"
                  className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-teal-400"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Custom User Quota Override
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  value={form.maxUsersLimit}
                  onChange={(e) => setForm((f) => ({ ...f, maxUsersLimit: e.target.value }))}
                  placeholder="Blank = plan default"
                  className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-teal-400"
                />
              </div>
            </div>

            <div className="sticky bottom-0 -mx-4 sm:-mx-6 px-4 sm:px-6 py-3 bg-[#081221] border-t border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setDeleteTarget(selectedRow);
                  setDeleteConfirmName('');
                  setDeleteReason('');
                }}
                className="min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-rose-300 border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 rounded-md cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete Organisation
              </button>
              <div className="flex flex-col-reverse sm:flex-row gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedRow(null)}
                  className="min-h-[44px] sm:min-h-0 px-4 py-2 text-xs font-medium text-slate-300 border border-slate-700 rounded-md hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[44px] sm:min-h-0 px-4 py-2 text-xs font-semibold bg-teal-500 hover:bg-teal-400 text-[#060D1A] rounded-md disabled:opacity-50 cursor-pointer"
                >
                  {saving ? 'Applying…' : 'Save Governance Policy'}
                </button>
              </div>
            </div>
          </form>
        </ResponsiveModal>
      )}

      {/* Create Organisation Modal (Platform Level) */}
      {showCreateModal && (
        <ResponsiveModal
          dark
          onClose={() => setShowCreateModal(false)}
          title="Create Tenant Organisation"
          subtitle="Provisions an isolated PostgreSQL workspace without adding the Platform Owner as a tenant member."
          maxWidthClass="sm:max-w-xl"
        >
          <form onSubmit={handleCreateSubmit} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-300 mb-1">Organisation Name *</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={createForm.name}
                  onChange={(e) => setCreateForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. Northgate Regional Hospital"
                  className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white focus:outline-none focus:border-teal-400"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-300 mb-1">Sector Type</label>
                <select
                  value={createForm.type}
                  onChange={(e) => setCreateForm((f) => ({ ...f, type: e.target.value }))}
                  className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white focus:outline-none focus:border-teal-400"
                >
                  {ORGANISATION_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-300 mb-1">Subscription Plan</label>
                <select
                  value={createForm.subscriptionPlan}
                  onChange={(e) => setCreateForm((f) => ({ ...f, subscriptionPlan: e.target.value }))}
                  className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white focus:outline-none focus:border-teal-400"
                >
                  {SUBSCRIPTION_PLANS.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-300 mb-1">Asset ID Prefix</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={6}
                  value={createForm.assetIdPrefix}
                  onChange={(e) =>
                    setCreateForm((f) => ({
                      ...f,
                      assetIdPrefix: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''),
                    }))
                  }
                  className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white font-mono focus:outline-none focus:border-teal-400"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-300 mb-1">Currency & Country</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    maxLength={6}
                    value={createForm.currency}
                    onChange={(e) =>
                      setCreateForm((f) => ({ ...f, currency: e.target.value.toUpperCase() }))
                    }
                    className="w-20 min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-2.5 py-2 text-white font-mono focus:outline-none focus:border-teal-400"
                  />
                  <input
                    type="text"
                    value={createForm.country}
                    onChange={(e) => setCreateForm((f) => ({ ...f, country: e.target.value }))}
                    placeholder="Country"
                    className="flex-1 min-w-0 min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white focus:outline-none focus:border-teal-400"
                  />
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-300 mb-1">
                  Initial Organisation Admin Email (Optional invitation)
                </label>
                <input
                  type="email"
                  value={createForm.adminEmail}
                  onChange={(e) => setCreateForm((f) => ({ ...f, adminEmail: e.target.value }))}
                  placeholder="admin@institution.org"
                  className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white font-mono focus:outline-none focus:border-teal-400"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-300 mb-1">Provisioning Reason</label>
                <input
                  type="text"
                  required
                  minLength={5}
                  value={createForm.reason}
                  onChange={(e) => setCreateForm((f) => ({ ...f, reason: e.target.value }))}
                  className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white focus:outline-none focus:border-teal-400"
                />
              </div>
            </div>
            <label className="min-h-[44px] flex items-center gap-2.5 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={createForm.seedStarterStructure}
                onChange={(e) =>
                  setCreateForm((f) => ({ ...f, seedStarterStructure: e.target.checked }))
                }
                className="w-4 h-4 rounded border-slate-600 bg-[#060D1A] shrink-0"
              />
              <span>Seed Headquarters branch, starter departments, and core asset categories</span>
            </label>
            <div className="sticky bottom-0 -mx-4 sm:-mx-6 px-4 sm:px-6 py-3 bg-[#081221] border-t border-slate-800 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="min-h-[44px] sm:min-h-0 px-4 py-2 font-medium text-slate-300 border border-slate-700 rounded-md hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creatingOrg}
                className="min-h-[44px] sm:min-h-0 px-4 py-2 font-semibold bg-teal-500 hover:bg-teal-400 text-[#060D1A] rounded-md disabled:opacity-50 cursor-pointer"
              >
                {creatingOrg ? 'Provisioning…' : 'Create Organisation'}
              </button>
            </div>
          </form>
        </ResponsiveModal>
      )}

      {/* Delete Organisation Confirmation Modal */}
      {deleteTarget && (
        <ResponsiveModal
          dark
          onClose={() => setDeleteTarget(null)}
          title="Permanent Organisation Deletion"
          subtitle={`Cascade-deletes all records and memberships for ${deleteTarget.organisation.name}.`}
          maxWidthClass="sm:max-w-lg"
        >
          <form onSubmit={handleDeleteSubmit} className="space-y-4 text-xs">
            <div>
              <label className="block font-medium text-slate-300 mb-1">
                Type <span className="font-mono text-rose-300">{deleteTarget.organisation.name}</span>{' '}
                (or slug <span className="font-mono text-rose-300">{deleteTarget.organisation.slug}</span>) to confirm
              </label>
              <input
                type="text"
                required
                value={deleteConfirmName}
                onChange={(e) => setDeleteConfirmName(e.target.value)}
                placeholder={deleteTarget.organisation.name}
                className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-rose-500/40 rounded-md px-3 py-2 text-white font-mono focus:outline-none focus:border-rose-400"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-300 mb-1">
                Written Deletion Justification * (min 5 characters)
              </label>
              <input
                type="text"
                required
                minLength={5}
                maxLength={300}
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                placeholder="e.g. Tenant offboarded under signed closure request"
                className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white focus:outline-none focus:border-rose-400"
              />
            </div>
            <div className="sticky bottom-0 -mx-4 sm:-mx-6 px-4 sm:px-6 py-3 bg-[#081221] border-t border-slate-800 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="min-h-[44px] sm:min-h-0 px-4 py-2 font-medium text-slate-300 border border-slate-700 rounded-md hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  deletingOrg ||
                  deleteReason.trim().length < 5 ||
                  (deleteConfirmName.trim().toLowerCase() !==
                    deleteTarget.organisation.name.trim().toLowerCase() &&
                    deleteConfirmName.trim().toLowerCase() !==
                      deleteTarget.organisation.slug.trim().toLowerCase())
                }
                className="min-h-[44px] sm:min-h-0 px-4 py-2 font-semibold bg-rose-600 hover:bg-rose-500 text-white rounded-md disabled:opacity-40 cursor-pointer"
              >
                {deletingOrg ? 'Deleting…' : 'Permanently Delete Tenant'}
              </button>
            </div>
          </form>
        </ResponsiveModal>
      )}

      {/* Start Time-Bound Support Access Session Modal */}
      {supportTarget && (
        <ResponsiveModal
          dark
          onClose={() => setSupportTarget(null)}
          title="Initiate Support Access Mode"
          subtitle={`Target: ${supportTarget.organisation.name} (${supportTarget.organisation.slug})`}
          maxWidthClass="sm:max-w-lg"
        >
          <form onSubmit={handleStartSupport} className="space-y-4 text-xs">
            <div className="bg-cyan-500/10 border border-cyan-500/30 rounded-md p-3.5 text-cyan-100 leading-relaxed">
              Support Access opens a scoped, read-only diagnostic snapshot of asset status,
              work-order counts, and role counts. Every start, inspection, and closure is written
              to the tenant audit log attributed to{' '}
              <strong className="text-white">Platform support</strong>.
            </div>
            <div>
              <label className="block font-medium text-slate-300 mb-1">
                Support Ticket / Justification * (min 5 characters)
              </label>
              <input
                type="text"
                required
                minLength={5}
                maxLength={300}
                value={supportReason}
                onChange={(e) => setSupportReason(e.target.value)}
                placeholder="e.g. Investigating asset quota discrepancy per ticket #412"
                className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white focus:outline-none focus:border-cyan-400"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-300 mb-1">
                Session Duration Cap (minutes, max 60)
              </label>
              <select
                value={supportDuration}
                onChange={(e) => setSupportDuration(Number(e.target.value))}
                className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white focus:outline-none focus:border-cyan-400"
              >
                <option value={15}>15 minutes</option>
                <option value={30}>30 minutes</option>
                <option value={45}>45 minutes</option>
                <option value={60}>60 minutes</option>
              </select>
            </div>
            <div className="sticky bottom-0 -mx-4 sm:-mx-6 px-4 sm:px-6 py-3 bg-[#081221] border-t border-slate-800 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <button
                type="button"
                onClick={() => setSupportTarget(null)}
                className="min-h-[44px] sm:min-h-0 px-4 py-2 font-medium text-slate-300 border border-slate-700 rounded-md hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={startingSupport || supportReason.trim().length < 5}
                className="min-h-[44px] sm:min-h-0 px-4 py-2 font-semibold bg-cyan-400 hover:bg-cyan-300 text-[#060D1A] rounded-md disabled:opacity-40 cursor-pointer"
              >
                {startingSupport ? 'Starting Session…' : 'Open Support Access'}
              </button>
            </div>
          </form>
        </ResponsiveModal>
      )}

      {/* Read-Only Support Access Inspection Snapshot Modal */}
      {activeSupportInspection && (
        <ResponsiveModal
          dark
          onClose={onClearSupportInspection}
          title={activeSupportInspection.organisation.name}
          subtitle={`SUPPORT SESSION #${activeSupportInspection.session.id} · READ-ONLY SNAPSHOT`}
          maxWidthClass="sm:max-w-2xl"
        >
          <div className="space-y-5 text-xs">
            <div className="grid grid-cols-3 gap-3">
              <div className="bg-[#081221] border border-slate-800 rounded p-3">
                <div className="text-slate-400">Assets</div>
                <div className="text-lg font-bold font-mono tabular-nums text-white mt-0.5">
                  {activeSupportInspection.metrics.assetsCount}
                </div>
              </div>
              <div className="bg-[#081221] border border-slate-800 rounded p-3">
                <div className="text-slate-400">Members</div>
                <div className="text-lg font-bold font-mono tabular-nums text-cyan-300 mt-0.5">
                  {activeSupportInspection.metrics.membersCount}
                </div>
              </div>
              <div className="bg-[#081221] border border-slate-800 rounded p-3">
                <div className="text-slate-400">Open Work Orders</div>
                <div className="text-lg font-bold font-mono tabular-nums text-amber-300 mt-0.5">
                  {activeSupportInspection.metrics.openWorkOrdersCount}
                </div>
              </div>
            </div>

            <div>
              <div className="font-semibold text-white mb-2">
                Recent Non-Secret Asset Records (Latest {activeSupportInspection.recentAssets.length})
              </div>
              <div className="border border-slate-800 rounded overflow-hidden">
                <div className="md:hidden divide-y divide-slate-800/80">
                  {activeSupportInspection.recentAssets.map((a) => (
                    <MobileRecordCard
                      key={a.id}
                      dark
                      code={a.assetCode}
                      title={a.name}
                      summaryFields={[
                        { label: 'Status', value: a.status },
                        { label: 'Condition', value: a.condition },
                      ]}
                    />
                  ))}
                </div>
                <div className="hidden md:block">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#081221] border-b border-slate-800 text-[11px] text-slate-400">
                      <tr>
                        <th className="px-3 py-2">Asset Code</th>
                        <th className="px-3 py-2">Name</th>
                        <th className="px-3 py-2">Status</th>
                        <th className="px-3 py-2">Condition</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/80">
                      {activeSupportInspection.recentAssets.map((a) => (
                        <tr key={a.id}>
                          <td className="px-3 py-2 font-mono text-cyan-300">{a.assetCode}</td>
                          <td className="px-3 py-2 text-white">{a.name}</td>
                          <td className="px-3 py-2 capitalize text-slate-300">{a.status}</td>
                          <td className="px-3 py-2 capitalize text-slate-400">{a.condition}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {activeSupportInspection.recentAssets.length === 0 && (
                  <EmptyStateRow message="No asset records registered in this tenant." />
                )}
              </div>
            </div>

            <div className="sticky bottom-0 -mx-4 sm:-mx-6 px-4 sm:px-6 py-3 bg-[#081221] border-t border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span className="text-[11px] font-mono text-slate-400 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" />
                Expires {formatDateTime(activeSupportInspection.session.expiresAt)}
              </span>
              <div className="flex flex-col-reverse sm:flex-row gap-2">
                <button
                  type="button"
                  onClick={onClearSupportInspection}
                  className="min-h-[44px] sm:min-h-0 px-3.5 py-2 text-xs font-semibold bg-slate-800 text-white rounded hover:bg-slate-700 cursor-pointer"
                >
                  Close Snapshot
                </button>
                <button
                  type="button"
                  onClick={() => onEndSupportSession(activeSupportInspection.session.id)}
                  className="min-h-[44px] sm:min-h-0 px-3.5 py-2 text-xs font-medium text-rose-300 border border-rose-500/40 rounded hover:bg-rose-500/10 cursor-pointer"
                >
                  End Support Session
                </button>
              </div>
            </div>
          </div>
        </ResponsiveModal>
      )}
    </div>
  );
};

/* ============================================================================
   3. Subscription & Plan Management (Manual / Offline Billing Only)
   ============================================================================ */
function subscriptionTone(status: string): 'emerald' | 'teal' | 'amber' | 'rose' | 'slate' {
  switch (status) {
    case 'active':
    case 'approved':
    case 'recorded_paid':
      return 'emerald';
    case 'trial':
      return 'teal';
    case 'grace':
    case 'pending':
      return 'amber';
    case 'suspended':
    case 'declined':
    case 'void':
      return 'rose';
    default:
      return 'slate';
  }
}

function isoDateOnly(value: string | null | undefined): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value).slice(0, 10);
  return d.toISOString().slice(0, 10);
}

export interface UpdatePlatformSubscriptionInput {
  planCode?: 'starter' | 'professional' | 'enterprise';
  status?: SubscriptionStatusType;
  billingCycle?: BillingCycleType;
  trialEndsAt?: string | null;
  currentPeriodEnd?: string | null;
  graceEndsAt?: string | null;
  customMaxUsers?: number | null;
  customMaxAssets?: number | null;
  customMaxBranches?: number | null;
  customMaxStorageBytes?: number | null;
  notes?: string;
  reason: string;
}

export interface CreateManualInvoiceInput {
  organisationId: number;
  planCode: 'starter' | 'professional' | 'enterprise';
  billingCycle: BillingCycleType;
  amountCents?: number;
  currency?: string;
  amountOverridden?: boolean;
  periodStart: string;
  periodEnd: string;
  dueDate?: string;
  status: InvoiceStatusType;
  paymentMethod?: 'bank_transfer' | 'mpesa' | 'cash' | 'other';
  paymentMethodNote?: string;
  paymentReference?: string;
  notes?: string;
  issuedDate?: string;
  paidDate?: string;
  replacesInvoiceId?: number;
}

const INVOICE_FIELD_LABELS: Record<string, string> = {
  planCode: 'Plan',
  billingCycle: 'Billing cycle',
  amountCents: 'Amount',
  currency: 'Currency',
  baseUsdAmount: 'Base USD amount',
  fxRateUsed: 'FX rate used',
  fxRateDate: 'FX rate date',
  amountOverridden: 'Amount overridden',
  periodStart: 'Period start',
  periodEnd: 'Period end',
  dueDate: 'Due date',
  status: 'Status',
  paymentMethod: 'Payment method',
  paymentMethodNote: 'Payment method note',
  paymentReference: 'Payment reference',
  paidDate: 'Payment date',
  notes: 'Internal notes',
  voidReason: 'Void reason',
  replacedByInvoiceId: 'Replaced by invoice',
};

function formatRevisionFieldValue(field: string, value: unknown, currency = 'USD'): string {
  if (value === null || value === undefined || value === '') return '—';
  if (field === 'amountCents' && typeof value === 'number') {
    return formatCentsUsd(value, currency);
  }
  if (field === 'paymentMethod') {
    return getPaymentMethodLabel(String(value));
  }
  if (field === 'status') {
    return INVOICE_STATUSES.find((s) => s.value === value)?.label || String(value);
  }
  return String(value);
}

export const SubscriptionsSection: React.FC<{
  organisations: PlatformOrganisationSummary[];
  planBreakdown: Record<string, number>;
  defaultPlan: string;
  billingData: PlatformBillingOverviewPayload | null;
  loadingBilling: boolean;
  onUpdatePlan: (orgId: number, plan: string) => Promise<void>;
  onUpdateSubscription: (
    orgId: number,
    payload: UpdatePlatformSubscriptionInput
  ) => Promise<boolean>;
  onResolveUpgradeRequest: (
    requestId: number,
    payload: { decision: 'approved' | 'declined'; reason: string }
  ) => Promise<boolean>;
  onCreateManualInvoice: (payload: CreateManualInvoiceInput) => Promise<boolean>;
  onUpdateInvoiceStatus: (
    invoiceId: number,
    payload: { status: InvoiceStatusType; paidDate?: string; reason: string }
  ) => Promise<boolean>;
  onEditInvoice: (invoiceId: number, payload: EditManualInvoiceInput) => Promise<boolean>;
  onVoidInvoice: (
    invoiceId: number,
    payload: { reason: string; expectedVersion?: number }
  ) => Promise<boolean>;
  onReplaceInvoice: (
    originalInvoiceId: number,
    payload: CreateManualInvoiceInput
  ) => Promise<boolean>;
  onFetchInvoiceRevisions: (
    invoiceId: number
  ) => Promise<{ invoiceNumber: string; revisions: InvoiceRevisionItem[] } | null>;
  onUpdateExchangeRate: (
    currency: string,
    payload: { ratePerUsd: number; reason: string }
  ) => Promise<boolean>;
  onNavigateOrganisations: () => void;
}> = ({
  organisations,
  planBreakdown,
  defaultPlan,
  billingData,
  loadingBilling,
  onUpdateSubscription,
  onResolveUpgradeRequest,
  onCreateManualInvoice,
  onUpdateInvoiceStatus,
  onEditInvoice,
  onVoidInvoice,
  onReplaceInvoice,
  onFetchInvoiceRevisions,
  onUpdateExchangeRate,
}) => {
  const [tenantQuery, setTenantQuery] = useState('');
  const [tenantPlanFilter, setTenantPlanFilter] = useState('all');
  const [tenantStatusFilter, setTenantStatusFilter] = useState('all');
  const [showAllRequests, setShowAllRequests] = useState(false);

  // Edit Subscription Modal
  const [editTenant, setEditTenant] = useState<PlatformBillingTenantRow | null>(null);
  const [subForm, setSubForm] = useState({
    planCode: 'starter' as 'starter' | 'professional' | 'enterprise',
    status: 'active' as SubscriptionStatusType,
    billingCycle: 'monthly' as BillingCycleType,
    trialEndsAt: '',
    currentPeriodEnd: '',
    graceEndsAt: '',
    customMaxUsers: '',
    customMaxAssets: '',
    customMaxBranches: '',
    customMaxStorageMb: '',
    notes: '',
    reason: '',
  });
  const [savingSub, setSavingSub] = useState(false);

  // Resolve Upgrade Request Modal
  const [resolveTarget, setResolveTarget] = useState<{
    req: SubscriptionUpgradeRequestItem;
    decision: 'approved' | 'declined';
  } | null>(null);
  const [resolveReason, setResolveReason] = useState('');
  const [resolvingReq, setResolvingReq] = useState(false);

  // Record Manual Invoice Modal
  const [invoiceModalOpen, setInvoiceModalOpen] = useState(false);
  const [replaceSourceInvoice, setReplaceSourceInvoice] = useState<SubscriptionInvoiceItem | null>(
    null
  );
  const [invoiceForm, setInvoiceForm] = useState({
    organisationId: '',
    planCode: 'professional' as 'starter' | 'professional' | 'enterprise',
    billingCycle: 'monthly' as BillingCycleType,
    amountUsd: '149.00',
    currency: 'USD',
    periodStart: new Date().toISOString().slice(0, 10),
    periodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
    dueDate: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
    status: 'recorded_paid' as InvoiceStatusType,
    paymentMethod: 'bank_transfer' as 'bank_transfer' | 'mpesa' | 'cash' | 'other',
    paymentMethodNote: 'Manual / Offline Bank Transfer — No Online Payment Provider',
    paymentReference: '',
    notes: '',
    paidDate: new Date().toISOString().slice(0, 10),
  });
  const [creatingInvoice, setCreatingInvoice] = useState(false);
  const [invoiceAmountOverridden, setInvoiceAmountOverridden] = useState(false);

  // Update Invoice Status Modal (quick Mark Paid)
  const [invoiceStatusTarget, setInvoiceStatusTarget] = useState<{
    invoice: SubscriptionInvoiceItem;
    nextStatus: InvoiceStatusType;
  } | null>(null);
  const [invoiceStatusReason, setInvoiceStatusReason] = useState('');
  const [updatingInvoice, setUpdatingInvoice] = useState(false);

  // Edit Manual Invoice Modal (with confirmation step)
  const [editInvoiceTarget, setEditInvoiceTarget] = useState<SubscriptionInvoiceItem | null>(null);
  const [editInvoiceStep, setEditInvoiceStep] = useState<'form' | 'confirm'>('form');
  const [editInvoiceError, setEditInvoiceError] = useState<string | null>(null);
  const [savingInvoiceEdit, setSavingInvoiceEdit] = useState(false);
  const [editAmountOverridden, setEditAmountOverridden] = useState(false);
  const [editInvoiceForm, setEditInvoiceForm] = useState({
    planCode: 'professional' as 'starter' | 'professional' | 'enterprise',
    billingCycle: 'monthly' as BillingCycleType,
    amountDecimal: '0.00',
    currency: 'USD',
    periodStart: '',
    periodEnd: '',
    dueDate: '',
    status: 'pending' as InvoiceStatusType,
    paymentMethod: 'bank_transfer' as 'bank_transfer' | 'mpesa' | 'cash' | 'other',
    paymentMethodNote: '',
    paymentReference: '',
    paidDate: '',
    notes: '',
    voidReason: '',
    reason: '',
  });

  // Void Invoice Modal
  const [voidInvoiceTarget, setVoidInvoiceTarget] = useState<SubscriptionInvoiceItem | null>(null);
  const [voidReasonInput, setVoidReasonInput] = useState('');
  const [voidingInvoice, setVoidingInvoice] = useState(false);

  // Revision History Modal
  const [historyInvoice, setHistoryInvoice] = useState<SubscriptionInvoiceItem | null>(null);
  const [revisionRows, setRevisionRows] = useState<InvoiceRevisionItem[]>([]);
  const [loadingRevisions, setLoadingRevisions] = useState(false);

  // Printable Receipt Preview Modal
  const [previewInvoice, setPreviewInvoice] = useState<SubscriptionInvoiceItem | null>(null);

  // Exchange Rate Edit & History Modals
  const [editRateTarget, setEditRateTarget] = useState<PlatformExchangeRateItem | null>(null);
  const [editRateValue, setEditRateValue] = useState('');
  const [editRateReason, setEditRateReason] = useState('');
  const [editRateError, setEditRateError] = useState<string | null>(null);
  const [savingRate, setSavingRate] = useState(false);
  const [rateHistoryOpen, setRateHistoryOpen] = useState(false);
  const [rateHistoryCurrencyFilter, setRateHistoryCurrencyFilter] = useState<string>('all');

  const exchangeRatesMap = useMemo(() => {
    const map = new Map<string, PlatformExchangeRateItem>();
    for (const r of billingData?.exchangeRates || []) {
      map.set(r.currency.toUpperCase(), r);
    }
    return map;
  }, [billingData?.exchangeRates]);

  const computeCalculatedInvoice = (
    planCode: 'starter' | 'professional' | 'enterprise',
    billingCycle: BillingCycleType,
    currency: string
  ): {
    usdCents: number;
    rateItem: PlatformExchangeRateItem | null;
    convertedCents: number | null;
    inputValue: string;
    breakdownLine: string | null;
  } => {
    const planRow = billingData?.plans.find((p) => p.code === planCode);
    const usdCents = planRow
      ? billingCycle === 'annual'
        ? planRow.annualPriceCents
        : planRow.monthlyPriceCents
      : 0;
    const upper = (currency || 'USD').trim().toUpperCase();
    const rateItem = exchangeRatesMap.get(upper) ?? null;
    if (!rateItem || usdCents <= 0) {
      return {
        usdCents,
        rateItem,
        convertedCents: null,
        inputValue: '',
        breakdownLine: null,
      };
    }
    const rateNum = Number(rateItem.ratePerUsd);
    if (!Number.isFinite(rateNum) || rateNum <= 0) {
      return {
        usdCents,
        rateItem,
        convertedCents: null,
        inputValue: '',
        breakdownLine: null,
      };
    }
    const convertedCents = convertUsdCentsToCurrencyCents(usdCents, rateNum, upper);
    return {
      usdCents,
      rateItem,
      convertedCents,
      inputValue: formatAmountInputValue(convertedCents, upper),
      breakdownLine: formatFxBreakdownLine({
        usdCents,
        ratePerUsd: rateNum,
        currency: upper,
        convertedCents,
        rateUpdatedAt: rateItem.updatedAt,
      }),
    };
  };

  const createInvoiceCalc = useMemo(
    () =>
      computeCalculatedInvoice(
        invoiceForm.planCode,
        invoiceForm.billingCycle,
        invoiceForm.currency
      ),
    [invoiceForm.planCode, invoiceForm.billingCycle, invoiceForm.currency, billingData?.plans, exchangeRatesMap]
  );

  const editInvoiceCalc = useMemo(
    () =>
      computeCalculatedInvoice(
        editInvoiceForm.planCode,
        editInvoiceForm.billingCycle,
        editInvoiceForm.currency
      ),
    [
      editInvoiceForm.planCode,
      editInvoiceForm.billingCycle,
      editInvoiceForm.currency,
      billingData?.plans,
      exchangeRatesMap,
    ]
  );

  const filteredRateHistory = useMemo(() => {
    const all = billingData?.exchangeRateHistory || [];
    if (rateHistoryCurrencyFilter === 'all') return all;
    return all.filter((h) => h.currency === rateHistoryCurrencyFilter);
  }, [billingData?.exchangeRateHistory, rateHistoryCurrencyFilter]);

  const openEditRateModal = (rate: PlatformExchangeRateItem) => {
    setEditRateTarget(rate);
    setEditRateValue(String(Number(rate.ratePerUsd)));
    setEditRateReason('');
    setEditRateError(null);
  };

  const handleSaveExchangeRate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editRateTarget) return;
    const numeric = Number(editRateValue);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      setEditRateError('Exchange rate must be a number greater than zero.');
      return;
    }
    if (editRateReason.trim().length < 5) {
      setEditRateError('A written reason (minimum 5 characters) is required.');
      return;
    }
    setSavingRate(true);
    setEditRateError(null);
    const ok = await onUpdateExchangeRate(editRateTarget.currency, {
      ratePerUsd: numeric,
      reason: editRateReason.trim(),
    });
    setSavingRate(false);
    if (ok) {
      setEditRateTarget(null);
      setEditRateReason('');
    }
  };

  const openEditTenant = (row: PlatformBillingTenantRow) => {
    const s = row.subscription;
    setEditTenant(row);
    setSubForm({
      planCode: s.planCode,
      status: s.status,
      billingCycle: s.billingCycle,
      trialEndsAt: isoDateOnly(s.trialEndsAt),
      currentPeriodEnd: isoDateOnly(s.currentPeriodEnd),
      graceEndsAt: isoDateOnly(s.graceEndsAt),
      customMaxUsers:
        s.customOverrides.maxUsers != null ? String(s.customOverrides.maxUsers) : '',
      customMaxAssets:
        s.customOverrides.maxAssets != null ? String(s.customOverrides.maxAssets) : '',
      customMaxBranches:
        s.customOverrides.maxBranches != null ? String(s.customOverrides.maxBranches) : '',
      customMaxStorageMb:
        s.customOverrides.maxStorageBytes != null
          ? String(Math.round(s.customOverrides.maxStorageBytes / (1024 * 1024)))
          : '',
      notes: '',
      reason: '',
    });
  };

  const handleSaveSubscription = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTenant) return;
    setSavingSub(true);
    const ok = await onUpdateSubscription(editTenant.organisationId, {
      planCode: subForm.planCode,
      status: subForm.status,
      billingCycle: subForm.billingCycle,
      trialEndsAt: subForm.trialEndsAt.trim() ? `${subForm.trialEndsAt.trim()}T23:59:59.000Z` : null,
      currentPeriodEnd: subForm.currentPeriodEnd.trim()
        ? `${subForm.currentPeriodEnd.trim()}T23:59:59.000Z`
        : null,
      graceEndsAt: subForm.graceEndsAt.trim() ? `${subForm.graceEndsAt.trim()}T23:59:59.000Z` : null,
      customMaxUsers: subForm.customMaxUsers.trim() ? Number(subForm.customMaxUsers) : null,
      customMaxAssets: subForm.customMaxAssets.trim() ? Number(subForm.customMaxAssets) : null,
      customMaxBranches: subForm.customMaxBranches.trim()
        ? Number(subForm.customMaxBranches)
        : null,
      customMaxStorageBytes: subForm.customMaxStorageMb.trim()
        ? Math.max(1024, Math.round(Number(subForm.customMaxStorageMb) * 1024 * 1024))
        : null,
      ...(subForm.notes.trim() ? { notes: subForm.notes.trim() } : {}),
      reason: subForm.reason.trim(),
    });
    setSavingSub(false);
    if (ok) setEditTenant(null);
  };

  const handleResolveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolveTarget) return;
    setResolvingReq(true);
    const ok = await onResolveUpgradeRequest(resolveTarget.req.id, {
      decision: resolveTarget.decision,
      reason: resolveReason.trim(),
    });
    setResolvingReq(false);
    if (ok) {
      setResolveTarget(null);
      setResolveReason('');
    }
  };

  const openNewInvoiceModal = (orgId?: number, planCode?: 'starter' | 'professional' | 'enterprise') => {
    const defaultOrgId =
      orgId ??
      billingData?.tenants[0]?.organisationId ??
      organisations[0]?.organisation.id ??
      '';
    const chosenPlan = planCode || 'professional';
    const initialCurrency = 'USD';
    const calc = computeCalculatedInvoice(chosenPlan, 'monthly', initialCurrency);
    const today = new Date().toISOString().slice(0, 10);
    setReplaceSourceInvoice(null);
    setInvoiceAmountOverridden(false);
    setInvoiceForm({
      organisationId: String(defaultOrgId),
      planCode: chosenPlan,
      billingCycle: 'monthly',
      amountUsd: calc.inputValue || '0.00',
      currency: initialCurrency,
      periodStart: today,
      periodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
      dueDate: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
      status: 'pending',
      paymentMethod: 'bank_transfer',
      paymentMethodNote: 'Manual / Offline Bank Transfer — No Online Payment Provider',
      paymentReference: '',
      notes: '',
      paidDate: today,
    });
    setInvoiceModalOpen(true);
  };

  const openReplaceInvoiceModal = (original: SubscriptionInvoiceItem) => {
    setReplaceSourceInvoice(original);
    const chosenPlan = (original.planCode === 'enterprise' || original.planCode === 'professional'
      ? original.planCode
      : 'starter') as 'starter' | 'professional' | 'enterprise';
    const cur = original.currency || 'USD';
    setInvoiceAmountOverridden(Boolean(original.amountOverridden));
    setInvoiceForm({
      organisationId: String(original.organisationId),
      planCode: chosenPlan,
      billingCycle: original.billingCycle,
      amountUsd: formatAmountInputValue(original.amountCents, cur),
      currency: cur,
      periodStart: original.periodStart,
      periodEnd: original.periodEnd,
      dueDate: original.dueDate || original.periodStart,
      status: 'pending',
      paymentMethod: original.paymentMethod || 'bank_transfer',
      paymentMethodNote: original.paymentMethodNote || '',
      paymentReference: '',
      notes: `Replacement for voided invoice ${original.invoiceNumber}`,
      paidDate: new Date().toISOString().slice(0, 10),
    });
    setInvoiceModalOpen(true);
  };

  const handleCreateInvoiceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const orgIdNum = Number(invoiceForm.organisationId);
    if (!Number.isInteger(orgIdNum) || orgIdNum <= 0) return;
    const parsedCents = Math.round(Number(invoiceForm.amountUsd || 0) * 100);
    if (!Number.isFinite(parsedCents) || parsedCents <= 0) return;
    setCreatingInvoice(true);
    const payload: CreateManualInvoiceInput = {
      organisationId: orgIdNum,
      planCode: invoiceForm.planCode,
      billingCycle: invoiceForm.billingCycle,
      amountCents: parsedCents,
      currency: invoiceForm.currency,
      amountOverridden: invoiceAmountOverridden,
      periodStart: invoiceForm.periodStart,
      periodEnd: invoiceForm.periodEnd,
      dueDate: invoiceForm.dueDate || undefined,
      status: invoiceForm.status,
      paymentMethod: invoiceForm.paymentMethod,
      paymentMethodNote: invoiceForm.paymentMethodNote.trim(),
      paymentReference: invoiceForm.paymentReference.trim(),
      notes: invoiceForm.notes.trim(),
      paidDate: invoiceForm.status === 'recorded_paid' ? invoiceForm.paidDate : undefined,
    };
    const ok = replaceSourceInvoice
      ? await onReplaceInvoice(replaceSourceInvoice.id, payload)
      : await onCreateManualInvoice(payload);
    setCreatingInvoice(false);
    if (ok) {
      setInvoiceModalOpen(false);
      setReplaceSourceInvoice(null);
      setInvoiceAmountOverridden(false);
    }
  };

  const handleUpdateInvoiceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invoiceStatusTarget) return;
    setUpdatingInvoice(true);
    const ok = await onUpdateInvoiceStatus(invoiceStatusTarget.invoice.id, {
      status: invoiceStatusTarget.nextStatus,
      paidDate:
        invoiceStatusTarget.nextStatus === 'recorded_paid'
          ? new Date().toISOString().slice(0, 10)
          : undefined,
      reason: invoiceStatusReason.trim(),
    });
    setUpdatingInvoice(false);
    if (ok) {
      setInvoiceStatusTarget(null);
      setInvoiceStatusReason('');
    }
  };

  const openEditInvoiceModal = (inv: SubscriptionInvoiceItem) => {
    setEditInvoiceTarget(inv);
    setEditInvoiceStep('form');
    setEditInvoiceError(null);
    setEditAmountOverridden(Boolean(inv.amountOverridden));
    const cur = inv.currency || 'USD';
    setEditInvoiceForm({
      planCode: (inv.planCode === 'enterprise' || inv.planCode === 'professional'
        ? inv.planCode
        : 'starter') as 'starter' | 'professional' | 'enterprise',
      billingCycle: inv.billingCycle,
      amountDecimal: formatAmountInputValue(inv.amountCents, cur),
      currency: cur,
      periodStart: inv.periodStart,
      periodEnd: inv.periodEnd,
      dueDate: inv.dueDate || inv.issuedDate || '',
      status: inv.status,
      paymentMethod: inv.paymentMethod || 'bank_transfer',
      paymentMethodNote: inv.paymentMethodNote || '',
      paymentReference: inv.paymentReference || '',
      paidDate: inv.paidDate || '',
      notes: inv.notes || '',
      voidReason: inv.voidReason || '',
      reason: '',
    });
  };

  const editDiffEntries = useMemo(() => {
    if (!editInvoiceTarget) return [];
    const parsedCents = Math.round(Number(editInvoiceForm.amountDecimal || 0) * 100);
    const candidates: Array<{ field: string; before: unknown; after: unknown }> = [
      { field: 'planCode', before: editInvoiceTarget.planCode, after: editInvoiceForm.planCode },
      {
        field: 'billingCycle',
        before: editInvoiceTarget.billingCycle,
        after: editInvoiceForm.billingCycle,
      },
      { field: 'amountCents', before: editInvoiceTarget.amountCents, after: parsedCents },
      {
        field: 'currency',
        before: editInvoiceTarget.currency || 'USD',
        after: editInvoiceForm.currency,
      },
      {
        field: 'periodStart',
        before: editInvoiceTarget.periodStart,
        after: editInvoiceForm.periodStart,
      },
      { field: 'periodEnd', before: editInvoiceTarget.periodEnd, after: editInvoiceForm.periodEnd },
      { field: 'dueDate', before: editInvoiceTarget.dueDate || '', after: editInvoiceForm.dueDate },
      { field: 'status', before: editInvoiceTarget.status, after: editInvoiceForm.status },
      {
        field: 'paymentMethod',
        before: editInvoiceTarget.paymentMethod || 'bank_transfer',
        after: editInvoiceForm.paymentMethod,
      },
      {
        field: 'paymentMethodNote',
        before: editInvoiceTarget.paymentMethodNote || '',
        after: editInvoiceForm.paymentMethodNote.trim(),
      },
      {
        field: 'paymentReference',
        before: editInvoiceTarget.paymentReference || '',
        after: editInvoiceForm.paymentReference.trim(),
      },
      {
        field: 'paidDate',
        before: editInvoiceTarget.paidDate || '',
        after:
          editInvoiceForm.status === 'recorded_paid' ? editInvoiceForm.paidDate.trim() : '',
      },
      {
        field: 'notes',
        before: editInvoiceTarget.notes || '',
        after: editInvoiceForm.notes.trim(),
      },
    ];
    if (editInvoiceForm.status === 'void') {
      candidates.push({
        field: 'voidReason',
        before: editInvoiceTarget.voidReason || '',
        after: editInvoiceForm.voidReason.trim() || editInvoiceForm.reason.trim(),
      });
    }
    return candidates.filter((c) => String(c.before ?? '') !== String(c.after ?? ''));
  }, [editInvoiceTarget, editInvoiceForm]);

  const handleReviewInvoiceEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editInvoiceTarget) return;
    const rawAmount = Number(editInvoiceForm.amountDecimal);
    if (
      !Number.isFinite(rawAmount) ||
      rawAmount <= 0
    ) {
      setEditInvoiceError('Amount must be greater than zero.');
      return;
    }
    const decimals = getCurrencyDecimals(editInvoiceForm.currency);
    const amountPattern = decimals === 0 ? /^\d+$/ : /^\d+(\.\d{1,2})?$/;
    if (!amountPattern.test(editInvoiceForm.amountDecimal.trim())) {
      setEditInvoiceError(
        decimals === 0
          ? `${editInvoiceForm.currency} amounts must be whole numbers with no decimals.`
          : 'Amount can have at most 2 decimal places.'
      );
      return;
    }
    if (editInvoiceForm.periodEnd <= editInvoiceForm.periodStart) {
      setEditInvoiceError('Billing period end must be after period start.');
      return;
    }
    if (
      editInvoiceForm.status === 'recorded_paid' &&
      editInvoiceForm.paidDate &&
      editInvoiceForm.paidDate > new Date().toISOString().slice(0, 10)
    ) {
      setEditInvoiceError('Payment date cannot be in the future.');
      return;
    }
    if (editInvoiceForm.reason.trim().length < 5) {
      setEditInvoiceError('A written edit reason (minimum 5 characters) is required.');
      return;
    }
    if (editDiffEntries.length === 0) {
      setEditInvoiceError('No invoice fields were changed.');
      return;
    }
    setEditInvoiceError(null);
    setEditInvoiceStep('confirm');
  };

  const handleConfirmInvoiceEdit = async () => {
    if (!editInvoiceTarget) return;
    const parsedCents = Math.round(Number(editInvoiceForm.amountDecimal) * 100);
    setSavingInvoiceEdit(true);
    const ok = await onEditInvoice(editInvoiceTarget.id, {
      planCode: editInvoiceForm.planCode,
      billingCycle: editInvoiceForm.billingCycle,
      amountCents: parsedCents,
      currency: editInvoiceForm.currency,
      amountOverridden: editAmountOverridden,
      periodStart: editInvoiceForm.periodStart,
      periodEnd: editInvoiceForm.periodEnd,
      dueDate: editInvoiceForm.dueDate || undefined,
      status: editInvoiceForm.status,
      paymentMethod: editInvoiceForm.paymentMethod,
      paymentMethodNote: editInvoiceForm.paymentMethodNote.trim(),
      paymentReference: editInvoiceForm.paymentReference.trim(),
      paidDate: editInvoiceForm.status === 'recorded_paid' ? editInvoiceForm.paidDate : '',
      notes: editInvoiceForm.notes.trim(),
      ...(editInvoiceForm.status === 'void'
        ? { voidReason: editInvoiceForm.voidReason.trim() || editInvoiceForm.reason.trim() }
        : {}),
      reason: editInvoiceForm.reason.trim(),
      expectedVersion: editInvoiceTarget.version ?? 1,
    });
    setSavingInvoiceEdit(false);
    if (ok) {
      setEditInvoiceTarget(null);
      setEditInvoiceStep('form');
    }
  };

  const handleVoidSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidInvoiceTarget) return;
    setVoidingInvoice(true);
    const ok = await onVoidInvoice(voidInvoiceTarget.id, {
      reason: voidReasonInput.trim(),
      expectedVersion: voidInvoiceTarget.version ?? 1,
    });
    setVoidingInvoice(false);
    if (ok) {
      setVoidInvoiceTarget(null);
      setVoidReasonInput('');
    }
  };

  const openRevisionHistory = async (inv: SubscriptionInvoiceItem) => {
    setHistoryInvoice(inv);
    setRevisionRows([]);
    setLoadingRevisions(true);
    const res = await onFetchInvoiceRevisions(inv.id);
    setLoadingRevisions(false);
    if (res) {
      setRevisionRows(res.revisions);
    }
  };

  const filteredTenants = useMemo(() => {
    const rows = billingData?.tenants || [];
    const q = tenantQuery.trim().toLowerCase();
    return rows.filter((row) => {
      if (tenantPlanFilter !== 'all' && row.subscription.planCode !== tenantPlanFilter) {
        return false;
      }
      if (tenantStatusFilter !== 'all' && row.subscription.status !== tenantStatusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        row.organisationName.toLowerCase().includes(q) ||
        row.organisationSlug.toLowerCase().includes(q)
      );
    });
  }, [billingData?.tenants, tenantQuery, tenantPlanFilter, tenantStatusFilter]);

  const visibleRequests = useMemo(() => {
    const reqs = billingData?.upgradeRequests || [];
    return showAllRequests ? reqs : reqs.filter((r) => r.status === 'pending');
  }, [billingData?.upgradeRequests, showAllRequests]);

  const summary = billingData?.summary;

  return (
    <div className="space-y-6">
      {/* Manual Billing Mode Banner + KPI Strip */}
      <div className="bg-[#0C182B] border border-amber-500/30 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="text-xs font-semibold text-amber-300">
            {summary?.billingModeLabel ||
              'Manual / Offline Billing Only (No Online Payment Provider Connected)'}
          </div>
          <p className="text-[11px] text-slate-300">
            Review tenant upgrade requests, override capacity limits with audit reasons, and issue
            or reconcile manual invoices.
          </p>
        </div>
        <button
          type="button"
          onClick={() => openNewInvoiceModal()}
          className="min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-[#060D1A] rounded-md cursor-pointer shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Record Manual Invoice</span>
        </button>
      </div>

      {summary && (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            { label: 'Active Paid', value: summary.activeSubscriptions, tone: 'text-emerald-300' },
            { label: 'Active Trials', value: summary.trialSubscriptions, tone: 'text-teal-300' },
            {
              label: 'Grace / Suspended',
              value: `${summary.graceSubscriptions} / ${summary.suspendedSubscriptions}`,
              tone: 'text-amber-300',
            },
            {
              label: 'Near / Over Quota',
              value: `${summary.nearLimitOrganisations} / ${summary.overLimitOrganisations}`,
              tone: summary.overLimitOrganisations > 0 ? 'text-rose-300' : 'text-white',
            },
            {
              label: 'Est. Manual MRR',
              value: formatCentsUsd(summary.estimatedManualMrrCents),
              tone: 'text-cyan-300',
            },
            {
              label: 'Recorded Paid',
              value: formatCentsUsd(summary.totalRecordedPaidInvoicesCents),
              sub:
                (summary.voidedInvoicesCount ?? 0) > 0
                  ? `Excl. ${summary.voidedInvoicesCount} voided`
                  : 'Voided excluded',
              tone: 'text-emerald-300',
            },
          ].map((card) => (
            <div key={card.label} className="bg-[#0C182B] border border-slate-800 rounded-lg p-3.5">
              <div className="text-[11px] text-slate-400">{card.label}</div>
              <div className={`mt-1 text-lg font-bold font-mono tabular-nums ${card.tone}`}>
                {card.value}
              </div>
              {'sub' in card && card.sub && (
                <div className="mt-0.5 text-[10px] text-slate-500">{card.sub}</div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Tier Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {SUBSCRIPTION_PLANS.map((plan) => {
          const tenantRows = organisations.filter(
            (o) => (o.organisation.subscriptionPlan || 'starter') === plan.value
          );
          const totalTierAssets = tenantRows.reduce((s, r) => s + r.assetsCount, 0);
          const totalTierMembers = tenantRows.reduce((s, r) => s + r.membersCount, 0);
          const isDefault = defaultPlan === plan.value;

          return (
            <div
              key={plan.value}
              className="bg-[#0C182B] border border-slate-800 rounded-lg p-5 flex flex-col justify-between space-y-4"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-white font-display">{plan.label}</h3>
                  {isDefault && <StatusLabel tone="cyan" label="Default Tier" />}
                </div>
                <p className="text-xs text-slate-400 mt-1">{plan.audience}</p>
                <div className="mt-3 pt-3 border-t border-slate-800/80 space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Asset cap</span>
                    <span className="text-slate-200 font-mono">{plan.assetLimit}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Team & branch cap</span>
                    <span className="text-slate-200 font-mono">{plan.branchLimit}</span>
                  </div>
                </div>
              </div>

              <div className="bg-[#081221] border border-slate-800 rounded-md p-3 grid grid-cols-3 gap-2 text-center">
                <div>
                  <div className="text-[10px] text-slate-400">Tenants</div>
                  <div className="text-sm font-bold font-mono tabular-nums text-white mt-0.5">
                    {planBreakdown[plan.value] ?? tenantRows.length}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">Assets</div>
                  <div className="text-sm font-bold font-mono tabular-nums text-teal-300 mt-0.5">
                    {totalTierAssets.toLocaleString()}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">Users</div>
                  <div className="text-sm font-bold font-mono tabular-nums text-cyan-300 mt-0.5">
                    {totalTierMembers.toLocaleString()}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Upgrade Requests Inbox */}
      <div className="bg-[#0C182B] border border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-white">Plan Upgrade & Change Requests</h3>
            {summary && summary.pendingUpgradeRequests > 0 && (
              <StatusLabel tone="amber" label={`${summary.pendingUpgradeRequests} Pending`} />
            )}
          </div>
          <button
            type="button"
            onClick={() => setShowAllRequests((v) => !v)}
            className="min-h-[36px] px-2.5 py-1 text-xs font-medium text-amber-300 border border-slate-700 bg-[#081221] hover:bg-[#102038] rounded cursor-pointer"
          >
            {showAllRequests ? 'Show Pending Only' : 'Show All Requests'}
          </button>
        </div>

        {loadingBilling && !billingData ? (
          <EmptyStateRow message="Loading upgrade requests and tenant billing ledger…" />
        ) : visibleRequests.length === 0 ? (
          <EmptyStateRow
            message={
              showAllRequests
                ? 'No upgrade requests recorded yet.'
                : 'No pending upgrade requests requiring review.'
            }
          />
        ) : (
          <>
            <div className="md:hidden divide-y divide-slate-800/80">
              {visibleRequests.map((reqItem) => (
                <MobileRecordCard
                  key={reqItem.id}
                  dark
                  code={`REQ-${reqItem.id} · ${isoDateOnly(reqItem.createdAt)}`}
                  title={reqItem.organisationName || `Org #${reqItem.organisationId}`}
                  subtitle={`${reqItem.currentPlanCode} → ${reqItem.requestedPlanCode} (${reqItem.billingCycle})`}
                  badge={<StatusLabel tone={subscriptionTone(reqItem.status)} label={reqItem.status} />}
                  summaryFields={[
                    { label: 'Requested By', value: reqItem.requestedByEmail },
                    { label: 'Notes', value: reqItem.notes || '—' },
                  ]}
                  detailFields={[
                    { label: 'Decision Reason', value: reqItem.resolutionReason || 'Pending review' },
                  ]}
                  actions={
                    reqItem.status === 'pending' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setResolveTarget({ req: reqItem, decision: 'declined' });
                            setResolveReason('');
                          }}
                          className="min-h-[44px] px-3 py-1.5 text-xs font-medium text-rose-300 border border-rose-500/40 rounded cursor-pointer"
                        >
                          Decline
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setResolveTarget({ req: reqItem, decision: 'approved' });
                            setResolveReason('');
                          }}
                          className="min-h-[44px] px-3 py-1.5 text-xs font-semibold text-[#060D1A] bg-emerald-400 rounded cursor-pointer"
                        >
                          Approve
                        </button>
                      </>
                    ) : undefined
                  }
                />
              ))}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#081221] border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-medium">Organisation</th>
                    <th className="px-4 py-3 font-medium">Transition</th>
                    <th className="px-4 py-3 font-medium">Requester & Notes</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {visibleRequests.map((reqItem) => (
                    <tr key={reqItem.id} className="hover:bg-[#102038]/50">
                      <td className="px-4 py-3 font-semibold text-white">
                        {reqItem.organisationName || `Org #${reqItem.organisationId}`}
                        <div className="text-[11px] font-mono text-slate-400">
                          {isoDateOnly(reqItem.createdAt)}
                        </div>
                      </td>
                      <td className="px-4 py-3 capitalize text-cyan-300 font-medium">
                        {reqItem.currentPlanCode} → {reqItem.requestedPlanCode} ({reqItem.billingCycle})
                      </td>
                      <td className="px-4 py-3 text-slate-300 max-w-md">
                        <div className="font-mono text-[11px] text-slate-400">
                          {reqItem.requestedByEmail}
                        </div>
                        <div className="mt-0.5">{reqItem.notes || '—'}</div>
                        {reqItem.resolutionReason && (
                          <div className="text-[11px] text-amber-300 mt-0.5">
                            Resolution: {reqItem.resolutionReason}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <StatusLabel tone={subscriptionTone(reqItem.status)} label={reqItem.status} />
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                        {reqItem.status === 'pending' ? (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setResolveTarget({ req: reqItem, decision: 'declined' });
                                setResolveReason('');
                              }}
                              className="px-2.5 py-1.5 text-[11px] font-medium text-rose-300 border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 rounded cursor-pointer"
                            >
                              Decline
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setResolveTarget({ req: reqItem, decision: 'approved' });
                                setResolveReason('');
                              }}
                              className="px-2.5 py-1.5 text-[11px] font-semibold text-[#060D1A] bg-emerald-400 hover:bg-emerald-300 rounded cursor-pointer"
                            >
                              Approve Plan
                            </button>
                          </>
                        ) : (
                          <span className="text-[11px] text-slate-500 font-mono">Resolved</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Tenant Subscriptions, Live Usage (Users/Assets/Branches/Storage) & Override Controls */}
      <div className="bg-[#0C182B] border border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-white">
              Tenant Subscriptions, Quotas & Storage Utilization
            </h3>
            <p className="text-[11px] text-slate-400">
              All plan, status, grace-period, and custom quota changes require a written audit
              reason.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={tenantQuery}
                onChange={(e) => setTenantQuery(e.target.value)}
                placeholder="Search tenant…"
                className="w-full sm:w-48 min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
              />
            </div>
            <MobileFilterSheet
              dark
              title="Filter Tenant Subscriptions"
              activeFilterCount={
                (tenantPlanFilter !== 'all' ? 1 : 0) + (tenantStatusFilter !== 'all' ? 1 : 0)
              }
              onReset={() => {
                setTenantPlanFilter('all');
                setTenantStatusFilter('all');
              }}
            >
              <select
                value={tenantPlanFilter}
                onChange={(e) => setTenantPlanFilter(e.target.value)}
                className="bg-[#060D1A] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-amber-400"
              >
                <option value="all">All plans</option>
                {SUBSCRIPTION_PLANS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
              <select
                value={tenantStatusFilter}
                onChange={(e) => setTenantStatusFilter(e.target.value)}
                className="bg-[#060D1A] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-amber-400"
              >
                <option value="all">All sub statuses</option>
                {SUBSCRIPTION_STATUSES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </MobileFilterSheet>
          </div>
        </div>

        <div className="md:hidden divide-y divide-slate-800/80">
          {filteredTenants.map((row) => {
            const s = row.subscription;
            return (
              <MobileRecordCard
                key={row.organisationId}
                dark
                code={`${row.organisationSlug} · ${s.planName} (${s.billingCycle})`}
                title={row.organisationName}
                badge={<StatusLabel tone={subscriptionTone(s.status)} label={s.status} />}
                summaryFields={[
                  {
                    label: 'Users / Assets',
                    value: `${s.usage.usersCount}/${s.limits.maxUsers ?? '∞'} · ${
                      s.usage.assetsCount
                    }/${s.limits.maxAssets ?? '∞'}`,
                  },
                  {
                    label: 'Branches / Storage',
                    value: `${s.usage.branchesCount}/${
                      s.limits.maxBranches ?? '∞'
                    } · ${formatStorageBytes(s.usage.storageBytes)}`,
                  },
                ]}
                detailFields={[
                  { label: 'Trial Ends', value: isoDateOnly(s.trialEndsAt) || '—' },
                  { label: 'Grace Ends', value: isoDateOnly(s.graceEndsAt) || '—' },
                ]}
                actions={
                  <>
                    <button
                      type="button"
                      onClick={() => openNewInvoiceModal(row.organisationId, s.planCode)}
                      className="min-h-[44px] px-3 py-1.5 text-xs font-medium text-slate-200 border border-slate-700 rounded cursor-pointer"
                    >
                      Invoice
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditTenant(row)}
                      className="min-h-[44px] px-3 py-1.5 text-xs font-semibold text-[#060D1A] bg-amber-400 rounded cursor-pointer"
                    >
                      Manage Plan
                    </button>
                  </>
                }
              />
            );
          })}
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#081221] border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium">Organisation</th>
                <th className="px-4 py-3 font-medium">Plan & Status</th>
                <th className="px-4 py-3 font-medium min-w-[160px]">Users & Branches</th>
                <th className="px-4 py-3 font-medium min-w-[160px]">Assets</th>
                <th className="px-4 py-3 font-medium min-w-[160px]">Storage</th>
                <th className="px-4 py-3 font-medium text-right">Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {filteredTenants.map((row) => {
                const s = row.subscription;
                return (
                  <tr key={row.organisationId} className="hover:bg-[#102038]/50">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-white">{row.organisationName}</div>
                      <div className="text-[11px] text-slate-400 font-mono">
                        {row.organisationSlug}
                        {s.isWriteLocked ? ' · WRITE-LOCKED' : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3 space-y-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-cyan-300">{s.planName}</span>
                        <StatusLabel tone={subscriptionTone(s.status)} label={s.status} />
                      </div>
                      <div className="text-[11px] text-slate-400 capitalize">
                        {s.billingCycle}
                        {s.status === 'trial' && s.trialEndsAt
                          ? ` · trial ${isoDateOnly(s.trialEndsAt)}`
                          : s.status === 'grace' && s.graceEndsAt
                          ? ` · grace ${isoDateOnly(s.graceEndsAt)}`
                          : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3 space-y-1.5">
                      <QuotaMeter
                        label="Users"
                        used={s.usage.usersCount}
                        limit={s.limits.maxUsers}
                      />
                      <div className="text-[11px] font-mono text-slate-400">
                        Branches: {s.usage.branchesCount} / {s.limits.maxBranches ?? '∞'}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <QuotaMeter
                        label="Assets"
                        used={s.usage.assetsCount}
                        limit={s.limits.maxAssets}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-[11px] font-mono text-slate-200 mb-1">
                        {formatStorageBytes(s.usage.storageBytes)} /{' '}
                        {s.limits.maxStorageBytes === null
                          ? '∞'
                          : formatStorageBytes(s.limits.maxStorageBytes)}
                      </div>
                      {s.limits.maxStorageBytes !== null && (
                        <QuotaMeter
                          label="Storage"
                          used={s.usage.storageBytes}
                          limit={s.limits.maxStorageBytes}
                        />
                      )}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                      <button
                        type="button"
                        onClick={() => openNewInvoiceModal(row.organisationId, s.planCode)}
                        className="px-2.5 py-1.5 text-[11px] font-medium text-slate-200 border border-slate-700 hover:bg-white/5 rounded cursor-pointer"
                      >
                        Record Invoice
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditTenant(row)}
                        className="px-2.5 py-1.5 text-[11px] font-semibold text-amber-300 border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 rounded cursor-pointer"
                      >
                        Manage Plan
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {filteredTenants.length === 0 && !loadingBilling && (
          <EmptyStateRow message="No matching tenant subscriptions found." />
        )}
      </div>

      {/* Manual Invoices Ledger */}
      <div className="bg-[#0C182B] border border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white">Manual Invoices Ledger</h3>
            <p className="text-[11px] text-slate-400">
              Immutable invoice numbers (INV-YYYY-XXXX). Every edit saves a permanent revision with
              reason. Voided invoices stay visible and are excluded from revenue totals.
            </p>
          </div>
          <button
            type="button"
            onClick={() => openNewInvoiceModal()}
            className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#060D1A] bg-amber-400 hover:bg-amber-300 rounded cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Manual Invoice</span>
          </button>
        </div>

        {!billingData || billingData.invoices.length === 0 ? (
          <EmptyStateRow message="No manual invoices recorded yet." />
        ) : (
          <>
            <div className="md:hidden divide-y divide-slate-800/80">
              {billingData.invoices.map((inv) => {
                const isVoid = inv.status === 'void';
                const replacedByInv = inv.replacedByInvoiceId
                  ? billingData.invoices.find((x) => x.id === inv.replacedByInvoiceId)
                  : undefined;
                const replacesInv = inv.replacesInvoiceId
                  ? billingData.invoices.find((x) => x.id === inv.replacesInvoiceId)
                  : undefined;
                return (
                  <div key={inv.id} className={isVoid ? 'opacity-65 bg-slate-900/40' : ''}>
                    <MobileRecordCard
                      dark
                      code={`${inv.invoiceNumber} · ${inv.issuedDate}${
                        (inv.revisionCount ?? 0) > 0 ? ` · v${inv.version ?? 1}` : ''
                      }`}
                      title={inv.organisationName || `Org #${inv.organisationId}`}
                      subtitle={
                        <span className="space-y-1 block">
                          <span>
                            {inv.planCode} ({inv.billingCycle}) · {inv.periodStart} →{' '}
                            {inv.periodEnd}
                          </span>
                          {isVoid && inv.voidReason && (
                            <span className="block text-[11px] text-rose-300">
                              Void reason: {inv.voidReason}
                            </span>
                          )}
                          {replacesInv && (
                            <span className="inline-block text-[10px] font-mono text-cyan-300 mr-2">
                              Replaces {replacesInv.invoiceNumber}
                            </span>
                          )}
                          {replacedByInv && (
                            <span className="inline-block text-[10px] font-mono text-amber-300">
                              Replaced by {replacedByInv.invoiceNumber}
                            </span>
                          )}
                        </span>
                      }
                      badge={
                        <StatusLabel
                          tone={subscriptionTone(inv.status)}
                          label={
                            inv.status === 'recorded_paid'
                              ? 'Paid'
                              : inv.status === 'void'
                              ? 'Void'
                              : 'Unpaid'
                          }
                        />
                      }
                      summaryFields={[
                        {
                          label: 'Amount',
                          value: formatCentsUsd(inv.amountCents, inv.currency),
                        },
                        {
                          label: 'Method / Ref',
                          value: `${getPaymentMethodLabel(inv.paymentMethod)}${
                            inv.paymentReference ? ` · ${inv.paymentReference}` : ''
                          }`,
                        },
                      ]}
                      detailFields={[
                        { label: 'Due Date', value: inv.dueDate || '—' },
                        { label: 'Paid Date', value: inv.paidDate || '—' },
                        { label: 'Revisions', value: String(inv.revisionCount ?? 0) },
                        { label: 'Internal Notes', value: inv.notes || '—' },
                      ]}
                      actions={
                        <>
                          <button
                            type="button"
                            onClick={() => setPreviewInvoice(inv)}
                            className="min-h-[44px] px-3 py-1.5 text-xs font-medium text-slate-200 border border-slate-700 rounded cursor-pointer"
                          >
                            Receipt
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditInvoiceModal(inv)}
                            className="min-h-[44px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-cyan-300 border border-cyan-500/40 rounded cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => openRevisionHistory(inv)}
                            className="min-h-[44px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-300 border border-slate-700 rounded cursor-pointer"
                          >
                            <History className="w-3.5 h-3.5" />
                            History
                          </button>
                          {inv.status === 'pending' && (
                            <button
                              type="button"
                              onClick={() => {
                                setInvoiceStatusTarget({
                                  invoice: inv,
                                  nextStatus: 'recorded_paid',
                                });
                                setInvoiceStatusReason('');
                              }}
                              className="min-h-[44px] px-3 py-1.5 text-xs font-semibold text-[#060D1A] bg-emerald-400 rounded cursor-pointer"
                            >
                              Mark Paid
                            </button>
                          )}
                          {!isVoid && (
                            <button
                              type="button"
                              onClick={() => {
                                setVoidInvoiceTarget(inv);
                                setVoidReasonInput('');
                              }}
                              className="min-h-[44px] px-3 py-1.5 text-xs font-medium text-rose-300 border border-rose-500/40 rounded cursor-pointer"
                            >
                              Void
                            </button>
                          )}
                          {isVoid && !inv.replacedByInvoiceId && (
                            <button
                              type="button"
                              onClick={() => openReplaceInvoiceModal(inv)}
                              className="min-h-[44px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#060D1A] bg-amber-400 rounded cursor-pointer"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              Replace
                            </button>
                          )}
                        </>
                      }
                    />
                  </div>
                );
              })}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#081221] border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-medium">Invoice #</th>
                    <th className="px-4 py-3 font-medium">Organisation</th>
                    <th className="px-4 py-3 font-medium">Plan & Period</th>
                    <th className="px-4 py-3 font-medium">Amount</th>
                    <th className="px-4 py-3 font-medium">Payment & Status</th>
                    <th className="px-4 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {billingData.invoices.map((inv) => {
                    const isVoid = inv.status === 'void';
                    const replacedByInv = inv.replacedByInvoiceId
                      ? billingData.invoices.find((x) => x.id === inv.replacedByInvoiceId)
                      : undefined;
                    const replacesInv = inv.replacesInvoiceId
                      ? billingData.invoices.find((x) => x.id === inv.replacesInvoiceId)
                      : undefined;
                    return (
                      <tr
                        key={inv.id}
                        className={
                          isVoid
                            ? 'opacity-60 bg-slate-900/50 hover:opacity-80 transition-opacity'
                            : 'hover:bg-[#102038]/50'
                        }
                      >
                        <td className="px-4 py-3 font-mono font-semibold text-amber-300">
                          <div className={isVoid ? 'line-through text-slate-400' : ''}>
                            {inv.invoiceNumber}
                          </div>
                          <div className="text-[11px] text-slate-400 font-normal">
                            Issued {inv.issuedDate}
                            {inv.dueDate ? ` · Due ${inv.dueDate}` : ''}
                          </div>
                          {(inv.revisionCount ?? 0) > 0 && (
                            <div className="text-[10px] text-cyan-300 font-normal mt-0.5">
                              v{inv.version ?? 1} · {inv.revisionCount} rev
                              {inv.revisionCount === 1 ? '' : 's'}
                            </div>
                          )}
                          {replacesInv && (
                            <div className="text-[10px] text-cyan-300 font-normal mt-0.5">
                              Replaces {replacesInv.invoiceNumber}
                            </div>
                          )}
                          {replacedByInv && (
                            <div className="text-[10px] text-amber-300 font-normal mt-0.5">
                              Replaced by {replacedByInv.invoiceNumber}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 font-semibold text-white">
                          {inv.organisationName || `Org #${inv.organisationId}`}
                        </td>
                        <td className="px-4 py-3 text-slate-300">
                          <span className="capitalize">{inv.planCode}</span> ({inv.billingCycle})
                          <div className="text-[11px] font-mono text-slate-400">
                            {inv.periodStart} → {inv.periodEnd}
                          </div>
                          {inv.lastEditedAt && (
                            <div className="text-[10px] text-slate-400 mt-0.5">
                              Edited {isoDateOnly(inv.lastEditedAt)}
                              {inv.lastEditedByEmail ? ` by ${inv.lastEditedByEmail}` : ''}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono font-semibold text-white">
                          <span className={isVoid ? 'line-through text-slate-400' : ''}>
                            {formatCentsUsd(inv.amountCents, inv.currency)}
                          </span>
                          <div className="text-[10px] text-slate-400 font-normal flex flex-wrap items-center gap-1">
                            <span>{inv.currency || 'USD'}</span>
                            {inv.amountOverridden && (
                              <span className="text-amber-300">· Overridden</span>
                            )}
                          </div>
                          {inv.baseUsdAmount && inv.fxRateUsed && inv.currency !== 'USD' && (
                            <div className="text-[10px] text-slate-500 font-normal">
                              USD {Number(inv.baseUsdAmount).toFixed(2)} @{' '}
                              {Number(inv.fxRateUsed).toLocaleString('en-US', {
                                maximumFractionDigits: 6,
                              })}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <StatusLabel
                            tone={subscriptionTone(inv.status)}
                            label={
                              inv.status === 'recorded_paid'
                                ? 'Paid'
                                : inv.status === 'void'
                                ? 'Void'
                                : 'Unpaid'
                            }
                          />
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {getPaymentMethodLabel(inv.paymentMethod)}
                            {inv.paymentReference ? ` · ${inv.paymentReference}` : ''}
                          </div>
                          {inv.paidDate && !isVoid && (
                            <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                              Paid {inv.paidDate}
                            </div>
                          )}
                          {isVoid && inv.voidReason && (
                            <div className="text-[11px] text-rose-300 mt-0.5 max-w-[220px]">
                              Void: {inv.voidReason}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPreviewInvoice(inv)}
                              className="px-2 py-1.5 text-[11px] font-medium text-slate-200 border border-slate-700 hover:bg-white/5 rounded cursor-pointer"
                            >
                              Receipt
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditInvoiceModal(inv)}
                              className="inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-medium text-cyan-300 border border-cyan-500/40 hover:bg-cyan-500/10 rounded cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => openRevisionHistory(inv)}
                              className="inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-medium text-slate-300 border border-slate-700 hover:bg-white/5 rounded cursor-pointer"
                            >
                              <History className="w-3 h-3" />
                              History
                            </button>
                            {inv.status === 'pending' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setInvoiceStatusTarget({
                                    invoice: inv,
                                    nextStatus: 'recorded_paid',
                                  });
                                  setInvoiceStatusReason('');
                                }}
                                className="px-2 py-1.5 text-[11px] font-semibold text-[#060D1A] bg-emerald-400 hover:bg-emerald-300 rounded cursor-pointer"
                              >
                                Mark Paid
                              </button>
                            )}
                            {!isVoid && (
                              <button
                                type="button"
                                onClick={() => {
                                  setVoidInvoiceTarget(inv);
                                  setVoidReasonInput('');
                                }}
                                className="px-2 py-1.5 text-[11px] font-medium text-rose-300 border border-rose-500/40 hover:bg-rose-500/10 rounded cursor-pointer"
                              >
                                Void
                              </button>
                            )}
                            {isVoid && !inv.replacedByInvoiceId && (
                              <button
                                type="button"
                                onClick={() => openReplaceInvoiceModal(inv)}
                                className="inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-semibold text-[#060D1A] bg-amber-400 hover:bg-amber-300 rounded cursor-pointer"
                              >
                                <RefreshCw className="w-3 h-3" />
                                Replace
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Exchange Rates Management Panel (Manual Only — No Live FX API) */}
      <div className="bg-[#0C182B] border border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white">Exchange Rates (Manual per USD)</h3>
            <p className="text-[11px] text-slate-400">
              Used to auto-convert USD plan prices on manual invoices. Every edit requires a
              reason, keeps history, and is audit-logged.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setRateHistoryCurrencyFilter('all');
              setRateHistoryOpen(true);
            }}
            className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 border border-slate-700 bg-[#081221] hover:bg-[#102038] rounded cursor-pointer"
          >
            <History className="w-3.5 h-3.5" />
            <span>Rate History</span>
          </button>
        </div>

        {loadingBilling && !billingData?.exchangeRates ? (
          <EmptyStateRow message="Loading configured exchange rates…" />
        ) : !billingData?.exchangeRates || billingData.exchangeRates.length === 0 ? (
          <EmptyStateRow message="No exchange rates configured yet. Run database migration 0004_platform_exchange_rates." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#081221] border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-4 py-3 font-medium">Currency</th>
                  <th className="px-4 py-3 font-medium">Rate per 1 USD</th>
                  <th className="px-4 py-3 font-medium">Decimals</th>
                  <th className="px-4 py-3 font-medium">Last Updated</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {billingData.exchangeRates.map((rate) => {
                  const stale = rate.currency !== 'USD' && isExchangeRateStale(rate.updatedAt);
                  const decimals = getCurrencyDecimals(rate.currency);
                  return (
                    <tr key={rate.currency} className="hover:bg-[#102038]/50">
                      <td className="px-4 py-3 font-mono font-semibold text-white">
                        {rate.currency}
                      </td>
                      <td className="px-4 py-3 font-mono text-cyan-300">
                        {Number(rate.ratePerUsd).toLocaleString('en-US', {
                          minimumFractionDigits: rate.currency === 'USD' ? 0 : 2,
                          maximumFractionDigits: 6,
                        })}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-300">{decimals}</td>
                      <td className="px-4 py-3 text-slate-300">
                        <div className="font-mono text-[11px]">
                          {formatRateDateLabel(rate.updatedAt)}
                        </div>
                        <div className="text-[10px] text-slate-500">{rate.updatedByEmail}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {rate.currency === 'USD' ? (
                            <StatusLabel tone="cyan" label="Base currency" />
                          ) : rate.needsReview ? (
                            <StatusLabel tone="amber" label="Needs review" />
                          ) : (
                            <StatusLabel tone="emerald" label="Reviewed" />
                          )}
                          {stale && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold rounded border border-rose-500/40 bg-rose-500/15 text-rose-200">
                              <AlertTriangle className="w-3 h-3" />
                              Older than 30 days
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => {
                            setRateHistoryCurrencyFilter(rate.currency);
                            setRateHistoryOpen(true);
                          }}
                          className="px-2 py-1.5 text-[11px] font-medium text-slate-300 border border-slate-700 hover:bg-white/5 rounded cursor-pointer"
                        >
                          History
                        </button>
                        {rate.currency !== 'USD' && (
                          <button
                            type="button"
                            onClick={() => openEditRateModal(rate)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-amber-300 border border-amber-500/40 hover:bg-amber-500/10 rounded cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                            Edit
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Edit Tenant Subscription & Quota Overrides Modal */}
      {editTenant && (
        <ResponsiveModal
          dark
          onClose={() => setEditTenant(null)}
          title={`Manage Subscription — ${editTenant.organisationName}`}
          subtitle="Non-destructive downgrades automatically start a 7-day grace period if usage exceeds new limits."
          maxWidthClass="sm:max-w-2xl"
        >
          <form onSubmit={handleSaveSubscription} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-medium text-slate-300 mb-1">Plan Tier</label>
                <select
                  value={subForm.planCode}
                  onChange={(e) =>
                    setSubForm((f) => ({
                      ...f,
                      planCode: e.target.value as 'starter' | 'professional' | 'enterprise',
                    }))
                  }
                  className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white"
                >
                  {SUBSCRIPTION_PLANS.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-300 mb-1">Status</label>
                <select
                  value={subForm.status}
                  onChange={(e) =>
                    setSubForm((f) => ({
                      ...f,
                      status: e.target.value as SubscriptionStatusType,
                    }))
                  }
                  className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white"
                >
                  {SUBSCRIPTION_STATUSES.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-300 mb-1">Billing Cycle</label>
                <select
                  value={subForm.billingCycle}
                  onChange={(e) =>
                    setSubForm((f) => ({
                      ...f,
                      billingCycle: e.target.value as BillingCycleType,
                    }))
                  }
                  className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white"
                >
                  {BILLING_CYCLES.map((b) => (
                    <option key={b.value} value={b.value}>
                      {b.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-medium text-slate-300 mb-1">Trial Ends (ISO Date)</label>
                <input
                  type="date"
                  value={subForm.trialEndsAt}
                  onChange={(e) => setSubForm((f) => ({ ...f, trialEndsAt: e.target.value }))}
                  className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-300 mb-1">Period End (ISO Date)</label>
                <input
                  type="date"
                  value={subForm.currentPeriodEnd}
                  onChange={(e) =>
                    setSubForm((f) => ({ ...f, currentPeriodEnd: e.target.value }))
                  }
                  className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-300 mb-1">Grace Ends (ISO Date)</label>
                <input
                  type="date"
                  value={subForm.graceEndsAt}
                  onChange={(e) => setSubForm((f) => ({ ...f, graceEndsAt: e.target.value }))}
                  className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block font-medium text-slate-300 mb-1">Max Users Override</label>
                <input
                  type="number"
                  min={1}
                  placeholder="Plan default"
                  value={subForm.customMaxUsers}
                  onChange={(e) => setSubForm((f) => ({ ...f, customMaxUsers: e.target.value }))}
                  className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-300 mb-1">Max Assets Override</label>
                <input
                  type="number"
                  min={1}
                  placeholder="Plan default"
                  value={subForm.customMaxAssets}
                  onChange={(e) => setSubForm((f) => ({ ...f, customMaxAssets: e.target.value }))}
                  className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-300 mb-1">Max Branches Override</label>
                <input
                  type="number"
                  min={1}
                  placeholder="Plan default"
                  value={subForm.customMaxBranches}
                  onChange={(e) =>
                    setSubForm((f) => ({ ...f, customMaxBranches: e.target.value }))
                  }
                  className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-300 mb-1">Storage Override (MB)</label>
                <input
                  type="number"
                  min={1}
                  placeholder="Plan default"
                  value={subForm.customMaxStorageMb}
                  onChange={(e) =>
                    setSubForm((f) => ({ ...f, customMaxStorageMb: e.target.value }))
                  }
                  className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block font-medium text-amber-300 mb-1">
                Mandatory Audit Justification * (min 5 characters)
              </label>
              <input
                type="text"
                required
                minLength={5}
                maxLength={300}
                value={subForm.reason}
                onChange={(e) => setSubForm((f) => ({ ...f, reason: e.target.value }))}
                placeholder="e.g., Approved annual enterprise contract INV-2026-0001"
                className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-amber-500/40 rounded-md px-3 py-2 text-white"
              />
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditTenant(null)}
                className="min-h-[44px] sm:min-h-0 px-4 py-2 font-medium text-slate-300 border border-slate-700 rounded-md cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingSub || subForm.reason.trim().length < 5}
                className="min-h-[44px] sm:min-h-0 px-4 py-2 font-semibold bg-amber-400 hover:bg-amber-300 text-[#060D1A] rounded-md disabled:opacity-40 cursor-pointer"
              >
                {savingSub ? 'Saving…' : 'Apply Subscription Change'}
              </button>
            </div>
          </form>
        </ResponsiveModal>
      )}

      {/* Resolve Upgrade Request Modal */}
      {resolveTarget && (
        <ResponsiveModal
          dark
          onClose={() => setResolveTarget(null)}
          title={`${resolveTarget.decision === 'approved' ? 'Approve' : 'Decline'} Upgrade Request`}
          subtitle={`${resolveTarget.req.organisationName || 'Organisation'}: ${resolveTarget.req.currentPlanCode} → ${resolveTarget.req.requestedPlanCode}`}
        >
          <form onSubmit={handleResolveSubmit} className="space-y-4 text-xs">
            <div className="bg-[#081221] border border-slate-800 rounded-md p-3 text-slate-300">
              {resolveTarget.decision === 'approved'
                ? 'Approving activates the requested tier immediately, clears any active grace period, and notifies Organisation Administrators.'
                : 'Declining keeps the current plan unchanged and sends your written explanation to Organisation Administrators.'}
            </div>
            <div>
              <label className="block font-medium text-amber-300 mb-1">
                Written Decision Reason * (min 5 characters)
              </label>
              <input
                type="text"
                required
                minLength={5}
                maxLength={300}
                value={resolveReason}
                onChange={(e) => setResolveReason(e.target.value)}
                placeholder="e.g., Bank transfer verified by finance team; tier upgraded."
                className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-amber-500/40 rounded-md px-3 py-2 text-white"
              />
            </div>
            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <button
                type="button"
                onClick={() => setResolveTarget(null)}
                className="min-h-[44px] sm:min-h-0 px-4 py-2 text-slate-300 border border-slate-700 rounded-md cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={resolvingReq || resolveReason.trim().length < 5}
                className={`min-h-[44px] sm:min-h-0 px-4 py-2 font-semibold rounded-md disabled:opacity-40 cursor-pointer ${
                  resolveTarget.decision === 'approved'
                    ? 'bg-emerald-400 text-[#060D1A]'
                    : 'bg-rose-600 text-white'
                }`}
              >
                {resolvingReq
                  ? 'Processing…'
                  : resolveTarget.decision === 'approved'
                  ? 'Confirm Approval'
                  : 'Confirm Decline'}
              </button>
            </div>
          </form>
        </ResponsiveModal>
      )}

      {/* Record / Replace Manual Invoice Modal (Zero Card / Gateway Inputs) */}
      {invoiceModalOpen && (
        <ResponsiveModal
          dark
          onClose={() => {
            setInvoiceModalOpen(false);
            setReplaceSourceInvoice(null);
          }}
          title={
            replaceSourceInvoice
              ? `Create Replacement for ${replaceSourceInvoice.invoiceNumber}`
              : 'Record Manual / Offline Invoice'
          }
          subtitle={
            replaceSourceInvoice
              ? 'Creates a new sequentially numbered invoice linked to the voided original.'
              : 'Logs a sequential INV-YYYY-XXXX ledger record without online payment gateways.'
          }
          maxWidthClass="sm:max-w-xl"
        >
          <form onSubmit={handleCreateInvoiceSubmit} className="space-y-4 text-xs">
            <div>
              <label className="block font-medium text-slate-300 mb-1">Organisation *</label>
              <select
                required
                disabled={Boolean(replaceSourceInvoice)}
                value={invoiceForm.organisationId}
                onChange={(e) =>
                  setInvoiceForm((f) => ({ ...f, organisationId: e.target.value }))
                }
                className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white disabled:opacity-60"
              >
                {(billingData?.tenants || []).map((t) => (
                  <option key={t.organisationId} value={String(t.organisationId)}>
                    {t.organisationName} ({t.subscription.planCode})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-300 mb-1">Plan</label>
                <select
                  value={invoiceForm.planCode}
                  onChange={(e) => {
                    const nextPlan = e.target.value as 'starter' | 'professional' | 'enterprise';
                    const calc = computeCalculatedInvoice(
                      nextPlan,
                      invoiceForm.billingCycle,
                      invoiceForm.currency
                    );
                    setInvoiceForm((f) => ({
                      ...f,
                      planCode: nextPlan,
                      ...(!invoiceAmountOverridden && calc.inputValue
                        ? { amountUsd: calc.inputValue }
                        : {}),
                    }));
                  }}
                  className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white"
                >
                  {SUBSCRIPTION_PLANS.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-300 mb-1">Cycle</label>
                <select
                  value={invoiceForm.billingCycle}
                  onChange={(e) => {
                    const nextCycle = e.target.value as BillingCycleType;
                    const calc = computeCalculatedInvoice(
                      invoiceForm.planCode,
                      nextCycle,
                      invoiceForm.currency
                    );
                    setInvoiceForm((f) => ({
                      ...f,
                      billingCycle: nextCycle,
                      ...(!invoiceAmountOverridden && calc.inputValue
                        ? { amountUsd: calc.inputValue }
                        : {}),
                    }));
                  }}
                  className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white"
                >
                  {BILLING_CYCLES.map((b) => (
                    <option key={b.value} value={b.value}>
                      {b.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block font-medium text-slate-300">Amount *</label>
                  {invoiceAmountOverridden && (
                    <button
                      type="button"
                      onClick={() => {
                        setInvoiceAmountOverridden(false);
                        if (createInvoiceCalc.inputValue) {
                          setInvoiceForm((f) => ({ ...f, amountUsd: createInvoiceCalc.inputValue }));
                        }
                      }}
                      className="text-[11px] font-medium text-amber-300 hover:text-amber-200 underline cursor-pointer"
                    >
                      reset to calculated
                    </button>
                  )}
                </div>
                <input
                  type="number"
                  min={getCurrencyDecimals(invoiceForm.currency) === 0 ? 1 : 0.01}
                  step={getCurrencyDecimals(invoiceForm.currency) === 0 ? '1' : '0.01'}
                  required
                  value={invoiceForm.amountUsd}
                  onChange={(e) => {
                    setInvoiceAmountOverridden(true);
                    setInvoiceForm((f) => ({ ...f, amountUsd: e.target.value }));
                  }}
                  className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white font-mono"
                />
                {createInvoiceCalc.breakdownLine ? (
                  <p className="mt-1 text-[11px] text-slate-400 font-mono">
                    {createInvoiceCalc.breakdownLine}
                    {invoiceAmountOverridden && (
                      <span className="text-amber-300 font-sans"> · Manual override active</span>
                    )}
                    {createInvoiceCalc.rateItem?.needsReview &&
                      invoiceForm.currency !== 'USD' && (
                        <span className="text-amber-300 font-sans"> · Rate needs review</span>
                      )}
                    {createInvoiceCalc.rateItem &&
                      invoiceForm.currency !== 'USD' &&
                      isExchangeRateStale(createInvoiceCalc.rateItem.updatedAt) && (
                        <span className="text-rose-300 font-sans"> · Rate older than 30 days</span>
                      )}
                  </p>
                ) : (
                  <p className="mt-1 text-[11px] text-rose-300">
                    No exchange rate found for {invoiceForm.currency}. Add or refresh rates first.
                  </p>
                )}
              </div>
              <div>
                <label className="block font-medium text-slate-300 mb-1">Currency *</label>
                <select
                  value={invoiceForm.currency}
                  onChange={(e) => {
                    const nextCurrency = e.target.value;
                    const calc = computeCalculatedInvoice(
                      invoiceForm.planCode,
                      invoiceForm.billingCycle,
                      nextCurrency
                    );
                    setInvoiceForm((f) => ({
                      ...f,
                      currency: nextCurrency,
                      ...(!invoiceAmountOverridden && calc.inputValue
                        ? { amountUsd: calc.inputValue }
                        : {}),
                    }));
                  }}
                  className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white font-mono"
                >
                  {ALLOWED_INVOICE_CURRENCIES.map((cur) => (
                    <option key={cur} value={cur}>
                      {cur}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-medium text-slate-300 mb-1">Period Start *</label>
                <input
                  type="date"
                  required
                  value={invoiceForm.periodStart}
                  onChange={(e) => setInvoiceForm((f) => ({ ...f, periodStart: e.target.value }))}
                  className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-300 mb-1">Period End *</label>
                <input
                  type="date"
                  required
                  value={invoiceForm.periodEnd}
                  onChange={(e) => setInvoiceForm((f) => ({ ...f, periodEnd: e.target.value }))}
                  className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-300 mb-1">Due Date</label>
                <input
                  type="date"
                  value={invoiceForm.dueDate}
                  onChange={(e) => setInvoiceForm((f) => ({ ...f, dueDate: e.target.value }))}
                  className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-medium text-slate-300 mb-1">Invoice Status</label>
                <select
                  value={invoiceForm.status}
                  onChange={(e) =>
                    setInvoiceForm((f) => ({
                      ...f,
                      status: e.target.value as InvoiceStatusType,
                    }))
                  }
                  className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white"
                >
                  {INVOICE_STATUSES.filter((st) => st.value !== 'void').map((st) => (
                    <option key={st.value} value={st.value}>
                      {st.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-300 mb-1">Payment Method</label>
                <select
                  value={invoiceForm.paymentMethod}
                  onChange={(e) =>
                    setInvoiceForm((f) => ({
                      ...f,
                      paymentMethod: e.target.value as 'bank_transfer' | 'mpesa' | 'cash' | 'other',
                    }))
                  }
                  className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white"
                >
                  {INVOICE_PAYMENT_METHODS.map((pm) => (
                    <option key={pm.value} value={pm.value}>
                      {pm.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-300 mb-1">Payment Date</label>
                <input
                  type="date"
                  max={new Date().toISOString().slice(0, 10)}
                  disabled={invoiceForm.status !== 'recorded_paid'}
                  value={invoiceForm.paidDate}
                  onChange={(e) => setInvoiceForm((f) => ({ ...f, paidDate: e.target.value }))}
                  className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white font-mono disabled:opacity-50"
                />
              </div>
            </div>

            <div>
              <label className="block font-medium text-slate-300 mb-1">Payment Reference</label>
              <input
                type="text"
                maxLength={120}
                value={invoiceForm.paymentReference}
                onChange={(e) =>
                  setInvoiceForm((f) => ({ ...f, paymentReference: e.target.value }))
                }
                placeholder="e.g., EFT-8821 / MPESA QKL921..."
                className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white font-mono"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-300 mb-1">
                Offline Settlement Method Note
              </label>
              <input
                type="text"
                maxLength={240}
                value={invoiceForm.paymentMethodNote}
                onChange={(e) =>
                  setInvoiceForm((f) => ({ ...f, paymentMethodNote: e.target.value }))
                }
                className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-300 mb-1">
                Internal Ledger Notes (Platform Admin only)
              </label>
              <textarea
                rows={2}
                maxLength={500}
                value={invoiceForm.notes}
                onChange={(e) => setInvoiceForm((f) => ({ ...f, notes: e.target.value }))}
                placeholder="Optional internal reconciliation note or PO reference."
                className="w-full bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white"
              />
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setInvoiceModalOpen(false);
                  setReplaceSourceInvoice(null);
                }}
                className="min-h-[44px] sm:min-h-0 px-4 py-2 text-slate-300 border border-slate-700 rounded-md cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creatingInvoice}
                className="min-h-[44px] sm:min-h-0 px-4 py-2 font-semibold bg-amber-400 hover:bg-amber-300 text-[#060D1A] rounded-md disabled:opacity-40 cursor-pointer"
              >
                {creatingInvoice
                  ? 'Saving…'
                  : replaceSourceInvoice
                  ? 'Create Replacement Invoice'
                  : 'Record Manual Invoice'}
              </button>
            </div>
          </form>
        </ResponsiveModal>
      )}

      {/* Edit Manual Invoice Modal (with Confirmation Step) */}
      {editInvoiceTarget && (
        <ResponsiveModal
          dark
          onClose={() => {
            setEditInvoiceTarget(null);
            setEditInvoiceStep('form');
          }}
          title={
            editInvoiceStep === 'confirm'
              ? `Confirm Edit — ${editInvoiceTarget.invoiceNumber}`
              : `Edit Invoice ${editInvoiceTarget.invoiceNumber}`
          }
          subtitle={
            editInvoiceStep === 'confirm'
              ? 'Review every change below. Saving creates an immutable revision record.'
              : `Invoice # never changes · Version ${editInvoiceTarget.version ?? 1} · Org: ${
                  editInvoiceTarget.organisationName || `Org #${editInvoiceTarget.organisationId}`
                }`
          }
          maxWidthClass="sm:max-w-2xl"
        >
          {editInvoiceStep === 'form' ? (
            <form onSubmit={handleReviewInvoiceEdit} className="space-y-4 text-xs">
              {editInvoiceError && (
                <div className="p-2.5 rounded bg-rose-500/15 border border-rose-500/40 text-rose-200">
                  {editInvoiceError}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-300 mb-1">Plan</label>
                  <select
                    value={editInvoiceForm.planCode}
                    onChange={(e) => {
                      const nextPlan = e.target.value as 'starter' | 'professional' | 'enterprise';
                      const calc = computeCalculatedInvoice(
                        nextPlan,
                        editInvoiceForm.billingCycle,
                        editInvoiceForm.currency
                      );
                      setEditInvoiceForm((f) => ({
                        ...f,
                        planCode: nextPlan,
                        ...(!editAmountOverridden && calc.inputValue
                          ? { amountDecimal: calc.inputValue }
                          : {}),
                      }));
                    }}
                    className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white"
                  >
                    {SUBSCRIPTION_PLANS.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-300 mb-1">Billing Cycle</label>
                  <select
                    value={editInvoiceForm.billingCycle}
                    onChange={(e) => {
                      const nextCycle = e.target.value as BillingCycleType;
                      const calc = computeCalculatedInvoice(
                        editInvoiceForm.planCode,
                        nextCycle,
                        editInvoiceForm.currency
                      );
                      setEditInvoiceForm((f) => ({
                        ...f,
                        billingCycle: nextCycle,
                        ...(!editAmountOverridden && calc.inputValue
                          ? { amountDecimal: calc.inputValue }
                          : {}),
                      }));
                    }}
                    className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white"
                  >
                    {BILLING_CYCLES.map((b) => (
                      <option key={b.value} value={b.value}>
                        {b.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block font-medium text-slate-300">Amount *</label>
                    {editAmountOverridden && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditAmountOverridden(false);
                          if (editInvoiceCalc.inputValue) {
                            setEditInvoiceForm((f) => ({
                              ...f,
                              amountDecimal: editInvoiceCalc.inputValue,
                            }));
                          }
                        }}
                        className="text-[11px] font-medium text-amber-300 hover:text-amber-200 underline cursor-pointer"
                      >
                        reset to calculated
                      </button>
                    )}
                  </div>
                  <input
                    type="number"
                    min={getCurrencyDecimals(editInvoiceForm.currency) === 0 ? 1 : 0.01}
                    step={getCurrencyDecimals(editInvoiceForm.currency) === 0 ? '1' : '0.01'}
                    required
                    value={editInvoiceForm.amountDecimal}
                    onChange={(e) => {
                      setEditAmountOverridden(true);
                      setEditInvoiceForm((f) => ({ ...f, amountDecimal: e.target.value }));
                    }}
                    className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white font-mono"
                  />
                  {editInvoiceCalc.breakdownLine && (
                    <p className="mt-1 text-[11px] text-slate-400 font-mono">
                      {editInvoiceCalc.breakdownLine}
                      {editAmountOverridden && (
                        <span className="text-amber-300 font-sans"> · Manual override active</span>
                      )}
                    </p>
                  )}
                </div>
                <div>
                  <label className="block font-medium text-slate-300 mb-1">Currency *</label>
                  <select
                    value={editInvoiceForm.currency}
                    onChange={(e) => {
                      const nextCurrency = e.target.value;
                      const calc = computeCalculatedInvoice(
                        editInvoiceForm.planCode,
                        editInvoiceForm.billingCycle,
                        nextCurrency
                      );
                      setEditInvoiceForm((f) => ({
                        ...f,
                        currency: nextCurrency,
                        ...(!editAmountOverridden && calc.inputValue
                          ? { amountDecimal: calc.inputValue }
                          : {}),
                      }));
                    }}
                    className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white font-mono"
                  >
                    {ALLOWED_INVOICE_CURRENCIES.map((cur) => (
                      <option key={cur} value={cur}>
                        {cur}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-300 mb-1">Period Start *</label>
                  <input
                    type="date"
                    required
                    value={editInvoiceForm.periodStart}
                    onChange={(e) =>
                      setEditInvoiceForm((f) => ({ ...f, periodStart: e.target.value }))
                    }
                    className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-300 mb-1">Period End *</label>
                  <input
                    type="date"
                    required
                    value={editInvoiceForm.periodEnd}
                    onChange={(e) =>
                      setEditInvoiceForm((f) => ({ ...f, periodEnd: e.target.value }))
                    }
                    className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-300 mb-1">Due Date</label>
                  <input
                    type="date"
                    value={editInvoiceForm.dueDate}
                    onChange={(e) =>
                      setEditInvoiceForm((f) => ({ ...f, dueDate: e.target.value }))
                    }
                    className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-300 mb-1">Status</label>
                  <select
                    value={editInvoiceForm.status}
                    onChange={(e) =>
                      setEditInvoiceForm((f) => ({
                        ...f,
                        status: e.target.value as InvoiceStatusType,
                      }))
                    }
                    className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white"
                  >
                    {INVOICE_STATUSES.map((st) => (
                      <option key={st.value} value={st.value}>
                        {st.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-300 mb-1">Payment Method</label>
                  <select
                    value={editInvoiceForm.paymentMethod}
                    onChange={(e) =>
                      setEditInvoiceForm((f) => ({
                        ...f,
                        paymentMethod: e.target.value as
                          | 'bank_transfer'
                          | 'mpesa'
                          | 'cash'
                          | 'other',
                      }))
                    }
                    className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white"
                  >
                    {INVOICE_PAYMENT_METHODS.map((pm) => (
                      <option key={pm.value} value={pm.value}>
                        {pm.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-300 mb-1">Payment Date</label>
                  <input
                    type="date"
                    max={new Date().toISOString().slice(0, 10)}
                    disabled={editInvoiceForm.status !== 'recorded_paid'}
                    value={editInvoiceForm.paidDate}
                    onChange={(e) =>
                      setEditInvoiceForm((f) => ({ ...f, paidDate: e.target.value }))
                    }
                    className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white font-mono disabled:opacity-50"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-300 mb-1">Payment Reference</label>
                  <input
                    type="text"
                    maxLength={120}
                    value={editInvoiceForm.paymentReference}
                    onChange={(e) =>
                      setEditInvoiceForm((f) => ({ ...f, paymentReference: e.target.value }))
                    }
                    placeholder="e.g., EFT-8821 / MPESA ref"
                    className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-300 mb-1">
                    Payment Method Note
                  </label>
                  <input
                    type="text"
                    maxLength={240}
                    value={editInvoiceForm.paymentMethodNote}
                    onChange={(e) =>
                      setEditInvoiceForm((f) => ({ ...f, paymentMethodNote: e.target.value }))
                    }
                    className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white"
                  />
                </div>
              </div>

              {editInvoiceForm.status === 'void' && (
                <div>
                  <label className="block font-medium text-rose-300 mb-1">
                    Void Reason (shown to Platform Admin only)
                  </label>
                  <input
                    type="text"
                    maxLength={300}
                    value={editInvoiceForm.voidReason}
                    onChange={(e) =>
                      setEditInvoiceForm((f) => ({ ...f, voidReason: e.target.value }))
                    }
                    placeholder="Why is this invoice being voided?"
                    className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-rose-500/40 rounded-md px-3 py-2 text-white"
                  />
                </div>
              )}

              <div>
                <label className="block font-medium text-slate-300 mb-1">
                  Internal Notes (Platform Admin only)
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={editInvoiceForm.notes}
                  onChange={(e) => setEditInvoiceForm((f) => ({ ...f, notes: e.target.value }))}
                  className="w-full bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white"
                />
              </div>

              <div>
                <label className="block font-medium text-amber-300 mb-1">
                  Written Reason for Edit * (min 5 characters, saved in revision history)
                </label>
                <input
                  type="text"
                  required
                  minLength={5}
                  maxLength={300}
                  value={editInvoiceForm.reason}
                  onChange={(e) => setEditInvoiceForm((f) => ({ ...f, reason: e.target.value }))}
                  placeholder="e.g., Corrected payment reference and amount after bank statement check"
                  className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-amber-500/40 rounded-md px-3 py-2 text-white"
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditInvoiceTarget(null)}
                  className="min-h-[44px] sm:min-h-0 px-4 py-2 text-slate-300 border border-slate-700 rounded-md cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-[44px] sm:min-h-0 px-4 py-2 font-semibold bg-amber-400 hover:bg-amber-300 text-[#060D1A] rounded-md cursor-pointer"
                >
                  Review Changes
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-4 text-xs">
              {editInvoiceTarget.status === 'recorded_paid' &&
                editInvoiceForm.status !== 'recorded_paid' && (
                  <div className="p-3 rounded-md bg-rose-500/15 border border-rose-500/40 text-rose-200">
                    Reversing a paid invoice will automatically update the organisation&rsquo;s
                    subscription status (restoring their previous status or moving to a 7-day grace
                    period) and log the reversal in subscription history.
                  </div>
                )}
              {(() => {
                const newCents = Math.round(Number(editInvoiceForm.amountDecimal || 0) * 100);
                const oldCents = editInvoiceTarget.amountCents;
                const largeChange =
                  oldCents > 0 && Math.abs(newCents - oldCents) / oldCents > 0.5;
                const issuedMs = Date.parse(`${editInvoiceTarget.issuedDate}T00:00:00Z`);
                const olderThan90 =
                  Number.isFinite(issuedMs) &&
                  (Date.now() - issuedMs) / (1000 * 60 * 60 * 24) > 90;
                if (!largeChange && !olderThan90) return null;
                return (
                  <div className="p-3 rounded-md bg-amber-500/15 border border-amber-500/40 text-amber-200">
                    {largeChange && olderThan90
                      ? 'This edit changes the amount by more than 50% on an invoice older than 90 days. Recent sign-in (within 15 minutes) is required by the server.'
                      : largeChange
                      ? 'This edit changes the amount by more than 50%. Recent sign-in (within 15 minutes) is required by the server.'
                      : 'This invoice is older than 90 days. Recent sign-in (within 15 minutes) is required by the server.'}
                  </div>
                );
              })()}

              <div className="bg-[#081221] border border-slate-800 rounded-md divide-y divide-slate-800">
                {editDiffEntries.map((entry) => (
                  <div
                    key={entry.field}
                    className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1"
                  >
                    <span className="font-medium text-slate-300">
                      {INVOICE_FIELD_LABELS[entry.field] || entry.field}
                    </span>
                    <span className="font-mono text-[11px] break-all">
                      <span className="text-rose-300 line-through mr-2">
                        {formatRevisionFieldValue(
                          entry.field,
                          entry.before,
                          editInvoiceTarget.currency
                        )}
                      </span>
                      <span className="text-slate-500 mr-2">→</span>
                      <span className="text-emerald-300">
                        {formatRevisionFieldValue(
                          entry.field,
                          entry.after,
                          editInvoiceForm.currency
                        )}
                      </span>
                    </span>
                  </div>
                ))}
              </div>

              <div className="bg-[#081221] border border-slate-800 rounded-md p-3">
                <div className="text-[11px] text-slate-400">Written Reason</div>
                <div className="text-white mt-0.5">{editInvoiceForm.reason.trim()}</div>
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditInvoiceStep('form')}
                  disabled={savingInvoiceEdit}
                  className="min-h-[44px] sm:min-h-0 px-4 py-2 text-slate-300 border border-slate-700 rounded-md cursor-pointer"
                >
                  Back to Edit
                </button>
                <button
                  type="button"
                  onClick={handleConfirmInvoiceEdit}
                  disabled={savingInvoiceEdit}
                  className="min-h-[44px] sm:min-h-0 px-4 py-2 font-semibold bg-emerald-400 hover:bg-emerald-300 text-[#060D1A] rounded-md disabled:opacity-40 cursor-pointer"
                >
                  {savingInvoiceEdit ? 'Saving Revision…' : 'Confirm & Save Revision'}
                </button>
              </div>
            </div>
          )}
        </ResponsiveModal>
      )}

      {/* Void Invoice Modal */}
      {voidInvoiceTarget && (
        <ResponsiveModal
          dark
          onClose={() => setVoidInvoiceTarget(null)}
          title={`Void Invoice ${voidInvoiceTarget.invoiceNumber}`}
          subtitle="Voiding keeps the invoice visible in the ledger (greyed out) and removes it from revenue totals."
        >
          <form onSubmit={handleVoidSubmit} className="space-y-4 text-xs">
            <div className="p-3 rounded-md bg-rose-500/15 border border-rose-500/40 text-rose-200 flex items-start gap-2">
              <Ban className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                {voidInvoiceTarget.status === 'recorded_paid'
                  ? 'This invoice is currently marked Paid. Voiding it will revert the organisation subscription status and record a reversal entry in history.'
                  : 'Voided invoices are never deleted. You can issue a linked replacement invoice afterwards.'}
              </span>
            </div>
            <div>
              <label className="block font-medium text-amber-300 mb-1">
                Mandatory Void Reason * (min 5 characters, Platform Admin only)
              </label>
              <input
                type="text"
                required
                minLength={5}
                maxLength={300}
                value={voidReasonInput}
                onChange={(e) => setVoidReasonInput(e.target.value)}
                placeholder="e.g., Duplicate entry or bank transfer reversed"
                className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-rose-500/40 rounded-md px-3 py-2 text-white"
              />
            </div>
            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <button
                type="button"
                onClick={() => setVoidInvoiceTarget(null)}
                className="min-h-[44px] sm:min-h-0 px-4 py-2 text-slate-300 border border-slate-700 rounded-md cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={voidingInvoice || voidReasonInput.trim().length < 5}
                className="min-h-[44px] sm:min-h-0 px-4 py-2 font-semibold bg-rose-600 hover:bg-rose-500 text-white rounded-md disabled:opacity-40 cursor-pointer"
              >
                {voidingInvoice ? 'Voiding…' : 'Confirm Void Invoice'}
              </button>
            </div>
          </form>
        </ResponsiveModal>
      )}

      {/* Invoice Revision History Modal */}
      {historyInvoice && (
        <ResponsiveModal
          dark
          onClose={() => setHistoryInvoice(null)}
          title={`Revision History — ${historyInvoice.invoiceNumber}`}
          subtitle="Append-only record of every edit, status change, void, and replacement link."
          maxWidthClass="sm:max-w-2xl"
        >
          <div className="space-y-3 text-xs">
            {loadingRevisions ? (
              <div className="py-6 text-center text-slate-400">Loading revision history…</div>
            ) : revisionRows.length === 0 ? (
              <div className="py-6 text-center text-slate-400">
                No edits recorded yet. This invoice still reflects its original created values.
              </div>
            ) : (
              revisionRows.map((rev) => {
                const cur = String(rev.newValues.currency || historyInvoice.currency || 'USD');
                const oldCur = String(rev.oldValues.currency || historyInvoice.currency || 'USD');
                return (
                  <div
                    key={rev.id}
                    className="bg-[#081221] border border-slate-800 rounded-md p-3.5 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-cyan-300">
                        Revision #{rev.revisionNumber}
                      </span>
                      <span className="text-[11px] font-mono text-slate-400">
                        {formatDateTime(rev.createdAt)} · {rev.actorEmail}
                      </span>
                    </div>
                    <div className="text-slate-200">
                      <span className="text-slate-400">Reason: </span>
                      {rev.reason}
                    </div>
                    <div className="border-t border-slate-800/80 pt-2 space-y-1">
                      {rev.changedFields.map((field) => (
                        <div
                          key={field}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[11px]"
                        >
                          <span className="text-slate-400">
                            {INVOICE_FIELD_LABELS[field] || field}
                          </span>
                          <span className="font-mono break-all">
                            <span className="text-rose-300 line-through mr-1.5">
                              {formatRevisionFieldValue(field, rev.oldValues[field], oldCur)}
                            </span>
                            <span className="text-slate-500 mr-1.5">→</span>
                            <span className="text-emerald-300">
                              {formatRevisionFieldValue(field, rev.newValues[field], cur)}
                            </span>
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })
            )}
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setHistoryInvoice(null)}
                className="min-h-[44px] sm:min-h-0 px-4 py-2 text-slate-300 border border-slate-700 rounded-md cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </ResponsiveModal>
      )}

      {/* Quick Mark Paid Modal */}
      {invoiceStatusTarget && (
        <ResponsiveModal
          dark
          onClose={() => setInvoiceStatusTarget(null)}
          title={`Update Invoice ${invoiceStatusTarget.invoice.invoiceNumber}`}
          subtitle={`Change status to "${invoiceStatusTarget.nextStatus.replace('_', ' ')}"`}
        >
          <form onSubmit={handleUpdateInvoiceSubmit} className="space-y-4 text-xs">
            <div>
              <label className="block font-medium text-amber-300 mb-1">
                Audit Justification * (min 5 characters)
              </label>
              <input
                type="text"
                required
                minLength={5}
                maxLength={300}
                value={invoiceStatusReason}
                onChange={(e) => setInvoiceStatusReason(e.target.value)}
                placeholder="e.g., Confirmed manual EFT settlement reference EFT-8821"
                className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-amber-500/40 rounded-md px-3 py-2 text-white"
              />
            </div>
            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <button
                type="button"
                onClick={() => setInvoiceStatusTarget(null)}
                className="min-h-[44px] sm:min-h-0 px-4 py-2 text-slate-300 border border-slate-700 rounded-md cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={updatingInvoice || invoiceStatusReason.trim().length < 5}
                className="min-h-[44px] sm:min-h-0 px-4 py-2 font-semibold bg-amber-400 text-[#060D1A] rounded-md disabled:opacity-40 cursor-pointer"
              >
                {updatingInvoice ? 'Updating…' : 'Confirm Status Update'}
              </button>
            </div>
          </form>
        </ResponsiveModal>
      )}

      {/* Print-Ready Manual Invoice Receipt Modal */}
      {previewInvoice && (
        <ResponsiveModal
          dark
          onClose={() => setPreviewInvoice(null)}
          title={`Invoice ${previewInvoice.invoiceNumber}`}
          subtitle="MANUALLY RECORDED — NO ONLINE PAYMENT"
        >
          <div className="space-y-4 text-xs">
            <div className="border border-amber-400/50 bg-amber-500/10 text-amber-200 rounded-md px-3 py-2 text-center font-bold uppercase tracking-wide">
              {previewInvoice.status === 'void'
                ? 'VOIDED INVOICE — EXCLUDED FROM REVENUE'
                : 'MANUALLY RECORDED — NO ONLINE PAYMENT'}
            </div>
            <div className="bg-[#081221] border border-slate-800 rounded-md p-4 space-y-2.5">
              <div className="flex justify-between">
                <span className="text-slate-400">Organisation</span>
                <span className="font-semibold text-white">
                  {previewInvoice.organisationName || `Org #${previewInvoice.organisationId}`}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Plan & Cycle</span>
                <span className="capitalize text-cyan-300 font-semibold">
                  {previewInvoice.planCode} ({previewInvoice.billingCycle})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Service Period</span>
                <span className="font-mono text-white">
                  {previewInvoice.periodStart} → {previewInvoice.periodEnd}
                </span>
              </div>
              {previewInvoice.dueDate && (
                <div className="flex justify-between">
                  <span className="text-slate-400">Due Date</span>
                  <span className="font-mono text-white">{previewInvoice.dueDate}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-400">Amount</span>
                <span className="font-mono font-bold text-white">
                  {formatCentsUsd(previewInvoice.amountCents, previewInvoice.currency)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Status</span>
                <span className="uppercase font-semibold text-white">
                  {previewInvoice.status === 'recorded_paid'
                    ? 'Paid'
                    : previewInvoice.status === 'void'
                    ? 'Void'
                    : 'Unpaid'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Method</span>
                <span className="text-white">
                  {getPaymentMethodLabel(previewInvoice.paymentMethod)}
                  {previewInvoice.paymentReference ? ` · ${previewInvoice.paymentReference}` : ''}
                </span>
              </div>
              <div className="pt-2 border-t border-slate-800 text-slate-300">
                <div>{previewInvoice.paymentMethodNote}</div>
                {previewInvoice.voidReason && (
                  <div className="text-rose-300 mt-1">
                    Void reason: {previewInvoice.voidReason}
                  </div>
                )}
                {previewInvoice.notes && (
                  <div className="text-slate-400 mt-1">{previewInvoice.notes}</div>
                )}
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPreviewInvoice(null)}
                className="min-h-[44px] sm:min-h-0 px-4 py-2 text-slate-300 border border-slate-700 rounded-md cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="min-h-[44px] sm:min-h-0 px-4 py-2 font-semibold bg-amber-400 text-[#060D1A] rounded-md cursor-pointer"
              >
                Print Receipt
              </button>
            </div>
          </div>
        </ResponsiveModal>
      )}

      {/* Edit Manual Exchange Rate Modal */}
      {editRateTarget && (
        <ResponsiveModal
          dark
          onClose={() => setEditRateTarget(null)}
          title={`Edit Exchange Rate — ${editRateTarget.currency}`}
          subtitle="Manual conversion rate per 1.00 USD. Every update requires a written reason and is audit-logged."
          maxWidthClass="sm:max-w-md"
        >
          <form onSubmit={handleSaveExchangeRate} className="space-y-4 text-xs">
            <div className="bg-[#060D1A] border border-slate-800 rounded-md p-3 space-y-1 text-slate-300">
              <div className="flex justify-between">
                <span>Current rate (per 1 USD)</span>
                <span className="font-mono text-cyan-300">
                  {Number(editRateTarget.ratePerUsd).toLocaleString('en-US', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 6,
                  })}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Last updated</span>
                <span className="font-mono text-slate-400">
                  {formatRateDateLabel(editRateTarget.updatedAt)}
                </span>
              </div>
            </div>

            {editRateError && (
              <div className="p-2.5 rounded bg-rose-500/15 border border-rose-500/40 text-rose-200">
                {editRateError}
              </div>
            )}

            <div>
              <label className="block font-medium text-slate-300 mb-1">
                New Rate per 1 USD ({editRateTarget.currency}) *
              </label>
              <input
                type="number"
                step="0.000001"
                min="0.000001"
                required
                value={editRateValue}
                onChange={(e) => setEditRateValue(e.target.value)}
                className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white font-mono"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-300 mb-1">
                Written Reason * (min 5 characters)
              </label>
              <input
                type="text"
                required
                minLength={5}
                maxLength={500}
                value={editRateReason}
                onChange={(e) => setEditRateReason(e.target.value)}
                placeholder="e.g., Central bank reference rate review for December 2026."
                className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-amber-500/40 rounded-md px-3 py-2 text-white"
              />
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditRateTarget(null)}
                className="min-h-[44px] sm:min-h-0 px-4 py-2 text-slate-300 border border-slate-700 rounded-md cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingRate || editRateReason.trim().length < 5}
                className="min-h-[44px] sm:min-h-0 px-4 py-2 font-semibold bg-amber-400 hover:bg-amber-300 text-[#060D1A] rounded-md disabled:opacity-40 cursor-pointer"
              >
                {savingRate ? 'Saving…' : 'Save Exchange Rate'}
              </button>
            </div>
          </form>
        </ResponsiveModal>
      )}

      {/* Exchange Rate History Modal */}
      {rateHistoryOpen && (
        <ResponsiveModal
          dark
          onClose={() => setRateHistoryOpen(false)}
          title="Exchange Rate History"
          subtitle="Immutable audit history of manual rate adjustments."
          maxWidthClass="sm:max-w-2xl"
        >
          <div className="space-y-4 text-xs">
            <div className="flex items-center justify-between gap-2">
              <label className="text-slate-400">Filter by currency</label>
              <select
                value={rateHistoryCurrencyFilter}
                onChange={(e) => setRateHistoryCurrencyFilter(e.target.value)}
                className="bg-[#060D1A] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-white font-mono"
              >
                <option value="all">All currencies</option>
                {ALLOWED_INVOICE_CURRENCIES.filter((c) => c !== 'USD').map((cur) => (
                  <option key={cur} value={cur}>
                    {cur}
                  </option>
                ))}
              </select>
            </div>

            {filteredRateHistory.length === 0 ? (
              <div className="p-6 text-center text-slate-400 bg-[#060D1A] border border-slate-800 rounded-md">
                No exchange rate edits recorded yet.
              </div>
            ) : (
              <div className="max-h-[400px] overflow-y-auto divide-y divide-slate-800 border border-slate-800 rounded-md bg-[#060D1A]">
                {filteredRateHistory.map((h) => (
                  <div key={h.id} className="p-3 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-white">
                        {h.currency}:{' '}
                        <span className="text-slate-400">{Number(h.oldRatePerUsd)}</span> →{' '}
                        <span className="text-emerald-300">{Number(h.newRatePerUsd)}</span>
                      </span>
                      <span className="text-[11px] font-mono text-slate-400">
                        {formatDateTime(h.createdAt)}
                      </span>
                    </div>
                    <div className="text-slate-300">{h.reason}</div>
                    <div className="text-[11px] text-slate-500 font-mono">{h.actorEmail}</div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setRateHistoryOpen(false)}
                className="min-h-[44px] sm:min-h-0 px-4 py-2 text-slate-300 border border-slate-700 rounded-md cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </ResponsiveModal>
      )}
    </div>
  );
};

/* ============================================================================
   4. Platform Users & Access (Single-Owner Enforcement & Atomic Transfer)
   ============================================================================ */
export const UsersAccessSection: React.FC<{
  data: PlatformUsersPayload | null;
  currentUserId: number;
  loading: boolean;
  onTransferOwnership: (payload: {
    targetUserId: number;
    confirmTargetEmail: string;
    confirmationPhrase: string;
    reason: string;
  }) => Promise<boolean>;
}> = ({ data, currentUserId, loading, onTransferOwnership }) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'sole_owner' | 'org_admins' | 'unassigned'>('all');
  const [transferTarget, setTransferTarget] = useState<{
    id: number;
    email: string;
    fullName: string;
  } | null>(null);
  const [confirmEmail, setConfirmEmail] = useState('');
  const [confirmPhrase, setConfirmPhrase] = useState('');
  const [transferReason, setTransferReason] = useState('');
  const [transferring, setTransferring] = useState(false);

  const filteredUsers = useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    return data.users.filter((u) => {
      if (filter === 'sole_owner' && !u.isPlatformSuperAdmin) return false;
      if (
        filter === 'org_admins' &&
        !u.memberships.some((m) => m.status === 'active' && m.role === 'organisation_admin')
      ) {
        return false;
      }
      if (filter === 'unassigned' && (u.isPlatformSuperAdmin || u.memberships.length > 0)) {
        return false;
      }
      if (!q) return true;
      return (
        u.email.toLowerCase().includes(q) ||
        u.fullName.toLowerCase().includes(q) ||
        u.memberships.some((m) => m.organisationName.toLowerCase().includes(q))
      );
    });
  }, [data, query, filter]);

  if (loading && !data) {
    return <EmptyStateRow message="Loading platform directory and role bindings…" />;
  }

  if (!data) {
    return <EmptyStateRow message="Platform user directory unavailable." />;
  }

  const soleOwner = data.users.find((u) => u.isPlatformSuperAdmin) || null;
  const recovery = data.summary.recoveryStatus;

  const openTransferModal = (u: { id: number; email: string; fullName: string }) => {
    setTransferTarget(u);
    setConfirmEmail('');
    setConfirmPhrase('');
    setTransferReason('');
  };

  const handleTransferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferTarget) return;
    setTransferring(true);
    const ok = await onTransferOwnership({
      targetUserId: transferTarget.id,
      confirmTargetEmail: confirmEmail.trim(),
      confirmationPhrase: confirmPhrase.trim(),
      reason: transferReason.trim(),
    });
    setTransferring(false);
    if (ok) {
      setTransferTarget(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Sole Platform Owner + Recovery Safeguard */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-[#0C182B] border border-teal-500/30 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-teal-400 shrink-0" />
              <span className="text-xs font-semibold text-teal-300">
                Sole Platform Super Administrator (1 / 1 Enforced)
              </span>
            </div>
            <div className="text-base font-bold text-white font-display">
              {soleOwner ? soleOwner.fullName || soleOwner.email : 'Unassigned'}
            </div>
            <div className="text-xs font-mono text-slate-300">
              {soleOwner ? soleOwner.email : 'Bootstrap email required'}
            </div>
            <p className="text-[11px] text-slate-400 pt-1">
              Database and backend constraints guarantee only one active Platform Super Administrator exists across ASETRA at any time.
            </p>
          </div>
          <div className="shrink-0 space-y-1.5 text-right">
            <StatusLabel
              tone={data.summary.superAdminCount === 1 ? 'emerald' : 'amber'}
              label={`${data.summary.superAdminCount} / 1 Active Owner`}
              icon={data.summary.superAdminCount === 1 ? 'ok' : 'warn'}
            />
            <div className="text-[11px] text-slate-400">Self-demotion blocked</div>
          </div>
        </div>

        <div className="bg-[#0C182B] border border-slate-800 rounded-lg p-5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-white">Account Recovery Posture</span>
            <Lock className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="space-y-1.5 text-xs pt-1">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Recovery identity env</span>
              <StatusLabel
                tone={recovery?.recoveryEmailConfigured || recovery?.bootstrapEmailConfigured ? 'emerald' : 'amber'}
                label={recovery?.recoveryEmailConfigured || recovery?.bootstrapEmailConfigured ? 'Configured' : 'Unset'}
              />
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Recovery passphrase</span>
              <StatusLabel
                tone={recovery?.recoveryCodeConfigured ? 'teal' : 'slate'}
                label={recovery?.recoveryCodeConfigured ? 'Required' : 'Email-only'}
              />
            </div>
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed pt-1">
            Atomic handover ensures two active owners never coexist even during emergency recovery.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {[
          { label: 'Total Accounts', value: data.summary.totalUsers, tone: 'text-white' },
          { label: 'Sole Super Admin', value: `${data.summary.superAdminCount} / 1`, tone: 'text-cyan-300' },
          { label: 'Org Admins', value: data.summary.orgAdminCount, tone: 'text-teal-300' },
          { label: 'Active Memberships', value: data.summary.activeMemberships, tone: 'text-emerald-300' },
          { label: 'Invited / Suspended', value: `${data.summary.invitedMemberships} / ${data.summary.suspendedMemberships}`, tone: 'text-amber-300' },
        ].map((card) => (
          <div key={card.label} className="bg-[#0C182B] border border-slate-800 rounded-lg p-4">
            <div className="text-[11px] text-slate-400">{card.label}</div>
            <div className={`mt-1 text-xl font-bold font-mono tabular-nums ${card.tone}`}>
              {card.value}
            </div>
          </div>
        ))}
      </div>

      <div className="bg-[#0C182B] border border-slate-800 rounded-lg p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 min-w-0 md:max-w-sm">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, email, or organisation…"
            className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md pl-9 pr-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-teal-400"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'all', label: 'All Accounts' },
            { id: 'sole_owner', label: 'Sole Owner' },
            { id: 'org_admins', label: 'Org Admins' },
            { id: 'unassigned', label: 'Unassigned' },
          ].map((btn) => (
            <button
              key={btn.id}
              type="button"
              onClick={() => setFilter(btn.id as typeof filter)}
              className={`min-h-[44px] sm:min-h-0 px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer transition-colors ${
                filter === btn.id
                  ? 'bg-teal-500/15 text-teal-300 border-teal-500/40'
                  : 'bg-[#081221] text-slate-400 border-slate-800 hover:text-white'
              }`}
            >
              {btn.label}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-[#0C182B] border border-slate-800 rounded-lg overflow-hidden">
        {/* Mobile stacked user account cards */}
        <div className="md:hidden divide-y divide-slate-800/80">
          {filteredUsers.map((u) => {
            const isSelf = u.id === currentUserId;
            return (
              <MobileRecordCard
                key={u.id}
                dark
                code={u.email}
                title={u.fullName || u.email}
                subtitle={isSelf ? 'Current Owner Session' : undefined}
                badge={
                  u.isPlatformSuperAdmin ? (
                    <StatusLabel tone="teal" label="Sole Owner" icon="ok" />
                  ) : (
                    <StatusLabel tone="slate" label="Tenant User" />
                  )
                }
                summaryFields={[
                  {
                    label: 'Memberships',
                    value:
                      u.memberships.length === 0
                        ? 'None'
                        : u.memberships
                            .map((m) => `${m.organisationName} (${getRoleLabel(m.role)})`)
                            .join(', '),
                  },
                  { label: 'Registered', value: formatDateTime(u.createdAt) },
                ]}
                actions={
                  u.isPlatformSuperAdmin ? (
                    <span className="text-[11px] text-slate-400 font-mono">Protected sole owner</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => openTransferModal(u)}
                      className="min-h-[44px] px-3 py-1.5 text-xs font-semibold text-amber-300 border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 rounded cursor-pointer"
                    >
                      Transfer Ownership…
                    </button>
                  )
                }
              />
            );
          })}
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#081221] border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium">User Identity</th>
                <th className="px-4 py-3 font-medium">Platform Role</th>
                <th className="px-4 py-3 font-medium">Organisation Memberships</th>
                <th className="px-4 py-3 font-medium">Registered</th>
                <th className="px-4 py-3 font-medium text-right">Ownership Governance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {filteredUsers.map((u) => {
                const isSelf = u.id === currentUserId;
                return (
                  <tr key={u.id} className="hover:bg-[#102038]/50">
                    <td className="px-4 py-3.5">
                      <div className="font-semibold text-white flex items-center gap-2">
                        <span>{u.fullName || u.email}</span>
                        {isSelf && <StatusLabel tone="cyan" label="Current Owner Session" />}
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono mt-0.5">{u.email}</div>
                    </td>
                    <td className="px-4 py-3.5">
                      {u.isPlatformSuperAdmin ? (
                        <StatusLabel tone="teal" label="Sole Platform Owner" icon="ok" />
                      ) : (
                        <StatusLabel tone="slate" label="Tenant / Standard User" />
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      {u.memberships.length === 0 ? (
                        <span className="text-[11px] text-slate-500">No tenant memberships</span>
                      ) : (
                        <div className="space-y-1">
                          {u.memberships.map((m) => (
                            <div
                              key={m.membershipId}
                              className="flex flex-wrap items-center gap-1.5 text-[11px]"
                            >
                              <Building2 className="w-3 h-3 text-slate-500 shrink-0" />
                              <span className="text-slate-200 font-medium">{m.organisationName}</span>
                              <span className="text-slate-500">·</span>
                              <span className="text-cyan-300">{getRoleLabel(m.role)}</span>
                              {m.status !== 'active' && (
                                <span className="text-amber-300 font-mono">({m.status})</span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-[11px] font-mono text-slate-400 whitespace-nowrap">
                      {formatDateTime(u.createdAt)}
                    </td>
                    <td className="px-4 py-3.5 text-right whitespace-nowrap">
                      {u.isPlatformSuperAdmin ? (
                        <span className="text-[11px] text-slate-400 font-mono">
                          Protected sole owner
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openTransferModal(u)}
                          className="px-2.5 py-1.5 text-[11px] font-semibold text-amber-300 border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 rounded cursor-pointer"
                        >
                          Transfer Ownership…
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {filteredUsers.length === 0 && <EmptyStateRow message="No matching user accounts." />}
      </div>

      {/* Atomic Ownership Handover Modal */}
      {transferTarget && (
        <ResponsiveModal
          dark
          onClose={() => setTransferTarget(null)}
          title="Atomic Platform Ownership Handover"
          subtitle="Sole Platform Super Administrator authority will immediately transfer."
          maxWidthClass="sm:max-w-lg"
        >
          <form onSubmit={handleTransferSubmit} className="space-y-4 text-xs">
            <div className="bg-amber-500/10 border border-amber-500/30 rounded-md p-3.5 text-amber-200 leading-relaxed">
              You are transferring sole Platform Super Administrator ownership to{' '}
              <strong className="text-white">
                {transferTarget.fullName || transferTarget.email}
              </strong>{' '}
              (<span className="font-mono">{transferTarget.email}</span>). Upon completion, your
              account will immediately lose Platform Command Centre access while remaining intact
              for any organisation memberships.
            </div>

            <div>
              <label className="block font-medium text-slate-300 mb-1">
                Confirm Successor Email Address
              </label>
              <input
                type="email"
                required
                value={confirmEmail}
                onChange={(e) => setConfirmEmail(e.target.value)}
                placeholder={transferTarget.email}
                className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-amber-400"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-300 mb-1">
                Type <span className="font-mono text-amber-300">TRANSFER PLATFORM OWNERSHIP</span> to confirm
              </label>
              <input
                type="text"
                required
                value={confirmPhrase}
                onChange={(e) => setConfirmPhrase(e.target.value)}
                placeholder="TRANSFER PLATFORM OWNERSHIP"
                className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-amber-400"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-300 mb-1">
                Audit Justification (min 8 characters)
              </label>
              <input
                type="text"
                required
                minLength={8}
                maxLength={300}
                value={transferReason}
                onChange={(e) => setTransferReason(e.target.value)}
                placeholder="e.g. Executive handover to incoming platform custodian"
                className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
              />
            </div>

            <div className="sticky bottom-0 -mx-4 sm:-mx-6 px-4 sm:px-6 py-3 bg-[#081221] border-t border-slate-800 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <button
                type="button"
                onClick={() => setTransferTarget(null)}
                className="min-h-[44px] sm:min-h-0 px-4 py-2 text-xs font-medium text-slate-300 border border-slate-700 rounded-md hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  transferring ||
                  confirmPhrase.trim() !== 'TRANSFER PLATFORM OWNERSHIP' ||
                  confirmEmail.trim().toLowerCase() !== transferTarget.email.toLowerCase() ||
                  transferReason.trim().length < 8
                }
                className="min-h-[44px] sm:min-h-0 px-4 py-2 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-[#060D1A] rounded-md disabled:opacity-40 cursor-pointer"
              >
                {transferring ? 'Transferring…' : 'Execute Atomic Handover'}
              </button>
            </div>
          </form>
        </ResponsiveModal>
      )}
    </div>
  );
};

/* ============================================================================
   5. Security & Audit Centre
   ============================================================================ */
export const SecurityAuditSection: React.FC<{
  data: PlatformSecurityPayload | null;
  loading: boolean;
}> = ({ data, loading }) => {
  const [auditQuery, setAuditQuery] = useState('');
  const [scopeFilter, setScopeFilter] = useState<'all' | 'platform' | 'tenant'>('all');

  const filteredLogs = useMemo(() => {
    if (!data) return [];
    const q = auditQuery.trim().toLowerCase();
    return data.auditLogs.filter((log) => {
      if (scopeFilter === 'platform' && !log.action.startsWith('platform.')) return false;
      if (scopeFilter === 'tenant' && log.action.startsWith('platform.')) return false;
      if (!q) return true;
      return (
        log.action.toLowerCase().includes(q) ||
        log.summary.toLowerCase().includes(q) ||
        log.actorEmail.toLowerCase().includes(q) ||
        (log.organisationName || '').toLowerCase().includes(q)
      );
    });
  }, [data, auditQuery, scopeFilter]);

  if (loading && !data) {
    return <EmptyStateRow message="Loading audit stream and tenant security posture…" />;
  }
  if (!data) {
    return <EmptyStateRow message="Security telemetry unavailable." />;
  }

  return (
    <div className="space-y-6">
      {/* Control Posture */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          {
            label: 'Single Platform Owner',
            active: data.controls.singleOwnerEnforced !== false && (data.controls.soleOwnerCount ?? 1) === 1,
            detail: `${data.controls.soleOwnerCount ?? 1} / 1 active owner · DB unique index`,
          },
          {
            label: 'Token Revocation Check',
            active: data.controls.firebaseTokenRevocationChecked,
            detail: data.controls.firebaseTokenRevocationChecked
              ? 'Firebase verifyIdToken(checkRevoked=true)'
              : 'Signature & expiry verified (set FIREBASE_CHECK_REVOKED=true with IAM)',
          },
          {
            label: 'Verified Invite Linking',
            active: data.controls.verifiedEmailRequiredForInvites,
            detail: 'Requires email_verified & active window',
          },
          {
            label: 'Webhook SSRF Guard',
            active: data.controls.ssrfWebhookGuardEnabled,
            detail: 'Blocks private, loopback & metadata IPs',
          },
          {
            label: 'Tenant Isolation',
            active: data.controls.orgIsolationEnforced,
            detail: 'Strict organisation membership gating',
          },
        ].map((ctrl) => (
          <div key={ctrl.label} className="bg-[#0C182B] border border-slate-800 rounded-lg p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white">{ctrl.label}</span>
              {ctrl.active ? (
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : (
                <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
              )}
            </div>
            <div className="text-[11px] text-slate-400 mt-1">{ctrl.detail}</div>
          </div>
        ))}
      </div>

      {/* Tenant Security Status + Sync Anomalies */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 bg-[#0C182B] border border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-teal-400" />
              <h3 className="text-sm font-semibold text-white">Organisation Security Posture</h3>
            </div>
            <span className="text-[11px] text-slate-400 font-mono">
              {data.orgSecurityPosture.length} tenants audited
            </span>
          </div>
          {/* Mobile stacked org security cards */}
          <div className="md:hidden divide-y divide-slate-800/80">
            {data.orgSecurityPosture.map((org) => (
              <MobileRecordCard
                key={org.organisationId}
                dark
                title={org.organisationName}
                badge={
                  org.flags.length === 0 ? (
                    <StatusLabel tone="emerald" label="Clear" icon="ok" />
                  ) : (
                    <StatusLabel tone="amber" label={`${org.flags.length} flag(s)`} icon="warn" />
                  )
                }
                summaryFields={[
                  {
                    label: 'Admins / Active / Invited',
                    value: `${org.adminCount} / ${org.activeMembers} / ${org.invitedMembers}`,
                  },
                  { label: 'Last Audit Event', value: formatDateTime(org.lastAuditAt) },
                ]}
                detailFields={
                  org.flags.length > 0
                    ? [{ label: 'Signals', value: org.flags.join(' · ') }]
                    : []
                }
              />
            ))}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#081221] border-b border-slate-800 text-[11px] text-slate-400">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Organisation</th>
                  <th className="px-4 py-2.5 font-medium">Admins / Active / Invited</th>
                  <th className="px-4 py-2.5 font-medium">Last Audit Event</th>
                  <th className="px-4 py-2.5 font-medium">Security Signals</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {data.orgSecurityPosture.map((org) => (
                  <tr key={org.organisationId} className="hover:bg-[#102038]/40">
                    <td className="px-4 py-2.5 font-medium text-white">{org.organisationName}</td>
                    <td className="px-4 py-2.5 font-mono tabular-nums text-slate-300">
                      {org.adminCount} / {org.activeMembers} / {org.invitedMembers}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-slate-400">
                      {formatDateTime(org.lastAuditAt)}
                    </td>
                    <td className="px-4 py-2.5">
                      {org.flags.length === 0 ? (
                        <StatusLabel tone="emerald" label="Clear" icon="ok" />
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {org.flags.map((flag) => (
                            <StatusLabel
                              key={flag}
                              tone={flag.includes('No active') || flag.includes('suspended') ? 'rose' : 'amber'}
                              label={flag}
                            />
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.orgSecurityPosture.length === 0 && (
            <EmptyStateRow message="No organisations found." />
          )}
        </div>

        <div className="bg-[#0C182B] border border-slate-800 rounded-lg overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Lock className="w-4 h-4 text-amber-400" />
              <h3 className="text-sm font-semibold text-white">Sync Conflicts & Rejections</h3>
            </div>
            <span className="font-mono tabular-nums text-xs text-slate-400">
              {data.syncAnomalies.length}
            </span>
          </div>
          <div className="divide-y divide-slate-800/80 overflow-y-auto max-h-[340px]">
            {data.syncAnomalies.map((op) => (
              <div key={op.id} className="p-3.5 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-white truncate">
                    {op.organisationName || `Org #${op.organisationId}`}
                  </span>
                  <StatusLabel
                    tone={op.status === 'rejected' ? 'rose' : 'amber'}
                    label={op.status}
                  />
                </div>
                <div className="text-[11px] text-slate-300">{op.summary || op.operationType}</div>
                <div className="text-[10px] font-mono text-slate-500">
                  {op.operationType} · {formatDateTime(op.createdAt)}
                </div>
              </div>
            ))}
            {data.syncAnomalies.length === 0 && (
              <EmptyStateRow message="No offline sync conflicts or rejected mutations recorded." />
            )}
          </div>
        </div>
      </div>

      {/* Audit Stream */}
      <div className="bg-[#0C182B] border border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-white">Privileged & Cross-Tenant Audit Ledger</h3>
            <p className="text-[11px] text-slate-400">
              Immutable trail of platform governance mutations and tenant operational events.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="relative min-w-0">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={auditQuery}
                onChange={(e) => setAuditQuery(e.target.value)}
                placeholder="Filter action, actor, org…"
                className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-teal-400"
              />
            </div>
            <MobileFilterSheet
              dark
              title="Filter Audit Stream"
              activeFilterCount={scopeFilter !== 'all' ? 1 : 0}
              onReset={() => setScopeFilter('all')}
            >
              <select
                value={scopeFilter}
                onChange={(e) => setScopeFilter(e.target.value as typeof scopeFilter)}
                className="bg-[#060D1A] border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-teal-400"
              >
                <option value="all">All events</option>
                <option value="platform">Platform privileged only</option>
                <option value="tenant">Tenant activity only</option>
              </select>
            </MobileFilterSheet>
          </div>
        </div>

        {/* Mobile stacked audit cards */}
        <div className="md:hidden divide-y divide-slate-800/80">
          {filteredLogs.map((log) => (
            <MobileRecordCard
              key={log.id}
              dark
              code={formatDateTime(log.createdAt)}
              title={log.action}
              subtitle={log.summary}
              summaryFields={[
                { label: 'Scope', value: log.organisationName || 'Platform Global' },
                { label: 'Actor', value: log.actorEmail || 'System' },
              ]}
            />
          ))}
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#081221] border-b border-slate-800 text-[11px] text-slate-400">
              <tr>
                <th className="px-4 py-2.5 font-medium">Timestamp</th>
                <th className="px-4 py-2.5 font-medium">Action</th>
                <th className="px-4 py-2.5 font-medium">Scope</th>
                <th className="px-4 py-2.5 font-medium">Actor</th>
                <th className="px-4 py-2.5 font-medium">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {filteredLogs.map((log) => (
                <tr key={log.id} className="hover:bg-[#102038]/40">
                  <td className="px-4 py-2.5 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                    {formatDateTime(log.createdAt)}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[11px] text-cyan-300 whitespace-nowrap">
                    {log.action}
                  </td>
                  <td className="px-4 py-2.5 text-slate-200 whitespace-nowrap">
                    {log.organisationName || 'Platform Global'}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[11px] text-slate-300">
                    {log.actorEmail || 'System'}
                  </td>
                  <td className="px-4 py-2.5 text-slate-300 max-w-md">{log.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {filteredLogs.length === 0 && <EmptyStateRow message="No matching audit events." />}
      </div>
    </div>
  );
};

/* ============================================================================
   5b. Dedicated Platform Audit Log Ledger (platform_audit_logs)
   ============================================================================ */
export const PlatformAuditLogsSection: React.FC<{
  logs: PlatformAuditLogRecord[];
  loading: boolean;
}> = ({ logs, loading }) => {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (log) =>
        log.action.toLowerCase().includes(q) ||
        log.summary.toLowerCase().includes(q) ||
        log.reason.toLowerCase().includes(q) ||
        log.actorEmail.toLowerCase().includes(q)
    );
  }, [logs, query]);

  if (loading && logs.length === 0) {
    return <EmptyStateRow message="Loading immutable platform audit log…" />;
  }

  return (
    <div className="space-y-4">
      <div className="bg-[#0C182B] border border-slate-800 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-white">
          <FileText className="w-4 h-4 text-teal-400 shrink-0" />
          <span>Platform Console Audit Trail</span>
        </div>
        <div className="relative min-w-0 sm:min-w-[240px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter action, actor, or reason…"
            className="w-full min-h-[44px] sm:min-h-0 bg-[#060D1A] border border-slate-700 rounded-md pl-9 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-teal-400"
          />
        </div>
      </div>

      <div className="bg-[#0C182B] border border-slate-800 rounded-lg overflow-hidden">
        {/* Mobile stacked platform audit cards */}
        <div className="md:hidden divide-y divide-slate-800/80">
          {filtered.map((log) => (
            <MobileRecordCard
              key={log.id}
              dark
              code={formatDateTime(log.createdAt)}
              title={log.action}
              subtitle={log.summary}
              summaryFields={[
                { label: 'Actor', value: log.actorEmail || 'system' },
                {
                  label: 'Target',
                  value: `${log.targetEntityType} #${log.targetEntityId || '—'}${
                    log.targetOrganisationId != null ? ` (Org #${log.targetOrganisationId})` : ''
                  }`,
                },
              ]}
              detailFields={log.reason ? [{ label: 'Reason', value: log.reason }] : []}
            />
          ))}
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#081221] border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-2.5 font-medium">Timestamp</th>
                <th className="px-4 py-2.5 font-medium">Action</th>
                <th className="px-4 py-2.5 font-medium">Actor</th>
                <th className="px-4 py-2.5 font-medium">Target</th>
                <th className="px-4 py-2.5 font-medium">Justification & Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {filtered.map((log) => (
                <tr key={log.id} className="hover:bg-[#102038]/40">
                  <td className="px-4 py-2.5 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                    {formatDateTime(log.createdAt)}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[11px] text-cyan-300 whitespace-nowrap">
                    {log.action}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[11px] text-slate-200 whitespace-nowrap">
                    {log.actorEmail || 'system'}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                    {log.targetEntityType} #{log.targetEntityId || '—'}
                    {log.targetOrganisationId != null && ` (Org #${log.targetOrganisationId})`}
                  </td>
                  <td className="px-4 py-2.5 text-slate-300">
                    <div>{log.summary}</div>
                    {log.reason && (
                      <div className="text-[11px] text-amber-300/90 mt-0.5">
                        Reason: {log.reason}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {filtered.length === 0 && (
          <EmptyStateRow message="No platform audit log entries match the active query." />
        )}
      </div>
    </div>
  );
};
