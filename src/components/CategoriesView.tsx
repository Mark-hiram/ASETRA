import React, { useCallback, useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { hasPermission } from '../shared/asetra';
import type { AssetCategory } from '../types/client';
import { MobileRecordCard } from './MobilePrimitives';

export const CategoriesView: React.FC = () => {
  const { activeOrg, getToken } = useAuth();
  const [categories, setCategories] = useState<AssetCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [usefulLife, setUsefulLife] = useState('5');
  const [depreciationMethod, setDepreciationMethod] = useState<'straight_line' | 'reducing_balance'>(
    'straight_line'
  );
  const [requiresSerial, setRequiresSerial] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const orgId = activeOrg?.organisation.id;
  const canManage = hasPermission(activeOrg?.role, 'categories:manage');

  const loadCategories = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const res = await apiRequest<{ categories: AssetCategory[] }>('/api/categories', {
        token,
        organisationId: orgId,
      });
      setCategories(res.categories);
    } catch (err: any) {
      setError(err?.message || 'Failed to load asset categories.');
    } finally {
      setLoading(false);
    }
  }, [orgId, getToken]);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId) return;
    setError(null);
    setSubmitting(true);
    try {
      const token = await getToken();
      await apiRequest('/api/categories', {
        method: 'POST',
        token,
        organisationId: orgId,
        body: {
          name,
          code: code.toUpperCase(),
          description,
          defaultUsefulLifeYears: Number(usefulLife) || 5,
          depreciationMethod,
          requiresSerialNumber: requiresSerial,
        },
      });
      setName('');
      setCode('');
      setDescription('');
      setUsefulLife('5');
      await loadCategories();
    } catch (err: any) {
      setError(err?.message || 'Failed to create category.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (!orgId) return;
    setError(null);
    try {
      const token = await getToken();
      await apiRequest(`/api/categories/${id}`, {
        method: 'DELETE',
        token,
        organisationId: orgId,
      });
      await loadCategories();
    } catch (err: any) {
      setError(err?.message || 'Unable to delete category.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[#0F1E36] tracking-tight">Asset Categories</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Standardize useful life defaults, depreciation policies, and serial-number requirements.
        </p>
      </div>

      {error && (
        <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-md text-sm text-red-800">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg overflow-hidden">
          {loading ? (
            <div className="p-6 text-sm text-slate-500">Loading categories…</div>
          ) : categories.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-600">
              No asset categories configured yet.
            </div>
          ) : (
            <>
              <div className="md:hidden divide-y divide-slate-100">
                {categories.map((cat) => (
                  <MobileRecordCard
                    key={cat.id}
                    code={cat.code}
                    title={cat.name}
                    subtitle={cat.description || undefined}
                    summaryFields={[
                      { label: 'Useful Life', value: `${cat.defaultUsefulLifeYears} yrs` },
                      {
                        label: 'Depreciation',
                        value:
                          cat.depreciationMethod === 'reducing_balance'
                            ? 'Reducing Balance'
                            : 'Straight Line',
                      },
                    ]}
                    detailFields={[
                      {
                        label: 'Serial Policy',
                        value: cat.requiresSerialNumber ? 'Required' : 'Optional',
                      },
                    ]}
                    actions={
                      canManage ? (
                        <button
                          type="button"
                          onClick={() => handleDelete(cat.id)}
                          aria-label={`Delete ${cat.name}`}
                          className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center px-3 text-xs text-red-700 border border-slate-200 rounded hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4 mr-1" />
                          Remove
                        </button>
                      ) : undefined
                    }
                  />
                ))}
              </div>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                      <th className="py-2.5 px-4">Code</th>
                      <th className="py-2.5 px-4">Category</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Useful Life</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Depreciation</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Serial Policy</th>
                      {canManage && <th className="py-2.5 px-4 text-right">Remove</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {categories.map((cat) => (
                      <tr key={cat.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4 font-mono font-semibold text-[#0F1E36]">
                          {cat.code}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{cat.name}</div>
                          {cat.description && (
                            <div className="text-[11px] text-slate-500 mt-0.5">{cat.description}</div>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-700">
                          {cat.defaultUsefulLifeYears} yrs
                        </td>
                        <td className="py-3 px-4 text-slate-700">
                          {cat.depreciationMethod === 'reducing_balance'
                            ? 'Reducing Balance'
                            : 'Straight Line'}
                        </td>
                        <td className="py-3 px-4 text-slate-700">
                          {cat.requiresSerialNumber ? 'Required' : 'Optional'}
                        </td>
                        {canManage && (
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => handleDelete(cat.id)}
                              aria-label={`Delete ${cat.name}`}
                              className="p-1.5 text-slate-400 hover:text-red-700 rounded hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        {canManage && (
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5">
            <h2 className="text-sm font-semibold text-[#0F1E36]">Add Asset Category</h2>
            <form onSubmit={handleCreate} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Category Name *
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Biomedical Equipment"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Code *</label>
                  <input
                    type="text"
                    required
                    maxLength={12}
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))}
                    placeholder="MED"
                    className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Useful Life (yrs)
                  </label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={100}
                    value={usefulLife}
                    onChange={(e) => setUsefulLife(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Depreciation Method
                </label>
                <select
                  value={depreciationMethod}
                  onChange={(e) =>
                    setDepreciationMethod(e.target.value as 'straight_line' | 'reducing_balance')
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
                >
                  <option value="straight_line">Straight Line</option>
                  <option value="reducing_balance">Reducing Balance</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Optional scope notes"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                />
              </div>

              <label className="flex items-center gap-2 min-h-[44px] text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={requiresSerial}
                  onChange={(e) => setRequiresSerial(e.target.checked)}
                  className="h-4 w-4 text-teal-600 rounded border-slate-300"
                />
                <span>Require manufacturer serial number</span>
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[44px] py-2.5 text-sm font-semibold text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-60 rounded-md cursor-pointer"
              >
                {submitting ? 'Adding…' : 'Create Category'}
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
