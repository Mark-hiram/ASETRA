import React, { useCallback, useEffect, useState } from 'react';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { exportToCsv, exportToPdf, exportToXlsx } from '../lib/exports';
import type { ExportColumn } from '../lib/exports';
import { MobileRecordCard } from './MobilePrimitives';

type ReportTab =
  | 'valuation'
  | 'depreciation'
  | 'maintenance'
  | 'warranty'
  | 'suppliers'
  | 'contracts'
  | 'tco'
  | 'replacement';

interface FinancialReportsPayload {
  currency: string;
  generatedAt: string;
  valuationReport: Array<{
    assetCode: string;
    assetName: string;
    categoryName: string;
    branchName: string;
    purchaseDate: string;
    purchaseCost: number;
    estimatedBookValue: number;
    approvedBookValue: number | null;
    isLocked: boolean;
    fundingSource: string;
  }>;
  depreciationReport: Array<{
    assetCode: string;
    assetName: string;
    method: string;
    usefulLifeYears: number;
    elapsedMonths: number;
    annualDepreciation: number;
    accumulatedDepreciation: number;
    estimatedBookValue: number;
    residualValue: number;
  }>;
  maintenanceCostReport: Array<{
    assetCode: string;
    assetName: string;
    categoryName: string;
    departmentName: string;
    workOrderCount: number;
    downtimeHours: number;
    maintenanceSpend: number;
    purchaseCost: number;
  }>;
  warrantyReport: Array<{
    warrantyCode: string;
    assetId: number;
    providerName: string;
    startDate: string;
    expiryDate: string;
    daysRemaining: number;
    status: string;
  }>;
  suppliersSummary: Array<{
    supplierCode: string;
    name: string;
    supplierType: string;
    status: string;
    transactionsCount: number;
    totalSpend: number;
    warrantiesCount: number;
    contractsCount: number;
  }>;
  contractsAndInsurance: Array<{
    kind: string;
    code: string;
    provider: string;
    title: string;
    value: number;
    renewalOrExpiryDate: string;
    status: string;
  }>;
  lifecycleCostReport: Array<{
    assetCode: string;
    assetName: string;
    purchaseCost: number;
    maintenanceSpend: number;
    contractsAndInsuranceSpend: number;
    totalLifecycleCost: number;
    estimatedBookValue: number;
  }>;
  replacementReport: Array<{
    assetCode: string;
    assetName: string;
    healthScore: number;
    statusBand: string;
    recommendation: string;
    repairToCostPercent: number | null;
    ageUsedPercent: number;
    reasons: string;
  }>;
}

const REPORT_TABS: Array<{ id: ReportTab; label: string }> = [
  { id: 'valuation', label: 'Asset Valuation' },
  { id: 'depreciation', label: 'Depreciation' },
  { id: 'maintenance', label: 'Maintenance Costs' },
  { id: 'warranty', label: 'Warranty Expiry' },
  { id: 'suppliers', label: 'Supplier Spend' },
  { id: 'contracts', label: 'Insurance & Contracts' },
  { id: 'tco', label: 'Lifecycle Cost (TCO)' },
  { id: 'replacement', label: 'Replacement Planning' },
];

