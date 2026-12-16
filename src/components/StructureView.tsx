import React, { useCallback, useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { hasPermission } from '../shared/asetra';
import type { Branch, Building, Department } from '../types/client';
import { MobileRecordCard } from './MobilePrimitives';

type Tab = 'branches' | 'buildings' | 'departments';

export const StructureView: React.FC = () => {
  const { activeOrg, getToken } = useAuth();
  const [tab, setTab] = useState<Tab>('branches');
  const [branches, setBranches] = useState<Branch[]>([]);
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Branch form
  const [bName, setBName] = useState('');
  const [bCode, setBCode] = useState('');
  const [bCity, setBCity] = useState('');
  const [bAddress, setBAddress] = useState('');
  const [bPhone, setBPhone] = useState('');
  const [bHq, setBHq] = useState(false);

  // Building form
  const [bldBranchId, setBldBranchId] = useState('');
  const [bldName, setBldName] = useState('');
  const [bldCode, setBldCode] = useState('');
  const [bldFloors, setBldFloors] = useState('1');

  // Department form
  const [dBranchId, setDBranchId] = useState('');
  const [dName, setDName] = useState('');
  const [dCode, setDCode] = useState('');
  const [dCostCenter, setDCostCenter] = useState('');
  const [dHead, setDHead] = useState('');

  const [submitting, setSubmitting] = useState(false);

  const orgId = activeOrg?.organisation.id;
  const canManage = hasPermission(activeOrg?.role, 'structure:manage');

  const loadStructure = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const res = await apiRequest<{
        branches: Branch[];
        buildings: Building[];
        departments: Department[];
      }>('/api/structure', { token, organisationId: orgId });
      setBranches(res.branches);
      setBuildings(res.buildings);
      setDepartments(res.departments);
      if (res.branches.length > 0) {
        setBldBranchId((prev) => prev || String(res.branches[0].id));
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load organisation structure.');
    } finally {
      setLoading(false);
    }
  }, [orgId, getToken]);

  useEffect(() => {
    loadStructure();
  }, [loadStructure]);

  const handleAddBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId) return;
    setError(null);
    setSubmitting(true);
    try {
      const token = await getToken();
      await apiRequest('/api/branches', {
        method: 'POST',
        token,
        organisationId: orgId,
        body: {
          name: bName,
          code: bCode.toUpperCase(),
          city: bCity,
          address: bAddress,
          phone: bPhone,
          isHeadquarters: bHq,
        },
      });
      setBName('');
      setBCode('');
      setBCity('');
      setBAddress('');
      setBPhone('');
      setBHq(false);
      await loadStructure();
    } catch (err: any) {
      setError(err?.message || 'Failed to add branch.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddBuilding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId || !bldBranchId) return;
    setError(null);
    setSubmitting(true);
    try {
      const token = await getToken();
      await apiRequest('/api/buildings', {
        method: 'POST',
        token,
        organisationId: orgId,
        body: {
          branchId: Number(bldBranchId),
          name: bldName,
          code: bldCode.toUpperCase(),
          floorsCount: Number(bldFloors) || 1,
        },
      });
      setBldName('');
      setBldCode('');
      setBldFloors('1');
      await loadStructure();
    } catch (err: any) {
      setError(err?.message || 'Failed to add building.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId) return;
    setError(null);
    setSubmitting(true);
    try {
      const token = await getToken();
      await apiRequest('/api/departments', {
        method: 'POST',
        token,
        organisationId: orgId,
        body: {
          branchId: dBranchId ? Number(dBranchId) : null,
          name: dName,
          code: dCode.toUpperCase(),
          costCenter: dCostCenter,
          headName: dHead,
        },
      });
      setDName('');
      setDCode('');
      setDCostCenter('');
      setDHead('');
      await loadStructure();
    } catch (err: any) {
      setError(err?.message || 'Failed to add department.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (endpoint: string) => {
    if (!orgId) return;
    setError(null);
    try {
      const token = await getToken();
      await apiRequest(endpoint, { method: 'DELETE', token, organisationId: orgId });
      await loadStructure();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete item.');
    }
  };

  const branchNameMap = new Map(branches.map((b) => [b.id, b.name]));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#0F1E36] tracking-tight">
            Locations & Organisational Structure
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Organise physical sites by branches, buildings, and operational departments.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start overflow-x-auto max-w-full">
          {(
            [
              { id: 'branches', label: `Branches (${branches.length})` },
              { id: 'buildings', label: `Buildings (${buildings.length})` },
              { id: 'departments', label: `Departments (${departments.length})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`min-h-[44px] sm:min-h-0 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                tab === item.id
                  ? 'bg-white text-[#0F1E36] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-md text-sm text-red-800">
          {error}
        </div>
      )}

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-sm text-slate-500">
          Loading structure…
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* List Table */}
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg overflow-hidden">
            {tab === 'branches' && (
              <>
                <div className="md:hidden divide-y divide-slate-100">
                  {branches.map((b) => (
                    <MobileRecordCard
                      key={b.id}
                      code={b.code}
                      title={b.name}
                      subtitle={[b.city, b.address].filter(Boolean).join(', ') || undefined}
                      badge={
                        b.isHeadquarters ? (
                          <span className="text-xs font-medium text-teal-700">Headquarters</span>
                        ) : undefined
                      }
                      summaryFields={[{ label: 'Phone', value: b.phone || '—' }]}
                      actions={
                        canManage ? (
                          <button
                            type="button"
                            onClick={() => handleDelete(`/api/branches/${b.id}`)}
                            aria-label={`Delete ${b.name}`}
                            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center px-3 text-xs text-red-700 border border-slate-200 rounded hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4 mr-1" />
                            Remove
                          </button>
                        ) : undefined
                      }
                    />
                  ))}
                  {branches.length === 0 && (
                    <div className="py-8 text-center text-xs text-slate-500">
                      No branches added yet.
                    </div>
                  )}
                </div>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                        <th className="py-2.5 px-4">Code</th>
                        <th className="py-2.5 px-4">Branch Name</th>
                        <th className="py-2.5 px-4">City / Address</th>
                        <th className="py-2.5 px-4">Phone</th>
                        {canManage && <th className="py-2.5 px-4 text-right">Remove</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {branches.map((b) => (
                        <tr key={b.id} className="hover:bg-slate-50">
                          <td className="py-3 px-4 font-mono font-semibold text-[#0F1E36]">
                            {b.code}
                          </td>
                          <td className="py-3 px-4 font-medium text-slate-900">
                            {b.name}
                            {b.isHeadquarters && (
                              <span className="text-teal-700 font-normal ml-1.5">· Headquarters</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-slate-600">
                            {[b.city, b.address].filter(Boolean).join(', ') || '—'}
                          </td>
                          <td className="py-3 px-4 font-mono text-slate-600">{b.phone || '—'}</td>
                          {canManage && (
                            <td className="py-3 px-4 text-right">
                              <button
                                type="button"
                                onClick={() => handleDelete(`/api/branches/${b.id}`)}
                                className="p-1.5 text-slate-400 hover:text-red-700 rounded hover:bg-red-50 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                      {branches.length === 0 && (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-slate-500">
                            No branches added yet.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            {tab === 'buildings' && (
              <>
                <div className="md:hidden divide-y divide-slate-100">
                  {buildings.map((bld) => (
                    <MobileRecordCard
                      key={bld.id}
                      code={bld.code}
                      title={bld.name}
                      summaryFields={[
                        { label: 'Branch', value: branchNameMap.get(bld.branchId) || '—' },
                        { label: 'Floors', value: bld.floorsCount },
                      ]}
                      actions={
                        canManage ? (
                          <button
                            type="button"
                            onClick={() => handleDelete(`/api/buildings/${bld.id}`)}
                            aria-label={`Delete ${bld.name}`}
                            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center px-3 text-xs text-red-700 border border-slate-200 rounded hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4 mr-1" />
                            Remove
                          </button>
                        ) : undefined
                      }
                    />
                  ))}
                  {buildings.length === 0 && (
                    <div className="py-8 text-center text-xs text-slate-500">
                      No buildings registered yet.
                    </div>
                  )}
                </div>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                        <th className="py-2.5 px-4">Code</th>
                        <th className="py-2.5 px-4">Building / Facility</th>
                        <th className="py-2.5 px-4">Branch</th>
                        <th className="py-2.5 px-4 text-right">Floors</th>
                        {canManage && <th className="py-2.5 px-4 text-right">Remove</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {buildings.map((bld) => (
                        <tr key={bld.id} className="hover:bg-slate-50">
                          <td className="py-3 px-4 font-mono font-semibold text-[#0F1E36]">
                            {bld.code}
                          </td>
                          <td className="py-3 px-4 font-medium text-slate-900">{bld.name}</td>
                          <td className="py-3 px-4 text-slate-600">
                            {branchNameMap.get(bld.branchId) || '—'}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                            {bld.floorsCount}
                          </td>
                          {canManage && (
                            <td className="py-3 px-4 text-right">
                              <button
                                type="button"
                                onClick={() => handleDelete(`/api/buildings/${bld.id}`)}
                                className="p-1.5 text-slate-400 hover:text-red-700 rounded hover:bg-red-50 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                      {buildings.length === 0 && (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-slate-500">
                            No buildings registered yet.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            {tab === 'departments' && (
              <>
                <div className="md:hidden divide-y divide-slate-100">
                  {departments.map((d) => (
                    <MobileRecordCard
                      key={d.id}
                      code={d.code}
                      title={d.name}
                      summaryFields={[
                        {
                          label: 'Branch',
                          value: d.branchId ? branchNameMap.get(d.branchId) || '—' : 'All Branches',
                        },
                        { label: 'Cost Center', value: d.costCenter || '—' },
                      ]}
                      detailFields={[{ label: 'Department Head', value: d.headName || '—' }]}
                      actions={
                        canManage ? (
                          <button
                            type="button"
                            onClick={() => handleDelete(`/api/departments/${d.id}`)}
                            aria-label={`Delete ${d.name}`}
                            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center px-3 text-xs text-red-700 border border-slate-200 rounded hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4 mr-1" />
                            Remove
                          </button>
                        ) : undefined
                      }
                    />
                  ))}
                  {departments.length === 0 && (
                    <div className="py-8 text-center text-xs text-slate-500">
                      No departments registered yet.
                    </div>
                  )}
                </div>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                        <th className="py-2.5 px-4">Code</th>
                        <th className="py-2.5 px-4">Department</th>
                        <th className="py-2.5 px-4">Branch</th>
                        <th className="py-2.5 px-4">Cost Center</th>
                        <th className="py-2.5 px-4">Department Head</th>
                        {canManage && <th className="py-2.5 px-4 text-right">Remove</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {departments.map((d) => (
                        <tr key={d.id} className="hover:bg-slate-50">
                          <td className="py-3 px-4 font-mono font-semibold text-[#0F1E36]">
                            {d.code}
                          </td>
                          <td className="py-3 px-4 font-medium text-slate-900">{d.name}</td>
                          <td className="py-3 px-4 text-slate-600">
                            {d.branchId ? branchNameMap.get(d.branchId) || '—' : 'All Branches'}
                          </td>
                          <td className="py-3 px-4 font-mono text-slate-600">
                            {d.costCenter || '—'}
                          </td>
                          <td className="py-3 px-4 text-slate-700">{d.headName || '—'}</td>
                          {canManage && (
                            <td className="py-3 px-4 text-right">
                              <button
                                type="button"
                                onClick={() => handleDelete(`/api/departments/${d.id}`)}
                                className="p-1.5 text-slate-400 hover:text-red-700 rounded hover:bg-red-50 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                      {departments.length === 0 && (
                        <tr>
                          <td colSpan={6} className="py-8 text-center text-slate-500">
                            No departments registered yet.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>

          {/* Creation Form */}
          {canManage && (
            <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5">
              {tab === 'branches' && (
                <>
                  <h2 className="text-sm font-semibold text-[#0F1E36]">Add Branch</h2>
                  <form onSubmit={handleAddBranch} className="mt-4 space-y-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Branch Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={bName}
                        onChange={(e) => setBName(e.target.value)}
                        placeholder="e.g. Northern Campus"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Code *
                        </label>
                        <input
                          type="text"
                          required
                          maxLength={12}
                          value={bCode}
                          onChange={(e) =>
                            setBCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))
                          }
                          placeholder="NORTH"
                          className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          City
                        </label>
                        <input
                          type="text"
                          value={bCity}
                          onChange={(e) => setBCity(e.target.value)}
                          placeholder="City"
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Address
                      </label>
                      <input
                        type="text"
                        value={bAddress}
                        onChange={(e) => setBAddress(e.target.value)}
                        placeholder="Street address"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Phone
                      </label>
                      <input
                        type="tel"
                        inputMode="tel"
                        value={bPhone}
                        onChange={(e) => setBPhone(e.target.value)}
                        placeholder="Contact phone"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                      />
                    </div>
                    <label className="flex items-center gap-2 min-h-[44px] text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={bHq}
                        onChange={(e) => setBHq(e.target.checked)}
                        className="h-4 w-4 text-teal-600 rounded border-slate-300"
                      />
                      <span>Mark as Headquarters</span>
                    </label>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full min-h-[44px] py-2.5 text-sm font-semibold text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-60 rounded-md cursor-pointer"
                    >
                      {submitting ? 'Saving…' : 'Add Branch'}
                    </button>
                  </form>
                </>
              )}

              {tab === 'buildings' && (
                <>
                  <h2 className="text-sm font-semibold text-[#0F1E36]">Add Building / Facility</h2>
                  {branches.length === 0 ? (
                    <p className="mt-3 text-xs text-slate-500">
                      Create at least one branch before adding buildings.
                    </p>
                  ) : (
                    <form onSubmit={handleAddBuilding} className="mt-4 space-y-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Branch *
                        </label>
                        <select
                          required
                          value={bldBranchId}
                          onChange={(e) => setBldBranchId(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
                        >
                          {branches.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name} ({b.code})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Building Name *
                        </label>
                        <input
                          type="text"
                          required
                          value={bldName}
                          onChange={(e) => setBldName(e.target.value)}
                          placeholder="e.g. Science Wing"
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Code *
                          </label>
                          <input
                            type="text"
                            required
                            maxLength={16}
                            value={bldCode}
                            onChange={(e) =>
                              setBldCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))
                            }
                            placeholder="SCI-02"
                            className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Floors
                          </label>
                          <input
                            type="number"
                            inputMode="numeric"
                            min={1}
                            max={200}
                            value={bldFloors}
                            onChange={(e) => setBldFloors(e.target.value)}
                            className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                          />
                        </div>
                      </div>
                      <button
                        type="submit"
                        disabled={submitting}
                        className="w-full min-h-[44px] py-2.5 text-sm font-semibold text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-60 rounded-md cursor-pointer"
                      >
                        {submitting ? 'Saving…' : 'Add Building'}
                      </button>
                    </form>
                  )}
                </>
              )}

              {tab === 'departments' && (
                <>
                  <h2 className="text-sm font-semibold text-[#0F1E36]">Add Department</h2>
                  <form onSubmit={handleAddDepartment} className="mt-4 space-y-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Department Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={dName}
                        onChange={(e) => setDName(e.target.value)}
                        placeholder="e.g. Radiology"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Code *
                        </label>
                        <input
                          type="text"
                          required
                          maxLength={16}
                          value={dCode}
                          onChange={(e) =>
                            setDCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))
                          }
                          placeholder="RAD"
                          className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Cost Center
                        </label>
                        <input
                          type="text"
                          value={dCostCenter}
                          onChange={(e) => setDCostCenter(e.target.value)}
                          placeholder="CC-410"
                          className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Branch (Optional)
                      </label>
                      <select
                        value={dBranchId}
                        onChange={(e) => setDBranchId(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
                      >
                        <option value="">Organisation-wide</option>
                        {branches.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Department Head
                      </label>
                      <input
                        type="text"
                        value={dHead}
                        onChange={(e) => setDHead(e.target.value)}
                        placeholder="Full name"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full min-h-[44px] py-2.5 text-sm font-semibold text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-60 rounded-md cursor-pointer"
                    >
                      {submitting ? 'Saving…' : 'Add Department'}
                    </button>
                  </form>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
