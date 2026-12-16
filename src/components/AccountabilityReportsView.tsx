import React, { useCallback, useEffect, useState } from 'react';
import { Printer, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import type { AccountabilityDashboardPayload } from '../types/client';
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

export const AccountabilityReportsView: React.FC = () => {
  const { activeOrg, getToken } = useAuth();
  const [data, setData] = useState<AccountabilityDashboardPayload | null>(null);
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
      const res = await apiRequest<AccountabilityDashboardPayload>(
        '/api/accountability/dashboard',
        { token, organisationId: orgId }
      );
      setData(res);
    } catch (err: any) {
      setError(err?.message || 'Failed to load accountability dashboard.');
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
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-xl font-bold text-[#0F1E36] tracking-tight">
            Asset Accountability & Audit Oversight Report
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Custodian accountability, pending handovers, overdue returns, pending transfers, missing assets, and audit progress for {activeOrg.organisation.name}.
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

      {loading || !data ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="h-28 bg-white border border-slate-200 rounded-lg animate-pulse" />
          ))}
        </div>
      ) : (
        <>
          {/* 6 Executive KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs font-medium text-slate-500">Assigned Assets</div>
              <div className="mt-1.5 text-2xl font-bold text-[#0F1E36] font-mono tabular-nums">
                {data.summary.assignedAssetsCount}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                {data.summary.unassignedAssetsCount} unassigned
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs font-medium text-slate-500">Pending Handovers</div>
              <div className="mt-1.5 text-2xl font-bold text-amber-700 font-mono tabular-nums">
                {data.summary.pendingHandoversCount}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">Awaiting signature</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs font-medium text-slate-500">Overdue Returns</div>
              <div className="mt-1.5 text-2xl font-bold text-red-700 font-mono tabular-nums">
                {data.summary.overdueReturnsCount}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">Past loan deadline</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs font-medium text-slate-500">Active Transfers</div>
              <div className="mt-1.5 text-2xl font-bold text-blue-700 font-mono tabular-nums">
                {data.summary.pendingTransfersCount}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                {data.summary.inTransitTransfersCount} in transit
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs font-medium text-slate-500">Missing Assets</div>
              <div className="mt-1.5 text-2xl font-bold text-red-700 font-mono tabular-nums">
                {data.summary.missingAssetsCount}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">Flagged in register</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs font-medium text-slate-500">Audit Completion</div>
              <div className="mt-1.5 text-2xl font-bold text-teal-700 font-mono tabular-nums">
                {data.summary.averageAuditCompletionPercent}%
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                {data.summary.outstandingFindingsCount} open findings
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Assets Assigned by Custodian */}
            <section className="bg-white border border-slate-200 rounded-lg p-6">
              <h2 className="text-sm font-semibold text-[#0F1E36]">Assets by Custodian</h2>
              {data.assetsByCustodian.length === 0 ? (
                <p className="mt-4 text-xs text-slate-500">No asset custody records found.</p>
              ) : (
                <>
                  <div className="mt-4 md:hidden divide-y divide-slate-100 border border-slate-100 rounded-md overflow-hidden">
                    {data.assetsByCustodian.map((c) => (
                      <MobileRecordCard
                        key={c.custodianName}
                        title={c.custodianName}
                        subtitle={c.custodianEmail || undefined}
                        summaryFields={[
                          { label: 'Assets', value: c.assetCount },
                          { label: 'Value', value: formatMoney(c.totalValue, currency) },
                        ]}
                        detailFields={[
                          { label: 'Unsigned Handovers', value: c.unacknowledgedCount },
                          { label: 'Overdue Returns', value: c.overdueReturnsCount },
                        ]}
                      />
                    ))}
                  </div>
                  <div className="hidden md:block mt-4 overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-[11px] text-slate-500">
                          <th className="py-2 pr-3">Custodian</th>
                          <th className="py-2 px-2 text-right">Assets</th>
                          <th className="py-2 px-2 text-right">Unsigned</th>
                          <th className="py-2 px-2 text-right">Overdue</th>
                          <th className="py-2 pl-2 text-right">Value</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {data.assetsByCustodian.map((c) => (
                          <tr key={c.custodianName}>
                            <td className="py-2.5 pr-3">
                              <div className="font-medium text-slate-900">{c.custodianName}</div>
                              {c.custodianEmail && (
                                <div className="text-[11px] text-slate-500">{c.custodianEmail}</div>
                              )}
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono tabular-nums font-semibold text-[#0F1E36]">
                              {c.assetCount}
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono tabular-nums text-amber-700">
                              {c.unacknowledgedCount}
                            </td>
                            <td
                              className={`py-2.5 px-2 text-right font-mono tabular-nums font-semibold ${
                                c.overdueReturnsCount > 0 ? 'text-red-700' : 'text-slate-500'
                              }`}
                            >
                              {c.overdueReturnsCount}
                            </td>
                            <td className="py-2.5 pl-2 text-right font-mono tabular-nums text-slate-800">
                              {formatMoney(c.totalValue, currency)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </section>

            {/* Audit Campaign Progress */}
            <section className="bg-white border border-slate-200 rounded-lg p-6">
              <h2 className="text-sm font-semibold text-[#0F1E36]">Audit Campaign Progress</h2>
              {data.auditProgress.length === 0 ? (
                <p className="mt-4 text-xs text-slate-500">
                  No physical audit campaigns launched yet.
                </p>
              ) : (
                <div className="mt-4 space-y-3">
                  {data.auditProgress.map((camp) => (
                    <div
                      key={camp.id}
                      className="border border-slate-200 rounded p-3 text-xs space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-medium text-slate-900 truncate">
                          <span className="font-mono font-bold text-[#0F1E36]">
                            {camp.campaignCode}
                          </span>{' '}
                          · {camp.title}
                        </div>
                        <span className="font-mono font-semibold text-teal-700">
                          {camp.completionPercent}%
                        </span>
                      </div>
                      <div className="h-1.5 w-full bg-slate-100 rounded overflow-hidden">
                        <div
                          className="h-full bg-teal-600"
                          style={{ width: `${camp.completionPercent}%` }}
                        />
                      </div>
                      <div className="flex justify-between text-[11px] text-slate-500">
                        <span>
                          {camp.verifiedAssetsCount}/{camp.totalTargetAssets} verified ·{' '}
                          {camp.discrepancyCount} discrepancies
                        </span>
                        <span className="font-mono">Due {camp.dueDate}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Overdue Returns & Pending Handovers */}
            <section className="bg-white border border-slate-200 rounded-lg p-6">
              <h2 className="text-sm font-semibold text-[#0F1E36]">
                Overdue Returns & Pending Handovers
              </h2>
              {data.overdueReturns.length === 0 && data.pendingHandovers.length === 0 ? (
                <p className="mt-4 text-xs text-slate-500">
                  No overdue returns or unacknowledged handovers.
                </p>
              ) : (
                <div className="mt-4 divide-y divide-slate-100 max-h-72 overflow-y-auto text-xs">
                  {data.overdueReturns.map((r) => (
                    <div key={`overdue-${r.id}`} className="py-2.5 flex justify-between gap-3">
                      <div>
                        <div className="font-semibold text-red-700">
                          OVERDUE: {r.assetCode} — {r.assetName}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Custodian: {r.custodianName} ({r.assignmentCode})
                        </div>
                      </div>
                      <div className="font-mono text-red-700 font-bold shrink-0">
                        Due {r.expectedReturnDate}
                      </div>
                    </div>
                  ))}
                  {data.pendingHandovers.map((r) => (
                    <div key={`ack-${r.id}`} className="py-2.5 flex justify-between gap-3">
                      <div>
                        <div className="font-medium text-amber-800">
                          UNSIGNED HANDOVER: {r.assetCode} — {r.assetName}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Custodian: {r.custodianName} ({r.assignmentCode})
                        </div>
                      </div>
                      <div className="font-mono text-slate-500 shrink-0">{r.assignedDate}</div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Outstanding Findings & Missing Assets */}
            <section className="bg-white border border-slate-200 rounded-lg p-6">
              <h2 className="text-sm font-semibold text-[#0F1E36]">
                Outstanding Findings & Missing Assets
              </h2>
              {data.outstandingFindings.length === 0 && data.missingAssets.length === 0 ? (
                <p className="mt-4 text-xs text-slate-500">
                  Zero open audit findings or missing assets.
                </p>
              ) : (
                <div className="mt-4 divide-y divide-slate-100 max-h-72 overflow-y-auto text-xs">
                  {data.missingAssets.map((m) => (
                    <div key={`missing-${m.id}`} className="py-2.5 flex justify-between gap-3">
                      <div>
                        <div className="font-bold text-red-700">
                          MISSING ASSET: {m.assetCode} — {m.name}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Last custodian: {m.custodianName || 'Unassigned'}
                        </div>
                      </div>
                      <span className="font-mono text-red-700 shrink-0">MISSING</span>
                    </div>
                  ))}
                  {data.outstandingFindings.map((f) => (
                    <div key={`fnd-${f.id}`} className="py-2.5 flex justify-between gap-3">
                      <div>
                        <div className="font-medium text-slate-900">
                          <span className="font-mono font-semibold text-[#0F1E36]">
                            {f.findingCode}
                          </span>{' '}
                          · {f.title}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {f.assetCode || 'Unregistered'} · Owner: {f.assignedToName || 'Unassigned'}
                        </div>
                      </div>
                      <span className="font-semibold uppercase text-amber-700 shrink-0">
                        {f.severity}
                      </span>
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