export const FinancialReportsView: React.FC = () => {
  const { activeOrg, getToken } = useAuth();
  const [tab, setTab] = useState<ReportTab>('valuation');
  const [data, setData] = useState<FinancialReportsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReports = useCallback(async () => {
    if (!activeOrg) return;
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const res = await apiRequest<FinancialReportsPayload>('/api/finance/reports', {
        token,
        organisationId: activeOrg.organisation.id,
      });
      setData(res);
    } catch (err: any) {
      setError(err?.message || 'Failed to load financial reports.');
    } finally {
      setLoading(false);
    }
  }, [activeOrg, getToken]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const getActiveReportConfig = (): {
    title: string;
    columns: Array<ExportColumn<any>>;
    rows: any[];
  } => {
    if (!data) return { title: 'Report', columns: [], rows: [] };
    switch (tab) {
      case 'valuation':
        return {
          title: 'Asset Valuation Report',
          columns: [
            { header: 'Asset Code', accessor: (r) => r.assetCode },
            { header: 'Asset Name', accessor: (r) => r.assetName },
            { header: 'Category', accessor: (r) => r.categoryName },
            { header: 'Branch', accessor: (r) => r.branchName },
            { header: 'Funding', accessor: (r) => r.fundingSource },
            { header: `Purchase (${data.currency})`, accessor: (r) => r.purchaseCost },
            { header: `Est. Book (${data.currency})`, accessor: (r) => r.estimatedBookValue },
            { header: `Approved Book (${data.currency})`, accessor: (r) => r.approvedBookValue ?? '' },
          ],
          rows: data.valuationReport,
        };
      case 'depreciation':
        return {
          title: 'Depreciation Schedule Report',
          columns: [
            { header: 'Asset Code', accessor: (r) => r.assetCode },
            { header: 'Asset Name', accessor: (r) => r.assetName },
            { header: 'Method', accessor: (r) => r.method },
            { header: 'Life (Yrs)', accessor: (r) => r.usefulLifeYears },
            { header: 'Elapsed (Mo)', accessor: (r) => r.elapsedMonths },
            { header: `Annual Dep (${data.currency})`, accessor: (r) => r.annualDepreciation },
            { header: `Accum. Dep (${data.currency})`, accessor: (r) => r.accumulatedDepreciation },
            { header: `Est. NBV (${data.currency})`, accessor: (r) => r.estimatedBookValue },
          ],
          rows: data.depreciationReport,
        };
      case 'maintenance':
        return {
          title: 'Maintenance Expenditure Report',
          columns: [
            { header: 'Asset Code', accessor: (r) => r.assetCode },
            { header: 'Asset Name', accessor: (r) => r.assetName },
            { header: 'Category', accessor: (r) => r.categoryName },
            { header: 'Department', accessor: (r) => r.departmentName },
            { header: 'Work Orders', accessor: (r) => r.workOrderCount },
            { header: 'Downtime (h)', accessor: (r) => r.downtimeHours },
            { header: `Maint. Spend (${data.currency})`, accessor: (r) => r.maintenanceSpend },
          ],
          rows: data.maintenanceCostReport,
        };
      case 'warranty':
        return {
          title: 'Warranty Coverage Report',
          columns: [
            { header: 'Warranty Code', accessor: (r) => r.warrantyCode },
            { header: 'Provider', accessor: (r) => r.providerName },
            { header: 'Start Date', accessor: (r) => r.startDate },
            { header: 'Expiry Date', accessor: (r) => r.expiryDate },
            { header: 'Days Remaining', accessor: (r) => r.daysRemaining },
            { header: 'Status', accessor: (r) => r.status },
          ],
          rows: data.warrantyReport,
        };
      case 'suppliers':
        return {
          title: 'Supplier Expenditure Report',
          columns: [
            { header: 'Code', accessor: (r) => r.supplierCode },
            { header: 'Supplier Name', accessor: (r) => r.name },
            { header: 'Type', accessor: (r) => r.supplierType },
            { header: 'Transactions', accessor: (r) => r.transactionsCount },
            { header: 'Warranties', accessor: (r) => r.warrantiesCount },
            { header: 'Contracts', accessor: (r) => r.contractsCount },
            { header: `Total Spend (${data.currency})`, accessor: (r) => r.totalSpend },
          ],
          rows: data.suppliersSummary,
        };
      case 'contracts':
        return {
          title: 'Insurance & Service Contracts Report',
          columns: [
            { header: 'Type', accessor: (r) => r.kind },
            { header: 'Code', accessor: (r) => r.code },
            { header: 'Provider / Insurer', accessor: (r) => r.provider },
            { header: 'Title / Coverage', accessor: (r) => r.title },
            { header: `Value (${data.currency})`, accessor: (r) => r.value },
            { header: 'Renewal / Expiry', accessor: (r) => r.renewalOrExpiryDate },
            { header: 'Status', accessor: (r) => r.status },
          ],
          rows: data.contractsAndInsurance,
        };
      case 'tco':
        return {
          title: 'Asset Lifecycle Cost (TCO) Report',
          columns: [
            { header: 'Asset Code', accessor: (r) => r.assetCode },
            { header: 'Asset Name', accessor: (r) => r.assetName },
            { header: `Acquisition (${data.currency})`, accessor: (r) => r.purchaseCost },
            { header: `Maintenance (${data.currency})`, accessor: (r) => r.maintenanceSpend },
            {
              header: `Contracts/Ins (${data.currency})`,
              accessor: (r) => r.contractsAndInsuranceSpend,
            },
            { header: `Total TCO (${data.currency})`, accessor: (r) => r.totalLifecycleCost },
            { header: `Est. NBV (${data.currency})`, accessor: (r) => r.estimatedBookValue },
          ],
          rows: data.lifecycleCostReport,
        };
      case 'replacement':
        return {
          title: 'Replacement Planning & Risk Report',
          columns: [
            { header: 'Asset Code', accessor: (r) => r.assetCode },
            { header: 'Asset Name', accessor: (r) => r.assetName },
            { header: 'Health Score', accessor: (r) => r.healthScore },
            { header: 'Band', accessor: (r) => r.statusBand },
            { header: 'Recommendation', accessor: (r) => r.recommendation },
            { header: 'Repair/Cost %', accessor: (r) => r.repairToCostPercent ?? 'N/A' },
            { header: 'Age Used %', accessor: (r) => r.ageUsedPercent },
            { header: 'Explanation', accessor: (r) => r.reasons },
          ],
          rows: data.replacementReport,
        };
    }
  };

  const activeConfig = getActiveReportConfig();

  const handleExport = async (format: 'csv' | 'xlsx' | 'pdf') => {
    if (!activeOrg) return;
    const baseName = `asetra-${tab}-report-${new Date().toISOString().slice(0, 10)}`;
    if (format === 'csv') {
      exportToCsv(baseName, activeConfig.columns, activeConfig.rows);
    } else if (format === 'xlsx') {
      exportToXlsx(baseName, activeConfig.title, activeConfig.columns, activeConfig.rows);
    } else {
      await exportToPdf(
        baseName,
        activeConfig.title,
        `Organisation: ${activeOrg.organisation.name} · Currency: ${data?.currency || activeOrg.organisation.currency}`,
        activeConfig.columns,
        activeConfig.rows
      );
    }
    try {
      const token = await getToken();
      await apiRequest('/api/finance/reports/audit-export', {
        method: 'POST',
        token,
        organisationId: activeOrg.organisation.id,
        body: {
          reportName: activeConfig.title,
          format,
          rowCount: activeConfig.rows.length,
        },
      });
    } catch {
      // non-blocking export audit
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#0F1E36] font-display">
            Financial Reports & Export Center
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Live multi-organisation financial, depreciation, warranty, TCO, and replacement planning reports with CSV, Excel (.xlsx), and PDF downloads.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!data}
            onClick={() => handleExport('csv')}
            className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 bg-white rounded-md hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            disabled={!data}
            onClick={() => handleExport('xlsx')}
            className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-emerald-600 text-emerald-700 bg-emerald-50 rounded-md hover:bg-emerald-100 disabled:opacity-50 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Excel (.xlsx)</span>
          </button>
          <button
            type="button"
            disabled={!data}
            onClick={() => handleExport('pdf')}
            className="min-h-[44px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#0F1E36] text-white rounded-md hover:bg-[#172b4d] disabled:opacity-50 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>PDF</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-md text-xs">
          {error}
        </div>
      )}

      <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-lg p-2 overflow-x-auto max-w-full">
        {REPORT_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`min-h-[44px] sm:min-h-0 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === t.id
                ? 'bg-[#0F1E36] text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
          <h2 className="text-xs font-semibold text-[#0F1E36]">
            {activeConfig.title} ({activeConfig.rows.length} rows)
          </h2>
          {data && (
            <span className="text-[11px] text-slate-500">
              Snapshot: {data.generatedAt.slice(0, 19).replace('T', ' ')} UTC
            </span>
          )}
        </div>

        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500">Compiling financial report…</div>
        ) : (
          <>
            <div className="md:hidden divide-y divide-slate-100">
              {activeConfig.rows.map((row, rIdx) => {
                const cols = activeConfig.columns;
                const c0 = cols[0] ? cols[0].accessor(row) : '';
                const c1 = cols[1] ? cols[1].accessor(row) : '';
                const rest = cols.slice(2).map((c) => {
                  const v = c.accessor(row);
                  return {
                    label: c.header,
                    value: v === null || v === undefined || v === '' ? '—' : String(v),
                  };
                });
                return (
                  <MobileRecordCard
                    key={rIdx}
                    code={c0 === null || c0 === undefined || c0 === '' ? undefined : String(c0)}
                    title={c1 === null || c1 === undefined || c1 === '' ? String(c0 || 'Record') : String(c1)}
                    summaryFields={rest.slice(0, 2)}
                    detailFields={rest.slice(2)}
                  />
                );
              })}
              {activeConfig.rows.length === 0 && (
                <div className="px-4 py-8 text-center text-xs text-slate-500">
                  No records available for this report.
                </div>
              )}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                  <tr>
                    {activeConfig.columns.map((c) => (
                      <th key={c.header} className="text-left px-4 py-2.5 font-medium whitespace-nowrap">
                        {c.header}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeConfig.rows.map((row, rIdx) => (
                    <tr key={rIdx} className="hover:bg-slate-50">
                      {activeConfig.columns.map((c) => {
                        const val = c.accessor(row);
                        return (
                          <td key={c.header} className="px-4 py-2 text-slate-700">
                            {val === null || val === undefined || val === '' ? '—' : String(val)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                  {activeConfig.rows.length === 0 && (
                    <tr>
                      <td
                        colSpan={Math.max(1, activeConfig.columns.length)}
                        className="px-4 py-8 text-center text-slate-400"
                      >
                        No records available for this report.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
