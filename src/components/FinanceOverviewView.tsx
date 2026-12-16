import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Coins,
  FileSpreadsheet,
  Info,
  Lock,
  ShieldCheck,
  TrendingDown,
  Unlock,
  Wrench,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { MobileRecordCard, ResponsiveModal } from './MobilePrimitives';
import {
  ACQUISITION_METHODS,
  DEPRECIATION_METHODS,
  FUNDING_SOURCES,
  hasPermission,
} from '../shared/asetra';
import type {
  AssetValuationSummary,
  FinanceOverviewPayload,
  SupplierDirectoryRow,
} from '../types/client';

interface Props {
  mode: 'overview' | 'valuation';
  onOpenAsset?: (assetId: number) => void;
  onOpenReports?: () => void;
}

export const FinanceOverviewView: React.FC<Props> = ({
  mode,
  onOpenReports,
}) => {
  const { activeOrg, getToken } = useAuth();
  const [data, setData] = useState<FinanceOverviewPayload | null>(null);
  const [suppliers, setSuppliers] = useState<SupplierDirectoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [editTarget, setEditTarget] = useState<AssetValuationSummary | null>(null);
  const [approveTarget, setApproveTarget] = useState<AssetValuationSummary | null>(null);
  const [saving, setSaving] = useState(false);

  const [profileForm, setProfileForm] = useState({
    supplierId: '',
    fundingSource: 'capex',
    acquisitionMethod: 'purchase',
    purchaseReference: '',
    invoiceUrl: '',
    usefulLifeYears: '5',
    residualValue: '0.00',
    depreciationStartDate: '',
    depreciationMethod: 'straight_line',
    replacementThresholdPercent: '65',
    notes: '',
  });

  const [approveForm, setApproveForm] = useState({
    approvedBookValue: '0.00',
    approvedBookValueDate: new Date().toISOString().slice(0, 10),
    lockRecord: true,
    notes: '',
  });

  const canManage = hasPermission(activeOrg?.role, 'finance:manage');
  const canApprove = hasPermission(activeOrg?.role, 'finance:approve');
  const canExport = hasPermission(activeOrg?.role, 'reports:financial');

  const loadData = useCallback(async () => {
    if (!activeOrg) return;
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const [overviewRes, suppliersRes] = await Promise.all([
        apiRequest<FinanceOverviewPayload>('/api/finance/overview', {
          token,
          organisationId: activeOrg.organisation.id,
        }),
        apiRequest<{ suppliers: SupplierDirectoryRow[] }>('/api/finance/suppliers', {
          token,
          organisationId: activeOrg.organisation.id,
        }),
      ]);
      setData(overviewRes);
      setSuppliers(suppliersRes.suppliers);
    } catch (err: any) {
      setError(err?.message || 'Failed to load financial overview.');
    } finally {
      setLoading(false);
    }
  }, [activeOrg, getToken]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const formatMoney = (val: number) =>
    `${data?.currency || activeOrg?.organisation.currency || 'USD'} ${val.toLocaleString(
      undefined,
      { minimumFractionDigits: 2, maximumFractionDigits: 2 }
    )}`;

  const openProfileEditor = (row: AssetValuationSummary) => {
    setEditTarget(row);
    setProfileForm({
      supplierId: row.financial?.supplierId ? String(row.financial.supplierId) : '',
      fundingSource: row.financial?.fundingSource || 'capex',
      acquisitionMethod: row.financial?.acquisitionMethod || 'purchase',
      purchaseReference: row.financial?.purchaseReference || '',
      invoiceUrl: row.financial?.invoiceUrl || '',
      usefulLifeYears: String(row.depreciation.usefulLifeYears),
      residualValue: row.depreciation.residualValue.toFixed(2),
      depreciationStartDate:
        row.financial?.depreciationStartDate || row.asset.purchaseDate || '',
      depreciationMethod: row.depreciation.method,
      replacementThresholdPercent: String(row.financial?.replacementThresholdPercent ?? 65),
      notes: row.financial?.notes || '',
    });
  };

  const openApproveModal = (row: AssetValuationSummary) => {
    setApproveTarget(row);
    setApproveForm({
      approvedBookValue: (
        row.approvedBookValue ?? row.depreciation.estimatedBookValue
      ).toFixed(2),
      approvedBookValueDate: new Date().toISOString().slice(0, 10),
      lockRecord: true,
      notes: '',
    });
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg || !editTarget) return;
    setSaving(true);
    setError(null);
    try {
      const token = await getToken();
      await apiRequest(`/api/finance/assets/${editTarget.asset.id}`, {
        method: 'PUT',
        token,
        organisationId: activeOrg.organisation.id,
        body: {
          supplierId: profileForm.supplierId ? Number(profileForm.supplierId) : null,
          fundingSource: profileForm.fundingSource,
          acquisitionMethod: profileForm.acquisitionMethod,
          purchaseReference: profileForm.purchaseReference,
          invoiceUrl: profileForm.invoiceUrl,
          usefulLifeYears: Number(profileForm.usefulLifeYears) || 5,
          residualValue: profileForm.residualValue || '0.00',
          depreciationStartDate: profileForm.depreciationStartDate,
          depreciationMethod: profileForm.depreciationMethod,
          replacementThresholdPercent: Number(profileForm.replacementThresholdPercent) || 65,
          notes: profileForm.notes,
        },
      });
      setEditTarget(null);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to save asset financial metadata.');
    } finally {
      setSaving(false);
    }
  };

  const handleApproveValuation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg || !approveTarget) return;
    setSaving(true);
    setError(null);
    try {
      const token = await getToken();
      await apiRequest(`/api/finance/assets/${approveTarget.asset.id}/approve-valuation`, {
        method: 'POST',
        token,
        organisationId: activeOrg.organisation.id,
        body: approveForm,
      });
      setApproveTarget(null);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to approve asset valuation.');
    } finally {
      setSaving(false);
    }
  };

  const handleUnlock = async (assetId: number) => {
    if (!activeOrg) return;
    setError(null);
    try {
      const token = await getToken();
      await apiRequest(`/api/finance/assets/${assetId}/unlock`, {
        method: 'POST',
        token,
        organisationId: activeOrg.organisation.id,
      });
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to unlock financial record.');
    }
  };

  const filteredValuations =
    data?.valuations.filter((v) => {
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        v.asset.assetCode.toLowerCase().includes(q) ||
        v.asset.name.toLowerCase().includes(q) ||
        (v.categoryName || '').toLowerCase().includes(q) ||
        (v.supplierName || '').toLowerCase().includes(q)
      );
    }) ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#0F1E36] font-display">
            {mode === 'overview'
              ? 'Financial Overview & Cost Governance'
              : 'Asset Valuation & Acquisition Profiles'}
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Track acquisition cost, estimated vs approved accounting book values, lifecycle cost, and funding metadata.
          </p>
        </div>
        {canExport && onOpenReports && (
          <button
            type="button"
            onClick={onOpenReports}
            className="min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#0F1E36] text-white rounded-md hover:bg-[#172b4d] cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Financial Reports & Exports</span>
          </button>
        )}
      </div>

      {/* Accounting Scope Disclosure */}
      <div className="bg-slate-100 border border-slate-200 rounded-lg px-4 py-3 flex items-start gap-2.5 text-xs text-slate-700">
        <Info className="w-4 h-4 text-[#0F1E36] shrink-0 mt-0.5" />
        <div>
          <span className="font-semibold text-[#0F1E36]">Financial Governance Notice:</span>{' '}
          Estimated book values are calculated from configured depreciation schedules for operational planning. Officially signed-off values are stored separately as <span className="font-semibold">Approved Book Value</span>. ASETRA provides asset financial tracking and does not replace a full statutory general ledger accounting system.
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-md text-xs">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
          Loading financial portfolio…
        </div>
      ) : data ? (
        <>
          {mode === 'overview' && (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>Total Acquisition Cost</span>
                    <Coins className="w-4 h-4 text-[#0F1E36]" />
                  </div>
                  <div className="mt-2 text-lg font-bold font-mono text-[#0F1E36]">
                    {formatMoney(data.summary.totalAcquisitionValue)}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    {data.valuations.length} registered assets
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>Estimated Net Book Value</span>
                    <TrendingDown className="w-4 h-4 text-teal-600" />
                  </div>
                  <div className="mt-2 text-lg font-bold font-mono text-teal-700">
                    {formatMoney(data.summary.totalEstimatedBookValue)}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    Accum. dep: {formatMoney(data.summary.totalAccumulatedDepreciation)}
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>Approved Valuations</span>
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  </div>
                  <div className="mt-2 text-lg font-bold font-mono text-emerald-700">
                    {formatMoney(data.summary.totalApprovedBookValue)}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    {data.summary.approvedValuationCount} formally approved asset(s)
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>Total Lifecycle Cost (TCO)</span>
                    <Wrench className="w-4 h-4 text-amber-600" />
                  </div>
                  <div className="mt-2 text-lg font-bold font-mono text-[#0F1E36]">
                    {formatMoney(data.summary.totalLifecycleCost)}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    Maint. & repair: {formatMoney(data.summary.totalMaintenanceExpenditure)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                    <h2 className="text-xs font-semibold text-[#0F1E36]">
                      Value & Maintenance Spend by Category
                    </h2>
                  </div>
                  <div className="md:hidden divide-y divide-slate-100">
                    {data.spendByCategory.map((c) => (
                      <MobileRecordCard
                        key={c.id}
                        title={c.name}
                        summaryFields={[
                          { label: 'Assets', value: c.assetCount },
                          { label: 'Acquisition', value: formatMoney(c.acquisitionValue) },
                        ]}
                        detailFields={[
                          { label: 'Maintenance Spend', value: formatMoney(c.maintenanceSpend) },
                        ]}
                      />
                    ))}
                    {data.spendByCategory.length === 0 && (
                      <div className="px-4 py-6 text-center text-xs text-slate-500">
                        No asset financial records yet.
                      </div>
                    )}
                  </div>
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="text-left px-4 py-2 font-medium">Category</th>
                          <th className="text-right px-4 py-2 font-medium">Assets</th>
                          <th className="text-right px-4 py-2 font-medium">Acquisition</th>
                          <th className="text-right px-4 py-2 font-medium">Maintenance</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {data.spendByCategory.map((c) => (
                          <tr key={c.id}>
                            <td className="px-4 py-2 font-medium text-slate-800">{c.name}</td>
                            <td className="px-4 py-2 text-right font-mono">{c.assetCount}</td>
                            <td className="px-4 py-2 text-right font-mono">
                              {formatMoney(c.acquisitionValue)}
                            </td>
                            <td className="px-4 py-2 text-right font-mono text-amber-700">
                              {formatMoney(c.maintenanceSpend)}
                            </td>
                          </tr>
                        ))}
                        {data.spendByCategory.length === 0 && (
                          <tr>
                            <td colSpan={4} className="px-4 py-6 text-center text-slate-400">
                              No asset financial records yet.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                    <h2 className="text-xs font-semibold text-[#0F1E36]">
                      Compliance & Renewal Exposure Summary
                    </h2>
                  </div>
                  <div className="p-4 grid grid-cols-2 gap-3 text-xs">
                    <div className="p-3 bg-slate-50 rounded border border-slate-200">
                      <div className="text-slate-500">Active Warranties</div>
                      <div className="mt-1 text-base font-bold font-mono text-[#0F1E36]">
                        {data.summary.activeWarrantiesCount}
                      </div>
                      <div className="text-[11px] text-amber-700">
                        {data.summary.expiringWarrantiesCount} expiring ≤ 45d ·{' '}
                        {data.summary.expiredWarrantiesCount} expired
                      </div>
                    </div>
                    <div className="p-3 bg-slate-50 rounded border border-slate-200">
                      <div className="text-slate-500">Service Contracts</div>
                      <div className="mt-1 text-base font-bold font-mono text-[#0F1E36]">
                        {data.summary.activeContractsCount}
                      </div>
                      <div className="text-[11px] text-amber-700">
                        {data.summary.expiringContractsCount} renewal(s) ≤ 45d
                      </div>
                    </div>
                    <div className="p-3 bg-slate-50 rounded border border-slate-200">
                      <div className="text-slate-500">Insurance Policies</div>
                      <div className="mt-1 text-base font-bold font-mono text-[#0F1E36]">
                        {data.summary.activePoliciesCount}
                      </div>
                      <div className="text-[11px] text-amber-700">
                        {data.summary.expiringPoliciesCount} expiring ≤ 45d
                      </div>
                    </div>
                    <div className="p-3 bg-slate-50 rounded border border-slate-200">
                      <div className="text-slate-500">Replacement Review Flags</div>
                      <div className="mt-1 text-base font-bold font-mono text-red-700">
                        {data.summary.replacementCandidateCount}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {data.summary.suppliersCount} active suppliers
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* Asset Valuation & Acquisition Ledger */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-xs font-semibold text-[#0F1E36]">
                  Asset Valuation & Lifecycle Cost Register
                </h2>
                <p className="text-[11px] text-slate-500">
                  Compare original purchase cost, estimated depreciated value, approved accounting value, and cumulative TCO.
                </p>
              </div>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search asset ID, name, supplier…"
                className="min-h-[44px] sm:min-h-0 px-3 py-1.5 text-xs border border-slate-300 rounded-md w-full sm:w-64"
              />
            </div>

            <div className="md:hidden divide-y divide-slate-100">
              {filteredValuations.map((row) => (
                <MobileRecordCard
                  key={row.asset.id}
                  code={row.asset.assetCode}
                  title={row.asset.name}
                  subtitle={`${row.categoryName || 'General'} · ${row.branchName || 'Unassigned branch'}`}
                  badge={
                    row.approvedBookValue !== null ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                        {row.isLocked && <Lock className="w-3 h-3" />}
                        Approved
                      </span>
                    ) : (
                      <span className="text-[11px] text-slate-500">Est. only</span>
                    )
                  }
                  summaryFields={[
                    { label: 'Est. Book', value: formatMoney(row.depreciation.estimatedBookValue) },
                    { label: 'Total TCO', value: formatMoney(row.totalLifecycleCost) },
                  ]}
                  detailFields={[
                    { label: 'Purchase Cost', value: formatMoney(row.depreciation.purchaseCost) },
                    {
                      label: 'Approved Book',
                      value:
                        row.approvedBookValue !== null
                          ? formatMoney(row.approvedBookValue)
                          : 'Pending approval',
                    },
                    {
                      label: 'Funding',
                      value: `${(row.financial?.fundingSource || 'capex').replace(/_/g, ' ')} · ${(row.financial?.acquisitionMethod || 'purchase').replace(/_/g, ' ')}`,
                    },
                    { label: 'Supplier', value: row.supplierName || 'No supplier linked' },
                    { label: 'Maintenance', value: formatMoney(row.maintenanceSpend) },
                    {
                      label: 'Depreciated',
                      value: `${row.depreciation.percentDepreciated}%`,
                    },
                  ]}
                  actions={
                    <>
                      {canManage && !row.isLocked && (
                        <button
                          type="button"
                          onClick={() => openProfileEditor(row)}
                          className="min-h-[44px] px-3 py-1.5 text-xs font-medium border border-slate-300 rounded hover:bg-slate-100 cursor-pointer"
                        >
                          Edit Terms
                        </button>
                      )}
                      {canApprove && row.isLocked && (
                        <button
                          type="button"
                          onClick={() => handleUnlock(row.asset.id)}
                          className="min-h-[44px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium border border-amber-300 text-amber-800 bg-amber-50 rounded hover:bg-amber-100 cursor-pointer"
                        >
                          <Unlock className="w-3.5 h-3.5" />
                          <span>Unlock</span>
                        </button>
                      )}
                      {canApprove && (
                        <button
                          type="button"
                          onClick={() => openApproveModal(row)}
                          className="min-h-[44px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-teal-600 text-white rounded hover:bg-teal-700 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Approve</span>
                        </button>
                      )}
                    </>
                  }
                />
              ))}
              {filteredValuations.length === 0 && (
                <div className="px-4 py-8 text-center text-xs text-slate-500">
                  No assets match the current filter.
                </div>
              )}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-medium">Asset</th>
                    <th className="text-left px-3 py-2.5 font-medium">Funding & Supplier</th>
                    <th className="text-right px-3 py-2.5 font-medium">Purchase Cost</th>
                    <th className="text-right px-3 py-2.5 font-medium">Estimated Book</th>
                    <th className="text-right px-3 py-2.5 font-medium">Approved Book</th>
                    <th className="text-right px-3 py-2.5 font-medium">Total TCO</th>
                    <th className="text-right px-4 py-2.5 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredValuations.map((row) => (
                    <tr key={row.asset.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5">
                        <div className="font-mono font-semibold text-[#0F1E36]">
                          {row.asset.assetCode}
                        </div>
                        <div className="text-slate-700">{row.asset.name}</div>
                        <div className="text-[11px] text-slate-400">
                          {row.categoryName || 'General'} · {row.branchName || 'Unassigned branch'}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="text-slate-700 capitalize">
                          {(row.financial?.fundingSource || 'capex').replace(/_/g, ' ')} ·{' '}
                          {(row.financial?.acquisitionMethod || 'purchase').replace(/_/g, ' ')}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {row.supplierName || 'No supplier linked'}
                          {row.financial?.purchaseReference
                            ? ` · Ref: ${row.financial.purchaseReference}`
                            : ''}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono">
                        {formatMoney(row.depreciation.purchaseCost)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono">
                        <div className="text-teal-700 font-semibold">
                          {formatMoney(row.depreciation.estimatedBookValue)}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {row.depreciation.percentDepreciated}% depreciated
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono">
                        {row.approvedBookValue !== null ? (
                          <div>
                            <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                              {row.isLocked && <Lock className="w-3 h-3" />}
                              {formatMoney(row.approvedBookValue)}
                            </span>
                            <div className="text-[10px] text-slate-400">
                              {row.financial?.approvedBookValueDate}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">Pending approval</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold text-[#0F1E36]">
                        {formatMoney(row.totalLifecycleCost)}
                        <div className="text-[10px] font-normal text-slate-500">
                          Maint: {formatMoney(row.maintenanceSpend)}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                        {canManage && !row.isLocked && (
                          <button
                            type="button"
                            onClick={() => openProfileEditor(row)}
                            className="px-2 py-1 text-[11px] font-medium border border-slate-300 rounded hover:bg-slate-100 cursor-pointer"
                          >
                            Edit Terms
                          </button>
                        )}
                        {canApprove && row.isLocked && (
                          <button
                            type="button"
                            onClick={() => handleUnlock(row.asset.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium border border-amber-300 text-amber-800 bg-amber-50 rounded hover:bg-amber-100 cursor-pointer"
                          >
                            <Unlock className="w-3 h-3" />
                            <span>Unlock</span>
                          </button>
                        )}
                        {canApprove && (
                          <button
                            type="button"
                            onClick={() => openApproveModal(row)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-teal-600 text-white rounded hover:bg-teal-700 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Approve</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {filteredValuations.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                        No assets match the current filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : null}

      {/* Edit Financial Metadata Modal */}
      {editTarget && (
        <ResponsiveModal
          onClose={() => setEditTarget(null)}
          title={`Financial & Depreciation Settings — ${editTarget.asset.assetCode}`}
          subtitle={editTarget.asset.name}
          maxWidthClass="sm:max-w-xl"
        >
          <form onSubmit={handleSaveProfile} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Supplier</label>
                <select
                  value={profileForm.supplierId}
                  onChange={(e) => setProfileForm((p) => ({ ...p, supplierId: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                >
                  <option value="">None linked</option>
                  {suppliers.map((s) => (
                    <option key={s.supplier.id} value={s.supplier.id}>
                      {s.supplier.name} ({s.supplier.supplierCode})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Funding Source</label>
                <select
                  value={profileForm.fundingSource}
                  onChange={(e) => setProfileForm((p) => ({ ...p, fundingSource: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                >
                  {FUNDING_SOURCES.map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Acquisition Method</label>
                <select
                  value={profileForm.acquisitionMethod}
                  onChange={(e) =>
                    setProfileForm((p) => ({ ...p, acquisitionMethod: e.target.value }))
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                >
                  {ACQUISITION_METHODS.map((a) => (
                    <option key={a.value} value={a.value}>
                      {a.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Purchase / PO Reference
                </label>
                <input
                  type="text"
                  value={profileForm.purchaseReference}
                  onChange={(e) =>
                    setProfileForm((p) => ({ ...p, purchaseReference: e.target.value }))
                  }
                  placeholder="PO-2026-0412"
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Depreciation Method
                </label>
                <select
                  value={profileForm.depreciationMethod}
                  onChange={(e) =>
                    setProfileForm((p) => ({ ...p, depreciationMethod: e.target.value }))
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                >
                  {DEPRECIATION_METHODS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Useful Life (Years)</label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={100}
                  value={profileForm.usefulLifeYears}
                  onChange={(e) =>
                    setProfileForm((p) => ({ ...p, usefulLifeYears: e.target.value }))
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Residual Value</label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  value={profileForm.residualValue}
                  onChange={(e) => setProfileForm((p) => ({ ...p, residualValue: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Depreciation Start Date
                </label>
                <input
                  type="date"
                  value={profileForm.depreciationStartDate}
                  onChange={(e) =>
                    setProfileForm((p) => ({ ...p, depreciationStartDate: e.target.value }))
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Repair-to-Cost Replacement Threshold (%)
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={10}
                  max={100}
                  value={profileForm.replacementThresholdPercent}
                  onChange={(e) =>
                    setProfileForm((p) => ({ ...p, replacementThresholdPercent: e.target.value }))
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Invoice URL</label>
                <input
                  type="url"
                  value={profileForm.invoiceUrl}
                  onChange={(e) => setProfileForm((p) => ({ ...p, invoiceUrl: e.target.value }))}
                  placeholder="https://..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
            </div>

            <div className="text-xs">
              <label className="block font-medium text-slate-700 mb-1">Notes</label>
              <textarea
                rows={2}
                value={profileForm.notes}
                onChange={(e) => setProfileForm((p) => ({ ...p, notes: e.target.value }))}
                className="w-full px-3 py-2 border border-slate-300 rounded-md"
              />
            </div>

            <div className="sticky bottom-0 bg-white pt-3 border-t border-slate-200 pb-safe flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="min-h-[44px] px-3.5 py-2 text-xs border border-slate-300 rounded-md cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="flex-1 sm:flex-none min-h-[44px] px-4 py-2 text-xs font-semibold bg-teal-600 text-white rounded-md hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'Saving…' : 'Save Financial Metadata'}
              </button>
            </div>
          </form>
        </ResponsiveModal>
      )}

      {/* Approve Accounting Valuation Modal */}
      {approveTarget && (
        <ResponsiveModal
          onClose={() => setApproveTarget(null)}
          title="Approve Accounting Book Value"
          subtitle={`${approveTarget.asset.assetCode} — ${approveTarget.asset.name}`}
          maxWidthClass="sm:max-w-md"
        >
          <form onSubmit={handleApproveValuation} className="space-y-4">
            <div className="bg-slate-50 border border-slate-200 rounded p-3 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-500">Purchase Cost:</span>
                <span className="font-mono font-medium">
                  {formatMoney(approveTarget.depreciation.purchaseCost)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">System Estimated Book Value:</span>
                <span className="font-mono font-medium text-teal-700">
                  {formatMoney(approveTarget.depreciation.estimatedBookValue)}
                </span>
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Approved Book Value
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  required
                  value={approveForm.approvedBookValue}
                  onChange={(e) =>
                    setApproveForm((p) => ({ ...p, approvedBookValue: e.target.value }))
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Valuation Date</label>
                <input
                  type="date"
                  required
                  value={approveForm.approvedBookValueDate}
                  onChange={(e) =>
                    setApproveForm((p) => ({ ...p, approvedBookValueDate: e.target.value }))
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
              <label className="flex items-center gap-2 min-h-[44px] text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={approveForm.lockRecord}
                  onChange={(e) =>
                    setApproveForm((p) => ({ ...p, lockRecord: e.target.checked }))
                  }
                  className="h-4 w-4 text-teal-600 rounded border-slate-300"
                />
                <span>Lock financial terms against unauthorised edits after approval</span>
              </label>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Approval Notes</label>
                <textarea
                  rows={2}
                  value={approveForm.notes}
                  onChange={(e) => setApproveForm((p) => ({ ...p, notes: e.target.value }))}
                  placeholder="FY2026 audit sign-off"
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
            </div>

            <div className="sticky bottom-0 bg-white pt-3 border-t border-slate-200 pb-safe flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setApproveTarget(null)}
                className="min-h-[44px] px-3.5 py-2 text-xs border border-slate-300 rounded-md cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="flex-1 sm:flex-none min-h-[44px] px-4 py-2 text-xs font-semibold bg-emerald-600 text-white rounded-md hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'Approving…' : 'Confirm Valuation'}
              </button>
            </div>
          </form>
        </ResponsiveModal>
      )}
    </div>
  );
};
