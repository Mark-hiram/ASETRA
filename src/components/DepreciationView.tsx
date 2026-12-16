import React, { useCallback, useEffect, useState } from 'react';
import { Calculator, History, Play } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { hasPermission } from '../shared/asetra';
import type { AssetValuationSummary, DepreciationEntryRecord } from '../types/client';
import { MobileRecordCard } from './MobilePrimitives';

export const DepreciationView: React.FC = () => {
  const { activeOrg, getToken } = useAuth();
  const [currency, setCurrency] = useState('USD');
  const [valuations, setValuations] = useState<AssetValuationSummary[]>([]);
  const [entries, setEntries] = useState<
    Array<{
      entry: DepreciationEntryRecord;
      assetCode: string | null;
      assetName: string | null;
    }>
  >([]);
  const [asOfDate, setAsOfDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [runNotes, setRunNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const canManage = hasPermission(activeOrg?.role, 'finance:manage');

  const loadData = useCallback(async () => {
    if (!activeOrg) return;
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const res = await apiRequest<{
        currency: string;
        valuations: AssetValuationSummary[];
        entries: Array<{
          entry: DepreciationEntryRecord;
          assetCode: string | null;
          assetName: string | null;
        }>;
      }>('/api/finance/depreciation', {
        token,
        organisationId: activeOrg.organisation.id,
      });
      setCurrency(res.currency);
      setValuations(res.valuations);
      setEntries(res.entries);
    } catch (err: any) {
      setError(err?.message || 'Failed to load depreciation register.');
    } finally {
      setLoading(false);
    }
  }, [activeOrg, getToken]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleRunDepreciation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg) return;
    setRunning(true);
    setError(null);
    setMessage(null);
    try {
      const token = await getToken();
      const res = await apiRequest<{ createdCount: number }>('/api/finance/depreciation/run', {
        method: 'POST',
        token,
        organisationId: activeOrg.organisation.id,
        body: { asOfDate, notes: runNotes },
      });
      setMessage(
        `Recorded ${res.createdCount} estimated depreciation snapshot(s) as of ${asOfDate}.`
      );
      setRunNotes('');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to record depreciation snapshot.');
    } finally {
      setRunning(false);
    }
  };

  const fmt = (n: number | string) =>
    `${currency} ${(Number(n) || 0).toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#0F1E36] font-display">
            Depreciation Schedules & Valuation History
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Straight-line and 200% reducing-balance estimates compared against formally approved accounting snapshots.
          </p>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-md text-xs">
          {error}
        </div>
      )}
      {message && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-md text-xs">
          {message}
        </div>
      )}

      {canManage && (
        <form
          onSubmit={handleRunDepreciation}
          className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col md:flex-row md:items-end gap-3"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-[#0F1E36] md:pb-2">
            <Calculator className="w-4 h-4 text-teal-600" />
            <span>Record Period Snapshot</span>
          </div>
          <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-slate-600 mb-1">Calculation As-Of Date</label>
              <input
                type="date"
                required
                value={asOfDate}
                onChange={(e) => setAsOfDate(e.target.value)}
                className="w-full px-3 py-1.5 border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-slate-600 mb-1">Batch Note</label>
              <input
                type="text"
                value={runNotes}
                onChange={(e) => setRunNotes(e.target.value)}
                placeholder="Monthly close estimate"
                className="w-full px-3 py-1.5 border border-slate-300 rounded-md"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={running}
            className="w-full md:w-auto min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold bg-teal-600 text-white rounded-md hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{running ? 'Running…' : 'Record Estimated Snapshot'}</span>
          </button>
        </form>
      )}

      {/* Current Asset Depreciation Schedule */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50">
          <h2 className="text-xs font-semibold text-[#0F1E36]">
            Live Asset Depreciation Schedule (Estimated vs Approved)
          </h2>
        </div>
        {loading ? (
          <div className="p-6 text-center text-xs text-slate-500">Loading schedule…</div>
        ) : (
          <>
            <div className="md:hidden divide-y divide-slate-100">
              {valuations.map((v) => (
                <MobileRecordCard
                  key={v.asset.id}
                  code={v.asset.assetCode}
                  title={v.asset.name}
                  subtitle={`${v.depreciation.method.replace('_', ' ')} · ${v.depreciation.usefulLifeYears} yrs`}
                  summaryFields={[
                    { label: 'Estimated NBV', value: fmt(v.depreciation.estimatedBookValue) },
                    {
                      label: 'Approved NBV',
                      value:
                        v.approvedBookValue !== null ? fmt(v.approvedBookValue) : 'Not approved',
                    },
                  ]}
                  detailFields={[
                    {
                      label: 'Elapsed',
                      value: `${v.depreciation.elapsedMonths}/${v.depreciation.usefulLifeMonths} mo`,
                    },
                    { label: 'Annual Charge', value: fmt(v.depreciation.annualDepreciation) },
                    {
                      label: 'Accum. Dep.',
                      value: fmt(v.depreciation.accumulatedDepreciation),
                    },
                    { label: 'Residual', value: fmt(v.depreciation.residualValue) },
                  ]}
                />
              ))}
              {valuations.length === 0 && (
                <div className="px-4 py-6 text-center text-xs text-slate-500">
                  No assets available for depreciation calculation.
                </div>
              )}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-medium">Asset</th>
                    <th className="text-left px-3 py-2.5 font-medium">Method & Life</th>
                    <th className="text-right px-3 py-2.5 font-medium">Elapsed</th>
                    <th className="text-right px-3 py-2.5 font-medium">Annual Charge</th>
                    <th className="text-right px-3 py-2.5 font-medium">Accum. Dep.</th>
                    <th className="text-right px-3 py-2.5 font-medium">Estimated NBV</th>
                    <th className="text-right px-4 py-2.5 font-medium">Approved NBV</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {valuations.map((v) => (
                    <tr key={v.asset.id}>
                      <td className="px-4 py-2.5">
                        <div className="font-mono font-semibold text-[#0F1E36]">
                          {v.asset.assetCode}
                        </div>
                        <div className="text-slate-700">{v.asset.name}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="capitalize text-slate-800">
                          {v.depreciation.method.replace('_', ' ')}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {v.depreciation.usefulLifeYears} yrs · Residual:{' '}
                          {fmt(v.depreciation.residualValue)}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono">
                        {v.depreciation.elapsedMonths}/{v.depreciation.usefulLifeMonths} mo
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono">
                        {fmt(v.depreciation.annualDepreciation)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-amber-700">
                        {fmt(v.depreciation.accumulatedDepreciation)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold text-teal-700">
                        {fmt(v.depreciation.estimatedBookValue)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono">
                        {v.approvedBookValue !== null ? (
                          <span className="font-semibold text-emerald-700">
                            {fmt(v.approvedBookValue)}
                          </span>
                        ) : (
                          <span className="text-slate-400">Not approved</span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {valuations.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-6 text-center text-slate-400">
                        No assets available for depreciation calculation.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Historical Snapshot Ledger */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center gap-2">
          <History className="w-4 h-4 text-[#0F1E36]" />
          <h2 className="text-xs font-semibold text-[#0F1E36]">
            Historical Depreciation & Approved Valuation Snapshots
          </h2>
        </div>
        <div className="md:hidden divide-y divide-slate-100">
          {entries.map(({ entry, assetCode, assetName }) => (
            <MobileRecordCard
              key={entry.id}
              code={entry.periodDate}
              title={assetCode || 'Asset'}
              subtitle={assetName || undefined}
              badge={
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                    entry.basisType === 'approved'
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {entry.basisType}
                </span>
              }
              summaryFields={[
                { label: 'Expense', value: fmt(entry.depreciationExpense) },
                { label: 'Closing NBV', value: fmt(entry.closingBookValue) },
              ]}
              detailFields={[{ label: 'Recorded By', value: entry.recordedByName || 'System' }]}
            />
          ))}
          {entries.length === 0 && (
            <div className="px-4 py-6 text-center text-xs text-slate-500">
              No depreciation snapshots recorded yet. Run a period snapshot above to begin historical tracking.
            </div>
          )}
        </div>
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
              <tr>
                <th className="text-left px-4 py-2.5 font-medium">Period Date</th>
                <th className="text-left px-3 py-2.5 font-medium">Asset</th>
                <th className="text-left px-3 py-2.5 font-medium">Basis</th>
                <th className="text-right px-3 py-2.5 font-medium">Expense</th>
                <th className="text-right px-3 py-2.5 font-medium">Closing NBV</th>
                <th className="text-left px-4 py-2.5 font-medium">Recorded By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {entries.map(({ entry, assetCode, assetName }) => (
                <tr key={entry.id}>
                  <td className="px-4 py-2 font-mono">{entry.periodDate}</td>
                  <td className="px-3 py-2">
                    <span className="font-mono font-medium text-[#0F1E36]">{assetCode}</span>{' '}
                    <span className="text-slate-600">{assetName}</span>
                  </td>
                  <td className="px-3 py-2">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                        entry.basisType === 'approved'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {entry.basisType}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right font-mono">
                    {fmt(entry.depreciationExpense)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono font-semibold">
                    {fmt(entry.closingBookValue)}
                  </td>
                  <td className="px-4 py-2 text-slate-600">
                    {entry.recordedByName || 'System'}
                  </td>
                </tr>
              ))}
              {entries.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-400">
                    No depreciation snapshots recorded yet. Run a period snapshot above to begin historical tracking.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
