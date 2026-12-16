import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertOctagon,
  ExternalLink,
  Plus,
  Printer,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { BackButton } from './BackButton';
import { MobileFilterSheet, MobileRecordCard, ResponsiveModal } from './MobilePrimitives';
import { PhotoCaptureField, PhotoEvidencePreview } from './PhotoCaptureField';
import {
  AUDIT_FINDING_STATUSES,
  AUDIT_FINDING_TYPES,
  hasPermission,
} from '../shared/asetra';
import type {
  AssetListRow,
  AuditCampaignRow,
  AuditFindingRow,
  OrgMember,
} from '../types/client';

function formatType(t: string): string {
  return AUDIT_FINDING_TYPES.find((i) => i.value === t)?.label ?? t.replace(/_/g, ' ');
}

function formatStatus(s: string): string {
  return AUDIT_FINDING_STATUSES.find((i) => i.value === s)?.label ?? s.replace(/_/g, ' ');
}

function getSeverityClass(sev: string): string {
  switch (sev) {
    case 'critical':
    case 'high':
      return 'text-red-700 font-bold';
    case 'medium':
      return 'text-amber-700 font-semibold';
    default:
      return 'text-slate-600 font-medium';
  }
}

export const AuditFindingsView: React.FC = () => {
  const { activeOrg, getToken } = useAuth();
  const [rows, setRows] = useState<AuditFindingRow[]>([]);
  const [assetsList, setAssetsList] = useState<AssetListRow[]>([]);
  const [campaigns, setCampaigns] = useState<AuditCampaignRow[]>([]);
  const [members, setMembers] = useState<OrgMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [activeFinding, setActiveFinding] = useState<AuditFindingRow | null>(null);

  const orgId = activeOrg?.organisation.id;
  const canCreate =
    hasPermission(activeOrg?.role, 'audits:verify') ||
    hasPermission(activeOrg?.role, 'audits:manage');
  const canApprove = hasPermission(activeOrg?.role, 'audits:approve');

  const loadData = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      if (typeFilter) params.set('findingType', typeFilter);
      if (search.trim()) params.set('search', search.trim());

      const [findRes, assetsRes, campRes, membersRes] = await Promise.all([
        apiRequest<{ findings: AuditFindingRow[] }>(
          `/api/accountability/findings${params.toString() ? `?${params}` : ''}`,
          { token, organisationId: orgId }
        ),
        apiRequest<{ assets: AssetListRow[] }>('/api/assets', { token, organisationId: orgId }),
        apiRequest<{ campaigns: AuditCampaignRow[] }>('/api/accountability/campaigns', {
          token,
          organisationId: orgId,
        }),
        hasPermission(activeOrg?.role, 'users:read')
          ? apiRequest<{ members: OrgMember[] }>('/api/members', {
              token,
              organisationId: orgId,
            }).catch(() => ({ members: [] }))
          : Promise.resolve({ members: [] }),
      ]);

      setRows(findRes.findings);
      setAssetsList(assetsRes.assets);
      setCampaigns(campRes.campaigns);
      setMembers(membersRes.members.filter((m) => m.status === 'active'));
    } catch (err: any) {
      setError(err?.message || 'Failed to load audit findings.');
    } finally {
      setLoading(false);
    }
  }, [orgId, activeOrg?.role, getToken, statusFilter, typeFilter, search]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openCount = rows.filter((r) => r.finding.status !== 'approved_closed').length;
  const pendingApprovalCount = rows.filter((r) => r.finding.status === 'resolved').length;
  const criticalCount = rows.filter(
    (r) =>
      r.finding.status !== 'approved_closed' &&
      ['high', 'critical'].includes(r.finding.severity)
  ).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-xl font-bold text-[#0F1E36] tracking-tight">
            Audit Findings & Corrective Actions
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Track missing assets, location discrepancies, condition changes, and unregistered assets through resolution and supervisor sign-off.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print Report</span>
          </button>
          {canCreate && (
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-md cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Log Finding</span>
            </button>
          )}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Total Findings</div>
          <div className="mt-1.5 text-2xl font-bold text-[#0F1E36] font-mono tabular-nums">
            {rows.length}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">Logged discrepancies</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Outstanding</div>
          <div className="mt-1.5 text-2xl font-bold text-amber-700 font-mono tabular-nums">
            {openCount}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">Requiring action or sign-off</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">High / Critical</div>
          <div className="mt-1.5 text-2xl font-bold text-red-700 font-mono tabular-nums">
            {criticalCount}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">Priority escalations</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Awaiting Supervisor Closure</div>
          <div className="mt-1.5 text-2xl font-bold text-teal-700 font-mono tabular-nums">
            {pendingApprovalCount}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">Resolved & ready for review</div>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-4 flex flex-col md:flex-row md:items-center gap-3 no-print">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search finding code, asset ID, title, assignee…"
            className="w-full min-h-[44px] sm:min-h-0 pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
          />
        </div>

        <MobileFilterSheet
          activeFilterCount={[typeFilter, statusFilter].filter(Boolean).length}
          onReset={() => {
            setTypeFilter('');
            setStatusFilter('');
          }}
          title="Filter Audit Findings"
        >
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
          >
            <option value="">All Discrepancy Types</option>
            {AUDIT_FINDING_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
          >
            <option value="">All Statuses</option>
            {AUDIT_FINDING_STATUSES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </MobileFilterSheet>
      </div>

      {error && (
        <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-md text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Findings Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-10 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-800">No audit findings match</p>
            <p className="mt-1 text-xs text-slate-500">
              Discrepancies recorded during physical verifications or logged manually appear here.
            </p>
          </div>
        ) : (
          <>
            <div className="md:hidden divide-y divide-slate-200">
              {rows.map((row) => {
                const f = row.finding;
                return (
                  <MobileRecordCard
                    key={f.id}
                    code={f.findingCode}
                    title={f.title}
                    onTitleClick={() => setActiveFinding(row)}
                    subtitle={
                      row.assetCode ? `${row.assetCode} (${row.assetName})` : 'No linked asset'
                    }
                    badge={
                      <span
                        className={`text-xs font-semibold ${
                          f.status === 'approved_closed'
                            ? 'text-emerald-700'
                            : f.status === 'resolved'
                              ? 'text-teal-700'
                              : 'text-amber-700'
                        }`}
                      >
                        {formatStatus(f.status)}
                      </span>
                    }
                    summaryFields={[
                      { label: 'Type', value: formatType(f.findingType) },
                      {
                        label: 'Severity',
                        value: (
                          <span className={`uppercase ${getSeverityClass(f.severity)}`}>
                            {f.severity}
                          </span>
                        ),
                      },
                    ]}
                    detailFields={[
                      { label: 'Owner', value: f.assignedToName || 'Unassigned' },
                      { label: 'Due Date', value: f.dueDate || '—' },
                      { label: 'Campaign', value: row.campaignCode || 'Standalone' },
                    ]}
                    actions={
                      <button
                        type="button"
                        onClick={() => setActiveFinding(row)}
                        className="min-h-[44px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-teal-700 bg-teal-50 rounded-md cursor-pointer"
                      >
                        <AlertOctagon className="w-3.5 h-3.5" />
                        <span>Resolve</span>
                      </button>
                    }
                  />
                );
              })}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-4 whitespace-nowrap">Code</th>
                    <th className="py-2.5 px-4">Discrepancy & Asset</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Type / Severity</th>
                    <th className="py-2.5 px-4">Corrective Owner</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap no-print">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((row) => {
                    const f = row.finding;
                    return (
                      <tr
                        key={f.id}
                        onClick={() => setActiveFinding(row)}
                        className="hover:bg-slate-50/90 transition-colors cursor-pointer"
                      >
                        <td className="py-2.5 px-4 font-mono font-semibold text-[#0F1E36] whitespace-nowrap">
                          {f.findingCode}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-slate-900">{f.title}</div>
                          <div className="text-[11px] text-slate-500">
                            {row.assetCode ? `${row.assetCode} (${row.assetName})` : 'No linked asset'}
                            {row.campaignCode ? ` · ${row.campaignCode}` : ''}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <div className="text-slate-800">{formatType(f.findingType)}</div>
                          <div className={`text-[11px] uppercase ${getSeverityClass(f.severity)}`}>
                            {f.severity}
                          </div>
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="text-slate-800">{f.assignedToName || 'Unassigned'}</div>
                          {f.dueDate && (
                            <div className="text-[11px] font-mono text-slate-500">Due {f.dueDate}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap font-semibold">
                          <span
                            className={
                              f.status === 'approved_closed'
                                ? 'text-emerald-700'
                                : f.status === 'resolved'
                                  ? 'text-teal-700'
                                  : 'text-amber-700'
                            }
                          >
                            {formatStatus(f.status)}
                          </span>
                        </td>
                        <td
                          className="py-2.5 px-4 text-right whitespace-nowrap no-print"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => setActiveFinding(row)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-teal-700 hover:bg-teal-50 rounded cursor-pointer"
                          >
                            <AlertOctagon className="w-3.5 h-3.5" />
                            <span>Resolve</span>
                          </button>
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

      {/* Create Finding Modal */}
      {showCreateModal && (
        <CreateFindingModal
          assetsList={assetsList}
          campaigns={campaigns}
          members={members}
          onClose={() => setShowCreateModal(false)}
          onCreated={async () => {
            setShowCreateModal(false);
            await loadData();
          }}
        />
      )}

      {/* Resolve / Approve Finding Drawer */}
      {activeFinding && (
        <FindingDetailDrawer
          row={activeFinding}
          members={members}
          canApprove={canApprove}
          onClose={() => setActiveFinding(null)}
          onUpdated={async () => {
            setActiveFinding(null);
            await loadData();
          }}
        />
      )}
    </div>
  );
};

const CreateFindingModal: React.FC<{
  assetsList: AssetListRow[];
  campaigns: AuditCampaignRow[];
  members: OrgMember[];
  onClose: () => void;
  onCreated: () => Promise<void>;
}> = ({ assetsList, campaigns, members, onClose, onCreated }) => {
  const { activeOrg, getToken } = useAuth();
  const [findingType, setFindingType] = useState('missing_asset');
  const [severity, setSeverity] = useState<'low' | 'medium' | 'high' | 'critical'>('high');
  const [assetId, setAssetId] = useState('');
  const [auditCampaignId, setAuditCampaignId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [correctiveAction, setCorrectiveAction] = useState('');
  const [assignedToMembershipId, setAssignedToMembershipId] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [evidenceUrl, setEvidenceUrl] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg) return;
    setError(null);
    setSubmitting(true);
    try {
      const token = await getToken();
      await apiRequest('/api/accountability/findings', {
        method: 'POST',
        token,
        organisationId: activeOrg.organisation.id,
        body: {
          findingType,
          severity,
          assetId: assetId ? Number(assetId) : null,
          auditCampaignId: auditCampaignId ? Number(auditCampaignId) : null,
          title,
          description,
          correctiveAction,
          assignedToMembershipId: assignedToMembershipId ? Number(assignedToMembershipId) : null,
          dueDate,
          evidenceUrl,
          photoUrl,
        },
      });
      await onCreated();
    } catch (err: any) {
      setError(err?.message || 'Failed to log audit finding.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ResponsiveModal
      onClose={onClose}
      title="Log Audit Finding"
      maxWidthClass="sm:max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-md text-sm text-red-800">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Finding Type *
              </label>
              <select
                value={findingType}
                onChange={(e) => setFindingType(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
              >
                {AUDIT_FINDING_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Severity</label>
              <select
                value={severity}
                onChange={(e) =>
                  setSeverity(e.target.value as 'low' | 'medium' | 'high' | 'critical')
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Related Asset (Optional)
              </label>
              <select
                value={assetId}
                onChange={(e) => setAssetId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
              >
                <option value="">None / Unregistered asset…</option>
                {assetsList.map((r) => (
                  <option key={r.asset.id} value={r.asset.id}>
                    {r.asset.assetCode} — {r.asset.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Audit Campaign (Optional)
              </label>
              <select
                value={auditCampaignId}
                onChange={(e) => setAuditCampaignId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
              >
                <option value="">Standalone finding…</option>
                {campaigns.map((c) => (
                  <option key={c.campaign.id} value={c.campaign.id}>
                    {c.campaign.campaignCode} — {c.campaign.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Finding Title *
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Diagnostic Ultrasound missing from Radiology Suite B"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Detailed Discrepancy Description *
              </label>
              <textarea
                rows={3}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe expected vs observed state, witnesses, or room sweep details…"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Assign Corrective Owner
              </label>
              <select
                value={assignedToMembershipId}
                onChange={(e) => setAssignedToMembershipId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
              >
                <option value="">Select owner…</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.fullName || m.invitedEmail} ({m.role})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Corrective Action Due Date
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Recommended Corrective Action
              </label>
              <input
                type="text"
                value={correctiveAction}
                onChange={(e) => setCorrectiveAction(e.target.value)}
                placeholder="e.g. Issue transfer request / initiate custody investigation"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Evidence Document URL
              </label>
              <input
                type="url"
                value={evidenceUrl}
                onChange={(e) => setEvidenceUrl(e.target.value)}
                placeholder="https://…"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>

            <div className="sm:col-span-2">
              <PhotoCaptureField
                label="Discrepancy Photo (Optional)"
                value={photoUrl}
                onChange={setPhotoUrl}
                hint="Capture evidence directly on your phone camera or pick an image."
              />
            </div>
          </div>

          <div className="sticky bottom-0 bg-white pt-4 border-t border-slate-200 flex flex-col-reverse sm:flex-row justify-end gap-2.5 pb-safe">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] sm:min-h-0 px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] sm:min-h-0 px-5 py-2 text-sm font-semibold text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-60 rounded-md cursor-pointer"
            >
              {submitting ? 'Saving…' : 'Record Finding'}
            </button>
          </div>
        </form>
    </ResponsiveModal>
  );
};

const FindingDetailDrawer: React.FC<{
  row: AuditFindingRow;
  members: OrgMember[];
  canApprove: boolean;
  onClose: () => void;
  onUpdated: () => Promise<void>;
}> = ({ row, members, canApprove, onClose, onUpdated }) => {
  const { activeOrg, getToken } = useAuth();
  const f = row.finding;
  const [correctiveAction, setCorrectiveAction] = useState(f.correctiveAction);
  const [assignedToMembershipId, setAssignedToMembershipId] = useState(
    f.assignedToMembershipId ? String(f.assignedToMembershipId) : ''
  );
  const [resolutionNotes, setResolutionNotes] = useState(f.resolutionNotes);
  const [evidenceUrl, setEvidenceUrl] = useState(f.evidenceUrl);
  const [photoUrl, setPhotoUrl] = useState(f.photoUrl);
  const [status, setStatus] = useState(f.status);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isClosed = f.status === 'approved_closed';

  const saveUpdate = async (overrideStatus?: string) => {
    if (!activeOrg) return;
    setError(null);
    setBusy(true);
    try {
      const token = await getToken();
      await apiRequest(`/api/accountability/findings/${f.id}`, {
        method: 'PATCH',
        token,
        organisationId: activeOrg.organisation.id,
        body: {
          correctiveAction,
          assignedToMembershipId: assignedToMembershipId ? Number(assignedToMembershipId) : null,
          resolutionNotes,
          evidenceUrl,
          photoUrl,
          status: overrideStatus || status,
        },
      });
      await onUpdated();
    } catch (err: any) {
      setError(err?.message || 'Failed to update finding.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/45 flex justify-end">
      <div className="bg-white w-full max-w-xl h-full overflow-y-auto border-l border-slate-200 p-4 sm:p-6 pt-safe pb-safe">
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-200">
          <div className="flex items-start gap-2.5 min-w-0">
            <BackButton onClick={onClose} label="Back" destinationHint="Audit Findings" />
            <div className="min-w-0">
              <div className="text-xs font-mono font-semibold text-teal-700">{f.findingCode}</div>
              <h2 className="text-lg font-bold text-[#0F1E36] mt-0.5 break-words">{f.title}</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {formatType(f.findingType)} · Severity: {f.severity.toUpperCase()} · Reported by{' '}
                {f.reportedByName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close finding drawer"
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-5 space-y-4 text-xs">
          {error && (
            <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-md text-red-800">
              {error}
            </div>
          )}

          <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
            <div className="text-slate-500">Finding Details</div>
            <p className="text-slate-800 leading-relaxed">{f.description}</p>
            {(f.evidenceUrl || f.photoUrl) && (
              <div className="flex flex-wrap items-start gap-4 pt-2">
                {f.photoUrl && (
                  <PhotoEvidencePreview photoUrl={f.photoUrl} label="Photo Evidence" />
                )}
                {f.evidenceUrl && (
                  <a
                    href={f.evidenceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-teal-700 hover:underline font-medium"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Supporting Document</span>
                  </a>
                )}
              </div>
            )}
          </div>

          {isClosed ? (
            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-lg space-y-1 text-emerald-900">
              <div className="font-semibold">Approved & Closed by {f.approvedByName}</div>
              <div>Resolution: {f.resolutionNotes || 'No additional notes'}</div>
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Workflow Status
                </label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
                >
                  <option value="open">Open</option>
                  <option value="in_progress">Action In Progress</option>
                  <option value="resolved">Resolved (Pending Supervisor Approval)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Corrective Action Owner
                </label>
                <select
                  value={assignedToMembershipId}
                  onChange={(e) => setAssignedToMembershipId(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
                >
                  <option value="">Unassigned</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.fullName || m.invitedEmail} ({m.role})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Corrective Action Plan
                </label>
                <input
                  type="text"
                  value={correctiveAction}
                  onChange={(e) => setCorrectiveAction(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Resolution Notes
                </label>
                <textarea
                  rows={3}
                  value={resolutionNotes}
                  onChange={(e) => setResolutionNotes(e.target.value)}
                  placeholder="Document how the discrepancy was reconciled…"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                />
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Evidence URL
                  </label>
                  <input
                    type="url"
                    value={evidenceUrl}
                    onChange={(e) => setEvidenceUrl(e.target.value)}
                    placeholder="https://…"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                  />
                </div>
                <PhotoCaptureField
                  label="Discrepancy Photo (Optional)"
                  value={photoUrl}
                  onChange={setPhotoUrl}
                />
              </div>

              <div className="sticky bottom-0 bg-white pt-3 border-t border-slate-200 flex flex-col sm:flex-row flex-wrap gap-2 pb-safe">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => saveUpdate()}
                  className="min-h-[44px] sm:min-h-0 px-4 py-2 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-md cursor-pointer"
                >
                  Save Finding Progress
                </button>

                {canApprove && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => saveUpdate('approved_closed')}
                    className="min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F1E36] hover:bg-[#172b4d] rounded-md cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Supervisor Approve & Close</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
