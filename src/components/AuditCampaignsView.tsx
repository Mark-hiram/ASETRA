import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Plus,
  QrCode,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { BackButton } from './BackButton';
import { MobileRecordCard, ResponsiveModal } from './MobilePrimitives';
import {
  AUDIT_CAMPAIGN_SCOPES,
  AUDIT_CAMPAIGN_STATUSES,
  computeNextDueDate,
  getTodayIsoDate,
  hasPermission,
} from '../shared/asetra';
import type {
  AssetCategory,
  AssetListRow,
  AuditCampaignDetailPayload,
  AuditCampaignRow,
  Branch,
  Department,
  OrgMember,
} from '../types/client';

interface AuditCampaignsViewProps {
  onVerifyInCampaign: (campaignId: number, assetId?: number) => void;
}

function getStatusClass(status: string): string {
  switch (status) {
    case 'approved':
    case 'closed':
      return 'text-emerald-700';
    case 'pending_approval':
      return 'text-amber-700';
    case 'in_progress':
      return 'text-teal-700';
    default:
      return 'text-slate-600';
  }
}

export const AuditCampaignsView: React.FC<AuditCampaignsViewProps> = ({
  onVerifyInCampaign,
}) => {
  const { activeOrg, getToken } = useAuth();
  const [campaigns, setCampaigns] = useState<AuditCampaignRow[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [categories, setCategories] = useState<AssetCategory[]>([]);
  const [assetsList, setAssetsList] = useState<AssetListRow[]>([]);
  const [members, setMembers] = useState<OrgMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [detail, setDetail] = useState<AuditCampaignDetailPayload | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [approvalNotes, setApprovalNotes] = useState('');
  const [busyAction, setBusyAction] = useState(false);

  const orgId = activeOrg?.organisation.id;
  const canManage = hasPermission(activeOrg?.role, 'audits:manage');
  const canVerify = hasPermission(activeOrg?.role, 'audits:verify');
  const canApprove = hasPermission(activeOrg?.role, 'audits:approve');

  const loadData = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const [campRes, structRes, catRes, assetsRes, membersRes] = await Promise.all([
        apiRequest<{ campaigns: AuditCampaignRow[] }>('/api/accountability/campaigns', {
          token,
          organisationId: orgId,
        }),
        apiRequest<{ branches: Branch[]; departments: Department[] }>('/api/structure', {
          token,
          organisationId: orgId,
        }),
        apiRequest<{ categories: AssetCategory[] }>('/api/categories', {
          token,
          organisationId: orgId,
        }),
        apiRequest<{ assets: AssetListRow[] }>('/api/assets', { token, organisationId: orgId }),
        hasPermission(activeOrg?.role, 'users:read')
          ? apiRequest<{ members: OrgMember[] }>('/api/members', {
              token,
              organisationId: orgId,
            }).catch(() => ({ members: [] }))
          : Promise.resolve({ members: [] }),
      ]);

      setCampaigns(campRes.campaigns);
      setBranches(structRes.branches);
      setDepartments(structRes.departments);
      setCategories(catRes.categories);
      setAssetsList(assetsRes.assets);
      setMembers(membersRes.members.filter((m) => m.status === 'active'));
    } catch (err: any) {
      setError(err?.message || 'Failed to load audit campaigns.');
    } finally {
      setLoading(false);
    }
  }, [orgId, activeOrg?.role, getToken]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openDetail = async (campaignId: number) => {
    if (!orgId) return;
    setDetailLoading(true);
    setApprovalNotes('');
    try {
      const token = await getToken();
      const res = await apiRequest<AuditCampaignDetailPayload>(
        `/api/accountability/campaigns/${campaignId}`,
        { token, organisationId: orgId }
      );
      setDetail(res);
    } catch (err: any) {
      setError(err?.message || 'Failed to load campaign checklist.');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleSubmitForApproval = async (campaignId: number) => {
    if (!orgId) return;
    setBusyAction(true);
    setError(null);
    try {
      const token = await getToken();
      await apiRequest(`/api/accountability/campaigns/${campaignId}/submit`, {
        method: 'POST',
        token,
        organisationId: orgId,
      });
      await loadData();
      await openDetail(campaignId);
    } catch (err: any) {
      setError(err?.message || 'Failed to submit campaign for approval.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleSupervisorApprove = async (campaignId: number, decision: 'approved' | 'closed') => {
    if (!orgId) return;
    setBusyAction(true);
    setError(null);
    try {
      const token = await getToken();
      await apiRequest(`/api/accountability/campaigns/${campaignId}/approve`, {
        method: 'POST',
        token,
        organisationId: orgId,
        body: { decision, approvalNotes },
      });
      await loadData();
      await openDetail(campaignId);
    } catch (err: any) {
      setError(err?.message || 'Failed to approve audit campaign.');
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#0F1E36] tracking-tight">
            Physical Audit Campaigns
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Schedule organisation, branch, department, or category physical audits, track checklist progress, and capture supervisor sign-off.
          </p>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="w-full sm:w-auto min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Audit Campaign</span>
          </button>
        )}
      </div>

      {error && (
        <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-md text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Campaign List */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-12 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : campaigns.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-800">No audit campaigns created yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Create a campaign to generate an asset checklist for physical verification.
            </p>
          </div>
        ) : (
          <>
            <div className="md:hidden divide-y divide-slate-200">
              {campaigns.map((row) => {
                const c = row.campaign;
                const pct =
                  c.totalTargetAssets > 0
                    ? Math.round((c.verifiedAssetsCount / c.totalTargetAssets) * 100)
                    : 0;
                const scopeLabel =
                  row.branchName ||
                  row.departmentName ||
                  row.categoryName ||
                  AUDIT_CAMPAIGN_SCOPES.find((s) => s.value === c.scopeType)?.label ||
                  c.scopeType;
                return (
                  <MobileRecordCard
                    key={c.id}
                    code={c.campaignCode}
                    title={c.title}
                    onTitleClick={() => openDetail(c.id)}
                    subtitle={`Scope: ${scopeLabel}`}
                    badge={
                      <span className={`text-xs font-semibold ${getStatusClass(c.status)}`}>
                        {AUDIT_CAMPAIGN_STATUSES.find((s) => s.value === c.status)?.label ?? c.status}
                      </span>
                    }
                    summaryFields={[
                      { label: 'Progress', value: `${c.verifiedAssetsCount} / ${c.totalTargetAssets} (${pct}%)` },
                      { label: 'Due Date', value: c.dueDate },
                    ]}
                    detailFields={[
                      { label: 'Auditor', value: c.assignedAuditorName || 'Unassigned' },
                      { label: 'Start Date', value: c.startDate },
                      {
                        label: 'Discrepancies',
                        value: c.discrepancyCount > 0 ? `${c.discrepancyCount}` : 'None',
                      },
                    ]}
                    actions={
                      <button
                        type="button"
                        onClick={() => openDetail(c.id)}
                        className="min-h-[44px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-teal-700 bg-teal-50 rounded-md cursor-pointer"
                      >
                        <ClipboardList className="w-3.5 h-3.5" />
                        <span>Inspect</span>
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
                    <th className="py-2.5 px-4">Campaign & Scope</th>
                    <th className="py-2.5 px-4">Auditor</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Schedule</th>
                    <th className="py-2.5 px-4">Verification Progress</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Checklist</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {campaigns.map((row) => {
                    const c = row.campaign;
                    const pct =
                      c.totalTargetAssets > 0
                        ? Math.round((c.verifiedAssetsCount / c.totalTargetAssets) * 100)
                        : 0;
                    const scopeLabel =
                      row.branchName ||
                      row.departmentName ||
                      row.categoryName ||
                      AUDIT_CAMPAIGN_SCOPES.find((s) => s.value === c.scopeType)?.label ||
                      c.scopeType;

                    return (
                      <tr
                        key={c.id}
                        onClick={() => openDetail(c.id)}
                        className="hover:bg-slate-50/90 transition-colors cursor-pointer"
                      >
                        <td className="py-3 px-4 font-mono font-semibold text-[#0F1E36] whitespace-nowrap">
                          {c.campaignCode}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{c.title}</div>
                          <div className="text-[11px] text-slate-500">Scope: {scopeLabel}</div>
                        </td>
                        <td className="py-3 px-4 text-slate-700">
                          {c.assignedAuditorName || 'Unassigned'}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">
                          <div>{c.startDate}</div>
                          <div className="text-[11px] text-slate-500">Due {c.dueDate}</div>
                        </td>
                        <td className="py-3 px-4 min-w-[160px]">
                          <div className="flex items-center justify-between text-[11px] font-mono mb-1">
                            <span>
                              {c.verifiedAssetsCount} / {c.totalTargetAssets} verified
                            </span>
                            <span className="font-semibold text-[#0F1E36]">{pct}%</span>
                          </div>
                          <div className="h-1.5 w-full bg-slate-100 rounded overflow-hidden">
                            <div className="h-full bg-teal-600" style={{ width: `${pct}%` }} />
                          </div>
                          {c.discrepancyCount > 0 && (
                            <div className="text-[11px] text-red-700 font-medium mt-0.5">
                              {c.discrepancyCount} discrepanc{c.discrepancyCount === 1 ? 'y' : 'ies'}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span className={`font-semibold ${getStatusClass(c.status)}`}>
                            {AUDIT_CAMPAIGN_STATUSES.find((s) => s.value === c.status)?.label ??
                              c.status}
                          </span>
                        </td>
                        <td
                          className="py-3 px-4 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => openDetail(c.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-teal-700 hover:bg-teal-50 rounded cursor-pointer"
                          >
                            <ClipboardList className="w-3.5 h-3.5" />
                            <span>Inspect</span>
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

      {/* Create Campaign Modal */}
      {showCreateModal && (
        <CreateCampaignModal
          branches={branches}
          departments={departments}
          categories={categories}
          assetsList={assetsList}
          members={members}
          onClose={() => setShowCreateModal(false)}
          onCreated={async () => {
            setShowCreateModal(false);
            await loadData();
          }}
        />
      )}

      {/* Campaign Detail & Checklist Drawer */}
      {(detail || detailLoading) && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex justify-end">
          <div className="bg-white w-full max-w-3xl h-full overflow-y-auto border-l border-slate-200 p-4 sm:p-6 pt-safe pb-safe">
            <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-200">
              <div className="flex items-start gap-2.5 min-w-0">
                <BackButton onClick={() => setDetail(null)} label="Back" destinationHint="Audit Campaigns" />
                <div className="min-w-0">
                  <div className="text-xs font-mono font-semibold text-teal-700">
                    {detail?.campaign.campaignCode || 'Loading…'}
                  </div>
                  <h2 className="text-lg font-bold text-[#0F1E36] mt-0.5 break-words">
                    {detail?.campaign.title || 'Loading audit checklist'}
                  </h2>
                  {detail && (
                    <p className="text-xs text-slate-500 mt-0.5">
                      Auditor: {detail.campaign.assignedAuditorName || 'Unassigned'} · Due{' '}
                      {detail.campaign.dueDate} ·{' '}
                      {detail.campaign.verifiedAssetsCount}/{detail.campaign.totalTargetAssets}{' '}
                      verified
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetail(null)}
                aria-label="Close campaign drawer"
                className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 shrink-0 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {detailLoading || !detail ? (
              <div className="py-12 text-center text-sm text-slate-500">
                Loading campaign checklist…
              </div>
            ) : (
              <div className="mt-5 space-y-6">
                {detail.campaign.description && (
                  <p className="text-xs text-slate-600 bg-slate-50 p-3 rounded border border-slate-200">
                    {detail.campaign.description}
                  </p>
                )}

                {/* Actions bar */}
                <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-lg p-4">
                  <div className="text-xs">
                    <span className="text-slate-500">Status: </span>
                    <span className={`font-bold ${getStatusClass(detail.campaign.status)}`}>
                      {AUDIT_CAMPAIGN_STATUSES.find((s) => s.value === detail.campaign.status)
                        ?.label ?? detail.campaign.status}
                    </span>
                    {detail.campaign.approvedByName && (
                      <div className="text-[11px] text-emerald-700 mt-0.5">
                        Signed off by {detail.campaign.approvedByName}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {canVerify &&
                      !['approved', 'closed'].includes(detail.campaign.status) && (
                        <button
                          type="button"
                          onClick={() => {
                            const cid = detail.campaign.id;
                            setDetail(null);
                            onVerifyInCampaign(cid);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded cursor-pointer"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                          <span>Verify Assets in Campaign</span>
                        </button>
                      )}

                    {canManage &&
                      detail.campaign.status === 'in_progress' &&
                      detail.campaign.verifiedAssetsCount > 0 && (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => handleSubmitForApproval(detail.campaign.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-300 hover:bg-amber-100 rounded cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Submit for Supervisor Approval</span>
                        </button>
                      )}
                  </div>
                </div>

                {/* Supervisor Approval */}
                {canApprove && detail.campaign.status === 'pending_approval' && (
                    <div className="border border-slate-200 rounded-lg p-4 space-y-3">
                      <div className="text-xs font-semibold text-[#0F1E36] flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 text-teal-600" />
                        <span>Supervisor Audit Review & Closure</span>
                      </div>
                      <textarea
                        rows={2}
                        value={approvalNotes}
                        onChange={(e) => setApprovalNotes(e.target.value)}
                        placeholder="Supervisor review comments or sign-off notes…"
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => handleSupervisorApprove(detail.campaign.id, 'approved')}
                          className="px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded cursor-pointer"
                        >
                          Approve Audit Report
                        </button>
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => handleSupervisorApprove(detail.campaign.id, 'closed')}
                          className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#0F1E36] hover:bg-[#172b4d] rounded cursor-pointer"
                        >
                          Approve & Close Campaign
                        </button>
                      </div>
                    </div>
                  )}

                {/* Target Assets Checklist */}
                <div>
                  <h3 className="text-sm font-semibold text-[#0F1E36] mb-3">
                    Target Assets Checklist ({detail.items.length})
                  </h3>
                  <div className="md:hidden border border-slate-200 rounded-lg divide-y divide-slate-200 overflow-hidden">
                    {detail.items.map((entry) => (
                      <MobileRecordCard
                        key={entry.item.id}
                        code={entry.assetCode}
                        title={entry.assetName}
                        badge={
                          <span
                            className={`text-xs capitalize font-semibold ${
                              entry.item.verificationStatus === 'verified'
                                ? 'text-emerald-700'
                                : entry.item.verificationStatus === 'pending'
                                  ? 'text-slate-500'
                                  : 'text-red-700'
                            }`}
                          >
                            {entry.item.verificationStatus}
                          </span>
                        }
                        summaryFields={[
                          {
                            label: 'Location',
                            value:
                              [entry.branchName, entry.departmentName, entry.room]
                                .filter(Boolean)
                                .join(' / ') || 'Unassigned',
                          },
                          { label: 'Custodian', value: entry.custodianName || 'Unassigned' },
                        ]}
                        actions={
                          canVerify &&
                          !['approved', 'closed'].includes(detail.campaign.status) ? (
                            <button
                              type="button"
                              onClick={() => {
                                const cid = detail.campaign.id;
                                const aid = entry.item.assetId;
                                setDetail(null);
                                onVerifyInCampaign(cid, aid);
                              }}
                              className="min-h-[44px] px-3 py-1.5 text-xs font-medium text-teal-700 bg-teal-50 rounded-md cursor-pointer"
                            >
                              Verify
                            </button>
                          ) : undefined
                        }
                      />
                    ))}
                  </div>
                  <div className="hidden md:block border border-slate-200 rounded-lg overflow-hidden">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                          <th className="py-2 px-3">Asset</th>
                          <th className="py-2 px-3">Expected Location & Custodian</th>
                          <th className="py-2 px-3">Verification</th>
                          <th className="py-2 px-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {detail.items.map((entry) => (
                          <tr key={entry.item.id}>
                            <td className="py-2.5 px-3">
                              <div className="font-mono font-semibold text-[#0F1E36]">
                                {entry.assetCode}
                              </div>
                              <div className="text-slate-700">{entry.assetName}</div>
                            </td>
                            <td className="py-2.5 px-3 text-[11px] text-slate-600">
                              <div>
                                {[entry.branchName, entry.departmentName, entry.room]
                                  .filter(Boolean)
                                  .join(' / ') || 'Unassigned'}
                              </div>
                              <div>Custodian: {entry.custodianName || 'Unassigned'}</div>
                            </td>
                            <td className="py-2.5 px-3 capitalize font-semibold">
                              <span
                                className={
                                  entry.item.verificationStatus === 'verified'
                                    ? 'text-emerald-700'
                                    : entry.item.verificationStatus === 'pending'
                                      ? 'text-slate-500'
                                      : 'text-red-700'
                                }
                              >
                                {entry.item.verificationStatus}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              {canVerify &&
                                !['approved', 'closed'].includes(detail.campaign.status) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const cid = detail.campaign.id;
                                      const aid = entry.item.assetId;
                                      setDetail(null);
                                      onVerifyInCampaign(cid, aid);
                                    }}
                                    className="px-2.5 py-1 text-[11px] font-medium text-teal-700 hover:bg-teal-50 rounded cursor-pointer"
                                  >
                                    Verify
                                  </button>
                                )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const CreateCampaignModal: React.FC<{
  branches: Branch[];
  departments: Department[];
  categories: AssetCategory[];
  assetsList: AssetListRow[];
  members: OrgMember[];
  onClose: () => void;
  onCreated: () => Promise<void>;
}> = ({ branches, departments, categories, assetsList, members, onClose, onCreated }) => {
  const { activeOrg, getToken } = useAuth();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [scopeType, setScopeType] = useState('organisation');
  const [branchId, setBranchId] = useState(branches[0] ? String(branches[0].id) : '');
  const [departmentId, setDepartmentId] = useState(departments[0] ? String(departments[0].id) : '');
  const [categoryId, setCategoryId] = useState(categories[0] ? String(categories[0].id) : '');
  const [customAssetIds, setCustomAssetIds] = useState<number[]>([]);
  const [assignedAuditorMembershipId, setAssignedAuditorMembershipId] = useState('');
  const [startDate, setStartDate] = useState(getTodayIsoDate());
  const [dueDate, setDueDate] = useState(() => computeNextDueDate(getTodayIsoDate(), 'weekly', 14));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleAsset = (id: number) => {
    setCustomAssetIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg) return;
    setError(null);
    setSubmitting(true);
    try {
      const token = await getToken();
      await apiRequest('/api/accountability/campaigns', {
        method: 'POST',
        token,
        organisationId: activeOrg.organisation.id,
        body: {
          title,
          description,
          scopeType,
          branchId: scopeType === 'branch' && branchId ? Number(branchId) : null,
          departmentId:
            scopeType === 'department' && departmentId ? Number(departmentId) : null,
          categoryId: scopeType === 'category' && categoryId ? Number(categoryId) : null,
          customAssetIds: scopeType === 'custom' ? customAssetIds : undefined,
          assignedAuditorMembershipId: assignedAuditorMembershipId
            ? Number(assignedAuditorMembershipId)
            : null,
          startDate,
          dueDate,
        },
      });
      await onCreated();
    } catch (err: any) {
      setError(err?.message || 'Failed to create audit campaign.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ResponsiveModal
      onClose={onClose}
      title="Create Physical Audit Campaign"
      subtitle="Generates a trackable verification checklist across the chosen scope."
      maxWidthClass="sm:max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-md text-sm text-red-800">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Campaign Title *
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Q4 Annual Fixed Assets Physical Verification"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Audit Scope *</label>
              <select
                value={scopeType}
                onChange={(e) => setScopeType(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
              >
                {AUDIT_CAMPAIGN_SCOPES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Assigned Lead Auditor
              </label>
              <select
                value={assignedAuditorMembershipId}
                onChange={(e) => setAssignedAuditorMembershipId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
              >
                <option value="">Any authorised auditor…</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.fullName || m.invitedEmail} ({m.role})
                  </option>
                ))}
              </select>
            </div>

            {scopeType === 'branch' && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Branch *</label>
                <select
                  value={branchId}
                  onChange={(e) => setBranchId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {scopeType === 'department' && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Department *
                </label>
                <select
                  value={departmentId}
                  onChange={(e) => setDepartmentId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
                >
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.code})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {scopeType === 'category' && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Asset Category *
                </label>
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.code})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {scopeType === 'custom' && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Select Target Assets ({customAssetIds.length} selected)
                </label>
                <div className="max-h-40 overflow-y-auto border border-slate-300 rounded-md divide-y divide-slate-100">
                  {assetsList.map((row) => (
                    <label
                      key={row.asset.id}
                      className="flex items-center gap-2.5 px-3 py-2 text-xs hover:bg-slate-50 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={customAssetIds.includes(row.asset.id)}
                        onChange={() => toggleAsset(row.asset.id)}
                        className="rounded border-slate-300 text-teal-600"
                      />
                      <span className="font-mono font-semibold text-[#0F1E36]">
                        {row.asset.assetCode}
                      </span>
                      <span className="text-slate-700 truncate">{row.asset.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Start Date *</label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Due Date *</label>
              <input
                type="date"
                required
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Instructions & Scope Notes
              </label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Instructions for physical verification team…"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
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
              {submitting ? 'Creating…' : 'Launch Campaign'}
            </button>
          </div>
        </form>
    </ResponsiveModal>
  );
};
