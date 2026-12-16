import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileSignature,
  History,
  Plus,
  RotateCcw,
  Search,
  UserCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { BackButton } from './BackButton';
import { MobileFilterSheet, MobileRecordCard } from './MobilePrimitives';
import { PhotoCaptureField, PhotoEvidencePreview } from './PhotoCaptureField';
import {
  ASSET_CONDITIONS,
  ASSIGNMENT_STATUSES,
  ASSIGNMENT_TYPES,
  getTodayIsoDate,
  hasPermission,
} from '../shared/asetra';
import type {
  AssetAssignmentRecord,
  AssetAssignmentRow,
  AssetListRow,
  Department,
  OrgMember,
} from '../types/client';

interface AssignmentsViewProps {
  mode: 'assignments' | 'handovers';
  prefillAssetId?: number | null;
  onPrefillHandled?: () => void;
}

function formatLabel(value: string, list: readonly { value: string; label: string }[]): string {
  return list.find((i) => i.value === value)?.label ?? value.replace(/_/g, ' ');
}

export const AssignmentsView: React.FC<AssignmentsViewProps> = ({
  mode,
  prefillAssetId,
  onPrefillHandled,
}) => {
  const { activeOrg, authUser, getToken } = useAuth();
  const [rows, setRows] = useState<AssetAssignmentRow[]>([]);
  const [assetsList, setAssetsList] = useState<AssetListRow[]>([]);
  const [members, setMembers] = useState<OrgMember[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState(mode === 'handovers' ? 'active' : '');
  const [ackFilter, setAckFilter] = useState('');
  const [overdueOnly, setOverdueOnly] = useState(false);

  // Modals / Drawers
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [ackTarget, setAckTarget] = useState<AssetAssignmentRow | null>(null);
  const [returnTarget, setReturnTarget] = useState<AssetAssignmentRow | null>(null);
  const [historyDetail, setHistoryDetail] = useState<{
    assignment: AssetAssignmentRecord;
    assetCode: string | null;
    assetName: string | null;
    departmentName: string | null;
    custodyHistory: AssetAssignmentRecord[];
  } | null>(null);

  const orgId = activeOrg?.organisation.id;
  const canManage = hasPermission(activeOrg?.role, 'assignments:manage');
  const canAck = hasPermission(activeOrg?.role, 'assignments:acknowledge');

  useEffect(() => {
    setStatusFilter(mode === 'handovers' ? 'active' : '');
    setAckFilter('');
    setOverdueOnly(false);
  }, [mode]);

  const loadData = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      if (ackFilter) params.set('acknowledgementStatus', ackFilter);
      if (overdueOnly) params.set('overdueOnly', 'true');
      if (search.trim()) params.set('search', search.trim());

      const [assignRes, assetsRes, structRes, membersRes] = await Promise.all([
        apiRequest<{ assignments: AssetAssignmentRow[] }>(
          `/api/accountability/assignments${params.toString() ? `?${params}` : ''}`,
          { token, organisationId: orgId }
        ),
        apiRequest<{ assets: AssetListRow[] }>('/api/assets', { token, organisationId: orgId }),
        apiRequest<{ departments: Department[] }>('/api/structure', {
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

      setRows(assignRes.assignments);
      setAssetsList(assetsRes.assets);
      setDepartments(structRes.departments);
      setMembers(membersRes.members.filter((m) => m.status === 'active'));
    } catch (err: any) {
      setError(err?.message || 'Failed to load asset assignments.');
    } finally {
      setLoading(false);
    }
  }, [orgId, activeOrg?.role, getToken, statusFilter, ackFilter, overdueOnly, search]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (prefillAssetId && canManage) {
      setShowAssignModal(true);
    }
  }, [prefillAssetId, canManage]);

  const openCustodyHistory = async (assignmentId: number) => {
    if (!orgId) return;
    try {
      const token = await getToken();
      const detail = await apiRequest<{
        assignment: AssetAssignmentRecord;
        assetCode: string | null;
        assetName: string | null;
        departmentName: string | null;
        custodyHistory: AssetAssignmentRecord[];
      }>(`/api/accountability/assignments/${assignmentId}`, {
        token,
        organisationId: orgId,
      });
      setHistoryDetail(detail);
    } catch (err: any) {
      setError(err?.message || 'Failed to load custody history.');
    }
  };

  const activeCount = rows.filter((r) => r.assignment.status === 'active').length;
  const pendingAckCount = rows.filter(
    (r) => r.assignment.status === 'active' && r.assignment.acknowledgementStatus === 'pending'
  ).length;
  const overdueCount = rows.filter((r) => r.isOverdueReturn).length;

  const canUserAcknowledgeRow = (row: AssetAssignmentRow) => {
    if (!canAck || row.assignment.status !== 'active') return false;
    if (row.assignment.acknowledgementStatus !== 'pending') return false;
    if (canManage) return true;
    const matchMember =
      row.assignment.custodianMembershipId !== null &&
      row.assignment.custodianMembershipId === activeOrg?.membershipId;
    const matchEmail =
      Boolean(row.assignment.custodianEmail) &&
      row.assignment.custodianEmail.toLowerCase() === (authUser?.email || '').toLowerCase();
    return matchMember || matchEmail;
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#0F1E36] tracking-tight">
            {mode === 'handovers'
              ? 'Asset Handovers, Acknowledgements & Returns'
              : 'Asset Assignment & Custody Register'}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {mode === 'handovers'
              ? 'Capture custodian handover acknowledgements, electronic signatures, condition inspections, and asset returns.'
              : 'Assign assets to staff, departments, or authorised custodians while preserving complete historical custody chains.'}
          </p>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={() => setShowAssignModal(true)}
            className="w-full sm:w-auto min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Assign / Handover Asset</span>
          </button>
        )}
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Total Records Shown</div>
          <div className="mt-1.5 text-2xl font-bold text-[#0F1E36] font-mono tabular-nums">
            {rows.length}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">Custody log entries</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Active Custody</div>
          <div className="mt-1.5 text-2xl font-bold text-teal-700 font-mono tabular-nums">
            {activeCount}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">Currently issued assets</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Pending Signatures</div>
          <div className="mt-1.5 text-2xl font-bold text-amber-700 font-mono tabular-nums">
            {pendingAckCount}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">Awaiting custodian receipt</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Overdue Returns</div>
          <div className="mt-1.5 text-2xl font-bold text-red-700 font-mono tabular-nums">
            {overdueCount}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">Past expected return date</div>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-4 flex flex-col md:flex-row md:items-center gap-3">
        <div className="flex-1 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search assignment code, Asset ID, custodian, department…"
            className="w-full min-h-[44px] sm:min-h-0 pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
          />
        </div>

        <MobileFilterSheet
          activeFilterCount={
            [statusFilter, ackFilter, overdueOnly ? 'overdue' : ''].filter(Boolean).length
          }
          onReset={() => {
            setStatusFilter('');
            setAckFilter('');
            setOverdueOnly(false);
          }}
          title="Filter Custody Records"
        >
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
          >
            <option value="">All Custody Statuses</option>
            {ASSIGNMENT_STATUSES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>

          <select
            value={ackFilter}
            onChange={(e) => setAckFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
          >
            <option value="">All Acknowledgements</option>
            <option value="pending">Pending Acknowledgement</option>
            <option value="acknowledged">Acknowledged (Custodian)</option>
            <option value="recorded_by_officer">Recorded by Officer</option>
            <option value="returned">Returned</option>
          </select>

          <label className="flex items-center gap-2 min-h-[44px] sm:min-h-0 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md bg-white cursor-pointer">
            <input
              type="checkbox"
              checked={overdueOnly}
              onChange={(e) => setOverdueOnly(e.target.checked)}
              className="rounded border-slate-300 text-teal-600 focus:ring-teal-600"
            />
            <span>Overdue Returns Only</span>
          </label>
        </MobileFilterSheet>
      </div>

      {error && (
        <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-md text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-10 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-800">No custody assignment records found</p>
            <p className="mt-1 text-xs text-slate-500">
              Assign an asset to a staff member or department to establish a verified custody record.
            </p>
          </div>
        ) : (
          <>
            {/* Mobile stacked cards */}
            <div className="md:hidden divide-y divide-slate-100">
              {rows.map((row) => {
                const a = row.assignment;
                const canAckNow = canUserAcknowledgeRow(row);
                const canReturnNow = canManage && a.status === 'active';
                return (
                  <MobileRecordCard
                    key={a.id}
                    code={`${a.assignmentCode} · ${row.assetCode || `#${a.assetId}`}`}
                    title={row.assetName || 'Asset Record'}
                    subtitle={`Custodian: ${a.custodianName}`}
                    badge={
                      <span
                        className={`inline-block px-2 py-0.5 rounded bg-slate-100 text-[11px] font-semibold ${
                          a.status === 'active'
                            ? 'text-teal-700'
                            : a.status === 'returned'
                            ? 'text-emerald-700'
                            : 'text-slate-600'
                        }`}
                      >
                        {formatLabel(a.status, ASSIGNMENT_STATUSES)}
                      </span>
                    }
                    summaryFields={[
                      {
                        label: 'Acknowledgement',
                        value:
                          a.acknowledgementStatus === 'acknowledged'
                            ? 'Signed'
                            : a.acknowledgementStatus === 'recorded_by_officer'
                            ? 'Recorded by Officer'
                            : a.acknowledgementStatus === 'pending'
                            ? 'Pending Signature'
                            : a.acknowledgementStatus.replace(/_/g, ' '),
                      },
                      { label: 'Assigned', value: a.assignedDate },
                    ]}
                    detailFields={[
                      { label: 'Type', value: formatLabel(a.assignmentType, ASSIGNMENT_TYPES) },
                      {
                        label: 'Return Due',
                        value: a.returnedDate
                          ? `Returned ${a.returnedDate}`
                          : a.expectedReturnDate || 'Open',
                      },
                      {
                        label: 'Condition',
                        value: `${formatLabel(a.conditionOnIssue, ASSET_CONDITIONS)}${
                          a.conditionOnReturn
                            ? ` → ${formatLabel(a.conditionOnReturn, ASSET_CONDITIONS)}`
                            : ''
                        }`,
                      },
                      { label: 'Issuing Officer', value: a.issuingOfficerName },
                    ]}
                    actions={
                      <>
                        {canAckNow && (
                          <button
                            type="button"
                            onClick={() => setAckTarget(row)}
                            className="min-h-[44px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-md cursor-pointer"
                          >
                            <FileSignature className="w-3.5 h-3.5" />
                            <span>Acknowledge</span>
                          </button>
                        )}
                        {canReturnNow && (
                          <button
                            type="button"
                            onClick={() => setReturnTarget(row)}
                            className="min-h-[44px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-300 rounded-md cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Return</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openCustodyHistory(a.id)}
                          className="min-h-[44px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-md cursor-pointer"
                        >
                          <History className="w-3.5 h-3.5" />
                          <span>Chain</span>
                        </button>
                      </>
                    }
                  />
                );
              })}
            </div>

            {/* Desktop table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-4 whitespace-nowrap">Code / Type</th>
                    <th className="py-2.5 px-4">Asset</th>
                    <th className="py-2.5 px-4">Custodian</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Issued / Return Due</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Acknowledgement</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Custody Status</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {rows.map((row) => {
                    const a = row.assignment;
                    const canAckNow = canUserAcknowledgeRow(row);
                    const canReturnNow = canManage && a.status === 'active';

                    return (
                      <tr key={a.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <div className="font-mono font-semibold text-[#0F1E36] tabular-nums">
                            {a.assignmentCode}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {formatLabel(a.assignmentType, ASSIGNMENT_TYPES)}
                          </div>
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-mono font-medium text-teal-800">
                            {row.assetCode || `#${a.assetId}`}
                          </div>
                          <div className="text-slate-700 truncate max-w-[180px]">
                            {row.assetName || 'Asset Record'}
                          </div>
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-slate-900">{a.custodianName}</div>
                          <div className="text-[11px] text-slate-500">
                            {a.custodianType === 'department'
                              ? 'Department Custody'
                              : a.custodianEmail || 'Staff Custodian'}
                            {a.previousCustodianName && ` · Prior: ${a.previousCustodianName}`}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums whitespace-nowrap">
                          <div className="text-slate-800">{a.assignedDate}</div>
                          {a.returnedDate ? (
                            <div className="text-[11px] text-emerald-700">
                              Returned {a.returnedDate}
                            </div>
                          ) : a.expectedReturnDate ? (
                            <div
                              className={`text-[11px] ${
                                row.isOverdueReturn ? 'text-red-700 font-bold' : 'text-slate-500'
                              }`}
                            >
                              Due {a.expectedReturnDate}
                              {row.isOverdueReturn ? ' (OVERDUE)' : ''}
                            </div>
                          ) : (
                            <div className="text-[11px] text-slate-400">Permanent / Open</div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          {a.acknowledgementStatus === 'acknowledged' ? (
                            <div>
                              <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Signed</span>
                              </span>
                              <div className="text-[11px] text-slate-500 truncate max-w-[130px]">
                                {a.acknowledgedSignature}
                              </div>
                            </div>
                          ) : a.acknowledgementStatus === 'recorded_by_officer' ? (
                            <div>
                              <span className="inline-flex items-center gap-1 font-semibold text-blue-700">
                                <UserCheck className="w-3.5 h-3.5" />
                                <span>Recorded by Officer</span>
                              </span>
                              <div className="text-[11px] text-slate-500 truncate max-w-[130px]">
                                {a.acknowledgedByName || a.acknowledgedSignature}
                              </div>
                            </div>
                          ) : a.acknowledgementStatus === 'pending' ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                              <Clock className="w-3.5 h-3.5" />
                              <span>Pending Signature</span>
                            </span>
                          ) : (
                            <span className="text-slate-500 capitalize">
                              {a.acknowledgementStatus.replace(/_/g, ' ')}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <span
                            className={`font-semibold ${
                              a.status === 'active'
                                ? 'text-teal-700'
                                : a.status === 'returned'
                                  ? 'text-emerald-700'
                                  : 'text-slate-600'
                            }`}
                          >
                            {formatLabel(a.status, ASSIGNMENT_STATUSES)}
                          </span>
                          <div className="text-[11px] text-slate-500">
                            Issue: {formatLabel(a.conditionOnIssue, ASSET_CONDITIONS)}
                            {a.conditionOnReturn &&
                              ` → Return: ${formatLabel(a.conditionOnReturn, ASSET_CONDITIONS)}`}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {canAckNow && (
                              <button
                                type="button"
                                onClick={() => setAckTarget(row)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded cursor-pointer"
                              >
                                <FileSignature className="w-3 h-3" />
                                <span>Acknowledge</span>
                              </button>
                            )}
                            {canReturnNow && (
                              <button
                                type="button"
                                onClick={() => setReturnTarget(row)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-300 hover:bg-amber-100 rounded cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>Return</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openCustodyHistory(a.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded cursor-pointer"
                            >
                              <History className="w-3 h-3" />
                              <span>Chain</span>
                            </button>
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

      {/* Assign / Handover Modal */}
      {showAssignModal && (
        <AssignAssetModal
          assetsList={assetsList}
          members={members}
          departments={departments}
          prefillAssetId={prefillAssetId ?? null}
          onClose={() => {
            setShowAssignModal(false);
            onPrefillHandled?.();
          }}
          onCreated={async () => {
            setShowAssignModal(false);
            onPrefillHandled?.();
            await loadData();
          }}
        />
      )}

      {/* Acknowledge Handover Modal */}
      {ackTarget && (
        <AcknowledgeModal
          row={ackTarget}
          defaultSignerName={authUser?.fullName || authUser?.email || ''}
          onClose={() => setAckTarget(null)}
          onDone={async () => {
            setAckTarget(null);
            await loadData();
          }}
        />
      )}

      {/* Return Asset Modal */}
      {returnTarget && (
        <ReturnAssetModal
          row={returnTarget}
          onClose={() => setReturnTarget(null)}
          onDone={async () => {
            setReturnTarget(null);
            await loadData();
          }}
        />
      )}

      {/* Custody Chain Drawer */}
      {historyDetail && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex justify-end">
          <div className="bg-white w-full max-w-xl h-full overflow-y-auto border-l border-slate-200 p-6">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
              <div className="flex items-start gap-3">
                <BackButton onClick={() => setHistoryDetail(null)} label="Back" destinationHint="Assignments" />
                <div>
                  <div className="text-xs font-mono font-semibold text-teal-700">
                    {historyDetail.assetCode}
                  </div>
                  <h2 className="text-lg font-bold text-[#0F1E36] mt-0.5">
                    Custody Chain · {historyDetail.assetName}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Complete immutable assignment, acknowledgement, and return history.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setHistoryDetail(null)}
                aria-label="Close custody drawer"
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-5 space-y-4">
              {historyDetail.custodyHistory.map((item) => (
                <div
                  key={item.id}
                  className="border border-slate-200 rounded-lg p-4 space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-mono font-bold text-[#0F1E36]">
                      {item.assignmentCode} · {formatLabel(item.assignmentType, ASSIGNMENT_TYPES)}
                    </div>
                    <span className="font-semibold text-teal-700 capitalize">{item.status}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div>
                      <span className="text-slate-500">Custodian:</span>{' '}
                      <span className="font-medium text-slate-900">{item.custodianName}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">Issuing Officer:</span>{' '}
                      <span className="font-medium text-slate-900">{item.issuingOfficerName}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">Assigned:</span>{' '}
                      <span className="font-mono">{item.assignedDate}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">Expected Return:</span>{' '}
                      <span className="font-mono">{item.expectedReturnDate || 'Open'}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">Issue Condition:</span>{' '}
                      <span className="capitalize">{item.conditionOnIssue}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">Signature:</span>{' '}
                      <span>
                        {item.acknowledgedSignature
                          ? `${item.acknowledgedSignature} (${item.acknowledgedByName})`
                          : 'Pending'}
                      </span>
                    </div>
                  </div>
                  {item.handoverNotes && (
                    <div className="text-[11px] text-slate-600 bg-slate-50 p-2 rounded">
                      Handover notes: {item.handoverNotes}
                    </div>
                  )}
                  {item.returnedDate && (
                    <div className="text-[11px] text-emerald-800 bg-emerald-50 p-2 rounded">
                      Returned {item.returnedDate} in {item.conditionOnReturn} condition · Received by{' '}
                      {item.returnReceivedByName}
                      {item.returnNotes ? ` · ${item.returnNotes}` : ''}
                    </div>
                  )}
                  {(item.handoverPhotoUrl || item.returnPhotoUrl) && (
                    <div className="flex flex-wrap gap-4 pt-1">
                      {item.handoverPhotoUrl && (
                        <PhotoEvidencePreview
                          photoUrl={item.handoverPhotoUrl}
                          label="Handover Photo"
                        />
                      )}
                      {item.returnPhotoUrl && (
                        <PhotoEvidencePreview
                          photoUrl={item.returnPhotoUrl}
                          label="Return Photo"
                        />
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const AssignAssetModal: React.FC<{
  assetsList: AssetListRow[];
  members: OrgMember[];
  departments: Department[];
  prefillAssetId: number | null;
  onClose: () => void;
  onCreated: () => Promise<void>;
}> = ({ assetsList, members, departments, prefillAssetId, onClose, onCreated }) => {
  const { activeOrg, getToken } = useAuth();
  const [assetId, setAssetId] = useState(
    prefillAssetId ? String(prefillAssetId) : assetsList[0] ? String(assetsList[0].asset.id) : ''
  );
  const [assignmentType, setAssignmentType] = useState('issue');
  const [custodianType, setCustodianType] = useState<'staff' | 'department'>('staff');
  const [custodianMembershipId, setCustodianMembershipId] = useState('');
  const [custodianDepartmentId, setCustodianDepartmentId] = useState('');
  const [custodianName, setCustodianName] = useState('');
  const [custodianEmail, setCustodianEmail] = useState('');
  const [assignedDate, setAssignedDate] = useState(getTodayIsoDate());
  const [expectedReturnDate, setExpectedReturnDate] = useState('');
  const [conditionOnIssue, setConditionOnIssue] = useState('good');
  const [handoverNotes, setHandoverNotes] = useState('');
  const [handoverPhotoUrl, setHandoverPhotoUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedAsset = assetsList.find((a) => String(a.asset.id) === assetId);

  useEffect(() => {
    if (selectedAsset) {
      setConditionOnIssue(selectedAsset.asset.condition || 'good');
      if (selectedAsset.asset.custodianName && assignmentType === 'issue') {
        setAssignmentType('reassignment');
      }
    }
  }, [assetId]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg || !assetId) return;
    setError(null);
    setSubmitting(true);
    try {
      const token = await getToken();
      await apiRequest('/api/accountability/assignments', {
        method: 'POST',
        token,
        organisationId: activeOrg.organisation.id,
        body: {
          assetId: Number(assetId),
          assignmentType,
          custodianType,
          custodianMembershipId:
            custodianType === 'staff' && custodianMembershipId
              ? Number(custodianMembershipId)
              : null,
          custodianDepartmentId: custodianDepartmentId ? Number(custodianDepartmentId) : null,
          custodianName: custodianName.trim(),
          custodianEmail: custodianEmail.trim(),
          assignedDate,
          expectedReturnDate,
          conditionOnIssue,
          handoverNotes,
          handoverPhotoUrl,
        },
      });
      await onCreated();
    } catch (err: any) {
      setError(err?.message || 'Failed to assign asset.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-stretch sm:items-center justify-center sm:p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 sm:rounded-lg max-w-2xl w-full min-h-[100dvh] sm:min-h-0 sm:max-h-[92dvh] p-4 sm:p-6 pt-safe pb-safe overflow-y-auto">
        <div className="flex items-center justify-between pb-4 border-b border-slate-200">
          <div>
            <h2 className="text-lg font-bold text-[#0F1E36]">Assign / Handover Asset</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Prior active custody records are automatically preserved in the immutable custody log.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {error && (
            <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-md text-sm text-red-800">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Asset *</label>
              <select
                required
                value={assetId}
                onChange={(e) => setAssetId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
              >
                <option value="">Select asset…</option>
                {assetsList.map((row) => (
                  <option key={row.asset.id} value={row.asset.id}>
                    {row.asset.assetCode} — {row.asset.name}{' '}
                    {row.asset.custodianName ? `(Current: ${row.asset.custodianName})` : '(Unassigned)'}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Assignment Type
              </label>
              <select
                value={assignmentType}
                onChange={(e) => setAssignmentType(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
              >
                {ASSIGNMENT_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Custodian Type
              </label>
              <select
                value={custodianType}
                onChange={(e) => setCustodianType(e.target.value as 'staff' | 'department')}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
              >
                <option value="staff">Employee / Authorised Staff</option>
                <option value="department">Department / Unit Custody</option>
              </select>
            </div>

            {custodianType === 'staff' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Registered User (Optional)
                </label>
                <select
                  value={custodianMembershipId}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCustodianMembershipId(val);
                    const member = members.find((m) => String(m.id) === val);
                    if (member) {
                      setCustodianName(member.fullName || member.invitedEmail);
                      setCustodianEmail(member.invitedEmail);
                      if (member.departmentId) {
                        setCustodianDepartmentId(String(member.departmentId));
                      }
                    }
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
                >
                  <option value="">Manual custodian entry…</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.fullName || m.invitedEmail} ({m.role})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Department {custodianType === 'department' ? '*' : '(Optional)'}
              </label>
              <select
                required={custodianType === 'department'}
                value={custodianDepartmentId}
                onChange={(e) => setCustodianDepartmentId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
              >
                <option value="">Select department…</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Custodian Full Name {custodianType === 'staff' && !custodianMembershipId ? '*' : ''}
              </label>
              <input
                type="text"
                required={custodianType === 'staff' && !custodianMembershipId}
                value={custodianName}
                onChange={(e) => setCustodianName(e.target.value)}
                placeholder="e.g. Dr. Miriam Boateng"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Custodian Email
              </label>
              <input
                type="email"
                value={custodianEmail}
                onChange={(e) => setCustodianEmail(e.target.value)}
                placeholder="custodian@organisation.org"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Assignment Date *
              </label>
              <input
                type="date"
                required
                value={assignedDate}
                onChange={(e) => setAssignedDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Expected Return Date (Optional)
              </label>
              <input
                type="date"
                value={expectedReturnDate}
                onChange={(e) => setExpectedReturnDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Condition on Issue *
              </label>
              <select
                value={conditionOnIssue}
                onChange={(e) => setConditionOnIssue(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
              >
                {ASSET_CONDITIONS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <PhotoCaptureField
                label="Handover Photo (Optional)"
                value={handoverPhotoUrl}
                onChange={setHandoverPhotoUrl}
                hint="Capture asset and accessory condition at custody handover."
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Handover Notes & Accessories Included
              </label>
              <textarea
                rows={3}
                value={handoverNotes}
                onChange={(e) => setHandoverNotes(e.target.value)}
                placeholder="List chargers, cases, calibration certificates, or condition observations at handover…"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>
          </div>

          <div className="sticky bottom-0 bg-white pt-3 pb-safe border-t border-slate-200 flex flex-col-reverse sm:flex-row justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-5 py-2 text-sm font-semibold text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-60 rounded-md cursor-pointer"
            >
              <UserCheck className="w-4 h-4" />
              <span>{submitting ? 'Assigning…' : 'Confirm Assignment'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

const AcknowledgeModal: React.FC<{
  row: AssetAssignmentRow;
  defaultSignerName: string;
  onClose: () => void;
  onDone: () => Promise<void>;
}> = ({ row, defaultSignerName, onClose, onDone }) => {
  const { activeOrg, getToken } = useAuth();
  const [signature, setSignature] = useState(defaultSignerName);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg) return;
    setError(null);
    setSubmitting(true);
    try {
      const token = await getToken();
      await apiRequest(`/api/accountability/assignments/${row.assignment.id}/acknowledge`, {
        method: 'POST',
        token,
        organisationId: activeOrg.organisation.id,
        body: {
          acknowledgedSignature: signature.trim(),
          handoverNotes: notes.trim() || undefined,
        },
      });
      await onDone();
    } catch (err: any) {
      setError(err?.message || 'Failed to record handover acknowledgement.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-stretch sm:items-center justify-center sm:p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 sm:rounded-lg max-w-lg w-full min-h-[100dvh] sm:min-h-0 p-4 sm:p-6 pt-safe pb-safe overflow-y-auto flex flex-col justify-between sm:block">
        <div>
          <div className="flex items-center justify-between pb-3 border-b border-slate-200">
            <div>
              <h2 className="text-base font-bold text-[#0F1E36]">
                Handover Acknowledgement · {row.assignment.assignmentCode}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {row.assetCode} — {row.assetName}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-slate-500 hover:text-slate-900 cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            {error && (
              <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
                {error}
              </div>
            )}

            <div className="p-3 bg-slate-50 border border-slate-200 rounded text-xs text-slate-700 space-y-1">
              <div>
                Issued to: <span className="font-semibold">{row.assignment.custodianName}</span>
              </div>
              <div>
                Condition at issue:{' '}
                <span className="font-semibold capitalize">{row.assignment.conditionOnIssue}</span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Electronic Signature (Type Full Name) *
              </label>
              <input
                type="text"
                required
                minLength={2}
                value={signature}
                onChange={(e) => setSignature(e.target.value)}
                placeholder="Type your full legal name as electronic signature"
                className="w-full px-3 py-2 text-sm font-medium border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Receipt Notes (Optional)
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Confirm condition or accessories received…"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>

            <div className="sticky bottom-0 bg-white pt-3 pb-safe border-t border-slate-200 flex flex-col-reverse sm:flex-row justify-end gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-md cursor-pointer"
              >
                <ClipboardCheck className="w-3.5 h-3.5" />
                <span>{submitting ? 'Signing…' : 'Sign & Acknowledge Custody'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};

const ReturnAssetModal: React.FC<{
  row: AssetAssignmentRow;
  onClose: () => void;
  onDone: () => Promise<void>;
}> = ({ row, onClose, onDone }) => {
  const { activeOrg, getToken } = useAuth();
  const [returnedDate, setReturnedDate] = useState(getTodayIsoDate());
  const [conditionOnReturn, setConditionOnReturn] = useState(row.assignment.conditionOnIssue || 'good');
  const [assetStatusAfterReturn, setAssetStatusAfterReturn] = useState<'active' | 'in_maintenance' | 'retired'>('active');
  const [returnNotes, setReturnNotes] = useState('');
  const [returnPhotoUrl, setReturnPhotoUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg) return;
    setError(null);
    setSubmitting(true);
    try {
      const token = await getToken();
      await apiRequest(`/api/accountability/assignments/${row.assignment.id}/return`, {
        method: 'POST',
        token,
        organisationId: activeOrg.organisation.id,
        body: {
          returnedDate,
          conditionOnReturn,
          assetStatusAfterReturn,
          returnNotes,
          returnPhotoUrl,
        },
      });
      await onDone();
    } catch (err: any) {
      setError(err?.message || 'Failed to complete return.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-stretch sm:items-center justify-center sm:p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 sm:rounded-lg max-w-lg w-full min-h-[100dvh] sm:min-h-0 p-4 sm:p-6 pt-safe pb-safe overflow-y-auto">
        <div className="flex items-center justify-between pb-3 border-b border-slate-200">
          <div>
            <h2 className="text-base font-bold text-[#0F1E36]">
              Record Asset Return · {row.assignment.assignmentCode}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Returning from {row.assignment.custodianName} ({row.assetCode})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-slate-500 hover:text-slate-900 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {error && (
            <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Return Date *</label>
              <input
                type="date"
                required
                value={returnedDate}
                onChange={(e) => setReturnedDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Condition on Return *
              </label>
              <select
                value={conditionOnReturn}
                onChange={(e) => {
                  const val = e.target.value;
                  setConditionOnReturn(val);
                  if (val === 'damaged' || val === 'poor') {
                    setAssetStatusAfterReturn('in_maintenance');
                  }
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
              >
                {ASSET_CONDITIONS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Asset Status After Return *
              </label>
              <select
                value={assetStatusAfterReturn}
                onChange={(e) =>
                  setAssetStatusAfterReturn(
                    e.target.value as 'active' | 'in_maintenance' | 'retired'
                  )
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
              >
                <option value="active">Active (Available in Pool / Store)</option>
                <option value="in_maintenance">In Maintenance (Inspection / Repair Needed)</option>
                <option value="retired">Retired</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <PhotoCaptureField
                label="Return Photo (Optional)"
                value={returnPhotoUrl}
                onChange={setReturnPhotoUrl}
                hint="Capture condition photo when asset is returned."
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Inspection & Return Notes
              </label>
              <textarea
                rows={3}
                value={returnNotes}
                onChange={(e) => setReturnNotes(e.target.value)}
                placeholder="Document wear, missing accessories, or clearance notes…"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>
          </div>

          <div className="sticky bottom-0 bg-white pt-3 pb-safe border-t border-slate-200 flex flex-col-reverse sm:flex-row justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-xs font-semibold text-white bg-[#0F1E36] hover:bg-[#172b4d] rounded-md cursor-pointer"
            >
              {submitting ? 'Recording…' : 'Complete Asset Return'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
