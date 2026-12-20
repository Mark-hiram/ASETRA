import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Download, FileText, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { exportDashboardSummaryCsv, exportDashboardSummaryPdf } from '../lib/exports';
import { ASSET_STATUSES, hasPermission } from '../shared/asetra';
import type { DashboardPayload } from '../types/client';

interface DashboardViewProps {
  onOpenAssets: () => void;
  onOpenRegisterAsset: () => void;
  onSelectAssetId: (assetId: number) => void;
  onOpenStructure: () => void;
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

export const DashboardView: React.FC<DashboardViewProps> = ({
  onOpenAssets,
  onOpenRegisterAsset,
  onSelectAssetId,
  onOpenStructure,
}) => {
  const { activeOrg, getToken } = useAuth();
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    if (!activeOrg) return;
    setLoading(true);
    setError(null);
    setExportError(null);
    try {
      const token = await getToken();
      const res = await apiRequest<DashboardPayload>('/api/dashboard', {
        token,
        organisationId: activeOrg.organisation.id,
      });
      setData(res);
    } catch (err: any) {
      setError(err?.message || 'Unable to load dashboard metrics.');
    } finally {
      setLoading(false);
    }
  }, [activeOrg, getToken]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  if (!activeOrg) return null;

  const canCreateAsset = hasPermission(activeOrg.role, 'assets:create');
  const currency = activeOrg.organisation.currency || 'USD';

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-28 bg-white border border-slate-200 rounded-lg animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 h-72 bg-white border border-slate-200 rounded-lg animate-pulse" />
          <div className="lg:col-span-5 h-72 bg-white border border-slate-200 rounded-lg animate-pulse" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-white border border-red-200 rounded-lg p-6">
        <p className="text-sm font-medium text-red-800">{error}</p>
        <button
          type="button"
          onClick={loadDashboard}
          className="mt-3 min-h-[44px] sm:min-h-0 px-4 py-2 text-xs font-medium text-white bg-[#0F1E36] rounded-md cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!data) return null;

  const statusLabelMap = new Map<string, string>(ASSET_STATUSES.map((s) => [s.value, s.label]));
  const totalAssets = data.summary.totalAssets || 0;

  const handleExportCsv = () => {
    setExportError(null);
    try {
      exportDashboardSummaryCsv(data, {
        organisationName: activeOrg.organisation.name,
        currency,
      });
    } catch {
      setExportError('Unable to export the dashboard summary as CSV. Please try again.');
    }
  };

