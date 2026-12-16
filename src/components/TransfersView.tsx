import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowRightLeft,
  Check,
  PackageCheck,
  Plus,
  Search,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { BackButton } from './BackButton';
import { MobileFilterSheet, MobileRecordCard } from './MobilePrimitives';
import { TRANSFER_STATUSES, hasPermission } from '../shared/asetra';
import type {
  AssetListRow,
  AssetTransferRow,
  Branch,
  Building,
  Department,
} from '../types/client';

function formatStatusLabel(status: string): string {
  return TRANSFER_STATUSES.find((s) => s.value === status)?.label ?? status;
}

function getTransferStatusClass(status: string): string {
  switch (status) {
    case 'received':
      return 'text-emerald-700';
    case 'approved':
      return 'text-teal-700';
    case 'dispatched':
      return 'text-blue-700';
    case 'pending':
      return 'text-amber-700';
    case 'rejected':
    case 'cancelled':
      return 'text-red-700';
    default:
      return 'text-slate-600';
  }
}

export const TransfersView: React.FC = () => {
  const { activeOrg, getToken } = useAuth();
  const [rows, setRows] = useState<AssetTransferRow[]>([]);
  const [assetsList, setAssetsList] = useState<AssetListRow[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [showRequestModal, setShowRequestModal] = useState(false);
  const [activeTransfer, setActiveTransfer] = useState<AssetTransferRow | null>(null);

  const orgId = activeOrg?.organisation.id;
  const canRequest = hasPermission(activeOrg?.role, 'transfers:request');
  const canApprove = hasPermission(activeOrg?.role, 'transfers:approve');
  const canComplete = hasPermission(activeOrg?.role, 'transfers:complete');

  const loadData = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      if (search.trim()) params.set('search', search.trim());

      const [trfRes, assetsRes, structRes] = await Promise.all([
        apiRequest<{ transfers: AssetTransferRow[] }>(
          `/api/accountability/transfers${params.toString() ? `?${params}` : ''}`,
          { token, organisationId: orgId }
        ),
        apiRequest<{ assets: AssetListRow[] }>('/api/assets', { token, organisationId: orgId }),
        apiRequest<{ branches: Branch[]; buildings: Building[]; departments: Department[] }>(
          '/api/structure',
          { token, organisationId: orgId }
        ),
      ]);

      setRows(trfRes.transfers);
      setAssetsList(assetsRes.assets);
      setBranches(structRes.branches);
      setBuildings(structRes.buildings);
      setDepartments(structRes.departments);
    } catch (err: any) {
      setError(err?.message || 'Failed to load asset transfers.');
    } finally {
      setLoading(false);
    }
  }, [orgId, getToken, statusFilter, search]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const pendingCount = rows.filter((r) => r.transfer.status === 'pending').length;
  const approvedOrInTransitCount = rows.filter((r) =>
    ['approved', 'dispatched'].includes(r.transfer.status)
  ).length;
  const completedCount = rows.filter((r) => r.transfer.status === 'received').length;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#0F1E36] tracking-tight">
            Asset Transfers & Location Movement
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Controlled inter-branch, building, and department transfers. Authoritative asset locations update only once receipt is confirmed.
          </p>
        </div>

        {canRequest && (
          <button
            type="button"
            onClick={() => setShowRequestModal(true)}
            className="w-full sm:w-auto min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Request Transfer</span>
          </button>
        )}
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Total Requests</div>
          <div className="mt-1.5 text-2xl font-bold text-[#0F1E36] font-mono tabular-nums">
            {rows.length}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">Movement audit trail</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Pending Approval</div>
          <div className="mt-1.5 text-2xl font-bold text-amber-700 font-mono tabular-nums">
            {pendingCount}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">Awaiting authorisation</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Approved / In Transit</div>
          <div className="mt-1.5 text-2xl font-bold text-blue-700 font-mono tabular-nums">
            {approvedOrInTransitCount}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">Awaiting physical receipt</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Completed Transfers</div>
          <div className="mt-1.5 text-2xl font-bold text-emerald-700 font-mono tabular-nums">
            {completedCount}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">Locations confirmed</div>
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
            placeholder="Search transfer code, Asset ID, location, reason…"
            className="w-full min-h-[44px] sm:min-h-0 pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
          />
        </div>

        <MobileFilterSheet
          activeFilterCount={statusFilter ? 1 : 0}
          onReset={() => setStatusFilter('')}
          title="Filter Transfers"
        >
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
          >
            <option value="">All Statuses</option>
            {TRANSFER_STATUSES.map((s) => (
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

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-10 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-800">No asset transfers recorded</p>
            <p className="mt-1 text-xs text-slate-500">
              Submit a transfer request whenever equipment moves between branches, buildings, or departments.
            </p>
          </div>
        ) : (
          <>
            {/* Mobile stacked cards */}
            <div className="md:hidden divide-y divide-slate-100">
              {rows.map((row) => {
                const t = row.transfer;
                return (
                  <MobileRecordCard
                    key={t.id}
                    code={`${t.transferCode} · ${row.assetCode || `#${t.assetId}`}`}
                    title={row.assetName || 'Asset Transfer'}
                    subtitle={`To: ${t.toLocationSummary}`}
                    onTitleClick={() => setActiveTransfer(row)}
                    badge={
                      <span
                        className={`inline-block px-2 py-0.5 rounded bg-slate-100 text-[11px] font-semibold ${getTransferStatusClass(
                          t.status
                        )}`}
                      >
                        {formatStatusLabel(t.status)}
                      </span>
                    }
                    summaryFields={[
                      { label: 'From', value: t.fromLocationSummary || 'Unassigned' },
                      { label: 'Requester', value: t.requestedByName },
                    ]}
                    detailFields={[
                      { label: 'Reason', value: t.reason },
                      { label: 'Approved By', value: t.approvedByName || 'Pending' },
                      { label: 'Dispatched By', value: t.dispatchedByName || 'Pending' },
                      { label: 'Received By', value: t.receivedByName || 'Pending' },
                    ]}
                    actions={
                      <button
                        type="button"
                        onClick={() => setActiveTransfer(row)}
                        className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-700 bg-teal-50 border border-teal-200 rounded-md cursor-pointer"
                      >
                        <ArrowRightLeft className="w-3.5 h-3.5" />
                        <span>Workflow</span>
                      </button>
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
                    <th className="py-2.5 px-4 whitespace-nowrap">Transfer ID</th>
                    <th className="py-2.5 px-4">Asset</th>
                    <th className="py-2.5 px-4">Origin → Destination</th>
                    <th className="py-2.5 px-4">Requester & Reason</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {rows.map((row) => {
                    const t = row.transfer;
                    return (
                      <tr
                        key={t.id}
                        onClick={() => setActiveTransfer(row)}
                        className="hover:bg-slate-50/90 transition-colors cursor-pointer"
                      >
                        <td className="py-2.5 px-4 font-mono font-semibold text-[#0F1E36] whitespace-nowrap">
                          {t.transferCode}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-mono font-medium text-teal-800">
                            {row.assetCode || `#${t.assetId}`}
                          </div>
                          <div className="text-slate-700 truncate max-w-[160px]">{row.assetName}</div>
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="text-slate-500 text-[11px] truncate max-w-[260px]">
                            From: {t.fromLocationSummary || 'Unassigned'}
                          </div>
                          <div className="font-medium text-slate-900 truncate max-w-[260px]">
                            To: {t.toLocationSummary}
                          </div>
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-slate-800">{t.requestedByName}</div>
                          <div className="text-[11px] text-slate-500 truncate max-w-[200px]">
                            {t.reason}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <span className={`font-semibold ${getTransferStatusClass(t.status)}`}>
                            {formatStatusLabel(t.status)}
                          </span>
                        </td>
                        <td
                          className="py-2.5 px-4 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => setActiveTransfer(row)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-teal-700 hover:bg-teal-50 rounded cursor-pointer"
                          >
                            <ArrowRightLeft className="w-3.5 h-3.5" />
                            <span>Workflow</span>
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

      {/* Request Transfer Modal */}
      {showRequestModal && (
        <RequestTransferModal
          assetsList={assetsList}
          branches={branches}
          buildings={buildings}
          departments={departments}
          onClose={() => setShowRequestModal(false)}
          onCreated={async () => {
            setShowRequestModal(false);
            await loadData();
          }}
        />
      )}

      {/* Transfer Workflow Drawer */}
      {activeTransfer && (
        <TransferWorkflowDrawer
          row={activeTransfer}
          canApprove={canApprove}
          canComplete={canComplete}
          onClose={() => setActiveTransfer(null)}
          onUpdated={async () => {
            setActiveTransfer(null);
            await loadData();
          }}
        />
      )}
    </div>
  );
};

const RequestTransferModal: React.FC<{
  assetsList: AssetListRow[];
  branches: Branch[];
  buildings: Building[];
  departments: Department[];
  onClose: () => void;
  onCreated: () => Promise<void>;
}> = ({ assetsList, branches, buildings, departments, onClose, onCreated }) => {
  const { activeOrg, getToken } = useAuth();
  const [assetId, setAssetId] = useState(assetsList[0] ? String(assetsList[0].asset.id) : '');
  const [toBranchId, setToBranchId] = useState(branches[0] ? String(branches[0].id) : '');
  const [toBuildingId, setToBuildingId] = useState('');
  const [toDepartmentId, setToDepartmentId] = useState('');
  const [toFloor, setToFloor] = useState('');
  const [toRoom, setToRoom] = useState('');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filteredBuildings = toBranchId
    ? buildings.filter((b) => String(b.branchId) === toBranchId)
    : buildings;
  const filteredDepartments = toBranchId
    ? departments.filter((d) => d.branchId === null || String(d.branchId) === toBranchId)
    : departments;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg || !assetId) return;
    setError(null);
    setSubmitting(true);
    try {
      const token = await getToken();
      await apiRequest('/api/accountability/transfers', {
        method: 'POST',
        token,
        organisationId: activeOrg.organisation.id,
        body: {
          assetId: Number(assetId),
          toBranchId: toBranchId ? Number(toBranchId) : null,
          toBuildingId: toBuildingId ? Number(toBuildingId) : null,
          toDepartmentId: toDepartmentId ? Number(toDepartmentId) : null,
          toFloor,
          toRoom,
          reason,
          notes,
        },
      });
      await onCreated();
    } catch (err: any) {
      setError(err?.message || 'Failed to submit transfer request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-stretch sm:items-center justify-center sm:p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 sm:rounded-lg max-w-2xl w-full min-h-[100dvh] sm:min-h-0 sm:max-h-[92dvh] p-4 sm:p-6 pt-safe pb-safe overflow-y-auto">
        <div className="flex items-center justify-between pb-4 border-b border-slate-200">
          <div>
            <h2 className="text-lg font-bold text-[#0F1E36]">Request Asset Transfer</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Asset location remains unchanged until this transfer is approved and received at the destination.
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
                {assetsList.map((r) => (
                  <option key={r.asset.id} value={r.asset.id}>
                    {r.asset.assetCode} — {r.asset.name} ({r.branchName || 'No branch'})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Destination Branch
              </label>
              <select
                value={toBranchId}
                onChange={(e) => {
                  setToBranchId(e.target.value);
                  setToBuildingId('');
                  setToDepartmentId('');
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
              >
                <option value="">Select branch…</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Destination Building
              </label>
              <select
                value={toBuildingId}
                onChange={(e) => setToBuildingId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
              >
                <option value="">Select building…</option>
                {filteredBuildings.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Destination Department
              </label>
              <select
                value={toDepartmentId}
                onChange={(e) => setToDepartmentId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
              >
                <option value="">Select department…</option>
                {filteredDepartments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.code})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Floor</label>
                <input
                  type="text"
                  value={toFloor}
                  onChange={(e) => setToFloor(e.target.value)}
                  placeholder="e.g. 2nd"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Room / Lab</label>
                <input
                  type="text"
                  value={toRoom}
                  onChange={(e) => setToRoom(e.target.value)}
                  placeholder="e.g. Lab 204"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                />
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Reason for Relocation *
              </label>
              <input
                type="text"
                required
                minLength={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Departmental reallocation for clinical diagnostics expansion"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Logistics Notes (Optional)
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Packaging requirements, escort instructions, or contact person…"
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
              className="w-full sm:w-auto min-h-[44px] px-5 py-2 text-sm font-semibold text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-60 rounded-md cursor-pointer"
            >
              {submitting ? 'Submitting…' : 'Submit Transfer Request'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

const TransferWorkflowDrawer: React.FC<{
  row: AssetTransferRow;
  canApprove: boolean;
  canComplete: boolean;
  onClose: () => void;
  onUpdated: () => Promise<void>;
}> = ({ row, canApprove, canComplete, onClose, onUpdated }) => {
  const { activeOrg, authUser, getToken } = useAuth();
  const t = row.transfer;
  const canCancel =
    (t.status === 'pending' || t.status === 'approved') &&
    (canApprove || (t.requestedByUserId != null && t.requestedByUserId === authUser?.id));
  const [actionNotes, setActionNotes] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runAction = async (path: string, body: Record<string, unknown>) => {
    if (!activeOrg) return;
    setError(null);
    setBusy(true);
    try {
      const token = await getToken();
      await apiRequest(`/api/accountability/transfers/${t.id}/${path}`, {
        method: 'POST',
        token,
        organisationId: activeOrg.organisation.id,
        body,
      });
      await onUpdated();
    } catch (err: any) {
      setError(err?.message || 'Transfer action failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/45 flex justify-end">
      <div className="bg-white w-full max-w-xl h-full overflow-y-auto border-l border-slate-200 p-6">
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
          <div className="flex items-start gap-3">
            <BackButton onClick={onClose} label="Back" destinationHint="Transfers" />
            <div>
              <div className="text-xs font-mono font-semibold text-teal-700">{t.transferCode}</div>
              <h2 className="text-lg font-bold text-[#0F1E36] mt-0.5">
                {row.assetCode} — {row.assetName}
              </h2>
              <p className={`text-xs font-semibold mt-1 ${getTransferStatusClass(t.status)}`}>
                Status: {formatStatusLabel(t.status)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close transfer drawer"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-5 space-y-5 text-sm">
          {error && (
            <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 p-4 bg-slate-50 border border-slate-200 rounded-lg text-xs">
            <div>
              <div className="text-slate-500">Origin Location</div>
              <div className="font-medium text-slate-900 mt-0.5">
                {t.fromLocationSummary || 'Unassigned'}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Target Destination</div>
              <div className="font-semibold text-[#0F1E36] mt-0.5">{t.toLocationSummary}</div>
            </div>
            <div>
              <div className="text-slate-500">Reason</div>
              <div className="text-slate-800 mt-0.5">{t.reason}</div>
            </div>
          </div>

          {/* Audit checkpoints */}
          <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 text-xs">
            <div className="p-3 flex justify-between">
              <span className="text-slate-500">1. Requested By</span>
              <span className="font-medium text-slate-900">{t.requestedByName}</span>
            </div>
            <div className="p-3 flex justify-between">
              <span className="text-slate-500">2. Approval Decision</span>
              <span className="font-medium text-slate-900">
                {t.approvedByName || 'Pending authorisation'}
              </span>
            </div>
            <div className="p-3 flex justify-between">
              <span className="text-slate-500">3. Dispatched By</span>
              <span className="font-medium text-slate-900">
                {t.dispatchedByName || 'Not yet dispatched'}
              </span>
            </div>
            <div className="p-3 flex justify-between">
              <span className="text-slate-500">4. Received & Location Confirmed</span>
              <span className="font-medium text-emerald-700">
                {t.receivedByName || 'Pending physical receipt'}
              </span>
            </div>
          </div>

          {(t.requestNotes || t.approvalNotes || t.dispatchNotes || t.receiptNotes) && (
            <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/60 space-y-1.5 text-xs">
              <div className="font-semibold text-slate-700">Stage Notes</div>
              {t.requestNotes && (
                <div className="text-slate-600">
                  <span className="font-medium text-slate-800">Request:</span> {t.requestNotes}
                </div>
              )}
              {t.approvalNotes && (
                <div className="text-slate-600">
                  <span className="font-medium text-slate-800">Approval:</span> {t.approvalNotes}
                </div>
              )}
              {t.dispatchNotes && (
                <div className="text-slate-600">
                  <span className="font-medium text-slate-800">Dispatch:</span> {t.dispatchNotes}
                </div>
              )}
              {t.receiptNotes && (
                <div className="text-slate-600">
                  <span className="font-medium text-slate-800">Receipt:</span> {t.receiptNotes}
                </div>
              )}
            </div>
          )}

          {t.rejectionReason && (
            <div className="p-3 bg-red-50 border border-red-200 rounded text-xs text-red-800">
              {t.status === 'cancelled' ? 'Cancellation Reason' : 'Rejection Reason'}: {t.rejectionReason}
            </div>
          )}

          {t.status !== 'received' && t.status !== 'rejected' && t.status !== 'cancelled' && (
            <div className="border-t border-slate-200 pt-4 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Handover / Transit Notes
                </label>
                <textarea
                  rows={2}
                  value={actionNotes}
                  onChange={(e) => setActionNotes(e.target.value)}
                  placeholder="Optional inspection, courier, or receipt notes…"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                />
              </div>

              {t.status === 'pending' && canApprove && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Rejection Reason (only if rejecting)
                    </label>
                    <input
                      type="text"
                      value={rejectionReason}
                      onChange={(e) => setRejectionReason(e.target.value)}
                      placeholder="Explain reason if declining transfer…"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        runAction('approve', {
                          decision: 'approved',
                          notes: actionNotes || undefined,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-md cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Approve Transfer</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        runAction('approve', {
                          decision: 'rejected',
                          rejectionReason: rejectionReason.trim(),
                          notes: actionNotes || undefined,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-md cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Reject</span>
                    </button>
                  </div>
                </div>
              )}

              {t.status === 'approved' && canComplete && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => runAction('dispatch', { notes: actionNotes })}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F1E36] hover:bg-[#172b4d] rounded-md cursor-pointer"
                  >
                    <Truck className="w-3.5 h-3.5" />
                    <span>Mark Dispatched (In Transit)</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => runAction('receive', { notes: actionNotes })}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md cursor-pointer"
                  >
                    <PackageCheck className="w-3.5 h-3.5" />
                    <span>Confirm Received at Destination</span>
                  </button>
                </div>
              )}

              {t.status === 'dispatched' && canComplete && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => runAction('receive', { notes: actionNotes })}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md cursor-pointer"
                >
                  <PackageCheck className="w-3.5 h-3.5" />
                  <span>Confirm Received & Update Asset Location</span>
                </button>
              )}

              {canCancel && (
                <div className="pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      runAction('cancel', {
                        reason: (rejectionReason || actionNotes).trim(),
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-100 rounded-md cursor-pointer"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Cancel Transfer Request</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
