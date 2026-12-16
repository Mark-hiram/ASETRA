import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ClipboardCheck, Plus, Search, Wrench, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { BackButton } from './BackButton';
import { MobileFilterSheet, MobileRecordCard } from './MobilePrimitives';
import {
  ASSET_CONDITIONS,
  TECHNICIAN_ALLOWED_WORK_ORDER_STATUSES,
  WORK_ORDER_PRIORITIES,
  WORK_ORDER_STATUSES,
  computeNextDueDate,
  getTodayIsoDate,
  hasPermission,
} from '../shared/asetra';
import type {
  AssetListRow,
  SparePartRecord,
  TechnicianWorkloadRow,
  WorkOrderDetailPayload,
  WorkOrderRow,
} from '../types/client';

interface WorkOrdersViewProps {
  selectedWorkOrderIdExternal?: number | null;
  onClearExternalSelection?: () => void;
}

function getWoStatusClass(status: string, isOverdue: boolean): string {
  if (isOverdue) return 'text-red-700 font-semibold';
  switch (status) {
    case 'closed':
    case 'completed':
      return 'text-emerald-700 font-semibold';
    case 'in_progress':
    case 'pending_verification':
      return 'text-amber-700 font-semibold';
    case 'cancelled':
      return 'text-slate-400';
    default:
      return 'text-[#0F1E36] font-semibold';
  }
}

