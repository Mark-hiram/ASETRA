import React, { useCallback, useEffect, useState } from 'react';
import { Calendar, RefreshCw, Search, UserCheck, Wrench, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { BackButton } from './BackButton';
import { MobileRecordCard } from './MobilePrimitives';
import { getRoleLabel, isMaintenanceOverdue } from '../shared/asetra';
import type { TechnicianWorkloadRow } from '../types/client';

interface TechniciansViewProps {
  onOpenWorkOrder?: (workOrderId: number) => void;
  onOpenSchedules?: () => void;
}

export const TechniciansView: React.FC<TechniciansViewProps> = ({
  onOpenWorkOrder,
  onOpenSchedules,
}) => {
  const { activeOrg, getToken } = useAuth();
  const [technicians, setTechnicians] = useState<TechnicianWorkloadRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [selectedTech, setSelectedTech] = useState<TechnicianWorkloadRow | null>(null);

  const orgId = activeOrg?.organisation.id;

  const loadData = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const res = await apiRequest<{ technicians: TechnicianWorkloadRow[] }>(
        '/api/maintenance/technicians',
        { token, organisationId: orgId }
      );
      setTechnicians(res.technicians);
      setSelectedTech((prev) =>
        prev ? res.technicians.find((t) => t.membership.id === prev.membership.id) || null : null
      );
    } catch (err: any) {
      setError(err?.message || 'Failed to load technician workload.');
    } finally {
      setLoading(false);
    }
  }, [orgId, getToken]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  if (!activeOrg) return null;

  const filtered = technicians.filter((row) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return `${row.membership.fullName} ${row.membership.invitedEmail} ${getRoleLabel(row.membership.role)}`
      .toLowerCase()
      .includes(q);
  });

  const totals = technicians.reduce(
    (acc, t) => ({
      pending: acc.pending + t.metrics.pendingCount,
      overdue: acc.overdue + t.metrics.overdueCount,
      completed: acc.completed + t.metrics.completedCount,
      hours: acc.hours + t.metrics.totalLabourHours,
    }),
    { pending: 0, overdue: 0, completed: 0, hours: 0 }
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#0F1E36] tracking-tight">
            Technicians & Maintenance Workload
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Monitor assigned repair queues, overdue work orders, active preventive schedules, and logged labour hours across maintenance personnel.
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 self-start sm:self-auto cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">Maintenance Personnel</div>
          <div className="mt-2 text-2xl font-bold text-[#0F1E36] font-mono tabular-nums">
            {technicians.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">Active technicians & leads</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">Active Assigned Tasks</div>
          <div className="mt-2 text-2xl font-bold text-amber-700 font-mono tabular-nums">
            {totals.pending}
          </div>
          <div className="mt-1 text-xs text-slate-500">Open, assigned, or in progress</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">Overdue Assignments</div>
          <div className="mt-2 text-2xl font-bold text-red-700 font-mono tabular-nums">
            {totals.overdue}
          </div>
          <div className="mt-1 text-xs text-slate-500">Past due date without completion</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">Logged Repair Hours</div>
          <div className="mt-2 text-2xl font-bold text-[#0F1E36] font-mono tabular-nums">
            {totals.hours.toFixed(1)} hrs
          </div>
          <div className="mt-1 text-xs text-slate-500">{totals.completed} completed tasks</div>
        </div>
      </div>

      {/* Search */}
      <div className="bg-white border border-slate-200 rounded-lg p-4">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search technician name, email, or role…"
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
          />
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-md text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Workload Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-10 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center">
            <UserCheck className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="mt-2 text-sm font-medium text-slate-800">No technicians found</p>
            <p className="mt-1 text-xs text-slate-500">
              {search
                ? 'Adjust your search query.'
                : 'Invite members with Technician, Maintenance Manager, or ICT Manager roles in Organisation & Team.'}
            </p>
          </div>
        ) : (
          <>
            <div className="md:hidden divide-y divide-slate-200">
              {filtered.map((row) => (
                <MobileRecordCard
                  key={row.membership.id}
                  title={row.membership.fullName || row.membership.invitedEmail}
                  onTitleClick={() => setSelectedTech(row)}
                  subtitle={getRoleLabel(row.membership.role)}
                  badge={
                    <span
                      className={`text-xs font-mono font-semibold ${
                        row.metrics.overdueCount > 0 ? 'text-red-700' : 'text-amber-700'
                      }`}
                    >
                      {row.metrics.pendingCount} pending
                    </span>
                  }
                  summaryFields={[
                    { label: 'Overdue', value: row.metrics.overdueCount },
                    { label: 'Completed', value: row.metrics.completedCount },
                  ]}
                  detailFields={[
                    { label: 'Assigned WOs', value: row.metrics.assignedCount },
                    { label: 'Active Schedules', value: row.metrics.activeSchedulesCount },
                    { label: 'Logged Hours', value: `${row.metrics.totalLabourHours.toFixed(1)}h` },
                    { label: 'Email', value: row.membership.invitedEmail },
                  ]}
                  actions={
                    <button
                      type="button"
                      onClick={() => setSelectedTech(row)}
                      className="min-h-[44px] px-3 py-1.5 text-xs font-medium text-teal-700 bg-teal-50 rounded-md cursor-pointer"
                    >
                      Inspect Queue
                    </button>
                  }
                />
              ))}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-4">Technician / Lead</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Role</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Assigned</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Pending</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Overdue</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Completed</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Schedules</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Labour Hrs</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Queue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filtered.map((row) => (
                    <tr
                      key={row.membership.id}
                      onClick={() => setSelectedTech(row)}
                      className="hover:bg-slate-50/90 cursor-pointer"
                    >
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">
                          {row.membership.fullName || row.membership.invitedEmail}
                        </div>
                        <div className="text-[11px] text-slate-500">{row.membership.invitedEmail}</div>
                      </td>
                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                        {getRoleLabel(row.membership.role)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                        {row.metrics.assignedCount}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-amber-700">
                        {row.metrics.pendingCount}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono tabular-nums font-semibold ${
                          row.metrics.overdueCount > 0 ? 'text-red-700' : 'text-slate-500'
                        }`}
                      >
                        {row.metrics.overdueCount}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                        {row.metrics.completedCount}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                        {row.metrics.activeSchedulesCount}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#0F1E36]">
                        {row.metrics.totalLabourHours.toFixed(1)}
                      </td>
                      <td
                        className="py-3 px-4 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedTech(row)}
                          className="px-2.5 py-1 text-xs font-medium text-teal-700 hover:bg-teal-50 rounded cursor-pointer"
                        >
                          Inspect Queue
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

      {/* Technician Queue Drawer */}
      {selectedTech && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex justify-end">
          <div className="bg-white w-full max-w-xl h-full overflow-y-auto border-l border-slate-200 p-4 sm:p-6 pt-safe pb-safe space-y-6">
            <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-200">
              <div className="flex items-start gap-2.5 min-w-0">
                <BackButton onClick={() => setSelectedTech(null)} label="Back" destinationHint="Technicians" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-teal-700">
                    {getRoleLabel(selectedTech.membership.role)}
                  </div>
                  <h2 className="text-lg font-bold text-[#0F1E36] mt-0.5 break-words">
                    {selectedTech.membership.fullName || selectedTech.membership.invitedEmail}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5 truncate">
                    {selectedTech.membership.invitedEmail}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTech(null)}
                aria-label="Close technician queue"
                className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 shrink-0 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3 bg-slate-50 border border-slate-200 rounded-lg p-4 text-xs">
              <div>
                <div className="text-slate-500">Pending WOs</div>
                <div className="font-mono tabular-nums font-bold text-amber-700 text-base mt-0.5">
                  {selectedTech.metrics.pendingCount}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Overdue WOs</div>
                <div className="font-mono tabular-nums font-bold text-red-700 text-base mt-0.5">
                  {selectedTech.metrics.overdueCount}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Logged Hours</div>
                <div className="font-mono tabular-nums font-bold text-[#0F1E36] text-base mt-0.5">
                  {selectedTech.metrics.totalLabourHours.toFixed(1)}h
                </div>
              </div>
            </div>

            {/* Assigned Work Orders */}
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-[#0F1E36] flex items-center gap-2">
                <Wrench className="w-4 h-4 text-teal-700" />
                <span>Assigned Work Orders ({selectedTech.workOrders.length})</span>
              </h3>
              {selectedTech.workOrders.length === 0 ? (
                <p className="text-xs text-slate-500">No work orders currently assigned.</p>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                  {selectedTech.workOrders.map((wo) => {
                    const overdue = isMaintenanceOverdue(wo.dueDate, wo.status);
                    return (
                      <div
                        key={wo.id}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900 truncate">
                            <span className="font-mono text-[#0F1E36]">{wo.workOrderCode}</span>
                            <span className="text-slate-400 mx-1.5">·</span>
                            <span>{wo.title}</span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-2">
                            <span className="font-mono">Due {wo.dueDate}</span>
                            {overdue && <span className="text-red-700 font-semibold">Overdue</span>}
                            <span className="capitalize">· {wo.status.replace('_', ' ')}</span>
                          </div>
                        </div>
                        {onOpenWorkOrder && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedTech(null);
                              onOpenWorkOrder(wo.id);
                            }}
                            className="px-2.5 py-1 text-xs font-medium text-teal-700 hover:bg-teal-50 rounded whitespace-nowrap cursor-pointer"
                          >
                            Open WO
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Preventive Schedules */}
            <div className="space-y-3 border-t border-slate-200 pt-5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#0F1E36] flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-teal-700" />
                  <span>Preventive Schedules ({selectedTech.schedules.length})</span>
                </h3>
                {onOpenSchedules && selectedTech.schedules.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTech(null);
                      onOpenSchedules();
                    }}
                    className="text-xs font-medium text-teal-700 hover:underline cursor-pointer"
                  >
                    Open Calendar
                  </button>
                )}
              </div>
              {selectedTech.schedules.length === 0 ? (
                <p className="text-xs text-slate-500">No preventive schedules assigned.</p>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                  {selectedTech.schedules.map((s) => (
                    <div
                      key={s.id}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 truncate">
                          <span className="font-mono text-teal-700">{s.scheduleCode}</span>
                          <span className="text-slate-400 mx-1.5">·</span>
                          <span>{s.title}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 capitalize">
                          {s.frequency} · Next due: <span className="font-mono">{s.nextDueDate}</span>
                        </div>
                      </div>
                      <span
                        className={`capitalize font-medium ${
                          s.status === 'active' ? 'text-emerald-700' : 'text-slate-500'
                        }`}
                      >
                        {s.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
