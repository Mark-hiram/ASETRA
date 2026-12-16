import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Boxes, History, Plus, Search, SlidersHorizontal, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { BackButton } from './BackButton';
import { MobileRecordCard, ResponsiveModal } from './MobilePrimitives';
import { SPARE_PART_TX_TYPES, hasPermission } from '../shared/asetra';
import type { SparePartRecord, SparePartTransactionRecord } from '../types/client';

export const SparePartsView: React.FC = () => {
  const { activeOrg, getToken } = useAuth();
  const [parts, setParts] = useState<SparePartRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);

  // Create Part Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [partCode, setPartCode] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('General');
  const [supplierName, setSupplierName] = useState('');
  const [unit, setUnit] = useState('pcs');
  const [unitCost, setUnitCost] = useState('0.00');
  const [quantityOnHand, setQuantityOnHand] = useState('0');
  const [minimumStockLevel, setMinimumStockLevel] = useState('5');
  const [storageLocation, setStorageLocation] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Edit Metadata Modal
  const [editingPart, setEditingPart] = useState<SparePartRecord | null>(null);

  // Stock Adjustment Modal
  const [stockPart, setStockPart] = useState<SparePartRecord | null>(null);
  const [txType, setTxType] = useState<'received' | 'issued' | 'adjustment'>('received');
  const [txQty, setTxQty] = useState('1');
  const [txNote, setTxNote] = useState('');

  // Ledger Drawer
  const [ledgerPart, setLedgerPart] = useState<SparePartRecord | null>(null);
  const [ledgerRows, setLedgerRows] = useState<SparePartTransactionRecord[]>([]);
  const [ledgerLoading, setLedgerLoading] = useState(false);

  const orgId = activeOrg?.organisation.id;
  const currency = activeOrg?.organisation.currency || 'USD';
  const canManageParts = hasPermission(activeOrg?.role, 'parts:manage');

  const loadParts = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (lowStockOnly) params.set('lowStockOnly', 'true');
      const qs = params.toString();

      const res = await apiRequest<{ parts: SparePartRecord[] }>(
        `/api/maintenance/parts${qs ? `?${qs}` : ''}`,
        { token, organisationId: orgId }
      );
      setParts(res.parts);
    } catch (err: any) {
      setError(err?.message || 'Failed to load spare parts catalog.');
    } finally {
      setLoading(false);
    }
  }, [orgId, getToken, search, lowStockOnly]);

  useEffect(() => {
    loadParts();
  }, [loadParts]);

  const openLedger = async (part: SparePartRecord) => {
    if (!orgId) return;
    setLedgerPart(part);
    setLedgerLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const res = await apiRequest<{ part: SparePartRecord; transactions: SparePartTransactionRecord[] }>(
        `/api/maintenance/parts/${part.id}/transactions`,
        { token, organisationId: orgId }
      );
      setLedgerPart(res.part);
      setLedgerRows(res.transactions);
    } catch (err: any) {
      setError(err?.message || 'Failed to load spare part transaction ledger.');
    } finally {
      setLedgerLoading(false);
    }
  };

  const resetForm = () => {
    setPartCode('');
    setName('');
    setCategory('General');
    setSupplierName('');
    setUnit('pcs');
    setUnitCost('0.00');
    setQuantityOnHand('0');
    setMinimumStockLevel('5');
    setStorageLocation('');
    setDescription('');
  };

  const handleCreatePart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId) return;
    setSubmitting(true);
    setError(null);
    try {
      const token = await getToken();
      await apiRequest('/api/maintenance/parts', {
        method: 'POST',
        token,
        organisationId: orgId,
        body: {
          partCode: partCode.trim() ? partCode.trim().toUpperCase() : undefined,
          name,
          description,
          category,
          supplierName,
          unit,
          unitCost: Number(unitCost) || 0,
          quantityOnHand: Math.max(0, Math.floor(Number(quantityOnHand) || 0)),
          minimumStockLevel: Math.max(0, Math.floor(Number(minimumStockLevel) || 0)),
          storageLocation,
        },
      });
      setShowCreateModal(false);
      resetForm();
      await loadParts();
    } catch (err: any) {
      setError(err?.message || 'Unable to add spare part.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditMetadata = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId || !editingPart) return;
    setSubmitting(true);
    setError(null);
    try {
      const token = await getToken();
      await apiRequest(`/api/maintenance/parts/${editingPart.id}`, {
        method: 'PATCH',
        token,
        organisationId: orgId,
        body: {
          name,
          description,
          category,
          supplierName,
          unit,
          unitCost: Number(unitCost) || 0,
          minimumStockLevel: Math.max(0, Math.floor(Number(minimumStockLevel) || 0)),
          storageLocation,
        },
      });
      setEditingPart(null);
      resetForm();
      await loadParts();
    } catch (err: any) {
      setError(err?.message || 'Unable to update spare part.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdjustStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId || !stockPart) return;
    setSubmitting(true);
    setError(null);
    try {
      const token = await getToken();
      const qtyInt = parseInt(txQty, 10);
      if (!Number.isInteger(qtyInt) || qtyInt === 0) {
        setError('Quantity change must be a non-zero whole number.');
        setSubmitting(false);
        return;
      }
      await apiRequest(`/api/maintenance/parts/${stockPart.id}/stock`, {
        method: 'POST',
        token,
        organisationId: orgId,
        body: {
          transactionType: txType,
          quantity: qtyInt,
          referenceNote: txNote,
        },
      });
      setStockPart(null);
      setTxQty('1');
      setTxNote('');
      await loadParts();
    } catch (err: any) {
      setError(err?.message || 'Unable to post stock movement.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!activeOrg) return null;

  const lowStockCount = parts.filter((p) => p.quantityOnHand <= p.minimumStockLevel).length;
  const totalValue = parts.reduce(
    (sum, p) => sum + (Number(p.unitCost) || 0) * p.quantityOnHand,
    0
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#0F1E36] tracking-tight">
            Spare Parts Inventory & Ledger
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Track consumable components, reorder thresholds, unit valuations, and immutable stock movements across work orders.
          </p>
        </div>
        {canManageParts && (
          <button
            type="button"
            onClick={() => {
              resetForm();
              setShowCreateModal(true);
            }}
            className="w-full sm:w-auto min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Spare Part</span>
          </button>
        )}
      </div>

      {/* Low Stock Alert Banner */}
      {lowStockCount > 0 && !lowStockOnly && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-900">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              <strong className="font-semibold">{lowStockCount} spare part(s)</strong> are at or below minimum stock thresholds and require replenishment.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setLowStockOnly(true)}
            className="text-xs font-semibold text-amber-900 underline self-start sm:self-auto cursor-pointer"
          >
            Filter Low Stock
          </button>
        </div>
      )}

      {/* Filter Bar + Valuation */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search part code, name, category, or supplier…"
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
            />
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={lowStockOnly}
              onChange={(e) => setLowStockOnly(e.target.checked)}
            />
            <span>Low Stock Only</span>
          </label>
        </div>
        <div className="text-xs text-slate-600 font-mono tabular-nums">
          Catalog Value:{' '}
          <strong className="text-[#0F1E36]">
            {currency}{' '}
            {totalValue.toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </strong>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-md text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Parts Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-10 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : parts.length === 0 ? (
          <div className="p-10 text-center">
            <Boxes className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="mt-2 text-sm font-medium text-slate-800">No spare parts found</p>
            <p className="mt-1 text-xs text-slate-500">
              {search || lowStockOnly
                ? 'Adjust your search or low-stock filter.'
                : 'Add spare parts and consumables to track stock levels and repair costs.'}
            </p>
          </div>
        ) : (
          <>
            <div className="md:hidden divide-y divide-slate-200">
              {parts.map((part) => {
                const isLow = part.quantityOnHand <= part.minimumStockLevel;
                return (
                  <MobileRecordCard
                    key={part.id}
                    code={part.partCode}
                    title={part.name}
                    subtitle={part.category}
                    badge={
                      <span
                        className={`text-xs font-mono font-semibold ${
                          isLow ? 'text-red-700' : 'text-emerald-700'
                        }`}
                      >
                        {part.quantityOnHand} {part.unit}
                        {isLow ? ' (Low)' : ''}
                      </span>
                    }
                    summaryFields={[
                      {
                        label: `Unit Cost (${currency})`,
                        value: Number(part.unitCost).toLocaleString('en-US', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        }),
                      },
                      { label: 'Bin / Room', value: part.storageLocation || 'Unassigned' },
                    ]}
                    detailFields={[
                      { label: 'Min Level', value: `${part.minimumStockLevel} ${part.unit}` },
                      { label: 'Supplier', value: part.supplierName || '—' },
                      { label: 'Notes', value: part.description || '—' },
                    ]}
                    actions={
                      <>
                        <button
                          type="button"
                          onClick={() => openLedger(part)}
                          className="min-h-[44px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-md cursor-pointer"
                        >
                          <History className="w-3.5 h-3.5" />
                          <span>Ledger</span>
                        </button>
                        {canManageParts && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setStockPart(part);
                                setTxType('received');
                                setTxQty('1');
                                setTxNote('');
                              }}
                              className="min-h-[44px] px-3 py-1.5 text-xs font-medium text-teal-700 bg-teal-50 rounded-md cursor-pointer"
                            >
                              Adjust
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPart(part);
                                setName(part.name);
                                setCategory(part.category);
                                setSupplierName(part.supplierName);
                                setUnit(part.unit);
                                setUnitCost(part.unitCost);
                                setMinimumStockLevel(String(part.minimumStockLevel));
                                setStorageLocation(part.storageLocation);
                                setDescription(part.description);
                              }}
                              className="min-h-[44px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-md cursor-pointer"
                            >
                              <SlidersHorizontal className="w-3 h-3" />
                              <span>Edit</span>
                            </button>
                          </>
                        )}
                      </>
                    }
                  />
                );
              })}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-4 whitespace-nowrap">Part Code</th>
                    <th className="py-2.5 px-4">Part Name & Location</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Category / Supplier</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">On Hand</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Min Level</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Unit Cost ({currency})</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {parts.map((part) => {
                    const isLow = part.quantityOnHand <= part.minimumStockLevel;
                    return (
                      <tr key={part.id} className="hover:bg-slate-50/80">
                        <td className="py-3 px-4 font-mono font-semibold text-[#0F1E36] whitespace-nowrap">
                          {part.partCode}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{part.name}</div>
                          <div className="text-[11px] text-slate-500">
                            {part.storageLocation || 'No bin assigned'}
                            {part.description ? ` · ${part.description}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                          <div>{part.category}</div>
                          <div className="text-[11px] text-slate-500">{part.supplierName || '—'}</div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                          <span className={isLow ? 'text-red-700 font-bold' : 'text-slate-900 font-semibold'}>
                            {part.quantityOnHand} {part.unit}
                          </span>
                          {isLow && (
                            <div className="text-[10px] font-sans text-red-600 font-semibold">
                              Low Stock
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {part.minimumStockLevel} {part.unit}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                          {Number(part.unitCost).toLocaleString('en-US', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
                          <button
                            type="button"
                            onClick={() => openLedger(part)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded cursor-pointer"
                          >
                            <History className="w-3.5 h-3.5" />
                            <span>Ledger</span>
                          </button>
                          {canManageParts && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setStockPart(part);
                                  setTxType('received');
                                  setTxQty('1');
                                  setTxNote('');
                                }}
                                className="px-2.5 py-1 text-xs font-medium text-teal-700 hover:bg-teal-50 rounded cursor-pointer"
                              >
                                Adjust Stock
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingPart(part);
                                  setName(part.name);
                                  setCategory(part.category);
                                  setSupplierName(part.supplierName);
                                  setUnit(part.unit);
                                  setUnitCost(part.unitCost);
                                  setMinimumStockLevel(String(part.minimumStockLevel));
                                  setStorageLocation(part.storageLocation);
                                  setDescription(part.description);
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded cursor-pointer"
                              >
                                <SlidersHorizontal className="w-3 h-3" />
                                <span>Edit</span>
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Create / Edit Part Modal */}
      {(showCreateModal || editingPart) && (
        <ResponsiveModal
          onClose={() => {
            setShowCreateModal(false);
            setEditingPart(null);
          }}
          title={editingPart ? `Edit Spare Part ${editingPart.partCode}` : 'Add Spare Part'}
          maxWidthClass="sm:max-w-xl"
        >
          <form
            onSubmit={editingPart ? handleEditMetadata : handleCreatePart}
            className="space-y-4"
          >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className={editingPart ? 'sm:col-span-3' : 'sm:col-span-2'}>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Part Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. HEPA H13 Filter Cartridge"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                  />
                </div>
                {!editingPart && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Part Code (Optional)
                    </label>
                    <input
                      type="text"
                      value={partCode}
                      onChange={(e) => setPartCode(e.target.value.toUpperCase())}
                      placeholder="Auto-generated"
                      className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Category</label>
                  <input
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Supplier</label>
                  <input
                    type="text"
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    placeholder="Vendor name"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Storage Bin / Room
                  </label>
                  <input
                    type="text"
                    value={storageLocation}
                    onChange={(e) => setStorageLocation(e.target.value)}
                    placeholder="e.g. Rack B2"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Unit *</label>
                  <input
                    type="text"
                    required
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    placeholder="pcs"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Unit Cost ({currency})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={unitCost}
                    onChange={(e) => setUnitCost(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                  />
                </div>
                {!editingPart && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Opening Stock
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={quantityOnHand}
                      onChange={(e) => setQuantityOnHand(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Min Stock Alert
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={minimumStockLevel}
                    onChange={(e) => setMinimumStockLevel(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                />
              </div>

              {editingPart && (
                <p className="text-[11px] text-slate-500">
                  Quantity on hand ({editingPart.quantityOnHand} {editingPart.unit}) can only be modified through the Stock Adjustment ledger.
                </p>
              )}

              <div className="sticky bottom-0 bg-white flex flex-col-reverse sm:flex-row justify-end gap-2.5 pt-3 border-t border-slate-200 pb-safe">
                <button
                  type="button"
                  onClick={() => {
                    setShowCreateModal(false);
                    setEditingPart(null);
                  }}
                  className="min-h-[44px] sm:min-h-0 px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[44px] sm:min-h-0 px-5 py-2 text-sm font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-md cursor-pointer"
                >
                  {submitting ? 'Saving…' : editingPart ? 'Save Metadata' : 'Create Spare Part'}
                </button>
              </div>
            </form>
        </ResponsiveModal>
      )}

      {/* Stock Adjustment Modal */}
      {stockPart && (
        <ResponsiveModal
          onClose={() => setStockPart(null)}
          title="Post Stock Movement"
          subtitle={stockPart.partCode}
          maxWidthClass="sm:max-w-md"
        >
          <form onSubmit={handleAdjustStock} className="space-y-4">
              <div className="bg-slate-50 border border-slate-200 rounded p-3 text-xs flex justify-between">
                <span className="text-slate-600">{stockPart.name}</span>
                <span className="font-mono font-semibold text-[#0F1E36]">
                  Current: {stockPart.quantityOnHand} {stockPart.unit}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Movement Type
                  </label>
                  <select
                    value={txType}
                    onChange={(e) =>
                      setTxType(e.target.value as 'received' | 'issued' | 'adjustment')
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
                  >
                    <option value="received">Stock Received (+)</option>
                    <option value="issued">Manual Issue (-)</option>
                    <option value="adjustment">Audit Adjustment (+/-)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Quantity *
                  </label>
                  <input
                    type="number"
                    required
                    value={txQty}
                    onChange={(e) => setTxQty(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Reference Note (PO / Reason)
                </label>
                <input
                  type="text"
                  value={txNote}
                  onChange={(e) => setTxNote(e.target.value)}
                  placeholder="e.g. PO-2026-104 restock"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                />
              </div>

              <div className="sticky bottom-0 bg-white flex flex-col-reverse sm:flex-row justify-end gap-2.5 pt-3 border-t border-slate-200 pb-safe">
                <button
                  type="button"
                  onClick={() => setStockPart(null)}
                  className="min-h-[44px] sm:min-h-0 px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[44px] sm:min-h-0 px-5 py-2 text-sm font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-md cursor-pointer"
                >
                  {submitting ? 'Posting…' : 'Record Movement'}
                </button>
              </div>
            </form>
        </ResponsiveModal>
      )}

      {/* Transaction Ledger Drawer */}
      {ledgerPart && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex justify-end">
          <div className="bg-white w-full max-w-xl h-full overflow-y-auto border-l border-slate-200 p-4 sm:p-6 pt-safe pb-safe space-y-5">
            <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-200">
              <div className="flex items-start gap-2.5 min-w-0">
                <BackButton onClick={() => setLedgerPart(null)} label="Back" destinationHint="Spare Parts" />
                <div className="min-w-0">
                  <div className="text-xs font-mono font-semibold text-teal-700">
                    {ledgerPart.partCode}
                  </div>
                  <h2 className="text-lg font-bold text-[#0F1E36] mt-0.5 break-words">{ledgerPart.name}</h2>
                  <p className="text-xs text-slate-500 mt-0.5 font-mono">
                    Current Stock: {ledgerPart.quantityOnHand} {ledgerPart.unit} · Min:{' '}
                    {ledgerPart.minimumStockLevel} {ledgerPart.unit}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLedgerPart(null)}
                aria-label="Close ledger drawer"
                className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 shrink-0 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {ledgerLoading ? (
              <div className="py-12 text-center text-sm text-slate-500">
                Loading transaction ledger…
              </div>
            ) : ledgerRows.length === 0 ? (
              <p className="text-xs text-slate-500">No inventory movements recorded yet.</p>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                {ledgerRows.map((tx) => {
                  const typeLabel =
                    SPARE_PART_TX_TYPES.find((t) => t.value === tx.transactionType)?.label ||
                    tx.transactionType;
                  const deltaPositive = tx.quantityDelta >= 0;
                  return (
                    <div key={tx.id} className="p-3.5 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-3">
                        <span className="font-semibold text-[#0F1E36]">{typeLabel}</span>
                        <span
                          className={`font-mono tabular-nums font-bold ${
                            deltaPositive ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {deltaPositive ? `+${tx.quantityDelta}` : tx.quantityDelta}{' '}
                          {ledgerPart.unit}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span>
                          Stock: <span className="font-mono">{tx.quantityBefore}</span> →{' '}
                          <span className="font-mono font-semibold text-slate-800">
                            {tx.quantityAfter}
                          </span>
                          {tx.referenceNote ? ` · ${tx.referenceNote}` : ''}
                        </span>
                        <span className="font-mono">{currency} {tx.totalCost}</span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>By {tx.performedByName}</span>
                        <span className="font-mono">{new Date(tx.createdAt).toLocaleString()}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
