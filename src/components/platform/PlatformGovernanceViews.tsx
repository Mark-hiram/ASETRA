import React, { useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Clock,
  FileText,
  Filter,
  KeyRound,
  Lock,
  Plus,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import {
  ORGANISATION_STATUSES,
  ORGANISATION_TYPES,
  SUBSCRIPTION_PLANS,
  getRoleLabel,
} from '../../shared/asetra';
import { BackButton } from '../BackButton';
import type {
  PlatformAuditLogRecord,
  PlatformOrganisationSummary,
  PlatformSecurityPayload,
  PlatformSupportInspectionPayload,
  PlatformSupportSessionRecord,
  PlatformUsersPayload,
} from '../../types/client';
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
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search organisation, slug, country, email…"
              className="w-full bg-[#060D1A] border border-slate-700 rounded-md pl-9 pr-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-teal-400"
            />
          </div>
          <div className="flex items-center gap-2">
            <Filter className="w-3.5 h-3.5 text-slate-400" />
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
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs font-mono tabular-nums text-slate-400">
            {filtered.length} / {organisations.length} tenants
          </span>
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-teal-500 hover:bg-teal-400 text-[#060D1A] rounded-md cursor-pointer"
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
                  className="bg-[#081221] border border-slate-800 rounded-md px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-white truncate">
                      {targetOrg?.organisation.name || `Organisation #${session.organisationId}`}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      Reason: {session.reason} · Expires {formatDateTime(session.expiresAt)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onInspectSupportSession(session.id)}
                      className="px-2.5 py-1 text-[11px] font-semibold text-cyan-300 border border-cyan-500/40 rounded hover:bg-cyan-500/10 cursor-pointer"
                    >
                      Inspect Snapshot
                    </button>
                    <button
                      type="button"
                      onClick={() => onEndSupportSession(session.id)}
                      className="px-2.5 py-1 text-[11px] font-medium text-rose-300 border border-rose-500/40 rounded hover:bg-rose-500/10 cursor-pointer"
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
        <div className="overflow-x-auto">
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
          {filtered.length === 0 && (
            <EmptyStateRow message="No organisations match the active search or filter criteria." />
          )}
        </div>
      </div>

      {/* Organisation Profile & Governance Modal */}
      {selectedRow && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#0C182B] border border-slate-700 rounded-lg max-w-xl w-full overflow-hidden shadow-2xl">
            <div className="px-6 py-4 border-b border-slate-800 flex items-start justify-between gap-3 bg-[#081221]">
              <div className="flex items-start gap-3">
                <BackButton
                  variant="dark"
                  onClick={() => setSelectedRow(null)}
                  label="Back"
                  destinationHint="Organisation Directory"
                />
                <div>
                  <h3 className="text-sm font-bold text-white font-display">
                    {selectedRow.organisation.name}
                  </h3>
                  <p className="text-[11px] text-slate-400 font-mono">
                    ID #{selectedRow.organisation.id} · {selectedRow.organisation.slug} · Last audit:{' '}
                    {formatDateTime(selectedRow.lastActivityAt)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRow(null)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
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
                    className="w-full bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-xs text-white focus:outline-none focus:border-teal-400"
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
                    className="w-full bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-xs text-white focus:outline-none focus:border-teal-400"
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
                    className="w-full bg-[#060D1A] border border-amber-500/40 rounded-md px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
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
                    min={1}
                    value={form.maxAssetsLimit}
                    onChange={(e) => setForm((f) => ({ ...f, maxAssetsLimit: e.target.value }))}
                    placeholder="Blank = plan default"
                    className="w-full bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-teal-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Custom User Quota Override
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={form.maxUsersLimit}
                    onChange={(e) => setForm((f) => ({ ...f, maxUsersLimit: e.target.value }))}
                    placeholder="Blank = plan default"
                    className="w-full bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-teal-400"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setDeleteTarget(selectedRow);
                    setDeleteConfirmName('');
                    setDeleteReason('');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-rose-300 border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 rounded-md cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Organisation
                </button>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedRow(null)}
                    className="px-4 py-2 text-xs font-medium text-slate-300 border border-slate-700 rounded-md hover:bg-slate-800 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-4 py-2 text-xs font-semibold bg-teal-500 hover:bg-teal-400 text-[#060D1A] rounded-md disabled:opacity-50 cursor-pointer"
                  >
                    {saving ? 'Applying…' : 'Save Governance Policy'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Organisation Modal (Platform Level) */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#0C182B] border border-slate-700 rounded-lg max-w-xl w-full overflow-hidden shadow-2xl">
            <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between bg-[#081221]">
              <div>
                <h3 className="text-sm font-bold text-white font-display">
                  Create Tenant Organisation
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Provisions an isolated PostgreSQL workspace without adding the Platform Owner as a tenant member.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateSubmit} className="p-6 space-y-4 text-xs">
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
                    className="w-full bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white focus:outline-none focus:border-teal-400"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-300 mb-1">Sector Type</label>
                  <select
                    value={createForm.type}
                    onChange={(e) => setCreateForm((f) => ({ ...f, type: e.target.value }))}
                    className="w-full bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white focus:outline-none focus:border-teal-400"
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
                    className="w-full bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white focus:outline-none focus:border-teal-400"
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
                    className="w-full bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white font-mono focus:outline-none focus:border-teal-400"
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
                      className="w-20 bg-[#060D1A] border border-slate-700 rounded-md px-2.5 py-2 text-white font-mono focus:outline-none focus:border-teal-400"
                    />
                    <input
                      type="text"
                      value={createForm.country}
                      onChange={(e) => setCreateForm((f) => ({ ...f, country: e.target.value }))}
                      placeholder="Country"
                      className="flex-1 bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white focus:outline-none focus:border-teal-400"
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
                    className="w-full bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white font-mono focus:outline-none focus:border-teal-400"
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
                    className="w-full bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white focus:outline-none focus:border-teal-400"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={createForm.seedStarterStructure}
                  onChange={(e) =>
                    setCreateForm((f) => ({ ...f, seedStarterStructure: e.target.checked }))
                  }
                  className="rounded border-slate-600 bg-[#060D1A]"
                />
                <span>Seed Headquarters branch, starter departments, and core asset categories</span>
              </label>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 font-medium text-slate-300 border border-slate-700 rounded-md hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingOrg}
                  className="px-4 py-2 font-semibold bg-teal-500 hover:bg-teal-400 text-[#060D1A] rounded-md disabled:opacity-50 cursor-pointer"
                >
                  {creatingOrg ? 'Provisioning…' : 'Create Organisation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Organisation Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#0C182B] border border-rose-500/40 rounded-lg max-w-lg w-full overflow-hidden shadow-2xl">
            <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between bg-[#081221]">
              <div>
                <h3 className="text-sm font-bold text-rose-300 font-display">
                  Permanent Organisation Deletion
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Cascade-deletes all assets, work orders, audits, financial records, and memberships for{' '}
                  <strong className="text-white">{deleteTarget.organisation.name}</strong>.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleDeleteSubmit} className="p-6 space-y-4 text-xs">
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
                  className="w-full bg-[#060D1A] border border-rose-500/40 rounded-md px-3 py-2 text-white font-mono focus:outline-none focus:border-rose-400"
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
                  className="w-full bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white focus:outline-none focus:border-rose-400"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  className="px-4 py-2 font-medium text-slate-300 border border-slate-700 rounded-md hover:bg-slate-800 cursor-pointer"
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
                  className="px-4 py-2 font-semibold bg-rose-600 hover:bg-rose-500 text-white rounded-md disabled:opacity-40 cursor-pointer"
                >
                  {deletingOrg ? 'Deleting…' : 'Permanently Delete Tenant'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Start Time-Bound Support Access Session Modal */}
      {supportTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#0C182B] border border-cyan-500/40 rounded-lg max-w-lg w-full overflow-hidden shadow-2xl">
            <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between bg-[#081221]">
              <div>
                <h3 className="text-sm font-bold text-white font-display">
                  Initiate Support Access Mode
                </h3>
                <p className="text-[11px] text-cyan-300 mt-0.5">
                  Target: {supportTarget.organisation.name} ({supportTarget.organisation.slug})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSupportTarget(null)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleStartSupport} className="p-6 space-y-4 text-xs">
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
                  className="w-full bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white focus:outline-none focus:border-cyan-400"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-300 mb-1">
                  Session Duration Cap (minutes, max 60)
                </label>
                <select
                  value={supportDuration}
                  onChange={(e) => setSupportDuration(Number(e.target.value))}
                  className="w-full bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-white focus:outline-none focus:border-cyan-400"
                >
                  <option value={15}>15 minutes</option>
                  <option value={30}>30 minutes</option>
                  <option value={45}>45 minutes</option>
                  <option value={60}>60 minutes</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setSupportTarget(null)}
                  className="px-4 py-2 font-medium text-slate-300 border border-slate-700 rounded-md hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={startingSupport || supportReason.trim().length < 5}
                  className="px-4 py-2 font-semibold bg-cyan-400 hover:bg-cyan-300 text-[#060D1A] rounded-md disabled:opacity-40 cursor-pointer"
                >
                  {startingSupport ? 'Starting Session…' : 'Open Support Access'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Read-Only Support Access Inspection Snapshot Modal */}
      {activeSupportInspection && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#0C182B] border border-cyan-500/40 rounded-lg max-w-2xl w-full max-h-[88vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between bg-[#081221] shrink-0">
              <div>
                <div className="flex items-center gap-2 text-xs font-mono text-cyan-300">
                  <Clock className="w-3.5 h-3.5" />
                  <span>SUPPORT SESSION #{activeSupportInspection.session.id} · READ-ONLY SNAPSHOT</span>
                </div>
                <h3 className="text-base font-bold text-white font-display mt-0.5">
                  {activeSupportInspection.organisation.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={onClearSupportInspection}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5 text-xs">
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
                  {activeSupportInspection.recentAssets.length === 0 && (
                    <EmptyStateRow message="No asset records registered in this tenant." />
                  )}
                </div>
              </div>
            </div>

            <div className="px-6 py-3.5 border-t border-slate-800 bg-[#081221] flex items-center justify-between gap-3 shrink-0">
              <span className="text-[11px] font-mono text-slate-400">
                Expires {formatDateTime(activeSupportInspection.session.expiresAt)}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => onEndSupportSession(activeSupportInspection.session.id)}
                  className="px-3.5 py-1.5 text-xs font-medium text-rose-300 border border-rose-500/40 rounded hover:bg-rose-500/10 cursor-pointer"
                >
                  End Support Session
                </button>
                <button
                  type="button"
                  onClick={onClearSupportInspection}
                  className="px-3.5 py-1.5 text-xs font-semibold bg-slate-800 text-white rounded hover:bg-slate-700 cursor-pointer"
                >
                  Close Snapshot
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
   3. Subscription & Plan Management
   ============================================================================ */
export const SubscriptionsSection: React.FC<{
  organisations: PlatformOrganisationSummary[];
  planBreakdown: Record<string, number>;
  defaultPlan: string;
  onUpdatePlan: (orgId: number, plan: string) => Promise<void>;
  onNavigateOrganisations: () => void;
}> = ({ organisations, planBreakdown, defaultPlan, onUpdatePlan, onNavigateOrganisations }) => {
  const [updatingOrgId, setUpdatingOrgId] = useState<number | null>(null);

  const handlePlanChange = async (orgId: number, plan: string) => {
    setUpdatingOrgId(orgId);
    await onUpdatePlan(orgId, plan);
    setUpdatingOrgId(null);
  };

  return (
    <div className="space-y-6">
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
                <div className="mt-4 pt-3 border-t border-slate-800/80 space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Asset cap</span>
                    <span className="text-slate-200 font-mono">{plan.assetLimit}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Team & site cap</span>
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

      <div className="bg-[#0C182B] border border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-white">Tenant Quota Utilization & Tier Assignment</h3>
            <p className="text-[11px] text-slate-400">
              Immediate plan changes update backend asset and member enforcement quotas.
            </p>
          </div>
          <button
            type="button"
            onClick={onNavigateOrganisations}
            className="text-xs text-teal-300 hover:underline cursor-pointer"
          >
            Edit Custom Quota Overrides →
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#081221] border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium">Organisation</th>
                <th className="px-4 py-3 font-medium">Active Tier</th>
                <th className="px-4 py-3 font-medium min-w-[180px]">Asset Quota</th>
                <th className="px-4 py-3 font-medium min-w-[180px]">User Quota</th>
                <th className="px-4 py-3 font-medium text-right">Change Plan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {organisations.map((row) => {
                const org = row.organisation;
                const assetCap = effectiveLimit(org.subscriptionPlan, org.maxAssetsLimit ?? null, 'assets');
                const userCap = effectiveLimit(org.subscriptionPlan, org.maxUsersLimit ?? null, 'users');

                return (
                  <tr key={org.id} className="hover:bg-[#102038]/50">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-white">{org.name}</div>
                      <div className="text-[11px] text-slate-400 font-mono">
                        {org.maxAssetsLimit != null || org.maxUsersLimit != null
                          ? 'Custom quota override active'
                          : 'Standard plan limits'}
                      </div>
                    </td>
                    <td className="px-4 py-3 capitalize font-semibold text-cyan-300">
                      {org.subscriptionPlan}
                    </td>
                    <td className="px-4 py-3">
                      <QuotaMeter label="Assets" used={row.assetsCount} limit={assetCap} />
                    </td>
                    <td className="px-4 py-3">
                      <QuotaMeter label="Members" used={row.membersCount} limit={userCap} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <select
                        value={org.subscriptionPlan}
                        disabled={updatingOrgId === org.id}
                        onChange={(e) => handlePlanChange(org.id, e.target.value)}
                        className="bg-[#060D1A] border border-slate-700 rounded px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-teal-400 disabled:opacity-50"
                      >
                        {SUBSCRIPTION_PLANS.map((p) => (
                          <option key={p.value} value={p.value}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {organisations.length === 0 && <EmptyStateRow message="No organisations provisioned yet." />}
        </div>
      </div>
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

      <div className="bg-[#0C182B] border border-slate-800 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, email, or organisation…"
            className="w-full bg-[#060D1A] border border-slate-700 rounded-md pl-9 pr-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-teal-400"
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
              className={`px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer transition-colors ${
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
        <div className="overflow-x-auto">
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
          {filteredUsers.length === 0 && <EmptyStateRow message="No matching user accounts." />}
        </div>
      </div>

      {/* Atomic Ownership Handover Modal */}
      {transferTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#0C182B] border border-amber-500/40 rounded-lg max-w-lg w-full overflow-hidden shadow-2xl">
            <div className="px-6 py-4 border-b border-slate-800 flex items-start justify-between gap-3 bg-[#081221]">
              <div className="flex items-start gap-3">
                <BackButton
                  variant="dark"
                  onClick={() => setTransferTarget(null)}
                  label="Back"
                  destinationHint="Platform Users"
                />
                <div>
                  <h3 className="text-sm font-bold text-white font-display">
                    Atomic Platform Ownership Handover
                  </h3>
                  <p className="text-[11px] text-amber-300 mt-0.5">
                    Sole Platform Super Administrator authority will immediately transfer.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTransferTarget(null)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleTransferSubmit} className="p-6 space-y-4 text-xs">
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
                  className="w-full bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-amber-400"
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
                  className="w-full bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-amber-400"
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
                  className="w-full bg-[#060D1A] border border-slate-700 rounded-md px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setTransferTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-300 border border-slate-700 rounded-md hover:bg-slate-800 cursor-pointer"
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
                  className="px-4 py-2 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-[#060D1A] rounded-md disabled:opacity-40 cursor-pointer"
                >
                  {transferring ? 'Transferring…' : 'Execute Atomic Handover'}
                </button>
              </div>
            </form>
          </div>
        </div>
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
          <div className="overflow-x-auto">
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
            {data.orgSecurityPosture.length === 0 && (
              <EmptyStateRow message="No organisations found." />
            )}
          </div>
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
        <div className="px-5 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-white">Privileged & Cross-Tenant Audit Ledger</h3>
            <p className="text-[11px] text-slate-400">
              Immutable trail of platform governance mutations and tenant operational events.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={auditQuery}
                onChange={(e) => setAuditQuery(e.target.value)}
                placeholder="Filter action, actor, org…"
                className="bg-[#060D1A] border border-slate-700 rounded pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-teal-400"
              />
            </div>
            <select
              value={scopeFilter}
              onChange={(e) => setScopeFilter(e.target.value as typeof scopeFilter)}
              className="bg-[#060D1A] border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-teal-400"
            >
              <option value="all">All events</option>
              <option value="platform">Platform privileged only</option>
              <option value="tenant">Tenant activity only</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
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
          {filteredLogs.length === 0 && <EmptyStateRow message="No matching audit events." />}
        </div>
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
      <div className="bg-[#0C182B] border border-slate-800 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-white">
          <FileText className="w-4 h-4 text-teal-400" />
          <span>Platform Console Audit Trail</span>
        </div>
        <div className="relative min-w-[240px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter action, actor, or reason…"
            className="w-full bg-[#060D1A] border border-slate-700 rounded-md pl-9 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-teal-400"
          />
        </div>
      </div>

      <div className="bg-[#0C182B] border border-slate-800 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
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
          {filtered.length === 0 && (
            <EmptyStateRow message="No platform audit log entries match the active query." />
          )}
        </div>
      </div>
    </div>
  );
};
