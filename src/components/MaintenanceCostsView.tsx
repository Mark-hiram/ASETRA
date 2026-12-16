import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Plus, Receipt } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { FINANCIAL_TX_TYPES, hasPermission } from '../shared/asetra';
import type {
  AssetListRow,
  FinanceOverviewPayload,
  FinancialTransactionRow,
  SupplierDirectoryRow,
  WorkOrderRow,
} from '../types/client';
import { MobileRecordCard, ResponsiveModal } from './MobilePrimitives';

export const MaintenanceCostsView: React.FC = () => {
  const { activeOrg, getToken } = useAuth();
  const [overview, setOverview] = useState<FinanceOverviewPayload | null>(null);
  const [transactions, setTransactions] = useState<FinancialTransactionRow[]>([]);
  const [assets, setAssets] = useState<AssetListRow[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierDirectoryRow[]>([]);
  const [workOrders, setWorkOrders] = useState<WorkOrderRow[]>([]);
  const [typeFilter, setTypeFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    transactionType: 'repair',
    assetId: '',
    workOrderId: '',
    supplierId: '',
    amount: '',
    transactionDate: new Date().toISOString().slice(0, 10),
    referenceNumber: '',
    documentUrl: '',
    description: '',
  });

  const canManage = hasPermission(activeOrg?.role, 'finance:manage');
  const canApprove = hasPermission(activeOrg?.role, 'finance:approve');
  const currency = overview?.currency || activeOrg?.organisation.currency || 'USD';

  const loadData = useCallback(async () => {
    if (!activeOrg) return;
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const orgId = activeOrg.organisation.id;
      const [ov, txRes, assetRes, supRes, woRes] = await Promise.all([
        apiRequest<FinanceOverviewPayload>('/api/finance/overview', { token, organisationId: orgId }),
        apiRequest<{ transactions: FinancialTransactionRow[] }>('/api/finance/transactions', {
          token,
          organisationId: orgId,
        }),
        apiRequest<{ assets: AssetListRow[] }>('/api/assets', { token, organisationId: orgId }),
        apiRequest<{ suppliers: SupplierDirectoryRow[] }>('/api/finance/suppliers', {
          token,
          organisationId: orgId,
        }),
        apiRequest<{ workOrders: WorkOrderRow[] }>('/api/maintenance/work-orders', {
          token,
          organisationId: orgId,
        }).catch(() => ({ workOrders: [] })),
      ]);
      setOverview(ov);
      setTransactions(txRes.transactions);
      setAssets(assetRes.assets);
      setSuppliers(supRes.suppliers);
      setWorkOrders(woRes.workOrders);
    } catch (err: any) {
      setError(err?.message || 'Failed to load expenditure records.');
    } finally {
      setLoading(false);
    }
  }, [activeOrg, getToken]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg) return;
    setSaving(true);
    setError(null);
    try {
      const token = await getToken();
      await apiRequest('/api/finance/transactions', {
        method: 'POST',
        token,
        organisationId: activeOrg.organisation.id,
        body: {
          transactionType: form.transactionType,
          assetId: form.assetId ? Number(form.assetId) : null,
          workOrderId: form.workOrderId ? Number(form.workOrderId) : null,
          supplierId: form.supplierId ? Number(form.supplierId) : null,
          amount: form.amount,
          transactionDate: form.transactionDate,
          referenceNumber: form.referenceNumber,
          documentUrl: form.documentUrl,
          description: form.description,
        },
      });
      setShowModal(false);
      setForm({
        transactionType: 'repair',
        assetId: '',
        workOrderId: '',
        supplierId: '',
        amount: '',
        transactionDate: new Date().toISOString().slice(0, 10),
        referenceNumber: '',
        documentUrl: '',
        description: '',
      });
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to record financial transaction.');
    } finally {
      setSaving(false);
    }
  };

  const handleApprove = async (txId: number) => {
    if (!activeOrg) return;
    setError(null);
    try {
      const token = await getToken();
      await apiRequest(`/api/finance/transactions/${txId}/approve`, {
        method: 'POST',
        token,
        organisationId: activeOrg.organisation.id,
      });
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to approve transaction.');
    }
  };

  const fmt = (n: number | string) =>
    `${currency} ${(Number(n) || 0).toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  const filteredTx = transactions.filter(
    (row) => typeFilter === 'all' || row.transaction.transactionType === typeFilter
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#0F1E36] font-display">
            Maintenance, Repair & Operational Expenditure
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Track repair invoices, spare parts consumption, contractor labour, and department/branch cost attribution.
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => setShowModal(true)}
            className="min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-teal-600 text-white rounded-md hover:bg-teal-700 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Record Expenditure</span>
          </button>
        )}
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-md text-xs">
          {error}
        </div>
      )}

      {overview && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50">
              <h2 className="text-xs font-semibold text-[#0F1E36]">Expenditure by Branch</h2>
            </div>
            <div className="md:hidden divide-y divide-slate-100">
              {overview.spendByBranch.map((b) => (
                <MobileRecordCard
                  key={b.id}
                  title={b.name}
                  summaryFields={[
                    { label: 'Assets', value: b.assetCount },
                    { label: 'Maintenance Spend', value: fmt(b.maintenanceSpend) },
                  ]}
                />
              ))}
              {overview.spendByBranch.length === 0 && (
                <div className="px-4 py-4 text-center text-xs text-slate-500">
                  No branch cost data yet.
                </div>
              )}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="text-left px-4 py-2 font-medium">Branch</th>
                    <th className="text-right px-3 py-2 font-medium">Assets</th>
                    <th className="text-right px-4 py-2 font-medium">Maintenance Spend</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {overview.spendByBranch.map((b) => (
                    <tr key={b.id}>
                      <td className="px-4 py-2 font-medium text-slate-800">{b.name}</td>
                      <td className="px-3 py-2 text-right font-mono">{b.assetCount}</td>
                      <td className="px-4 py-2 text-right font-mono text-amber-700 font-semibold">
                        {fmt(b.maintenanceSpend)}
                      </td>
                    </tr>
                  ))}
                  {overview.spendByBranch.length === 0 && (
                    <tr>
                      <td colSpan={3} className="px-4 py-4 text-center text-slate-400">
                        No branch cost data yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50">
              <h2 className="text-xs font-semibold text-[#0F1E36]">Expenditure by Department</h2>
            </div>
            <div className="md:hidden divide-y divide-slate-100">
              {overview.spendByDepartment.map((d) => (
                <MobileRecordCard
                  key={d.id}
                  title={d.name}
                  summaryFields={[
                    { label: 'Assets', value: d.assetCount },
                    { label: 'Maintenance Spend', value: fmt(d.maintenanceSpend) },
                  ]}
                />
              ))}
              {overview.spendByDepartment.length === 0 && (
                <div className="px-4 py-4 text-center text-xs text-slate-500">
                  No department cost data yet.
                </div>
              )}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="text-left px-4 py-2 font-medium">Department</th>
                    <th className="text-right px-3 py-2 font-medium">Assets</th>
                    <th className="text-right px-4 py-2 font-medium">Maintenance Spend</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {overview.spendByDepartment.map((d) => (
                    <tr key={d.id}>
                      <td className="px-4 py-2 font-medium text-slate-800">{d.name}</td>
                      <td className="px-3 py-2 text-right font-mono">{d.assetCount}</td>
                      <td className="px-4 py-2 text-right font-mono text-amber-700 font-semibold">
                        {fmt(d.maintenanceSpend)}
                      </td>
                    </tr>
                  ))}
                  {overview.spendByDepartment.length === 0 && (
                    <tr>
                      <td colSpan={3} className="px-4 py-4 text-center text-slate-400">
                        No department cost data yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Receipt className="w-4 h-4 text-[#0F1E36]" />
            <h2 className="text-xs font-semibold text-[#0F1E36]">
              Financial Expenditure Ledger ({filteredTx.length})
            </h2>
          </div>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="min-h-[44px] sm:min-h-0 px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white w-full sm:w-auto"
          >
            <option value="all">All Expenditure Types</option>
            {FINANCIAL_TX_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <div className="p-6 text-center text-xs text-slate-500">Loading expenditure ledger…</div>
        ) : (
          <>
            <div className="md:hidden divide-y divide-slate-100">
              {filteredTx.map((row) => (
                <MobileRecordCard
                  key={row.transaction.id}
                  code={`${row.transaction.transactionCode} · ${row.transaction.transactionDate}`}
                  title={row.transaction.transactionType.replace(/_/g, ' ')}
                  subtitle={row.transaction.description}
                  badge={
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                        row.transaction.approvalStatus === 'approved'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {row.transaction.approvalStatus}
                    </span>
                  }
                  summaryFields={[
                    { label: 'Amount', value: fmt(row.transaction.amount) },
                    {
                      label: 'Asset',
                      value: row.assetCode
                        ? `${row.assetCode} — ${row.assetName}`
                        : 'Organisation-wide',
                    },
                  ]}
                  detailFields={[
                    { label: 'Supplier', value: row.supplierName || '—' },
                    { label: 'Work Order', value: row.workOrderCode || '—' },
                    { label: 'Reference', value: row.transaction.referenceNumber || '—' },
                  ]}
                  actions={
                    canApprove && row.transaction.approvalStatus !== 'approved' ? (
                      <button
                        type="button"
                        onClick={() => handleApprove(row.transaction.id)}
                        className="min-h-[44px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-emerald-600 text-white rounded hover:bg-emerald-700 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Approve</span>
                      </button>
                    ) : undefined
                  }
                />
              ))}
              {filteredTx.length === 0 && (
                <div className="px-4 py-8 text-center text-xs text-slate-500">
                  No financial transactions recorded yet.
                </div>
              )}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-medium">Code & Date</th>
                    <th className="text-left px-3 py-2.5 font-medium">Type & Description</th>
                    <th className="text-left px-3 py-2.5 font-medium">Asset / Work Order</th>
                    <th className="text-left px-3 py-2.5 font-medium">Supplier</th>
                    <th className="text-right px-3 py-2.5 font-medium">Amount</th>
                    <th className="text-left px-3 py-2.5 font-medium">Status</th>
                    <th className="text-right px-4 py-2.5 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredTx.map((row) => (
                    <tr key={row.transaction.id}>
                      <td className="px-4 py-2.5">
                        <div className="font-mono font-semibold text-[#0F1E36]">
                          {row.transaction.transactionCode}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {row.transaction.transactionDate}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-medium capitalize text-slate-800">
                          {row.transaction.transactionType.replace(/_/g, ' ')}
                        </div>
                        <div className="text-slate-600">{row.transaction.description}</div>
                        {row.transaction.referenceNumber && (
                          <div className="text-[10px] text-slate-400">
                            Ref: {row.transaction.referenceNumber}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        {row.assetCode ? (
                          <div>
                            <span className="font-mono text-[#0F1E36]">{row.assetCode}</span>{' '}
                            <span className="text-slate-600">{row.assetName}</span>
                          </div>
                        ) : (
                          <span className="text-slate-400">Organisation-wide</span>
                        )}
                        {row.workOrderCode && (
                          <div className="text-[11px] font-mono text-teal-700">
                            WO: {row.workOrderCode}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-slate-700">
                        {row.supplierName || '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold text-[#0F1E36]">
                        {fmt(row.transaction.amount)}
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                            row.transaction.approvalStatus === 'approved'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {row.transaction.approvalStatus}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {canApprove && row.transaction.approvalStatus !== 'approved' && (
                          <button
                            type="button"
                            onClick={() => handleApprove(row.transaction.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-emerald-600 text-white rounded hover:bg-emerald-700 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Approve</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {filteredTx.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                        No financial transactions recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {showModal && (
        <ResponsiveModal
          onClose={() => setShowModal(false)}
          title="Record Financial Expenditure"
          maxWidthClass="sm:max-w-lg"
        >
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Expenditure Type</label>
                <select
                  value={form.transactionType}
                  onChange={(e) => setForm((p) => ({ ...p, transactionType: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                >
                  {FINANCIAL_TX_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Amount ({currency})
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  required
                  value={form.amount}
                  onChange={(e) => setForm((p) => ({ ...p, amount: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Linked Asset</label>
                <select
                  value={form.assetId}
                  onChange={(e) => setForm((p) => ({ ...p, assetId: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                >
                  <option value="">General / Non-asset</option>
                  {assets.map((a) => (
                    <option key={a.asset.id} value={a.asset.id}>
                      {a.asset.assetCode} — {a.asset.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Linked Work Order</label>
                <select
                  value={form.workOrderId}
                  onChange={(e) => setForm((p) => ({ ...p, workOrderId: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                >
                  <option value="">None</option>
                  {workOrders.map((w) => (
                    <option key={w.workOrder.id} value={w.workOrder.id}>
                      {w.workOrder.workOrderCode} — {w.workOrder.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Supplier</label>
                <select
                  value={form.supplierId}
                  onChange={(e) => setForm((p) => ({ ...p, supplierId: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                >
                  <option value="">None selected</option>
                  {suppliers.map((s) => (
                    <option key={s.supplier.id} value={s.supplier.id}>
                      {s.supplier.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Transaction Date</label>
                <input
                  type="date"
                  required
                  value={form.transactionDate}
                  onChange={(e) => setForm((p) => ({ ...p, transactionDate: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Invoice / Ref #</label>
                <input
                  type="text"
                  value={form.referenceNumber}
                  onChange={(e) => setForm((p) => ({ ...p, referenceNumber: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Document URL</label>
                <input
                  type="url"
                  value={form.documentUrl}
                  onChange={(e) => setForm((p) => ({ ...p, documentUrl: e.target.value }))}
                  placeholder="https://..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
            </div>

            <div className="text-xs">
              <label className="block font-medium text-slate-700 mb-1">Description</label>
              <textarea
                rows={2}
                required
                value={form.description}
                onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                placeholder="Compressor replacement parts and contractor visit"
                className="w-full px-3 py-2 border border-slate-300 rounded-md"
              />
            </div>

            <div className="sticky bottom-0 bg-white pt-3 border-t border-slate-200 pb-safe flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="min-h-[44px] px-3.5 py-2 text-xs border border-slate-300 rounded-md cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="flex-1 sm:flex-none min-h-[44px] px-4 py-2 text-xs font-semibold bg-teal-600 text-white rounded-md hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'Recording…' : 'Save Expenditure'}
              </button>
            </div>
          </form>
        </ResponsiveModal>
      )}
    </div>
  );
};
