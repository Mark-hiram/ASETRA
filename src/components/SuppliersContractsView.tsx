import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building,
  FileCheck2,
  Plus,
  Shield,
  ShieldAlert,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import {
  CONTRACT_TYPES,
  SUPPLIER_TYPES,
  WARRANTY_CLAIM_STATUSES,
  hasPermission,
} from '../shared/asetra';
import type {
  AssetListRow,
  InsurancePolicyRow,
  ServiceContractRow,
  SupplierDirectoryRow,
  WarrantyRow,
} from '../types/client';
import { MobileRecordCard, ResponsiveModal } from './MobilePrimitives';

interface Props {
  mode: 'warranties' | 'suppliers' | 'contracts' | 'insurance';
}

export const SuppliersContractsView: React.FC<Props> = ({ mode }) => {
  const { activeOrg, getToken } = useAuth();
  const [suppliers, setSuppliers] = useState<SupplierDirectoryRow[]>([]);
  const [warranties, setWarranties] = useState<WarrantyRow[]>([]);
  const [contracts, setContracts] = useState<ServiceContractRow[]>([]);
  const [policies, setPolicies] = useState<InsurancePolicyRow[]>([]);
  const [assets, setAssets] = useState<AssetListRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [claimTarget, setClaimTarget] = useState<WarrantyRow | null>(null);

  const [supForm, setSupForm] = useState({
    name: '',
    supplierType: 'vendor',
    contactName: '',
    email: '',
    phone: '',
    suppliedProductsServices: '',
    paymentTerms: 'Net 30',
  });

  const [wrnForm, setWrnForm] = useState({
    assetId: '',
    supplierId: '',
    providerName: '',
    coverageSummary: '',
    startDate: new Date().toISOString().slice(0, 10),
    expiryDate: '',
    documentUrl: '',
  });

  const [claimForm, setClaimForm] = useState({
    issueSummary: '',
    claimAmount: '0.00',
    resolutionNotes: '',
  });

  const [ctrForm, setCtrForm] = useState({
    supplierId: '',
    providerName: '',
    title: '',
    contractType: 'maintenance_sla',
    coverageScope: '',
    contractValue: '0.00',
    startDate: new Date().toISOString().slice(0, 10),
    renewalDate: '',
    documentUrl: '',
  });

  const [polForm, setPolForm] = useState({
    supplierId: '',
    insurerName: '',
    policyNumber: '',
    coverageType: 'All Risk Equipment',
    insuredValue: '0.00',
    premiumAmount: '0.00',
    startDate: new Date().toISOString().slice(0, 10),
    expiryDate: '',
    documentUrl: '',
  });

  const canManage = hasPermission(activeOrg?.role, 'finance:manage');
  const currency = activeOrg?.organisation.currency || 'USD';

  const loadData = useCallback(async () => {
    if (!activeOrg) return;
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const orgId = activeOrg.organisation.id;
      const [supRes, wrnRes, ctrRes, polRes, astRes] = await Promise.all([
        apiRequest<{ suppliers: SupplierDirectoryRow[] }>('/api/finance/suppliers', {
          token,
          organisationId: orgId,
        }),
        apiRequest<{ warranties: WarrantyRow[] }>('/api/finance/warranties', {
          token,
          organisationId: orgId,
        }),
        apiRequest<{ contracts: ServiceContractRow[] }>('/api/finance/contracts', {
          token,
          organisationId: orgId,
        }),
        apiRequest<{ policies: InsurancePolicyRow[] }>('/api/finance/insurance', {
          token,
          organisationId: orgId,
        }),
        apiRequest<{ assets: AssetListRow[] }>('/api/assets', { token, organisationId: orgId }),
      ]);
      setSuppliers(supRes.suppliers);
      setWarranties(wrnRes.warranties);
      setContracts(ctrRes.contracts);
      setPolicies(polRes.policies);
      setAssets(astRes.assets);
    } catch (err: any) {
      setError(err?.message || 'Failed to load commercial and compliance records.');
    } finally {
      setLoading(false);
    }
  }, [activeOrg, getToken]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSubmitCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg) return;
    setSaving(true);
    setError(null);
    try {
      const token = await getToken();
      const orgId = activeOrg.organisation.id;

      if (mode === 'suppliers') {
        await apiRequest('/api/finance/suppliers', {
          method: 'POST',
          token,
          organisationId: orgId,
          body: supForm,
        });
      } else if (mode === 'warranties') {
        await apiRequest('/api/finance/warranties', {
          method: 'POST',
          token,
          organisationId: orgId,
          body: {
            ...wrnForm,
            assetId: Number(wrnForm.assetId),
            supplierId: wrnForm.supplierId ? Number(wrnForm.supplierId) : null,
          },
        });
      } else if (mode === 'contracts') {
        await apiRequest('/api/finance/contracts', {
          method: 'POST',
          token,
          organisationId: orgId,
          body: {
            ...ctrForm,
            supplierId: ctrForm.supplierId ? Number(ctrForm.supplierId) : null,
          },
        });
      } else if (mode === 'insurance') {
        await apiRequest('/api/finance/insurance', {
          method: 'POST',
          token,
          organisationId: orgId,
          body: {
            ...polForm,
            supplierId: polForm.supplierId ? Number(polForm.supplierId) : null,
          },
        });
      }

      setShowCreateModal(false);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to save record.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg || !claimTarget) return;
    setSaving(true);
    setError(null);
    try {
      const token = await getToken();
      await apiRequest(`/api/finance/warranties/${claimTarget.warranty.id}/claims`, {
        method: 'POST',
        token,
        organisationId: activeOrg.organisation.id,
        body: claimForm,
      });
      setClaimTarget(null);
      setClaimForm({ issueSummary: '', claimAmount: '0.00', resolutionNotes: '' });
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to submit warranty claim.');
    } finally {
      setSaving(false);
    }
  };

  const handleClaimStatusChange = async (claimId: number, status: string) => {
    if (!activeOrg) return;
    try {
      const token = await getToken();
      await apiRequest(`/api/finance/claims/${claimId}`, {
        method: 'PATCH',
        token,
        organisationId: activeOrg.organisation.id,
        body: { status },
      });
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to update warranty claim.');
    }
  };

  const fmt = (n: number | string) =>
    `${currency} ${(Number(n) || 0).toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  const meta = {
    warranties: {
      title: 'Warranty Coverage & Claims',
      subtitle: 'Monitor manufacturer/vendor warranties, expiry alerts, and claim resolution tracking.',
      addLabel: 'Add Warranty',
      icon: ShieldAlert,
    },
    suppliers: {
      title: 'Suppliers & Service Providers Directory',
      subtitle: 'Central register of equipment vendors, maintenance contractors, and insurers linked to spend.',
      addLabel: 'Add Supplier',
      icon: Building,
    },
    contracts: {
      title: 'Service Contracts & SLAs',
      subtitle: 'Manage recurring maintenance SLAs, calibration agreements, leases, and renewal alerts.',
      addLabel: 'Add Contract',
      icon: FileCheck2,
    },
    insurance: {
      title: 'Asset Insurance Policies',
      subtitle: 'Track insured asset valuations, premiums, policy numbers, and renewal deadlines.',
      addLabel: 'Add Policy',
      icon: Shield,
    },
  }[mode];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#0F1E36] font-display">{meta.title}</h1>
          <p className="text-xs text-slate-600 mt-0.5">{meta.subtitle}</p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-teal-600 text-white rounded-md hover:bg-teal-700 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{meta.addLabel}</span>
          </button>
        )}
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-md text-xs">
          {error}
        </div>
      )}

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
          Loading records…
        </div>
      ) : (
        <>
          {mode === 'suppliers' && (
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="md:hidden divide-y divide-slate-100">
                {suppliers.map((row) => (
                  <MobileRecordCard
                    key={row.supplier.id}
                    code={row.supplier.supplierCode}
                    title={row.supplier.name}
                    subtitle={`${row.supplier.supplierType.replace(/_/g, ' ')} · ${row.supplier.paymentTerms}`}
                    summaryFields={[
                      { label: 'Recorded Spend', value: fmt(row.totalSpend) },
                      {
                        label: 'Contact',
                        value: row.supplier.contactName || row.supplier.email || '—',
                      },
                    ]}
                    detailFields={[
                      {
                        label: 'Email / Phone',
                        value: row.supplier.email || row.supplier.phone || '—',
                      },
                      {
                        label: 'Coverage Links',
                        value: `${row.warrantiesCount} warranties · ${row.contractsCount} contracts · ${row.policiesCount} policies`,
                      },
                      {
                        label: 'Products / Services',
                        value: row.supplier.suppliedProductsServices || '—',
                      },
                    ]}
                  />
                ))}
                {suppliers.length === 0 && (
                  <div className="px-4 py-8 text-center text-xs text-slate-500">
                    No suppliers added yet.
                  </div>
                )}
              </div>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="text-left px-4 py-2.5 font-medium">Supplier</th>
                      <th className="text-left px-3 py-2.5 font-medium">Type & Terms</th>
                      <th className="text-left px-3 py-2.5 font-medium">Contact</th>
                      <th className="text-right px-3 py-2.5 font-medium">Coverage Links</th>
                      <th className="text-right px-4 py-2.5 font-medium">Recorded Spend</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {suppliers.map((row) => (
                      <tr key={row.supplier.id}>
                        <td className="px-4 py-2.5">
                          <div className="font-mono font-semibold text-[#0F1E36]">
                            {row.supplier.supplierCode}
                          </div>
                          <div className="font-medium text-slate-800">{row.supplier.name}</div>
                          {row.supplier.suppliedProductsServices && (
                            <div className="text-[11px] text-slate-500">
                              {row.supplier.suppliedProductsServices}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="capitalize text-slate-700">
                            {row.supplier.supplierType.replace(/_/g, ' ')}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {row.supplier.paymentTerms}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-slate-600">
                          <div>{row.supplier.contactName || '—'}</div>
                          <div className="text-[11px]">{row.supplier.email || row.supplier.phone}</div>
                        </td>
                        <td className="px-3 py-2.5 text-right text-[11px] text-slate-600">
                          {row.warrantiesCount} warranties · {row.contractsCount} contracts ·{' '}
                          {row.policiesCount} policies
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-semibold text-[#0F1E36]">
                          {fmt(row.totalSpend)}
                        </td>
                      </tr>
                    ))}
                    {suppliers.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                          No suppliers added yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {mode === 'warranties' && (
            <div className="space-y-4">
              {warranties.some((w) => w.isExpired || w.isExpiringSoon) && (
                <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 flex items-center gap-2 text-xs text-amber-900">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    {warranties.filter((w) => w.isExpired).length} expired warranty record(s) and{' '}
                    {warranties.filter((w) => w.isExpiringSoon).length} expiring within 45 days.
                  </span>
                </div>
              )}
              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="md:hidden divide-y divide-slate-100">
                  {warranties.map((row) => (
                    <MobileRecordCard
                      key={row.warranty.id}
                      code={row.warranty.warrantyCode}
                      title={`${row.assetCode} — ${row.assetName}`}
                      subtitle={row.warranty.providerName}
                      badge={
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                            row.isExpired
                              ? 'bg-red-100 text-red-800'
                              : row.isExpiringSoon
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {row.isExpired
                            ? `Expired (${Math.abs(row.daysRemaining)}d)`
                            : `${row.daysRemaining}d left`}
                        </span>
                      }
                      summaryFields={[
                        {
                          label: 'Term',
                          value: `${row.warranty.startDate} → ${row.warranty.expiryDate}`,
                        },
                        { label: 'Claims', value: row.claims.length },
                      ]}
                      detailFields={[
                        {
                          label: 'Coverage',
                          value: row.warranty.coverageSummary || 'Standard warranty coverage',
                        },
                        ...(row.claims.length > 0
                          ? [
                              {
                                label: 'Latest Claim',
                                value: (
                                  <div className="space-y-1.5 mt-1">
                                    {row.claims.map((c) => (
                                      <div
                                        key={c.id}
                                        className="flex flex-col gap-1 bg-slate-50 p-2 rounded border border-slate-200"
                                      >
                                        <span className="font-mono font-semibold">
                                          {c.claimCode} ({fmt(c.claimAmount)})
                                        </span>
                                        {canManage ? (
                                          <select
                                            value={c.status}
                                            onChange={(e) =>
                                              handleClaimStatusChange(c.id, e.target.value)
                                            }
                                            className="min-h-[44px] w-full text-xs border border-slate-300 rounded px-2 bg-white"
                                          >
                                            {WARRANTY_CLAIM_STATUSES.map((st) => (
                                              <option key={st.value} value={st.value}>
                                                {st.label}
                                              </option>
                                            ))}
                                          </select>
                                        ) : (
                                          <span className="text-[11px] uppercase font-semibold">
                                            {c.status}
                                          </span>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                ),
                              },
                            ]
                          : []),
                      ]}
                      actions={
                        canManage ? (
                          <button
                            type="button"
                            onClick={() => setClaimTarget(row)}
                            className="min-h-[44px] px-3 py-1.5 text-xs font-medium border border-slate-300 rounded hover:bg-slate-100 cursor-pointer"
                          >
                            File Claim
                          </button>
                        ) : undefined
                      }
                    />
                  ))}
                  {warranties.length === 0 && (
                    <div className="px-4 py-8 text-center text-xs text-slate-500">
                      No warranty records added yet.
                    </div>
                  )}
                </div>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="text-left px-4 py-2.5 font-medium">Warranty</th>
                        <th className="text-left px-3 py-2.5 font-medium">Asset</th>
                        <th className="text-left px-3 py-2.5 font-medium">Provider & Coverage</th>
                        <th className="text-left px-3 py-2.5 font-medium">Expiry Window</th>
                        <th className="text-left px-3 py-2.5 font-medium">Claims</th>
                        <th className="text-right px-4 py-2.5 font-medium">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {warranties.map((row) => (
                        <tr key={row.warranty.id}>
                          <td className="px-4 py-2.5 font-mono font-semibold text-[#0F1E36]">
                            {row.warranty.warrantyCode}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="font-mono text-[#0F1E36]">{row.assetCode}</div>
                            <div className="text-slate-600">{row.assetName}</div>
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="font-medium text-slate-800">
                              {row.warranty.providerName}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {row.warranty.coverageSummary || 'Standard warranty coverage'}
                            </div>
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="font-mono">
                              {row.warranty.startDate} → {row.warranty.expiryDate}
                            </div>
                            <span
                              className={`inline-block mt-0.5 px-2 py-0.5 rounded text-[10px] font-semibold ${
                                row.isExpired
                                  ? 'bg-red-100 text-red-800'
                                  : row.isExpiringSoon
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-emerald-100 text-emerald-800'
                              }`}
                            >
                              {row.isExpired
                                ? `Expired (${Math.abs(row.daysRemaining)}d ago)`
                                : `${row.daysRemaining}d remaining`}
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            {row.claims.length === 0 ? (
                              <span className="text-slate-400">No claims</span>
                            ) : (
                              <div className="space-y-1">
                                {row.claims.map((c) => (
                                  <div
                                    key={c.id}
                                    className="flex items-center justify-between gap-2 bg-slate-50 px-2 py-1 rounded border border-slate-200"
                                  >
                                    <div>
                                      <span className="font-mono font-semibold">
                                        {c.claimCode}
                                      </span>{' '}
                                      <span>({fmt(c.claimAmount)})</span>
                                    </div>
                                    {canManage ? (
                                      <select
                                        value={c.status}
                                        onChange={(e) =>
                                          handleClaimStatusChange(c.id, e.target.value)
                                        }
                                        className="text-[10px] border border-slate-300 rounded px-1 py-0.5 bg-white"
                                      >
                                        {WARRANTY_CLAIM_STATUSES.map((st) => (
                                          <option key={st.value} value={st.value}>
                                            {st.label}
                                          </option>
                                        ))}
                                      </select>
                                    ) : (
                                      <span className="text-[10px] uppercase font-semibold">
                                        {c.status}
                                      </span>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            {canManage && (
                              <button
                                type="button"
                                onClick={() => setClaimTarget(row)}
                                className="px-2.5 py-1 text-[11px] font-medium border border-slate-300 rounded hover:bg-slate-100 cursor-pointer"
                              >
                                File Claim
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                      {warranties.length === 0 && (
                        <tr>
                          <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                            No warranty records added yet.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {mode === 'contracts' && (
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="md:hidden divide-y divide-slate-100">
                {contracts.map((row) => (
                  <MobileRecordCard
                    key={row.contract.id}
                    code={row.contract.contractCode}
                    title={row.contract.title}
                    subtitle={row.contract.providerName}
                    badge={
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                          row.isExpired
                            ? 'bg-red-100 text-red-800'
                            : row.isExpiringSoon
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {row.contract.status}
                      </span>
                    }
                    summaryFields={[
                      { label: 'Value', value: fmt(row.contract.contractValue) },
                      {
                        label: 'Renewal',
                        value: row.isExpired
                          ? 'Renewal overdue'
                          : `${row.daysToRenewal}d to renewal`,
                      },
                    ]}
                    detailFields={[
                      {
                        label: 'Term',
                        value: `${row.contract.startDate} → ${row.contract.renewalDate}`,
                      },
                      {
                        label: 'Type',
                        value: row.contract.contractType.replace(/_/g, ' '),
                      },
                      { label: 'Scope', value: row.contract.coverageScope || '—' },
                    ]}
                  />
                ))}
                {contracts.length === 0 && (
                  <div className="px-4 py-8 text-center text-xs text-slate-500">
                    No service contracts recorded yet.
                  </div>
                )}
              </div>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="text-left px-4 py-2.5 font-medium">Contract</th>
                      <th className="text-left px-3 py-2.5 font-medium">Provider & Scope</th>
                      <th className="text-right px-3 py-2.5 font-medium">Value</th>
                      <th className="text-left px-3 py-2.5 font-medium">Term & Renewal</th>
                      <th className="text-left px-4 py-2.5 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {contracts.map((row) => (
                      <tr key={row.contract.id}>
                        <td className="px-4 py-2.5">
                          <div className="font-mono font-semibold text-[#0F1E36]">
                            {row.contract.contractCode}
                          </div>
                          <div className="font-medium text-slate-800">{row.contract.title}</div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="text-slate-800">{row.contract.providerName}</div>
                          <div className="text-[11px] text-slate-500 capitalize">
                            {row.contract.contractType.replace(/_/g, ' ')}
                            {row.contract.coverageScope ? ` · ${row.contract.coverageScope}` : ''}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold text-[#0F1E36]">
                          {fmt(row.contract.contractValue)}
                        </td>
                        <td className="px-3 py-2.5 font-mono">
                          {row.contract.startDate} → {row.contract.renewalDate}
                          <div className="text-[10px] font-sans text-slate-500">
                            {row.isExpired
                              ? 'Renewal overdue'
                              : `${row.daysToRenewal}d to renewal`}
                          </div>
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                              row.isExpired
                                ? 'bg-red-100 text-red-800'
                                : row.isExpiringSoon
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {row.contract.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {contracts.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                          No service contracts recorded yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {mode === 'insurance' && (
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="md:hidden divide-y divide-slate-100">
                {policies.map((row) => (
                  <MobileRecordCard
                    key={row.policy.id}
                    code={`${row.policy.policyCode} · #${row.policy.policyNumber}`}
                    title={row.policy.insurerName}
                    subtitle={row.policy.coverageType}
                    badge={
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                          row.isExpired
                            ? 'bg-red-100 text-red-800'
                            : row.isExpiringSoon
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {row.policy.status}
                      </span>
                    }
                    summaryFields={[
                      { label: 'Insured Value', value: fmt(row.policy.insuredValue) },
                      { label: 'Premium', value: fmt(row.policy.premiumAmount) },
                    ]}
                    detailFields={[
                      {
                        label: 'Term',
                        value: `${row.policy.startDate} → ${row.policy.expiryDate}`,
                      },
                      {
                        label: 'Window',
                        value: row.isExpired
                          ? 'Policy expired'
                          : `${row.daysRemaining}d remaining`,
                      },
                    ]}
                  />
                ))}
                {policies.length === 0 && (
                  <div className="px-4 py-8 text-center text-xs text-slate-500">
                    No insurance policies recorded yet.
                  </div>
                )}
              </div>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="text-left px-4 py-2.5 font-medium">Policy Code & Number</th>
                      <th className="text-left px-3 py-2.5 font-medium">Insurer & Coverage</th>
                      <th className="text-right px-3 py-2.5 font-medium">Insured Value</th>
                      <th className="text-right px-3 py-2.5 font-medium">Premium</th>
                      <th className="text-left px-3 py-2.5 font-medium">Expiry Window</th>
                      <th className="text-left px-4 py-2.5 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {policies.map((row) => (
                      <tr key={row.policy.id}>
                        <td className="px-4 py-2.5">
                          <div className="font-mono font-semibold text-[#0F1E36]">
                            {row.policy.policyCode}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500">
                            #{row.policy.policyNumber}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-medium text-slate-800">{row.policy.insurerName}</div>
                          <div className="text-[11px] text-slate-500">
                            {row.policy.coverageType}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold text-[#0F1E36]">
                          {fmt(row.policy.insuredValue)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-amber-700">
                          {fmt(row.policy.premiumAmount)}
                        </td>
                        <td className="px-3 py-2.5 font-mono">
                          {row.policy.startDate} → {row.policy.expiryDate}
                          <div className="text-[10px] font-sans text-slate-500">
                            {row.isExpired
                              ? 'Policy expired'
                              : `${row.daysRemaining}d remaining`}
                          </div>
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                              row.isExpired
                                ? 'bg-red-100 text-red-800'
                                : row.isExpiringSoon
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {row.policy.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {policies.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                          No insurance policies recorded yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* Create Record Modal */}
      {showCreateModal && (
        <ResponsiveModal
          onClose={() => setShowCreateModal(false)}
          title={meta.addLabel}
          maxWidthClass="sm:max-w-lg"
        >
          <form onSubmit={handleSubmitCreate} className="space-y-4">
            {mode === 'suppliers' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="sm:col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">Supplier Name</label>
                  <input
                    type="text"
                    required
                    value={supForm.name}
                    onChange={(e) => setSupForm((p) => ({ ...p, name: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Type</label>
                  <select
                    value={supForm.supplierType}
                    onChange={(e) => setSupForm((p) => ({ ...p, supplierType: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  >
                    {SUPPLIER_TYPES.map((s) => (
                      <option key={s.value} value={s.value}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Payment Terms</label>
                  <input
                    type="text"
                    value={supForm.paymentTerms}
                    onChange={(e) => setSupForm((p) => ({ ...p, paymentTerms: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Contact Name</label>
                  <input
                    type="text"
                    value={supForm.contactName}
                    onChange={(e) => setSupForm((p) => ({ ...p, contactName: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    value={supForm.email}
                    onChange={(e) => setSupForm((p) => ({ ...p, email: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Phone</label>
                  <input
                    type="tel"
                    inputMode="tel"
                    value={supForm.phone}
                    onChange={(e) => setSupForm((p) => ({ ...p, phone: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Products / Services</label>
                  <input
                    type="text"
                    value={supForm.suppliedProductsServices}
                    onChange={(e) =>
                      setSupForm((p) => ({ ...p, suppliedProductsServices: e.target.value }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  />
                </div>
              </div>
            )}

            {mode === 'warranties' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="sm:col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">Covered Asset</label>
                  <select
                    required
                    value={wrnForm.assetId}
                    onChange={(e) => setWrnForm((p) => ({ ...p, assetId: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  >
                    <option value="">Select asset…</option>
                    {assets.map((a) => (
                      <option key={a.asset.id} value={a.asset.id}>
                        {a.asset.assetCode} — {a.asset.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Linked Supplier</label>
                  <select
                    value={wrnForm.supplierId}
                    onChange={(e) => {
                      const id = e.target.value;
                      const match = suppliers.find((s) => String(s.supplier.id) === id);
                      setWrnForm((p) => ({
                        ...p,
                        supplierId: id,
                        providerName: match ? match.supplier.name : p.providerName,
                      }));
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  >
                    <option value="">Optional</option>
                    {suppliers.map((s) => (
                      <option key={s.supplier.id} value={s.supplier.id}>
                        {s.supplier.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Provider Name</label>
                  <input
                    type="text"
                    required
                    value={wrnForm.providerName}
                    onChange={(e) => setWrnForm((p) => ({ ...p, providerName: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Start Date</label>
                  <input
                    type="date"
                    required
                    value={wrnForm.startDate}
                    onChange={(e) => setWrnForm((p) => ({ ...p, startDate: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Expiry Date</label>
                  <input
                    type="date"
                    required
                    value={wrnForm.expiryDate}
                    onChange={(e) => setWrnForm((p) => ({ ...p, expiryDate: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">Coverage Summary</label>
                  <input
                    type="text"
                    value={wrnForm.coverageSummary}
                    onChange={(e) =>
                      setWrnForm((p) => ({ ...p, coverageSummary: e.target.value }))
                    }
                    placeholder="3-year parts & on-site hardware warranty"
                    className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  />
                </div>
              </div>
            )}

            {mode === 'contracts' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="sm:col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">Contract Title</label>
                  <input
                    type="text"
                    required
                    value={ctrForm.title}
                    onChange={(e) => setCtrForm((p) => ({ ...p, title: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Linked Supplier</label>
                  <select
                    value={ctrForm.supplierId}
                    onChange={(e) => {
                      const id = e.target.value;
                      const match = suppliers.find((s) => String(s.supplier.id) === id);
                      setCtrForm((p) => ({
                        ...p,
                        supplierId: id,
                        providerName: match ? match.supplier.name : p.providerName,
                      }));
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  >
                    <option value="">Optional</option>
                    {suppliers.map((s) => (
                      <option key={s.supplier.id} value={s.supplier.id}>
                        {s.supplier.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Provider Name</label>
                  <input
                    type="text"
                    required
                    value={ctrForm.providerName}
                    onChange={(e) => setCtrForm((p) => ({ ...p, providerName: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Contract Type</label>
                  <select
                    value={ctrForm.contractType}
                    onChange={(e) => setCtrForm((p) => ({ ...p, contractType: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  >
                    {CONTRACT_TYPES.map((ct) => (
                      <option key={ct.value} value={ct.value}>
                        {ct.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Contract Value ({currency})
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    value={ctrForm.contractValue}
                    onChange={(e) =>
                      setCtrForm((p) => ({ ...p, contractValue: e.target.value }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Start Date</label>
                  <input
                    type="date"
                    required
                    value={ctrForm.startDate}
                    onChange={(e) => setCtrForm((p) => ({ ...p, startDate: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Renewal Date</label>
                  <input
                    type="date"
                    required
                    value={ctrForm.renewalDate}
                    onChange={(e) => setCtrForm((p) => ({ ...p, renewalDate: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">Coverage Scope</label>
                  <input
                    type="text"
                    value={ctrForm.coverageScope}
                    onChange={(e) =>
                      setCtrForm((p) => ({ ...p, coverageScope: e.target.value }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  />
                </div>
              </div>
            )}

            {mode === 'insurance' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Linked Insurer</label>
                  <select
                    value={polForm.supplierId}
                    onChange={(e) => {
                      const id = e.target.value;
                      const match = suppliers.find((s) => String(s.supplier.id) === id);
                      setPolForm((p) => ({
                        ...p,
                        supplierId: id,
                        insurerName: match ? match.supplier.name : p.insurerName,
                      }));
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  >
                    <option value="">Optional</option>
                    {suppliers.map((s) => (
                      <option key={s.supplier.id} value={s.supplier.id}>
                        {s.supplier.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Insurer Name</label>
                  <input
                    type="text"
                    required
                    value={polForm.insurerName}
                    onChange={(e) => setPolForm((p) => ({ ...p, insurerName: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Policy Number</label>
                  <input
                    type="text"
                    required
                    value={polForm.policyNumber}
                    onChange={(e) => setPolForm((p) => ({ ...p, policyNumber: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Coverage Type</label>
                  <input
                    type="text"
                    required
                    value={polForm.coverageType}
                    onChange={(e) => setPolForm((p) => ({ ...p, coverageType: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Insured Value ({currency})
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    value={polForm.insuredValue}
                    onChange={(e) => setPolForm((p) => ({ ...p, insuredValue: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Annual Premium ({currency})
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    value={polForm.premiumAmount}
                    onChange={(e) =>
                      setPolForm((p) => ({ ...p, premiumAmount: e.target.value }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Start Date</label>
                  <input
                    type="date"
                    required
                    value={polForm.startDate}
                    onChange={(e) => setPolForm((p) => ({ ...p, startDate: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Expiry Date</label>
                  <input
                    type="date"
                    required
                    value={polForm.expiryDate}
                    onChange={(e) => setPolForm((p) => ({ ...p, expiryDate: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md"
                  />
                </div>
              </div>
            )}

            <div className="sticky bottom-0 bg-white pt-3 border-t border-slate-200 pb-safe flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="min-h-[44px] px-3.5 py-2 text-xs border border-slate-300 rounded-md cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="flex-1 sm:flex-none min-h-[44px] px-4 py-2 text-xs font-semibold bg-teal-600 text-white rounded-md hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'Saving…' : 'Save Record'}
              </button>
            </div>
          </form>
        </ResponsiveModal>
      )}

      {/* File Warranty Claim Modal */}
      {claimTarget && (
        <ResponsiveModal
          onClose={() => setClaimTarget(null)}
          title="File Warranty Claim"
          subtitle={`${claimTarget.warranty.warrantyCode} · ${claimTarget.assetCode}`}
          maxWidthClass="sm:max-w-md"
        >
          <form onSubmit={handleCreateClaim} className="space-y-4">
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Issue Summary</label>
                <textarea
                  rows={3}
                  required
                  value={claimForm.issueSummary}
                  onChange={(e) => setClaimForm((p) => ({ ...p, issueSummary: e.target.value }))}
                  placeholder="Power supply board failure under normal operation"
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Claimed Amount ({currency})
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  value={claimForm.claimAmount}
                  onChange={(e) => setClaimForm((p) => ({ ...p, claimAmount: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Notes</label>
                <input
                  type="text"
                  value={claimForm.resolutionNotes}
                  onChange={(e) =>
                    setClaimForm((p) => ({ ...p, resolutionNotes: e.target.value }))
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-md"
                />
              </div>
            </div>

            <div className="sticky bottom-0 bg-white pt-3 border-t border-slate-200 pb-safe flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setClaimTarget(null)}
                className="min-h-[44px] px-3.5 py-2 text-xs border border-slate-300 rounded-md cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="flex-1 sm:flex-none min-h-[44px] px-4 py-2 text-xs font-semibold bg-teal-600 text-white rounded-md hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'Submitting…' : 'Submit Claim'}
              </button>
            </div>
          </form>
        </ResponsiveModal>
      )}
    </div>
  );
};