export const WorkOrdersView: React.FC<WorkOrdersViewProps> = ({
  selectedWorkOrderIdExternal,
  onClearExternalSelection,
}) => {
  const { activeOrg, getToken } = useAuth();
  const [workOrders, setWorkOrders] = useState<WorkOrderRow[]>([]);
  const [assetsList, setAssetsList] = useState<AssetListRow[]>([]);
  const [technicians, setTechnicians] = useState<TechnicianWorkloadRow[]>([]);
  const [spareParts, setSpareParts] = useState<SparePartRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');

  // Create WO Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [assetId, setAssetId] = useState('');
  const [maintenanceType, setMaintenanceType] = useState<'corrective' | 'preventive'>('corrective');
  const [title, setTitle] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [repairInstructions, setRepairInstructions] = useState('');
  const [priority, setPriority] = useState('medium');
  const [dueDate, setDueDate] = useState(computeNextDueDate(getTodayIsoDate(), 'weekly', 7));
  const [techMembershipId, setTechMembershipId] = useState('');
  const [markInMaint, setMarkInMaint] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Detail Drawer
  const [detail, setDetail] = useState<WorkOrderDetailPayload | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Edit fields in drawer
  const [editDiagnosis, setEditDiagnosis] = useState('');
  const [editCompletionNotes, setEditCompletionNotes] = useState('');
  const [editStatus, setEditStatus] = useState('');
  const [editLabourHours, setEditLabourHours] = useState('0');
  const [editLabourCost, setEditLabourCost] = useState('0');
  const [editDowntimeHours, setEditDowntimeHours] = useState('0');
  const [editTechId, setEditTechId] = useState('');
  const [editDueDate, setEditDueDate] = useState('');
  const [editPriority, setEditPriority] = useState('');

  // Consume spare part
  const [consumePartId, setConsumePartId] = useState('');
  const [consumeQty, setConsumeQty] = useState('1');
  const [consumeNote, setConsumeNote] = useState('');

  // Verify & Close
  const [verifyAssetStatus, setVerifyAssetStatus] = useState('active');
  const [verifyAssetCondition, setVerifyAssetCondition] = useState('');

  const orgId = activeOrg?.organisation.id;
  const currency = activeOrg?.organisation.currency || 'USD';
  const canManage = hasPermission(activeOrg?.role, 'maintenance:manage');
  const canExecute =
    hasPermission(activeOrg?.role, 'maintenance:execute') ||
    hasPermission(activeOrg?.role, 'maintenance:manage');
  const canConsumeParts =
    hasPermission(activeOrg?.role, 'parts:consume') ||
    hasPermission(activeOrg?.role, 'parts:manage');

  const loadData = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter) params.set('status', statusFilter);
      if (priorityFilter) params.set('priority', priorityFilter);
      const qs = params.toString();

      const requests: Promise<any>[] = [
        apiRequest<{ workOrders: WorkOrderRow[] }>(
          `/api/maintenance/work-orders${qs ? `?${qs}` : ''}`,
          { token, organisationId: orgId }
        ),
        apiRequest<{ assets: AssetListRow[] }>('/api/assets', { token, organisationId: orgId }),
        apiRequest<{ technicians: TechnicianWorkloadRow[] }>('/api/maintenance/technicians', {
          token,
          organisationId: orgId,
        }),
      ];

      if (hasPermission(activeOrg?.role, 'parts:read')) {
        requests.push(
          apiRequest<{ parts: SparePartRecord[] }>('/api/maintenance/parts', {
            token,
            organisationId: orgId,
          })
        );
      }

      const [woRes, assetsRes, techRes, partsRes] = await Promise.all(requests);
      setWorkOrders(woRes.workOrders);
      setAssetsList(assetsRes.assets);
      setTechnicians(techRes.technicians);
      if (partsRes) {
        setSpareParts(partsRes.parts);
        if (!consumePartId && partsRes.parts[0]) {
          setConsumePartId(String(partsRes.parts[0].id));
        }
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load work orders.');
    } finally {
      setLoading(false);
    }
  }, [orgId, activeOrg?.role, consumePartId, getToken, search, statusFilter, priorityFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openDetail = useCallback(
    async (woId: number) => {
      if (!orgId) return;
      setDetailLoading(true);
      try {
        const token = await getToken();
        const res = await apiRequest<WorkOrderDetailPayload>(
          `/api/maintenance/work-orders/${woId}`,
          { token, organisationId: orgId }
        );
        setDetail(res);
        setEditDiagnosis(res.workOrder.diagnosis);
        setEditCompletionNotes(res.workOrder.completionNotes);
        setEditStatus(res.workOrder.status);
        setEditLabourHours(res.workOrder.labourHours);
        setEditLabourCost(res.workOrder.labourCost);
        setEditDowntimeHours(res.workOrder.downtimeHours);
        setEditTechId(
          res.workOrder.assignedTechnicianMembershipId
            ? String(res.workOrder.assignedTechnicianMembershipId)
            : ''
        );
        setEditDueDate(res.workOrder.dueDate);
        setEditPriority(res.workOrder.priority);
      } catch (err: any) {
        setError(err?.message || 'Failed to load work order details.');
      } finally {
        setDetailLoading(false);
      }
    },
    [orgId, getToken]
  );

  useEffect(() => {
    if (selectedWorkOrderIdExternal) {
      openDetail(selectedWorkOrderIdExternal);
      onClearExternalSelection?.();
    }
  }, [selectedWorkOrderIdExternal, openDetail, onClearExternalSelection]);

  const handleCreateWorkOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId) return;
    setSubmitting(true);
    setError(null);
    try {
      const token = await getToken();
      const res = await apiRequest<{ workOrder: { id: number } }>('/api/maintenance/work-orders', {
        method: 'POST',
        token,
        organisationId: orgId,
        body: {
          assetId: Number(assetId),
          maintenanceType,
          title,
          diagnosis,
          repairInstructions,
          priority,
          dueDate,
          assignedTechnicianMembershipId: techMembershipId ? Number(techMembershipId) : null,
          markAssetInMaintenance: markInMaint,
        },
      });
      setShowCreateModal(false);
      setTitle('');
      setDiagnosis('');
      setRepairInstructions('');
      await loadData();
      await openDetail(res.workOrder.id);
    } catch (err: any) {
      setError(err?.message || 'Failed to create work order.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveExecution = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId || !detail) return;
    setSubmitting(true);
    setError(null);
    try {
      const token = await getToken();
      const body: Record<string, unknown> = {
        diagnosis: editDiagnosis,
        completionNotes: editCompletionNotes,
        labourHours: Number(editLabourHours) || 0,
        labourCost: Number(editLabourCost) || 0,
        downtimeHours: Number(editDowntimeHours) || 0,
      };

      if (canManage) {
        body.status = editStatus;
        body.assignedTechnicianMembershipId = editTechId ? Number(editTechId) : null;
        body.dueDate = editDueDate;
        body.priority = editPriority;
      } else if ((TECHNICIAN_ALLOWED_WORK_ORDER_STATUSES as readonly string[]).includes(editStatus)) {
        body.status = editStatus;
      }

      await apiRequest(`/api/maintenance/work-orders/${detail.workOrder.id}`, {
        method: 'PATCH',
        token,
        organisationId: orgId,
        body,
      });
      await loadData();
      await openDetail(detail.workOrder.id);
    } catch (err: any) {
      setError(err?.message || 'Unable to update work order.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConsumePart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId || !detail || !consumePartId) return;
    setSubmitting(true);
    setError(null);
    try {
      const token = await getToken();
      await apiRequest(`/api/maintenance/work-orders/${detail.workOrder.id}/parts`, {
        method: 'POST',
        token,
        organisationId: orgId,
        body: {
          sparePartId: Number(consumePartId),
          quantity: Number(consumeQty) || 1,
          note: consumeNote,
        },
      });
      setConsumeQty('1');
      setConsumeNote('');
      await loadData();
      await openDetail(detail.workOrder.id);
    } catch (err: any) {
      setError(err?.message || 'Failed to issue spare part.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyAndClose = async () => {
    if (!orgId || !detail) return;
    setSubmitting(true);
    setError(null);
    try {
      const token = await getToken();
      await apiRequest(`/api/maintenance/work-orders/${detail.workOrder.id}/verify`, {
        method: 'POST',
        token,
        organisationId: orgId,
        body: {
          completionNotes: editCompletionNotes,
          assetStatusAfterRepair: verifyAssetStatus,
          assetConditionAfterRepair: verifyAssetCondition || undefined,
        },
      });
      await loadData();
      await openDetail(detail.workOrder.id);
    } catch (err: any) {
      setError(err?.message || 'Failed to verify and close work order.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!activeOrg) return null;

  const isClosedOrCancelled =
    detail && (detail.workOrder.status === 'closed' || detail.workOrder.status === 'cancelled');

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#0F1E36] tracking-tight">
            Work Orders & Repairs
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Track repair diagnosis, technician execution, consumed spare parts, labour costs, downtime, and sign-off verification.
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => {
              if (!assetId && assetsList[0]) setAssetId(String(assetsList[0].asset.id));
              setShowCreateModal(true);
            }}
            className="w-full sm:w-auto min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Work Order</span>
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-4 flex flex-col md:flex-row md:items-center gap-3">
        <div className="flex-1 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search WO ID, title, asset, or technician…"
            className="w-full min-h-[44px] sm:min-h-0 pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
          />
        </div>
        <MobileFilterSheet
          activeFilterCount={[statusFilter, priorityFilter].filter(Boolean).length}
          onReset={() => {
            setStatusFilter('');
            setPriorityFilter('');
          }}
          title="Filter Work Orders"
        >
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
          >
            <option value="">All Statuses</option>
            {WORK_ORDER_STATUSES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
          >
            <option value="">All Priorities</option>
            {WORK_ORDER_PRIORITIES.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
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
        ) : workOrders.length === 0 ? (
          <div className="p-10 text-center">
            <Wrench className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="mt-2 text-sm font-medium text-slate-800">No work orders found</p>
            <p className="mt-1 text-xs text-slate-500">
              Create a work order directly or convert a submitted fault report.
            </p>
          </div>
        ) : (
          <>
            {/* Mobile stacked cards */}
            <div className="md:hidden divide-y divide-slate-100">
              {workOrders.map((row) => (
                <MobileRecordCard
                  key={row.workOrder.id}
                  code={`${row.workOrder.workOrderCode} · ${row.assetCode}`}
                  title={row.workOrder.title}
                  subtitle={row.assetName}
                  onTitleClick={() => openDetail(row.workOrder.id)}
                  badge={
                    <span
                      className={`inline-block px-2 py-0.5 rounded bg-slate-100 text-[11px] capitalize ${getWoStatusClass(
                        row.workOrder.status,
                        row.isOverdue
                      )}`}
                    >
                      {row.workOrder.status.replace('_', ' ')}
                    </span>
                  }
                  summaryFields={[
                    {
                      label: 'Due Date',
                      value: (
                        <span className={row.isOverdue ? 'text-red-700 font-semibold' : ''}>
                          {row.workOrder.dueDate}
                          {row.isOverdue ? ' (Overdue)' : ''}
                        </span>
                      ),
                    },
                    {
                      label: 'Technician',
                      value: row.workOrder.assignedTechnicianName || 'Unassigned',
                    },
                  ]}
                  detailFields={[
                    { label: 'Priority', value: row.workOrder.priority },
                    {
                      label: `Total (${currency})`,
                      value: Number(row.workOrder.totalCost).toLocaleString('en-US', {
                        minimumFractionDigits: 2,
                      }),
                    },
                    { label: 'Linked Fault', value: row.faultCode || 'None' },
                  ]}
                  actions={
                    <button
                      type="button"
                      onClick={() => openDetail(row.workOrder.id)}
                      className="min-h-[44px] inline-flex items-center px-3 py-1.5 text-xs font-semibold text-teal-700 bg-teal-50 border border-teal-200 rounded-md cursor-pointer"
                    >
                      Manage
                    </button>
                  }
                />
              ))}
            </div>

            {/* Desktop table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-4 whitespace-nowrap">WO ID</th>
                    <th className="py-2.5 px-4">Repair Task & Asset</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Priority</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Due Date</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Technician</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Total ({currency})</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {workOrders.map((row) => (
                    <tr
                      key={row.workOrder.id}
                      onClick={() => openDetail(row.workOrder.id)}
                      className="hover:bg-slate-50/90 cursor-pointer"
                    >
                      <td className="py-3 px-4 font-mono font-semibold text-[#0F1E36] whitespace-nowrap">
                        {row.workOrder.workOrderCode}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{row.workOrder.title}</div>
                        <div className="text-[11px] text-slate-500">
                          {row.assetCode} · {row.assetName}
                          {row.faultCode ? ` · From ${row.faultCode}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 capitalize whitespace-nowrap font-medium text-slate-700">
                        {row.workOrder.priority}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">
                        <span className={row.isOverdue ? 'text-red-700 font-semibold' : 'text-slate-700'}>
                          {row.workOrder.dueDate}
                        </span>
                        {row.isOverdue && (
                          <div className="text-[11px] text-red-600 font-sans">Overdue</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                        {row.workOrder.assignedTechnicianName || 'Unassigned'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                        {Number(row.workOrder.totalCost).toLocaleString('en-US', {
                          minimumFractionDigits: 2,
                        })}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap capitalize">
                        <span className={getWoStatusClass(row.workOrder.status, row.isOverdue)}>
                          {row.workOrder.status.replace('_', ' ')}
                        </span>
                      </td>
                      <td
                        className="py-3 px-4 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => openDetail(row.workOrder.id)}
                          className="px-2.5 py-1 text-xs font-medium text-teal-700 hover:bg-teal-50 rounded cursor-pointer"
                        >
                          Manage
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

      {/* Create Work Order Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-stretch sm:items-center justify-center sm:p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 sm:rounded-lg max-w-xl w-full min-h-[100dvh] sm:min-h-0 sm:max-h-[92dvh] p-4 sm:p-6 pt-safe pb-safe overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h2 className="text-base font-bold text-[#0F1E36]">Create Work Order</h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                aria-label="Close modal"
                className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateWorkOrder} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Asset *</label>
                  <select
                    required
                    value={assetId}
                    onChange={(e) => setAssetId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
                  >
                    <option value="">Select asset…</option>
                    {assetsList.map((a) => (
                      <option key={a.asset.id} value={a.asset.id}>
                        {a.asset.assetCode} — {a.asset.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Maintenance Type
                  </label>
                  <select
                    value={maintenanceType}
                    onChange={(e) => setMaintenanceType(e.target.value as 'corrective' | 'preventive')}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
                  >
                    <option value="corrective">Corrective Repair</option>
                    <option value="preventive">Preventive Servicing</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Work Order Title *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Replace failed power supply unit"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Priority</label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
                  >
                    {WORK_ORDER_PRIORITIES.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Due Date *</label>
                  <input
                    type="date"
                    required
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Assign Technician
                  </label>
                  <select
                    value={techMembershipId}
                    onChange={(e) => setTechMembershipId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
                  >
                    <option value="">Unassigned</option>
                    {technicians.map((t) => (
                      <option key={t.membership.id} value={t.membership.id}>
                        {t.membership.fullName || t.membership.invitedEmail}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Initial Diagnosis
                </label>
                <textarea
                  rows={2}
                  value={diagnosis}
                  onChange={(e) => setDiagnosis(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Repair Instructions
                </label>
                <textarea
                  rows={2}
                  value={repairInstructions}
                  onChange={(e) => setRepairInstructions(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={markInMaint}
                  onChange={(e) => setMarkInMaint(e.target.checked)}
                />
                <span>Place asset status into "In Maintenance"</span>
              </label>

              <div className="sticky bottom-0 bg-white flex flex-col-reverse sm:flex-row justify-end gap-2.5 pt-3 pb-safe border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="w-full sm:w-auto min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full sm:w-auto min-h-[44px] px-5 py-2 text-sm font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-md cursor-pointer"
                >
                  {submitting ? 'Creating…' : 'Create Work Order'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Work Order Detail Drawer */}
      {(detail || detailLoading) && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex justify-end">
          <div className="bg-white w-full max-w-2xl h-full overflow-y-auto border-l border-slate-200 p-6 space-y-6">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
              <div className="flex items-start gap-3">
                <BackButton onClick={() => setDetail(null)} label="Back" destinationHint="Work Orders" />
                <div>
                  <div className="text-xs font-mono font-semibold text-teal-700">
                    {detail?.workOrder.workOrderCode || 'Loading…'} · {detail?.assetCode}
                  </div>
                  <h2 className="text-lg font-bold text-[#0F1E36] mt-0.5">
                    {detail?.workOrder.title || 'Loading work order'}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {detail?.assetName} · Type: {detail?.workOrder.maintenanceType}
                    {detail?.faultCode ? ` · Linked Fault: ${detail.faultCode}` : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetail(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {detailLoading || !detail ? (
              <div className="py-12 text-center text-sm text-slate-500">Loading work order…</div>
            ) : (
              <>
                {/* Cost Summary Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 border border-slate-200 rounded-lg p-4 text-xs">
                  <div>
                    <div className="text-slate-500">Labour Cost</div>
                    <div className="font-mono tabular-nums font-semibold text-[#0F1E36] mt-0.5">
                      {currency} {detail.workOrder.labourCost}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Spare Parts Cost</div>
                    <div className="font-mono tabular-nums font-semibold text-[#0F1E36] mt-0.5">
                      {currency} {detail.workOrder.partsCost}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Total Cost</div>
                    <div className="font-mono tabular-nums font-bold text-teal-700 mt-0.5">
                      {currency} {detail.workOrder.totalCost}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Downtime</div>
                    <div className="font-mono tabular-nums font-semibold text-[#0F1E36] mt-0.5">
                      {detail.workOrder.downtimeHours} hrs
                    </div>
                  </div>
                </div>

                {detail.workOrder.repairInstructions && (
                  <div className="text-xs">
                    <div className="font-semibold text-slate-700">Repair Instructions</div>
                    <p className="mt-1 text-sm text-slate-700 leading-relaxed">
                      {detail.workOrder.repairInstructions}
                    </p>
                  </div>
                )}

                {/* Technician / Manager Execution Form */}
                <form onSubmit={handleSaveExecution} className="border-t border-slate-200 pt-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[#0F1E36]">
                      Diagnosis, Execution & Costing
                    </h3>
                    {!canManage && canExecute && (
                      <span className="text-[11px] text-slate-500">
                        Technician scope: diagnosis, notes, hours, downtime & progress status
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Status</label>
                      <select
                        disabled={Boolean(isClosedOrCancelled || !canExecute)}
                        value={editStatus}
                        onChange={(e) => setEditStatus(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600 disabled:bg-slate-50"
                      >
                        {WORK_ORDER_STATUSES.map((s) => {
                          const disabledOpt =
                            !canManage &&
                            s.value !== detail.workOrder.status &&
                            !(TECHNICIAN_ALLOWED_WORK_ORDER_STATUSES as readonly string[]).includes(
                              s.value
                            );
                          return (
                            <option key={s.value} value={s.value} disabled={disabledOpt}>
                              {s.label}
                            </option>
                          );
                        })}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Technician
                      </label>
                      <select
                        disabled={!canManage || Boolean(isClosedOrCancelled)}
                        value={editTechId}
                        onChange={(e) => setEditTechId(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600 disabled:bg-slate-50"
                      >
                        <option value="">Unassigned</option>
                        {technicians.map((t) => (
                          <option key={t.membership.id} value={t.membership.id}>
                            {t.membership.fullName || t.membership.invitedEmail}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Due Date
                      </label>
                      <input
                        type="date"
                        disabled={!canManage || Boolean(isClosedOrCancelled)}
                        value={editDueDate}
                        onChange={(e) => setEditDueDate(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600 disabled:bg-slate-50"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Labour Hours
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.25"
                        disabled={Boolean(isClosedOrCancelled || !canExecute)}
                        value={editLabourHours}
                        onChange={(e) => setEditLabourHours(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-teal-600 disabled:bg-slate-50"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Labour Cost ({currency})
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        disabled={Boolean(isClosedOrCancelled || !canExecute)}
                        value={editLabourCost}
                        onChange={(e) => setEditLabourCost(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-teal-600 disabled:bg-slate-50"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Asset Downtime (Hrs)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.25"
                        disabled={Boolean(isClosedOrCancelled || !canExecute)}
                        value={editDowntimeHours}
                        onChange={(e) => setEditDowntimeHours(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-teal-600 disabled:bg-slate-50"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Technical Diagnosis
                    </label>
                    <textarea
                      rows={2}
                      disabled={Boolean(isClosedOrCancelled || !canExecute)}
                      value={editDiagnosis}
                      onChange={(e) => setEditDiagnosis(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600 disabled:bg-slate-50"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Repair Completion Notes
                    </label>
                    <textarea
                      rows={2}
                      disabled={Boolean(isClosedOrCancelled || !canExecute)}
                      value={editCompletionNotes}
                      onChange={(e) => setEditCompletionNotes(e.target.value)}
                      placeholder="Work performed, test results, calibration checks…"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600 disabled:bg-slate-50"
                    />
                  </div>

                  {!isClosedOrCancelled && canExecute && (
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={submitting}
                        className="px-4 py-2 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-60 rounded-md cursor-pointer"
                      >
                        {submitting ? 'Saving…' : 'Save Work Order Progress'}
                      </button>
                    </div>
                  )}
                </form>

                {/* Spare Parts Consumption */}
                <div className="border-t border-slate-200 pt-5 space-y-3">
                  <h3 className="text-sm font-semibold text-[#0F1E36]">Spare Parts Consumed</h3>

                  {detail.partsUsed.length === 0 ? (
                    <p className="text-xs text-slate-500">No spare parts issued to this work order yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                      {detail.partsUsed.map((pt) => (
                        <div
                          key={pt.id}
                          className="px-3 py-2.5 flex items-center justify-between gap-3 text-xs"
                        >
                          <div>
                            <div className="font-medium text-slate-900">
                              <span className="font-mono text-teal-700">{pt.partCode}</span> · {pt.partName}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {Math.abs(pt.quantityDelta)} {pt.unit} · Issued by {pt.performedByName}
                              {pt.referenceNote ? ` · ${pt.referenceNote}` : ''}
                            </div>
                          </div>
                          <div className="font-mono tabular-nums font-semibold text-[#0F1E36]">
                            {currency} {pt.totalCost}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {canConsumeParts && !isClosedOrCancelled && spareParts.length > 0 && (
                    <form
                      onSubmit={handleConsumePart}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-2"
                    >
                      <select
                        value={consumePartId}
                        onChange={(e) => setConsumePartId(e.target.value)}
                        className="sm:col-span-5 px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white"
                      >
                        {spareParts.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.partCode} — {p.name} ({p.quantityOnHand} {p.unit} avail)
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min="1"
                        value={consumeQty}
                        onChange={(e) => setConsumeQty(e.target.value)}
                        placeholder="Qty"
                        className="sm:col-span-2 px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-md"
                      />
                      <input
                        type="text"
                        value={consumeNote}
                        onChange={(e) => setConsumeNote(e.target.value)}
                        placeholder="Usage note"
                        className="sm:col-span-3 px-2.5 py-2 text-xs border border-slate-300 rounded-md"
                      />
                      <button
                        type="submit"
                        disabled={submitting}
                        className="sm:col-span-2 px-3 py-2 text-xs font-semibold text-white bg-[#0F1E36] hover:bg-[#172b4d] rounded-md cursor-pointer"
                      >
                        Issue
                      </button>
                    </form>
                  )}
                </div>

                {/* Manager Verification & Sign-Off */}
                {detail.workOrder.status === 'closed' ? (
                  <div className="border border-emerald-200 bg-emerald-50 rounded-lg p-4 flex items-start gap-2.5 text-xs text-emerald-900">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold">Repair Verified & Closed</div>
                      <div className="mt-0.5">
                        Signed off by {detail.workOrder.verifiedByName} on{' '}
                        {detail.workOrder.verifiedAt
                          ? new Date(detail.workOrder.verifiedAt).toLocaleString()
                          : 'Recorded'}
                      </div>
                    </div>
                  </div>
                ) : (
                  canManage &&
                  !isClosedOrCancelled && (
                    <div className="border border-slate-200 rounded-lg p-4 bg-slate-50 space-y-3">
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#0F1E36]">
                        <ClipboardCheck className="w-4 h-4 text-teal-700" />
                        <span>Manager Verification & Sign-Off</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            Restore Asset Status To
                          </label>
                          <select
                            value={verifyAssetStatus}
                            onChange={(e) => setVerifyAssetStatus(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                          >
                            <option value="active">Active</option>
                            <option value="in_use">In Use</option>
                            <option value="in_maintenance">Keep In Maintenance</option>
                            <option value="retired">Retired</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">
                            Post-Repair Condition (Optional)
                          </label>
                          <select
                            value={verifyAssetCondition}
                            onChange={(e) => setVerifyAssetCondition(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                          >
                            <option value="">Leave unchanged</option>
                            {ASSET_CONDITIONS.map((c) => (
                              <option key={c.value} value={c.value}>
                                {c.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={handleVerifyAndClose}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-md cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Verify & Close Repair</span>
                        </button>
                      </div>
                    </div>
                  )
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
