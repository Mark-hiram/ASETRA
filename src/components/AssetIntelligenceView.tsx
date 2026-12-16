import React, { useCallback, useEffect, useState } from 'react';
import { Activity, AlertCircle, CheckCircle2, Info, ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import type { AssetIntelligencePayload } from '../types/client';

export const AssetIntelligenceView: React.FC = () => {
  const { activeOrg, getToken } = useAuth();
  const [data, setData] = useState<AssetIntelligencePayload | null>(null);
  const [bandFilter, setBandFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!activeOrg) return;
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const res = await apiRequest<AssetIntelligencePayload>('/api/finance/intelligence', {
        token,
        organisationId: activeOrg.organisation.id,
      });
      setData(res);
    } catch (err: any) {
      setError(err?.message || 'Failed to compute asset intelligence.');
    } finally {
      setLoading(false);
    }
  }, [activeOrg, getToken]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const currency = data?.currency || activeOrg?.organisation.currency || 'USD';
  const fmt = (n: number) =>
    `${currency} ${n.toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  const items =
    data?.items.filter((item) =>
      bandFilter === 'all'
        ? true
        : bandFilter === 'replacement'
        ? item.health.recommendation === 'review_for_replacement'
        : item.health.statusBand === bandFilter
    ) ?? [];

  const bandStyle = (band: string) => {
    if (band === 'healthy') return 'bg-emerald-100 text-emerald-800';
    if (band === 'monitor') return 'bg-sky-100 text-sky-800';
    if (band === 'at_risk') return 'bg-amber-100 text-amber-800';
    return 'bg-red-100 text-red-800';
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[#0F1E36] font-display">
          Asset Health Scoring & Replacement Intelligence
        </h1>
        <p className="text-xs text-slate-600 mt-0.5">
          Transparent rule-based health scores derived directly from recorded condition, useful life age, fault history, repair cost vs acquisition value, downtime, and maintenance compliance.
        </p>
      </div>

      <div className="bg-slate-100 border border-slate-200 rounded-lg px-4 py-3 flex items-start gap-2.5 text-xs text-slate-700">
        <Info className="w-4 h-4 text-[#0F1E36] shrink-0 mt-0.5" />
        <div>
          <span className="font-semibold text-[#0F1E36]">Advisory Recommendations Only:</span>{' '}
          Replacement flags highlight assets that meet configured repair-to-cost thresholds or end-of-life criteria. ASETRA never automatically disposes, retires, or writes off any asset without human review and approval.
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-md text-xs">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
          Evaluating asset portfolio health…
        </div>
      ) : data ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs text-slate-500">Portfolio Avg Health</div>
              <div className="mt-1.5 text-2xl font-bold font-mono text-[#0F1E36]">
                {data.summary.averageHealthScore}/100
              </div>
              <div className="text-[11px] text-slate-500">
                {data.summary.totalEvaluated} assets evaluated
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs text-slate-500">Healthy (80–100)</div>
              <div className="mt-1.5 text-2xl font-bold font-mono text-emerald-700">
                {data.summary.healthyCount}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs text-slate-500">Monitor (60–79)</div>
              <div className="mt-1.5 text-2xl font-bold font-mono text-sky-700">
                {data.summary.monitorCount}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs text-slate-500">At Risk (40–59)</div>
              <div className="mt-1.5 text-2xl font-bold font-mono text-amber-700">
                {data.summary.atRiskCount}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs text-slate-500">Replacement Review</div>
              <div className="mt-1.5 text-2xl font-bold font-mono text-red-700">
                {data.summary.replacementReviewCount}
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#0F1E36]">
              <Activity className="w-4 h-4 text-teal-600" />
              <span>Asset Explainable Health Breakdown ({items.length})</span>
            </div>
            <select
              value={bandFilter}
              onChange={(e) => setBandFilter(e.target.value)}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-3 py-1.5 text-xs border border-slate-300 rounded-md"
            >
              <option value="all">All Assets</option>
              <option value="replacement">Replacement Review Candidates</option>
              <option value="critical">Critical (&lt;40)</option>
              <option value="at_risk">At Risk (40–59)</option>
              <option value="monitor">Monitor (60–79)</option>
              <option value="healthy">Healthy (80–100)</option>
            </select>
          </div>

          <div className="grid grid-cols-1 gap-4">
            {items.map((item) => (
              <div
                key={item.assetId}
                className="bg-white border border-slate-200 rounded-lg p-4 space-y-3"
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-sm text-[#0F1E36]">
                        {item.assetCode}
                      </span>
                      <span className="font-semibold text-sm text-slate-800">
                        {item.assetName}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${bandStyle(
                          item.health.statusBand
                        )}`}
                      >
                        {item.health.statusBand.replace('_', ' ')}
                      </span>
                      {item.health.recommendation === 'review_for_replacement' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-red-600 text-white">
                          <ShieldAlert className="w-3 h-3" />
                          <span>Replacement Review Advised</span>
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {item.categoryName || 'General'} · {item.branchName || 'Unassigned'} ·
                      Condition: <span className="capitalize">{item.condition}</span> · Age Used:{' '}
                      {item.health.ageUsedPercent}% · Faults: {item.faultCount} · Downtime:{' '}
                      {item.totalDowntimeHours}h
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 sm:gap-4 shrink-0">
                    <div className="text-left sm:text-right text-xs">
                      <div className="text-slate-500">Repair / Purchase</div>
                      <div className="font-mono font-semibold text-[#0F1E36] break-words">
                        {fmt(item.totalMaintenanceCost)} / {fmt(item.purchaseCost)}
                        {item.health.repairToCostPercent !== null && (
                          <span className="ml-1 text-slate-500">
                            ({item.health.repairToCostPercent}%)
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="text-center px-3 py-1.5 rounded bg-slate-100 border border-slate-200 min-w-[74px]">
                      <div className="text-lg font-bold font-mono text-[#0F1E36]">
                        {item.health.healthScore}
                      </div>
                      <div className="text-[10px] text-slate-500">Score / 100</div>
                    </div>
                  </div>
                </div>

                {/* 6 Explainable Factors */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-[11px]">
                  {[
                    { label: 'Condition', pts: item.health.factors.conditionPoints, max: 25 },
                    { label: 'Useful Life', pts: item.health.factors.agePoints, max: 20 },
                    { label: 'Faults', pts: item.health.factors.faultFrequencyPoints, max: 20 },
                    { label: 'Repair Cost', pts: item.health.factors.repairCostPoints, max: 15 },
                    { label: 'Downtime', pts: item.health.factors.downtimePoints, max: 10 },
                    { label: 'Compliance', pts: item.health.factors.compliancePoints, max: 10 },
                  ].map((f) => (
                    <div key={f.label} className="bg-slate-50 border border-slate-200 rounded p-2">
                      <div className="flex justify-between text-slate-600">
                        <span>{f.label}</span>
                        <span className="font-mono font-semibold">
                          {f.pts}/{f.max}
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 bg-slate-200 rounded overflow-hidden">
                        <div
                          className="h-full bg-teal-600"
                          style={{ width: `${Math.round((f.pts / f.max) * 100)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs pt-1">
                  <div className="space-y-1">
                    {item.health.reasons.map((r, i) => (
                      <div key={i} className="flex items-start gap-1.5 text-slate-700">
                        {item.health.statusBand === 'healthy' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        ) : (
                          <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                        )}
                        <span>{r}</span>
                      </div>
                    ))}
                    {item.health.missingDataWarnings.map((w, i) => (
                      <div key={i} className="text-[11px] text-slate-400 pl-5">
                        Note: {w}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ))}
            {items.length === 0 && (
              <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-400">
                No assets match the selected health band.
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
};
