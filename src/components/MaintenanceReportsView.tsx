import React, { useCallback, useEffect, useState } from 'react';
import { Printer, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { getRoleLabel } from '../shared/asetra';
import type { MaintenanceReportPayload } from '../types/client';
import { MobileRecordCard } from './MobilePrimitives';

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

export const MaintenanceReportsView: React.FC = () => {
  const { activeOrg, getToken } = useAuth();
  const [report, setReport] = useState<MaintenanceReportPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const orgId = activeOrg?.organisation.id;
  const currency = activeOrg?.organisation.currency || 'USD';

  const loadReport = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const res = await apiRequest<MaintenanceReportPayload>('/api/maintenance/reports', {
        token,
        organisationId: orgId,
      });
      setReport(res);
    } catch (err: any) {
      setError(err?.message || 'Failed to load maintenance report.');
    } finally {
      setLoading(false);
    }
  }, [orgId, getToken]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  if (!activeOrg) return null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-xl font-bold text-[#0F1E36] tracking-tight">
            Maintenance Analytics & Expenditure Reports
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Real-time operational summary for {activeOrg.organisation.name} covering completion rates, asset downtime, parts consumption, and technician output.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={loadReport}
            className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F1E36] hover:bg-[#172b4d] rounded-md cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print Report</span>
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-md text-sm text-red-800">
          {error}
        </div>
      )}

      {loading || !report ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-28 bg-white border border-slate-200 rounded-lg animate-pulse" />
          ))}
        </div>
      ) : (
        <>
          {/* Executive Maintenance KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <div className="text-xs font-medium text-slate-500">WO Completion Rate</div>
              <div className="mt-2 text-2xl font-bold text-emerald-700 font-mono tabular-nums">
                {report.summary.completionRatePercent}%
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {report.summary.completedWorkOrdersCount} closed/completed
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <div className="text-xs font-medium text-slate-500">Total Maintenance Cost</div>
              <div className="mt-2 text-xl font-bold text-[#0F1E36] font-mono tabular-nums truncate">
                {formatMoney(report.summary.totalMaintenanceCost, currency)}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 font-mono">
                Labour: {formatMoney(report.summary.totalLabourCost, currency)} · Parts:{' '}
                {formatMoney(report.summary.totalPartsCost, currency)}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <div className="text-xs font-medium text-slate-500">Asset Downtime</div>
              <div className="mt-2 text-2xl font-bold text-[#0F1E36] font-mono tabular-nums">
                {report.summary.totalDowntimeHours.toFixed(1)} hrs
              </div>
              <div className="mt-1 text-xs text-slate-500">Recorded across work orders</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <div className="text-xs font-medium text-slate-500">Overdue Tasks</div>
              <div className="mt-2 text-2xl font-bold text-red-700 font-mono tabular-nums">
                {report.summary.overdueSchedulesCount + report.summary.overdueWorkOrdersCount}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {report.summary.openFaultsCount} open faults remaining
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <div className="text-xs font-medium text-slate-500">Spare Parts Valuation</div>
              <div className="mt-2 text-xl font-bold text-[#0F1E36] font-mono tabular-nums truncate">
                {formatMoney(report.summary.totalInventoryValue, currency)}
              </div>
              <div className="mt-1 text-xs text-amber-700 font-medium">
                {report.summary.lowStockPartsCount} item(s) low stock
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Technician Performance & Workload */}
            <section className="bg-white border border-slate-200 rounded-lg p-6">
              <h2 className="text-sm font-semibold text-[#0F1E36]">
                Technician Output & Workload
              </h2>
              {report.technicianWorkload.length === 0 ? (
                <p className="mt-4 text-xs text-slate-500">
                  No technicians or maintenance leads registered in this organisation.
                </p>
              ) : (
                <>
                  <div className="mt-4 md:hidden divide-y divide-slate-100 border border-slate-100 rounded-md overflow-hidden">
                    {report.technicianWorkload.map((t) => (
                      <MobileRecordCard
                        key={t.membershipId}
                        title={t.name}
                        subtitle={getRoleLabel(t.role)}
                        summaryFields={[
                          { label: 'Open', value: t.openCount },
                          { label: 'Overdue', value: t.overdueCount },
                        ]}
                        detailFields={[
                          { label: 'Done', value: t.completedCount },
                          { label: 'Hours', value: `${t.labourHours.toFixed(1)}h` },
                        ]}
                      />
                    ))}
                  </div>
                  <div className="hidden md:block mt-4 overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-[11px] text-slate-500">
                          <th className="py-2 pr-3">Personnel</th>
                          <th className="py-2 px-2 text-right">Open</th>
                          <th className="py-2 px-2 text-right">Overdue</th>
                          <th className="py-2 px-2 text-right">Done</th>
                          <th className="py-2 pl-2 text-right">Hours</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {report.technicianWorkload.map((t) => (
                          <tr key={t.membershipId}>
                            <td className="py-2.5 pr-3">
                              <div className="font-medium text-slate-900">{t.name}</div>
                              <div className="text-[11px] text-slate-500">{getRoleLabel(t.role)}</div>
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono tabular-nums text-amber-700 font-semibold">
                              {t.openCount}
                            </td>
                            <td
                              className={`py-2.5 px-2 text-right font-mono tabular-nums font-semibold ${
                                t.overdueCount > 0 ? 'text-red-700' : 'text-slate-500'
                              }`}
                            >
                              {t.overdueCount}
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                              {t.completedCount}
                            </td>
                            <td className="py-2.5 pl-2 text-right font-mono tabular-nums text-[#0F1E36]">
                              {t.labourHours.toFixed(1)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </section>

            {/* Asset Expenditure & Downtime */}
            <section className="bg-white border border-slate-200 rounded-lg p-6">
              <h2 className="text-sm font-semibold text-[#0F1E36]">
                Asset Repair Expenditure & Downtime
              </h2>
              {report.expenditureByAsset.length === 0 ? (
                <p className="mt-4 text-xs text-slate-500">
                  No work order repair costs or downtime recorded yet.
                </p>
              ) : (
                <>
                  <div className="mt-4 md:hidden divide-y divide-slate-100 border border-slate-100 rounded-md overflow-hidden">
                    {report.expenditureByAsset.map((item) => (
                      <MobileRecordCard
                        key={item.assetId}
                        code={item.assetCode}
                        title={item.assetName}
                        summaryFields={[
                          { label: 'Total Cost', value: formatMoney(item.totalCost, currency) },
                          { label: 'Work Orders', value: item.workOrdersCount },
                        ]}
                        detailFields={[
                          { label: 'Downtime', value: `${item.downtimeHours.toFixed(1)}h` },
                        ]}
                      />
                    ))}
                  </div>
                  <div className="hidden md:block mt-4 overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-[11px] text-slate-500">
                          <th className="py-2 pr-3">Asset</th>
                          <th className="py-2 px-2 text-right">WOs</th>
                          <th className="py-2 px-2 text-right">Downtime</th>
                          <th className="py-2 pl-2 text-right">Total Cost</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {report.expenditureByAsset.map((item) => (
                          <tr key={item.assetId}>
                            <td className="py-2.5 pr-3">
                              <div className="font-mono font-semibold text-[#0F1E36]">
                                {item.assetCode}
                              </div>
                              <div className="text-[11px] text-slate-500 truncate max-w-[200px]">
                                {item.assetName}
                              </div>
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-700">
                              {item.workOrdersCount}
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-700">
                              {item.downtimeHours.toFixed(1)}h
                            </td>
                            <td className="py-2.5 pl-2 text-right font-mono tabular-nums font-semibold text-[#0F1E36]">
                              {formatMoney(item.totalCost, currency)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </section>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Low Stock Watchlist */}
            <section className="bg-white border border-slate-200 rounded-lg p-6">
              <h2 className="text-sm font-semibold text-[#0F1E36]">Low-Stock Spare Parts Watchlist</h2>
              {report.lowStockParts.length === 0 ? (
                <p className="mt-4 text-xs text-slate-500">
                  All spare parts are above minimum reorder thresholds.
                </p>
              ) : (
                <div className="mt-4 divide-y divide-slate-100">
                  {report.lowStockParts.map((part) => (
                    <div
                      key={part.id}
                      className="py-2.5 flex items-center justify-between gap-4 text-xs"
                    >
                      <div>
                        <span className="font-mono font-semibold text-[#0F1E36]">
                          {part.partCode}
                        </span>
                        <span className="text-slate-400 mx-1.5">·</span>
                        <span className="font-medium text-slate-900">{part.name}</span>
                        <div className="text-[11px] text-slate-500">
                          Supplier: {part.supplierName || 'Not specified'}
                        </div>
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <div className="text-red-700 font-bold">
                          {part.quantityOnHand} / {part.minimumStockLevel} {part.unit}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Chronological Maintenance Calendar */}
            <section className="bg-white border border-slate-200 rounded-lg p-6">
              <h2 className="text-sm font-semibold text-[#0F1E36]">
                Upcoming & Overdue Maintenance Deadlines
              </h2>
              {report.calendarItems.length === 0 ? (
                <p className="mt-4 text-xs text-slate-500">
                  No active scheduled inspections or open work order deadlines.
                </p>
              ) : (
                <div className="mt-4 divide-y divide-slate-100 max-h-80 overflow-y-auto">
                  {report.calendarItems.map((item) => (
                    <div
                      key={`${item.kind}-${item.id}`}
                      className="py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 truncate">
                          <span className="font-mono text-teal-700">{item.code}</span>
                          <span className="text-slate-400 mx-1.5">·</span>
                          <span>{item.title}</span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {item.assetCode || 'Category Scope'} · {item.assigneeName}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div
                          className={`font-mono tabular-nums font-semibold ${
                            item.isOverdue ? 'text-red-700' : 'text-[#0F1E36]'
                          }`}
                        >
                          {item.dueDate}
                        </div>
                        <div className="text-[11px] text-slate-500 capitalize">
                          {item.isOverdue ? 'Overdue' : item.status.replace('_', ' ')}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
};
