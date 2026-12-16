import React, { useCallback, useEffect, useState } from 'react';
import { Calendar, CheckCircle2, Plus, RefreshCw, Wrench, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { MobileFilterSheet, MobileRecordCard, ResponsiveModal } from './MobilePrimitives';
import {
  MAINTENANCE_FREQUENCIES,
  SCHEDULE_STATUSES,
  getTodayIsoDate,
  hasPermission,
} from '../shared/asetra';
import type {
  AssetCategory,
  AssetListRow,
  MaintenanceReportPayload,
  MaintenanceScheduleRow,
  TechnicianWorkloadRow,
} from '../types/client';

interface MaintenanceOverviewViewProps {
  onOpenFaults: () => void;
  onOpenWorkOrders: () => void;
}

function formatMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currency || 'USD',
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${currency || 'USD'} ${amount.toFixed(2)}`;
  }
}

export const MaintenanceOverviewView: React.FC<MaintenanceOverviewViewProps> = ({
  onOpenFaults,
  onOpenWorkOrders,
}) => {
  const { activeOrg, getToken } = useAuth();
  const [schedules, setSchedules] = useState<MaintenanceScheduleRow[]>([]);
  const [report, setReport] = useState<MaintenanceReportPayload | null>(null);
  const [assetsList, setAssetsList] = useState<AssetListRow[]>([]);
  const [categories, setCategories] = useState<AssetCategory[]>([]);
  const [technicians, setTechnicians] = useState<TechnicianWorkloadRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [tab, setTab] = useState<'schedules' | 'calendar'>('schedules');
  const [statusFilter, setStatusFilter] = useState('');
  const [frequencyFilter, setFrequencyFilter] = useState('');

  // Create schedule modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [title, setTitle] = useState('');
  const [scopeType, setScopeType] = useState<'asset' | 'category'>('asset');
  const [assetId, setAssetId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [frequency, setFrequency] = useState('monthly');
  const [intervalDays, setIntervalDays] = useState('30');
  const [nextDueDate, setNextDueDate] = useState(getTodayIsoDate());
  const [techMembershipId, setTechMembershipId] = useState('');
  const [estimatedHours, setEstimatedHours] = useState('1.5');
  const [instructions, setInstructions] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Complete cycle modal
  const [completingRow, setCompletingRow] = useState<MaintenanceScheduleRow | null>(null);
  const [completedDate, setCompletedDate] = useState(getTodayIsoDate());
  const [completeNotes, setCompleteNotes] = useState('');
  const [completeDowntime, setCompleteDowntime] = useState('0');
  const [completeCost, setCompleteCost] = useState('0');

  const orgId = activeOrg?.organisation.id;
  const currency = activeOrg?.organisation.currency || 'USD';
  const canManage = hasPermission(activeOrg?.role, 'maintenance:manage');
  const canExecute =
    hasPermission(activeOrg?.role, 'maintenance:execute') ||
    hasPermission(activeOrg?.role, 'maintenance:manage');

  const loadData = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      if (frequencyFilter) params.set('frequency', frequencyFilter);
      const qs = params.toString();

      const [schedRes, repRes, assetRes, catRes, techRes] = await Promise.all([
        apiRequest<{ schedules: MaintenanceScheduleRow[] }>(
          `/api/maintenance/schedules${qs ? `?${qs}` : ''}`,
          { token, organisationId: orgId }
        ),
        apiRequest<MaintenanceReportPayload>('/api/maintenance/reports', {
          token,
          organisationId: orgId,
        }),
        apiRequest<{ assets: AssetListRow[] }>('/api/assets', { token, organisationId: orgId }),
        apiRequest<{ categories: AssetCategory[] }>('/api/categories', {
          token,
          organisationId: orgId,
        }),
        apiRequest<{ technicians: TechnicianWorkloadRow[] }>('/api/maintenance/technicians', {
          token,
          organisationId: orgId,
        }),
      ]);

      setSchedules(schedRes.schedules);
      setReport(repRes);
      setAssetsList(assetRes.assets);
      setCategories(catRes.categories);
      setTechnicians(techRes.technicians);
    } catch (err: any) {
      setError(err?.message || 'Failed to load maintenance overview.');
    } finally {
      setLoading(false);
    }
  }, [orgId, getToken, statusFilter, frequencyFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId) return;
    setSubmitting(true);
    setError(null);
    try {
      const token = await getToken();
      await apiRequest('/api/maintenance/schedules', {
        method: 'POST',
        token,
        organisationId: orgId,
        body: {
          title,
          assetId: scopeType === 'asset' && assetId ? Number(assetId) : null,
          categoryId: scopeType === 'category' && categoryId ? Number(categoryId) : null,
          frequency,
          intervalDays: frequency === 'custom' ? Number(intervalDays) || 14 : undefined,
          nextDueDate,
          assignedTechnicianMembershipId: techMembershipId ? Number(techMembershipId) : null,
          estimatedHours: Number(estimatedHours) || 1,
          instructions,
        },
      });
      setShowCreateModal(false);
      setTitle('');
      setInstructions('');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Unable to create schedule.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCompleteCycle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId || !completingRow) return;
    setSubmitting(true);
    setError(null);
    try {
      const token = await getToken();
      await apiRequest(`/api/maintenance/schedules/${completingRow.schedule.id}/complete`, {
        method: 'POST',
        token,
        organisationId: orgId,
        body: {
          completedDate,
          notes: completeNotes,
          downtimeHours: Number(completeDowntime) || 0,
          totalCost: Number(completeCost) || 0,
        },
      });
      setCompletingRow(null);
      setCompleteNotes('');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Unable to record schedule completion.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleScheduleStatus = async (row: MaintenanceScheduleRow) => {
    if (!orgId || !canManage) return;
    const nextStatus = row.schedule.status === 'active' ? 'paused' : 'active';
    try {
      const token = await getToken();
      await apiRequest(`/api/maintenance/schedules/${row.schedule.id}`, {
        method: 'PATCH',
        token,
        organisationId: orgId,
        body: { status: nextStatus },
      });
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to update schedule status.');
    }
  };

  if (!activeOrg) return null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#0F1E36] tracking-tight">
            Preventive Maintenance & Calendar
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Schedule recurring inspections, monitor upcoming or overdue tasks, and track operational readiness.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={loadData}
            className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={onOpenFaults}
            className="min-h-[44px] sm:min-h-0 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap cursor-pointer"
          >
            Fault Queue
          </button>
          <button
            type="button"
            onClick={onOpenWorkOrders}
            className="min-h-[44px] sm:min-h-0 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap cursor-pointer"
          >
            Work Orders
          </button>
          {canManage && (
            <button
              type="button"
              onClick={() => {
                if (!assetId && assetsList[0]) setAssetId(String(assetsList[0].asset.id));
                if (!categoryId && categories[0]) setCategoryId(String(categories[0].id));
                setShowCreateModal(true);
              }}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-md whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Schedule</span>
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      {report && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="text-xs font-medium text-slate-500">Overdue Tasks</div>
            <div className="mt-2 text-2xl font-bold text-red-700 font-mono tabular-nums">
              {report.summary.overdueSchedulesCount + report.summary.overdueWorkOrdersCount}
            </div>
            <div className="mt-1.5 text-xs text-slate-500">
              {report.summary.overdueSchedulesCount} schedules · {report.summary.overdueWorkOrdersCount} work orders
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="text-xs font-medium text-slate-500">Upcoming (14 Days)</div>
            <div className="mt-2 text-2xl font-bold text-[#0F1E36] font-mono tabular-nums">
              {report.summary.upcomingSchedulesCount}
            </div>
            <div className="mt-1.5 text-xs text-slate-500">
              Scheduled preventive inspections
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="text-xs font-medium text-slate-500">Open Faults & Work Orders</div>
            <div className="mt-2 text-2xl font-bold text-amber-700 font-mono tabular-nums">
              {report.summary.openFaultsCount} / {report.summary.openWorkOrdersCount}
            </div>
            <div className="mt-1.5 text-xs text-slate-500">
              {report.summary.criticalOpenFaultsCount} high/critical faults active
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="text-xs font-medium text-slate-500">Total Maintenance Spend</div>
            <div className="mt-2 text-2xl font-bold text-[#0F1E36] font-mono tabular-nums truncate">
              {formatMoney(report.summary.totalMaintenanceCost, currency)}
            </div>
            <div className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
              {report.summary.totalDowntimeHours.toFixed(1)} hrs total downtime
            </div>
          </div>
        </div>
      )}

      {error && (
        <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-md text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Controls & Tabs */}
      <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md w-full sm:w-fit">
          <button
            type="button"
            onClick={() => setTab('schedules')}
            className={`flex-1 sm:flex-initial min-h-[44px] sm:min-h-0 px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap cursor-pointer ${
              tab === 'schedules'
                ? 'bg-white text-[#0F1E36] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Preventive Schedules
          </button>
          <button
            type="button"
            onClick={() => setTab('calendar')}
            className={`flex-1 sm:flex-initial min-h-[44px] sm:min-h-0 px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap cursor-pointer ${
              tab === 'calendar'
                ? 'bg-white text-[#0F1E36] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Maintenance Calendar
          </button>
        </div>

        {tab === 'schedules' && (
          <MobileFilterSheet
            activeFilterCount={[frequencyFilter, statusFilter].filter(Boolean).length}
            onReset={() => {
              setFrequencyFilter('');
              setStatusFilter('');
            }}
            title="Filter Schedules"
          >
            <select
              value={frequencyFilter}
              onChange={(e) => setFrequencyFilter(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
            >
              <option value="">All Frequencies</option>
              {MAINTENANCE_FREQUENCIES.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
            >
              <option value="">All Statuses</option>
              {SCHEDULE_STATUSES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </MobileFilterSheet>
        )}
      </div>

      {/* Main Content */}
      {tab === 'schedules' ? (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          {loading ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-10 bg-slate-100 rounded animate-pulse" />
              ))}
            </div>
          ) : schedules.length === 0 ? (
            <div className="p-10 text-center">
              <Wrench className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="mt-2 text-sm font-medium text-slate-800">No preventive maintenance schedules yet</p>
              <p className="mt-1 text-xs text-slate-500">
                Create a recurring schedule linked to an asset or category to stay ahead of breakdowns.
              </p>
              {canManage && (
                <button
                  type="button"
                  onClick={() => setShowCreateModal(true)}
                  className="mt-4 px-4 py-2 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-md cursor-pointer"
                >
                  Create First Schedule
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="md:hidden divide-y divide-slate-200">
                {schedules.map((row) => (
                  <MobileRecordCard
                    key={row.schedule.id}
                    code={row.schedule.scheduleCode}
                    title={row.schedule.title}
                    subtitle={
                      row.assetCode
                        ? `${row.assetCode} · ${row.assetName}`
                        : row.categoryName
                        ? `Category: ${row.categoryName}`
                        : 'Organisation-wide'
                    }
                    badge={
                      <span
                        className={`text-xs capitalize ${
                          row.schedule.status === 'active'
                            ? 'font-semibold text-emerald-700'
                            : 'font-medium text-slate-500'
                        }`}
                      >
                        {row.schedule.status}
                      </span>
                    }
                    summaryFields={[
                      {
                        label: 'Next Due',
                        value: (
                          <span
                            className={
                              row.isOverdue
                                ? 'text-red-700 font-semibold'
                                : row.isUpcoming
                                ? 'text-amber-700 font-semibold'
                                : ''
                            }
                          >
                            {row.schedule.nextDueDate}
                          </span>
                        ),
                      },
                      {
                        label: 'Interval',
                        value:
                          row.schedule.frequency === 'custom'
                            ? `Every ${row.schedule.intervalDays}d`
                            : row.schedule.frequency,
                      },
                    ]}
                    detailFields={[
                      { label: 'Technician', value: row.schedule.assignedTechnicianName || 'Unassigned' },
                      { label: 'Last Completed', value: row.schedule.lastCompletedDate || 'Never' },
                      {
                        label: 'Instructions',
                        value: row.schedule.instructions || 'Standard inspection checklist',
                      },
                    ]}
                    actions={
                      <>
                        {canExecute && row.schedule.status === 'active' && (
                          <button
                            type="button"
                            onClick={() => {
                              setCompletingRow(row);
                              setCompletedDate(getTodayIsoDate());
                              setCompleteNotes('');
                              setCompleteDowntime('0');
                              setCompleteCost('0');
                            }}
                            className="min-h-[44px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-teal-700 bg-teal-50 rounded-md cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Complete</span>
                          </button>
                        )}
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => handleToggleScheduleStatus(row)}
                            className="min-h-[44px] px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-md cursor-pointer"
                          >
                            {row.schedule.status === 'active' ? 'Pause' : 'Resume'}
                          </button>
                        )}
                      </>
                    }
                  />
                ))}
              </div>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                      <th className="py-2.5 px-4 whitespace-nowrap">Schedule ID</th>
                      <th className="py-2.5 px-4">Title & Instructions</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Scope</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Interval</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Next Due</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Technician</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {schedules.map((row) => (
                      <tr key={row.schedule.id} className="hover:bg-slate-50/80">
                        <td className="py-3 px-4 font-mono font-semibold text-[#0F1E36] whitespace-nowrap">
                          {row.schedule.scheduleCode}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{row.schedule.title}</div>
                          <div className="text-[11px] text-slate-500 truncate max-w-xs">
                            {row.schedule.instructions || 'Standard inspection checklist'}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                          {row.assetCode
                            ? `${row.assetCode} · ${row.assetName}`
                            : row.categoryName
                            ? `Category: ${row.categoryName}`
                            : 'Organisation-wide'}
                        </td>
                        <td className="py-3 px-4 text-slate-700 whitespace-nowrap capitalize">
                          {row.schedule.frequency === 'custom'
                            ? `Every ${row.schedule.intervalDays} days`
                            : row.schedule.frequency}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">
                          <div
                            className={
                              row.isOverdue
                                ? 'text-red-700 font-semibold'
                                : row.isUpcoming
                                ? 'text-amber-700 font-semibold'
                                : 'text-slate-800'
                            }
                          >
                            {row.schedule.nextDueDate}
                          </div>
                          <div className="text-[11px] text-slate-400 font-sans">
                            {row.isOverdue
                              ? 'Overdue'
                              : row.isUpcoming
                              ? 'Due within 14 days'
                              : row.schedule.lastCompletedDate
                              ? `Last: ${row.schedule.lastCompletedDate}`
                              : 'Scheduled'}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                          {row.schedule.assignedTechnicianName || 'Unassigned'}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap capitalize">
                          <span
                            className={
                              row.schedule.status === 'active'
                                ? 'font-semibold text-emerald-700'
                                : 'font-medium text-slate-500'
                            }
                          >
                            {row.schedule.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                          {canExecute && row.schedule.status === 'active' && (
                            <button
                              type="button"
                              onClick={() => {
                                setCompletingRow(row);
                                setCompletedDate(getTodayIsoDate());
                                setCompleteNotes('');
                                setCompleteDowntime('0');
                                setCompleteCost('0');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-teal-700 hover:bg-teal-50 rounded cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Complete</span>
                            </button>
                          )}
                          {canManage && (
                            <button
                              type="button"
                              onClick={() => handleToggleScheduleStatus(row)}
                              className="px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded cursor-pointer"
                            >
                              {row.schedule.status === 'active' ? 'Pause' : 'Resume'}
                            </button>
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
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg p-6">
          <div className="flex items-center justify-between pb-4 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-[#0F1E36] flex items-center gap-2">
              <Calendar className="w-4 h-4 text-teal-700" />
              <span>Chronological Maintenance Schedule & Work Order Deadlines</span>
            </h2>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              {report?.calendarItems.length ?? 0} scheduled items
            </span>
          </div>

          {!report || report.calendarItems.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">
              No active preventive schedules or open work orders on the calendar.
            </p>
          ) : (
            <div className="mt-4 divide-y divide-slate-100">
              {report.calendarItems.map((item) => (
                <div
                  key={`${item.kind}-${item.id}`}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={`font-mono tabular-nums font-semibold w-24 shrink-0 ${
                        item.isOverdue ? 'text-red-700' : 'text-[#0F1E36]'
                      }`}
                    >
                      {item.dueDate}
                    </div>
                    <div>
                      <div className="font-medium text-slate-900">
                        <span className="font-mono text-teal-700">{item.code}</span>
                        <span className="text-slate-400 mx-1.5">·</span>
                        <span>{item.title}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {item.kind === 'schedule' ? 'Preventive Schedule' : 'Work Order'} ·{' '}
                        {item.assetCode ? `${item.assetCode} (${item.assetName})` : 'Category Scope'} ·{' '}
                        Assigned: {item.assigneeName}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span
                      className={`font-semibold capitalize ${
                        item.isOverdue ? 'text-red-700' : 'text-slate-700'
                      }`}
                    >
                      {item.isOverdue ? 'Overdue' : item.status.replace('_', ' ')}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Create Schedule Modal */}
      {showCreateModal && (
        <ResponsiveModal
          onClose={() => setShowCreateModal(false)}
          title="Create Preventive Schedule"
          maxWidthClass="sm:max-w-xl"
        >
          <form onSubmit={handleCreateSchedule} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Maintenance Plan Title *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Quarterly HVAC Filter & Coolant Check"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Apply To
                  </label>
                  <select
                    value={scopeType}
                    onChange={(e) => setScopeType(e.target.value as 'asset' | 'category')}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
                  >
                    <option value="asset">Individual Asset</option>
                    <option value="category">Asset Category</option>
                  </select>
                </div>

                {scopeType === 'asset' ? (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Target Asset *
                    </label>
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
                ) : (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Target Category *
                    </label>
                    <select
                      required
                      value={categoryId}
                      onChange={(e) => setCategoryId(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
                    >
                      <option value="">Select category…</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.code})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Recurrence Frequency *
                  </label>
                  <select
                    value={frequency}
                    onChange={(e) => setFrequency(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
                  >
                    {MAINTENANCE_FREQUENCIES.map((f) => (
                      <option key={f.value} value={f.value}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </div>

                {frequency === 'custom' ? (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Custom Interval (Days) *
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="3650"
                      value={intervalDays}
                      onChange={(e) => setIntervalDays(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Next Due Date *
                    </label>
                    <input
                      type="date"
                      required
                      value={nextDueDate}
                      onChange={(e) => setNextDueDate(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                    />
                  </div>
                )}

                {frequency === 'custom' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      First / Next Due Date *
                    </label>
                    <input
                      type="date"
                      required
                      value={nextDueDate}
                      onChange={(e) => setNextDueDate(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Responsible Technician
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

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Estimated Hours
                  </label>
                  <input
                    type="number"
                    min="0.25"
                    step="0.25"
                    value={estimatedHours}
                    onChange={(e) => setEstimatedHours(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Inspection & Servicing Instructions
                </label>
                <textarea
                  rows={3}
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  placeholder="Step-by-step preventive checklist, calibration checks, safety notes…"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                />
              </div>

              <div className="sticky bottom-0 bg-white flex flex-col-reverse sm:flex-row justify-end gap-2.5 pt-3 border-t border-slate-200 pb-safe">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="min-h-[44px] sm:min-h-0 px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[44px] sm:min-h-0 px-5 py-2 text-sm font-semibold text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-60 rounded-md cursor-pointer"
                >
                  {submitting ? 'Saving…' : 'Create Schedule'}
                </button>
              </div>
            </form>
        </ResponsiveModal>
      )}

      {/* Complete Cycle Modal */}
      {completingRow && (
        <ResponsiveModal
          onClose={() => setCompletingRow(null)}
          title="Record Preventive Completion"
          subtitle={completingRow.schedule.scheduleCode}
          maxWidthClass="sm:max-w-md"
        >
          <form onSubmit={handleCompleteCycle} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Completion Date *
                </label>
                <input
                  type="date"
                  required
                  value={completedDate}
                  onChange={(e) => setCompletedDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Next due date will automatically advance by the {completingRow.schedule.frequency} interval.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Downtime (Hours)
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.25"
                    value={completeDowntime}
                    onChange={(e) => setCompleteDowntime(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Service Cost ({currency})
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.01"
                    value={completeCost}
                    onChange={(e) => setCompleteCost(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Inspection Notes
                </label>
                <textarea
                  rows={3}
                  value={completeNotes}
                  onChange={(e) => setCompleteNotes(e.target.value)}
                  placeholder="Observations, parts checked, calibration readings…"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                />
              </div>

              <div className="sticky bottom-0 bg-white flex flex-col-reverse sm:flex-row justify-end gap-2.5 pt-3 border-t border-slate-200 pb-safe">
                <button
                  type="button"
                  onClick={() => setCompletingRow(null)}
                  className="min-h-[44px] sm:min-h-0 px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[44px] sm:min-h-0 px-5 py-2 text-sm font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-md cursor-pointer"
                >
                  {submitting ? 'Recording…' : 'Complete Cycle'}
                </button>
              </div>
            </form>
        </ResponsiveModal>
      )}
    </div>
  );
};