  const handleExportPdf = async () => {
    if (exportingPdf) return;
    setExportError(null);
    setExportingPdf(true);
    try {
      await exportDashboardSummaryPdf(data, {
        organisationName: activeOrg.organisation.name,
        currency,
      });
    } catch {
      setExportError('Unable to generate the dashboard PDF report. Please try again.');
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header action row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#0F1E36] tracking-tight">
            Asset Overview
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {activeOrg.organisation.name} · {data.summary.branchesCount} branches ·{' '}
            {data.summary.departmentsCount} departments · {data.summary.categoriesCount} categories
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
          <button
            type="button"
            onClick={handleExportCsv}
            className="min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            disabled={exportingPdf}
            onClick={() => void handleExportPdf()}
            className="min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#0F1E36] hover:bg-[#172b4d] rounded-md disabled:opacity-60 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{exportingPdf ? 'Generating…' : 'Export PDF'}</span>
          </button>
          <button
            type="button"
            onClick={loadDashboard}
            className="min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
          {canCreateAsset && (
            <button
              type="button"
              onClick={onOpenRegisterAsset}
              className="min-h-[44px] sm:min-h-0 flex-1 sm:flex-initial inline-flex items-center justify-center px-4 py-2 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-md transition-colors cursor-pointer"
            >
              + Register Asset
            </button>
          )}
        </div>
      </div>

      {exportError && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 text-red-800 px-4 py-2.5 rounded-md text-xs flex items-center justify-between gap-2"
        >
          <span>{exportError}</span>
          <button
            type="button"
            onClick={() => setExportError(null)}
            className="text-xs font-semibold text-red-700 hover:underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-3.5 sm:p-5">
          <div className="text-xs font-medium text-slate-500">Registered Assets</div>
          <div className="mt-1.5 sm:mt-2 text-xl sm:text-2xl font-bold text-[#0F1E36] font-mono tabular-nums">
            {data.summary.totalAssets}
          </div>
          <div className="mt-1.5 sm:mt-2 text-[11px] sm:text-xs text-slate-500">
            Across {data.summary.categoriesCount} active categories
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-3.5 sm:p-5">
          <div className="text-xs font-medium text-slate-500">Active & In Use</div>
          <div className="mt-1.5 sm:mt-2 text-xl sm:text-2xl font-bold text-emerald-700 font-mono tabular-nums">
            {data.summary.activeAssets}
          </div>
          <div className="mt-1.5 sm:mt-2 text-[11px] sm:text-xs text-slate-500">
            {totalAssets > 0
              ? `${Math.round((data.summary.activeAssets / totalAssets) * 100)}% operational availability`
              : 'No assets registered yet'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-3.5 sm:p-5">
          <div className="text-xs font-medium text-slate-500">Maintenance / Attention</div>
          <div className="mt-1.5 sm:mt-2 text-xl sm:text-2xl font-bold text-amber-700 font-mono tabular-nums">
            {data.summary.maintenanceOrAttention}
          </div>
          <div className="mt-1.5 sm:mt-2 text-[11px] sm:text-xs text-slate-500">
            In maintenance, missing, poor, or damaged
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-3.5 sm:p-5">
          <div className="text-xs font-medium text-slate-500">Total Acquisition Value</div>
          <div className="mt-1.5 sm:mt-2 text-lg sm:text-2xl font-bold text-[#0F1E36] font-mono tabular-nums truncate">
            {formatMoney(data.summary.totalValue, currency)}
          </div>
          <div className="mt-1.5 sm:mt-2 text-[11px] sm:text-xs text-slate-500">
            Recorded purchase cost ({currency})
          </div>
        </div>
      </div>

      {totalAssets === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-6 sm:p-8 text-center">
          <h2 className="text-base font-semibold text-[#0F1E36]">
            Your asset register is ready
          </h2>
          <p className="mt-1.5 text-sm text-slate-600 max-w-md mx-auto">
            Register your first physical asset to generate a unique Asset ID and printable QR tag, or
            configure additional branches and departments first.
          </p>
          <div className="mt-5 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3">
            {canCreateAsset && (
              <button
                type="button"
                onClick={onOpenRegisterAsset}
                className="min-h-[44px] sm:min-h-0 px-4 py-2 text-sm font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-md cursor-pointer"
              >
                Register First Asset
              </button>
            )}
            <button
              type="button"
              onClick={onOpenStructure}
              className="min-h-[44px] sm:min-h-0 px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              Manage Branches & Departments
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Category Breakdown */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-4 sm:p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-[#0F1E36]">Assets by Category</h2>
              <button
                type="button"
                onClick={onOpenAssets}
                className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1 px-1 text-xs font-medium text-teal-700 hover:text-teal-800 cursor-pointer"
              >
                <span>Open Register</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="mt-4 space-y-4">
              {data.categoryBreakdown.map((cat) => {
                const pct = totalAssets > 0 ? Math.round((cat.count / totalAssets) * 100) : 0;
                return (
                  <div key={cat.id}>
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className="font-medium text-slate-800">
                        {cat.name} <span className="text-slate-400 font-mono">({cat.code})</span>
                      </span>
                      <span className="font-mono tabular-nums text-slate-600">
                        {cat.count} · {formatMoney(cat.value, currency)}
                      </span>
                    </div>
                    <div className="h-2 bg-slate-100 rounded-sm overflow-hidden">
                      <div
                        className="h-full bg-[#0F1E36]"
                        style={{ width: `${Math.max(pct, cat.count > 0 ? 4 : 0)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Status Distribution */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-6">
            <div className="pb-4 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-[#0F1E36]">Status Distribution</h2>
            </div>
            <div className="mt-4 divide-y divide-slate-100">
              {Object.entries(data.statusBreakdown).map(([status, count]) => (
                <div key={status} className="py-2.5 flex items-center justify-between text-sm">
                  <span className="text-slate-700">{statusLabelMap.get(status) || status}</span>
                  <span className="font-mono tabular-nums font-semibold text-[#0F1E36]">
                    {count}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Recent Lifecycle Activity */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-6">
            <div className="pb-4 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-[#0F1E36]">Recent Asset Activity</h2>
            </div>
            {data.recentEvents.length === 0 ? (
              <p className="mt-4 text-xs text-slate-500">No lifecycle events recorded yet.</p>
            ) : (
              <div className="mt-3 divide-y divide-slate-100">
                {data.recentEvents.map((ev) => (
                  <div key={ev.id} className="py-3 flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => onSelectAssetId(ev.assetId)}
                        className="min-h-[44px] sm:min-h-0 inline-flex items-center text-xs font-mono font-semibold text-teal-700 hover:underline cursor-pointer"
                      >
                        {ev.assetCode}
                      </button>
                      <span className="text-xs text-slate-500 mx-1.5">·</span>
                      <span className="text-xs font-medium text-slate-800">{ev.assetName}</span>
                      <p className="text-xs text-slate-600 mt-0.5">{ev.summary}</p>
                    </div>
                    <div className="text-right shrink-0 text-[11px] text-slate-400 font-mono tabular-nums">
                      <div>{new Date(ev.createdAt).toLocaleDateString()}</div>
                      <div className="truncate max-w-[120px] font-sans">{ev.actorName}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Warranty Expiry Watchlist */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-6">
            <div className="pb-4 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-[#0F1E36]">
                Warranty Expiry Watchlist (90 Days)
              </h2>
            </div>
            {data.expiringWarranties.length === 0 ? (
              <p className="mt-4 text-xs text-slate-500">
                No registered assets have warranties expiring within the next 90 days.
              </p>
            ) : (
              <div className="mt-3 divide-y divide-slate-100">
                {data.expiringWarranties.map((item) => (
                  <div key={item.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => onSelectAssetId(item.id)}
                        className="min-h-[44px] sm:min-h-0 inline-flex items-center text-xs font-mono font-semibold text-teal-700 hover:underline cursor-pointer"
                      >
                        {item.assetCode}
                      </button>
                      <div className="text-xs font-medium text-slate-800 truncate">{item.name}</div>
                    </div>
                    <div className="text-right shrink-0 text-xs font-mono tabular-nums">
                      <div
                        className={
                          item.daysRemaining < 0 ? 'text-red-700 font-semibold' : 'text-amber-700 font-semibold'
                        }
                      >
                        {item.daysRemaining < 0
                          ? `Expired (${Math.abs(item.daysRemaining)}d ago)`
                          : `${item.daysRemaining}d left`}
                      </div>
                      <div className="text-[11px] text-slate-400">{item.warrantyExpiryDate}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
