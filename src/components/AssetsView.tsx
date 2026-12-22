import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ClipboardCheck, Download, Edit3, ExternalLink, Printer, QrCode, ScanBarcode, Search, UserCheck, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { useBarcodeScanner } from '../lib/useBarcodeScanner';
import { ASSET_CONDITIONS, ASSET_STATUSES, extractQrVerifyToken, hasPermission } from '../shared/asetra';
import { BackButton } from './BackButton';
import { MobileFilterSheet, MobileRecordCard } from './MobilePrimitives';
import { PhotoCaptureField, PhotoEvidencePreview } from './PhotoCaptureField';

const LazyBatchQrBadgeModal = React.lazy(() =>
  import('./BatchQrBadgeModal').then((m) => ({ default: m.BatchQrBadgeModal }))
);
import type {
  AssetAccountabilityHistoryPayload,
  AssetCategory,
  AssetEventItem,
  AssetListRow,
  AssetMaintenanceHistoryPayload,
  AssetRecord,
  Branch,
  Building,
  Department,
} from '../types/client';

interface AssetsViewProps {
  openRegisterOnMount?: boolean;
  onRegisterModalHandled?: () => void;
  selectedAssetIdExternal?: number | null;
  onClearExternalSelection?: () => void;
  onReportFault?: (assetId: number) => void;
  onAssignAsset?: (assetId: number) => void;
  onVerifyAsset?: (assetId: number) => void;
}

interface QrPayload {
  assetId: number;
  assetCode: string;
  assetName: string;
  qrToken: string;
  verifyUrl: string;
  qrSvg: string;
  qrDataUrl: string;
}

function getStatusColorClass(status: string): string {
  switch (status) {
    case 'active':
    case 'in_use':
      return 'text-emerald-700';
    case 'in_maintenance':
    case 'in_transit':
      return 'text-amber-700';
    case 'missing':
    case 'disposed':
      return 'text-red-700';
    default:
      return 'text-slate-600';
  }
}

function formatLabel(value: string, list: readonly { value: string; label: string }[]): string {
  return list.find((item) => item.value === value)?.label ?? value;
}

export const AssetsView: React.FC<AssetsViewProps> = ({
  openRegisterOnMount,
  onRegisterModalHandled,
  selectedAssetIdExternal,
  onClearExternalSelection,
  onReportFault,
  onAssignAsset,
  onVerifyAsset,
}) => {
  const { activeOrg, getToken } = useAuth();
  const [rows, setRows] = useState<AssetListRow[]>([]);
  const [categories, setCategories] = useState<AssetCategory[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [branchFilter, setBranchFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Modals & Drawers
  const [showFormModal, setShowFormModal] = useState(false);
  const [editingAsset, setEditingAsset] = useState<AssetRecord | null>(null);
  const [detailRow, setDetailRow] = useState<AssetListRow | null>(null);
  const [detailEvents, setDetailEvents] = useState<AssetEventItem[]>([]);
  const [detailMaintHistory, setDetailMaintHistory] = useState<AssetMaintenanceHistoryPayload | null>(
    null
  );
  const [detailAccountability, setDetailAccountability] =
    useState<AssetAccountabilityHistoryPayload | null>(null);
  const [qrPayload, setQrPayload] = useState<QrPayload | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [scannerGunEnabled, setScannerGunEnabled] = useState(true);
  const [searchInputEl, setSearchInputEl] = useState<HTMLInputElement | null>(null);
  const [scanStatusNotice, setScanStatusNotice] = useState<string | null>(null);
  const [selectedBadgeIds, setSelectedBadgeIds] = useState<Set<number>>(() => new Set());
  const [showBatchBadgeModal, setShowBatchBadgeModal] = useState(false);

  const orgId = activeOrg?.organisation.id;
  const currency = activeOrg?.organisation.currency || 'USD';
  const canCreate = hasPermission(activeOrg?.role, 'assets:create');
  const canUpdate = hasPermission(activeOrg?.role, 'assets:update');
  const canReportFault = hasPermission(activeOrg?.role, 'faults:create');
  const canAssignAsset = hasPermission(activeOrg?.role, 'assignments:manage');
  const canVerifyAsset = hasPermission(activeOrg?.role, 'audits:verify');

  const loadMetadata = useCallback(async () => {
    if (!orgId) return;
    const token = await getToken();
    const [catRes, structRes] = await Promise.all([
      apiRequest<{ categories: AssetCategory[] }>('/api/categories', { token, organisationId: orgId }),
      apiRequest<{ branches: Branch[]; buildings: Building[]; departments: Department[] }>(
        '/api/structure',
        { token, organisationId: orgId }
      ),
    ]);
    setCategories(catRes.categories);
    setBranches(structRes.branches);
    setBuildings(structRes.buildings);
    setDepartments(structRes.departments);
  }, [orgId, getToken]);

  const loadAssets = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    setError(null);
    try {
      const token = await getToken();
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (categoryFilter) params.set('categoryId', categoryFilter);
      if (branchFilter) params.set('branchId', branchFilter);
      if (statusFilter) params.set('status', statusFilter);

      const queryStr = params.toString();
      const res = await apiRequest<{ assets: AssetListRow[] }>(
        `/api/assets${queryStr ? `?${queryStr}` : ''}`,
        { token, organisationId: orgId }
      );
      setRows(res.assets);
    } catch (err: any) {
      setError(err?.message || 'Failed to load assets.');
    } finally {
      setLoading(false);
    }
  }, [orgId, getToken, search, categoryFilter, branchFilter, statusFilter]);

  useEffect(() => {
    loadMetadata();
  }, [loadMetadata]);

  useEffect(() => {
    loadAssets();
  }, [loadAssets]);

  useEffect(() => {
    if (openRegisterOnMount) {
      setEditingAsset(null);
      setShowFormModal(true);
      onRegisterModalHandled?.();
    }
  }, [openRegisterOnMount, onRegisterModalHandled]);

  const openAssetDetail = useCallback(
    async (assetId: number) => {
      if (!orgId) return;
      setDetailLoading(true);
      setQrPayload(null);
      setDetailMaintHistory(null);
      setDetailAccountability(null);
      try {
        const token = await getToken();
        const [detailRes, qrRes, maintRes, accRes] = await Promise.all([
          apiRequest<AssetListRow & { events: AssetEventItem[] }>(`/api/assets/${assetId}`, {
            token,
            organisationId: orgId,
          }),
          apiRequest<QrPayload>(`/api/assets/${assetId}/qr`, {
            token,
            organisationId: orgId,
          }),
          apiRequest<AssetMaintenanceHistoryPayload>(`/api/maintenance/assets/${assetId}/history`, {
            token,
            organisationId: orgId,
          }).catch(() => null),
          apiRequest<AssetAccountabilityHistoryPayload>(
            `/api/accountability/assets/${assetId}/history`,
            {
              token,
              organisationId: orgId,
            }
          ).catch(() => null),
        ]);
        setDetailRow(detailRes);
        setDetailEvents(detailRes.events);
        setQrPayload(qrRes);
        setDetailMaintHistory(maintRes);
        setDetailAccountability(accRes);
      } catch (err: any) {
        setError(err?.message || 'Failed to load asset details.');
      } finally {
        setDetailLoading(false);
      }
    },
    [orgId, getToken]
  );

  useEffect(() => {
    if (selectedAssetIdExternal) {
      openAssetDetail(selectedAssetIdExternal);
      onClearExternalSelection?.();
    }
  }, [selectedAssetIdExternal, openAssetDetail, onClearExternalSelection]);

  const handleHardwareScan = useCallback(
    async (rawCode: string) => {
      if (!orgId) return;
      const cleaned = extractQrVerifyToken(rawCode) || rawCode.trim();
      if (!cleaned) return;
      setSearch(cleaned);
      setScanStatusNotice(`Scanned: ${cleaned}`);
      try {
        const token = await getToken();
        const params = new URLSearchParams({ search: cleaned });
        const res = await apiRequest<{ assets: AssetListRow[] }>(
          `/api/assets?${params.toString()}`,
          { token, organisationId: orgId }
        );
        setRows(res.assets);
        const lower = cleaned.toLowerCase();
        const exact = res.assets.find(
          (row) =>
            row.asset.assetCode.toLowerCase() === lower ||
            row.asset.qrToken.toLowerCase() === lower ||
            (row.asset.serialNumber && row.asset.serialNumber.toLowerCase() === lower)
        );
        if (exact) {
          setScanStatusNotice(`Matched ${exact.asset.assetCode} — opening record`);
          openAssetDetail(exact.asset.id);
        } else if (res.assets.length === 0) {
          setScanStatusNotice(`No asset matched "${cleaned}"`);
        }
      } catch {
        setScanStatusNotice(`Unable to look up "${cleaned}"`);
      }
    },
    [orgId, getToken, openAssetDetail]
  );

  const { lastScan, scanCount } = useBarcodeScanner({
    enabled: scannerGunEnabled && !showFormModal && !showBatchBadgeModal,
    onScan: handleHardwareScan,
    allowInInputElement: searchInputEl,
  });

  const handleDownloadQr = () => {
    if (!qrPayload) return;
    const link = document.createElement('a');
    link.href = qrPayload.qrDataUrl;
    link.download = `${qrPayload.assetCode}-qr.png`;
    link.click();
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-xl font-bold text-[#0F1E36] tracking-tight">Asset Register</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Search, filter, inspect lifecycle history, and print QR identification labels.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            disabled={rows.length === 0}
            onClick={() => setShowBatchBadgeModal(true)}
            className="min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0F1E36] bg-white hover:bg-slate-50 border border-slate-300 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Printer className="w-3.5 h-3.5 text-teal-700" />
            <span>
              Batch QR Badges
              {selectedBadgeIds.size > 0 ? ` (${selectedBadgeIds.size})` : ''}
            </span>
          </button>
          {canCreate && (
            <button
              type="button"
              onClick={() => {
                setEditingAsset(null);
                setShowFormModal(true);
              }}
              className="min-h-[44px] sm:min-h-0 inline-flex items-center justify-center px-4 py-2 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              + Register Asset
            </button>
          )}
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-3 sm:p-4 flex flex-col md:flex-row md:items-center gap-3 no-print">
        <div className="flex-1 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            ref={setSearchInputEl}
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search Asset ID, name, serial, custodian…"
            className="w-full min-h-[44px] sm:min-h-0 pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
          />
        </div>

        <button
          type="button"
          onClick={() => setScannerGunEnabled((v) => !v)}
          title={
            lastScan
              ? `Last scan #${scanCount}: ${lastScan}`
              : 'Toggle continuous hardware barcode scanner input'
          }
          className={`min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium border rounded-md whitespace-nowrap cursor-pointer ${
            scannerGunEnabled
              ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
              : 'bg-slate-50 border-slate-300 text-slate-600'
          }`}
        >
          <ScanBarcode className="w-3.5 h-3.5" />
          <span>{scannerGunEnabled ? 'Scanner Gun' : 'Scanner Off'}</span>
        </button>

        {scanStatusNotice && (
          <span className="text-[11px] font-mono text-emerald-700 truncate max-w-[220px]">
            {scanStatusNotice}
          </span>
        )}

        <MobileFilterSheet
          activeFilterCount={[categoryFilter, branchFilter, statusFilter].filter(Boolean).length}
          onReset={() => {
            setCategoryFilter('');
            setBranchFilter('');
            setStatusFilter('');
          }}
          title="Filter Assets"
        >
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
          >
            <option value="">All Branches</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
          >
            <option value="">All Statuses</option>
            {ASSET_STATUSES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </MobileFilterSheet>
      </div>

      {error && (
        <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-md text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden no-print">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-10 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-800">No matching assets found</p>
            <p className="mt-1 text-xs text-slate-500">
              {search || categoryFilter || branchFilter || statusFilter
                ? 'Adjust your search or filter criteria.'
                : 'Register your first asset to populate this register.'}
            </p>
            {canCreate && !search && !categoryFilter && !branchFilter && !statusFilter && (
              <button
                type="button"
                onClick={() => {
                  setEditingAsset(null);
                  setShowFormModal(true);
                }}
                className="mt-4 px-4 py-2 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-md cursor-pointer"
              >
                Register First Asset
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Mobile stacked cards */}
            <div className="md:hidden divide-y divide-slate-100">
              {rows.map((row) => (
                <MobileRecordCard
                  key={row.asset.id}
                  code={row.asset.assetCode}
                  title={row.asset.name}
                  subtitle={
                    [row.asset.manufacturer, row.asset.model].filter(Boolean).join(' · ') ||
                    row.categoryName ||
                    undefined
                  }
                  onTitleClick={() => openAssetDetail(row.asset.id)}
                  badge={
                    <span
                      className={`inline-block px-2 py-0.5 rounded bg-slate-100 text-[11px] font-semibold ${getStatusColorClass(
                        row.asset.status
                      )}`}
                    >
                      {formatLabel(row.asset.status, ASSET_STATUSES)}
                    </span>
                  }
                  summaryFields={[
                    { label: 'Location', value: row.branchName || 'Unassigned' },
                    { label: 'Custodian', value: row.asset.custodianName || 'Unassigned' },
                  ]}
                  detailFields={[
                    { label: 'Category', value: row.categoryName || '—' },
                    {
                      label: 'Condition',
                      value: formatLabel(row.asset.condition, ASSET_CONDITIONS),
                    },
                    { label: 'Serial', value: row.asset.serialNumber || '—' },
                    {
                      label: `Cost (${currency})`,
                      value: Number(row.asset.purchaseCost).toLocaleString('en-US', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      }),
                    },
                    {
                      label: 'Sub-location',
                      value:
                        [row.buildingName, row.departmentName, row.asset.room]
                          .filter(Boolean)
                          .join(' / ') || '—',
                    },
                  ]}
                  actions={
                    <button
                      type="button"
                      onClick={() => openAssetDetail(row.asset.id)}
                      className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-700 bg-teal-50 border border-teal-200 rounded-md cursor-pointer"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      <span>Details & QR</span>
                    </button>
                  }
                />
              ))}
            </div>

            {selectedBadgeIds.size > 0 && (
              <div className="px-4 py-2 bg-teal-50 border-b border-teal-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-teal-900">
                  {selectedBadgeIds.size} asset{selectedBadgeIds.size === 1 ? '' : 's'} selected for batch QR labels
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedBadgeIds(new Set())}
                    className="text-slate-600 hover:text-slate-900 font-medium cursor-pointer"
                  >
                    Clear selection
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowBatchBadgeModal(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1 bg-teal-700 hover:bg-teal-800 text-white font-semibold rounded cursor-pointer"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>Generate Badges</span>
                  </button>
                </div>
              </div>
            )}

            {/* Desktop table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 pl-4 pr-2 w-8">
                      <input
                        type="checkbox"
                        aria-label="Select all visible assets for QR badges"
                        checked={
                          rows.length > 0 && rows.every((r) => selectedBadgeIds.has(r.asset.id))
                        }
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedBadgeIds(new Set(rows.map((r) => r.asset.id)));
                          } else {
                            setSelectedBadgeIds(new Set());
                          }
                        }}
                        className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 cursor-pointer"
                      />
                    </th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Asset ID</th>
                    <th className="py-2.5 px-4">Asset Name & Model</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Category</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Location</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Custodian</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Status / Condition</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Cost ({currency})</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {rows.map((row) => (
                    <tr
                      key={row.asset.id}
                      onClick={() => openAssetDetail(row.asset.id)}
                      className="hover:bg-slate-50/90 transition-colors cursor-pointer"
                    >
                      <td
                        className="py-2.5 pl-4 pr-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          aria-label={`Select ${row.asset.assetCode} for QR badge`}
                          checked={selectedBadgeIds.has(row.asset.id)}
                          onChange={() => {
                            setSelectedBadgeIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(row.asset.id)) next.delete(row.asset.id);
                              else next.add(row.asset.id);
                              return next;
                            });
                          }}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500 cursor-pointer"
                        />
                      </td>
                      <td className="py-2.5 px-4 font-mono font-semibold text-[#0F1E36] tabular-nums whitespace-nowrap">
                        {row.asset.assetCode}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900">{row.asset.name}</div>
                        <div className="text-[11px] text-slate-500">
                          {[row.asset.manufacturer, row.asset.model, row.asset.serialNumber && `SN: ${row.asset.serialNumber}`]
                            .filter(Boolean)
                            .join(' · ') || 'No model / serial'}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                        {row.categoryName || '—'}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700">
                        <div className="whitespace-nowrap">{row.branchName || 'Unassigned'}</div>
                        <div className="text-[11px] text-slate-500 truncate max-w-[180px]">
                          {[row.buildingName, row.departmentName, row.asset.room]
                            .filter(Boolean)
                            .join(' / ') || '—'}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                        {row.asset.custodianName || 'Unassigned'}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span className={`font-semibold ${getStatusColorClass(row.asset.status)}`}>
                          {formatLabel(row.asset.status, ASSET_STATUSES)}
                        </span>
                        <span className="text-slate-400 mx-1">·</span>
                        <span className="text-slate-600">
                          {formatLabel(row.asset.condition, ASSET_CONDITIONS)}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                        {Number(row.asset.purchaseCost).toLocaleString('en-US', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </td>
                      <td
                        className="py-2.5 px-4 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => openAssetDetail(row.asset.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-teal-700 hover:bg-teal-50 rounded cursor-pointer"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                          <span>Details & QR</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Asset Detail & QR Drawer */}
      {(detailRow || detailLoading) && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex justify-end">
          <div className="bg-white w-full max-w-2xl h-full overflow-y-auto border-l border-slate-200 p-6">
            <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200 no-print">
              <div className="flex items-start gap-3">
                <BackButton
                  onClick={() => {
                    setDetailRow(null);
                    setQrPayload(null);
                    setDetailMaintHistory(null);
                    setDetailAccountability(null);
                  }}
                  label="Back"
                  destinationHint="Asset Register"
                />
                <div>
                  <p className="text-xs font-mono font-semibold text-teal-700">
                    {detailRow?.asset.assetCode || 'Loading…'}
                  </p>
                  <h2 className="text-lg font-bold text-[#0F1E36] mt-0.5">
                    {detailRow?.asset.name || 'Loading asset record'}
                  </h2>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                {canAssignAsset && onAssignAsset && detailRow && (
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = detailRow.asset.id;
                      setDetailRow(null);
                      setQrPayload(null);
                      setDetailMaintHistory(null);
                      setDetailAccountability(null);
                      onAssignAsset(targetId);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-300 rounded-md hover:bg-teal-100 cursor-pointer"
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>Assign / Handover</span>
                  </button>
                )}
                {canVerifyAsset && onVerifyAsset && detailRow && (
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = detailRow.asset.id;
                      setDetailRow(null);
                      setQrPayload(null);
                      setDetailMaintHistory(null);
                      setDetailAccountability(null);
                      onVerifyAsset(targetId);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F1E36] bg-slate-50 border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
                  >
                    <ClipboardCheck className="w-3.5 h-3.5" />
                    <span>Physical Verify</span>
                  </button>
                )}
                {canReportFault && onReportFault && detailRow && (
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = detailRow.asset.id;
                      setDetailRow(null);
                      setQrPayload(null);
                      setDetailMaintHistory(null);
                      setDetailAccountability(null);
                      onReportFault(targetId);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-300 rounded-md hover:bg-amber-100 cursor-pointer"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>Report Fault</span>
                  </button>
                )}
                {canUpdate && detailRow && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingAsset(detailRow.asset);
                      setShowFormModal(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setDetailRow(null);
                    setQrPayload(null);
                    setDetailMaintHistory(null);
                    setDetailAccountability(null);
                  }}
                  aria-label="Close detail drawer"
                  className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {detailLoading ? (
              <div className="py-12 text-center text-sm text-slate-500">Loading asset details…</div>
            ) : (
              detailRow && (
                <div className="mt-6 space-y-6">
                  {/* Printable QR Identification Tag */}
                  <div className="border border-slate-200 rounded-lg p-5 bg-slate-50/70">
                    <div className="flex flex-col sm:flex-row items-center gap-5">
                      <div className="w-36 h-36 bg-white border border-slate-200 rounded p-2 shrink-0 flex items-center justify-center">
                        {qrPayload ? (
                          <img
                            src={qrPayload.qrDataUrl}
                            alt={`QR code for ${detailRow.asset.assetCode}`}
                            className="w-full h-full object-contain"
                          />
                        ) : (
                          <span className="text-xs text-slate-400">Generating…</span>
                        )}
                      </div>
                      <div className="flex-1 min-w-0 text-center sm:text-left">
                        <div className="text-[11px] font-semibold text-teal-700">
                          {activeOrg?.organisation.name} · ASETRA Asset Tag
                        </div>
                        <div className="mt-1 text-lg font-mono font-bold text-[#0F1E36] tabular-nums">
                          {detailRow.asset.assetCode}
                        </div>
                        <div className="text-sm font-medium text-slate-800 truncate">
                          {detailRow.asset.name}
                        </div>
                        <div className="mt-1 text-xs text-slate-500 font-mono truncate">
                          SN: {detailRow.asset.serialNumber || 'N/A'} · Token:{' '}
                          {detailRow.asset.qrToken.slice(0, 8)}
                        </div>
                        <div className="mt-4 flex flex-wrap justify-center sm:justify-start gap-2 no-print">
                          <button
                            type="button"
                            onClick={handleDownloadQr}
                            disabled={!qrPayload}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0F1E36] hover:bg-[#172b4d] rounded cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Download PNG</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => window.print()}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>Print Label</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Metadata Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm border-t border-slate-200 pt-5">
                    <div>
                      <div className="text-xs text-slate-500">Category</div>
                      <div className="font-medium text-slate-900 mt-0.5">
                        {detailRow.categoryName || '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500">Status & Condition</div>
                      <div className="mt-0.5">
                        <span className={`font-semibold ${getStatusColorClass(detailRow.asset.status)}`}>
                          {formatLabel(detailRow.asset.status, ASSET_STATUSES)}
                        </span>
                        <span className="text-slate-400 mx-1.5">·</span>
                        <span className="text-slate-700">
                          {formatLabel(detailRow.asset.condition, ASSET_CONDITIONS)}
                        </span>
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500">Manufacturer / Model</div>
                      <div className="font-medium text-slate-900 mt-0.5">
                        {[detailRow.asset.manufacturer, detailRow.asset.model].filter(Boolean).join(' ') || '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500">Serial Number</div>
                      <div className="font-mono text-slate-900 mt-0.5">
                        {detailRow.asset.serialNumber || '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500">Location Hierarchy</div>
                      <div className="font-medium text-slate-900 mt-0.5">
                        {[
                          detailRow.branchName,
                          detailRow.buildingName,
                          detailRow.asset.floor && `Floor ${detailRow.asset.floor}`,
                          detailRow.asset.room && `Room ${detailRow.asset.room}`,
                        ]
                          .filter(Boolean)
                          .join(' / ') || 'Unassigned'}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        Department: {detailRow.departmentName || 'Unassigned'}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500">Assigned Custodian</div>
                      <div className="font-medium text-slate-900 mt-0.5">
                        {detailRow.asset.custodianName || 'Unassigned'}
                      </div>
                      {detailRow.asset.custodianEmail && (
                        <div className="text-xs text-slate-500">{detailRow.asset.custodianEmail}</div>
                      )}
                    </div>
                    <div>
                      <div className="text-xs text-slate-500">Purchase Cost & Date</div>
                      <div className="font-mono tabular-nums font-medium text-slate-900 mt-0.5">
                        {currency}{' '}
                        {Number(detailRow.asset.purchaseCost).toLocaleString('en-US', {
                          minimumFractionDigits: 2,
                        })}
                      </div>
                      <div className="text-xs text-slate-500">
                        Date: {detailRow.asset.purchaseDate || 'Not recorded'}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500">Supplier & Warranty</div>
                      <div className="font-medium text-slate-900 mt-0.5">
                        {detailRow.asset.supplierName || 'Not specified'}
                      </div>
                      <div className="text-xs text-slate-500 font-mono">
                        Warranty until: {detailRow.asset.warrantyExpiryDate || 'N/A'}
                      </div>
                    </div>
                  </div>

                  {detailRow.asset.description && (
                    <div className="border-t border-slate-200 pt-4">
                      <div className="text-xs text-slate-500">Description & Notes</div>
                      <p className="mt-1 text-sm text-slate-700 leading-relaxed">
                        {detailRow.asset.description}
                      </p>
                    </div>
                  )}

                  {(detailRow.asset.photoUrl || detailRow.asset.documentUrl) && (
                    <div className="border-t border-slate-200 pt-4 flex flex-wrap items-start gap-5 text-xs">
                      {detailRow.asset.photoUrl && (
                        <PhotoEvidencePreview
                          photoUrl={detailRow.asset.photoUrl}
                          label="Asset Photograph"
                        />
                      )}
                      {detailRow.asset.documentUrl && (
                        <a
                          href={detailRow.asset.documentUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-teal-700 hover:underline font-medium"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>View Supporting Document</span>
                        </a>
                      )}
                    </div>
                  )}

                  {/* Maintenance & Repair History */}
                  {detailMaintHistory && (
                    <div className="border-t border-slate-200 pt-5 no-print space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-[#0F1E36]">
                          Maintenance & Repair History
                        </h3>
                        <div className="text-[11px] font-mono tabular-nums text-slate-600">
                          {detailMaintHistory.totals.workOrderCount} WOs ·{' '}
                          {detailMaintHistory.totals.faultCount} Faults ·{' '}
                          {detailMaintHistory.totals.totalDowntimeHours.toFixed(1)}h Downtime ·{' '}
                          {currency} {detailMaintHistory.totals.totalMaintenanceCost.toFixed(2)}
                        </div>
                      </div>

                      {detailMaintHistory.history.length === 0 ? (
                        <p className="text-xs text-slate-500">
                          No maintenance, fault, or repair history recorded for this asset yet.
                        </p>
                      ) : (
                        <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                          {detailMaintHistory.history.map((item) => (
                            <div key={item.id} className="p-3 text-xs space-y-1">
                              <div className="flex items-start justify-between gap-3">
                                <div className="font-medium text-slate-900">{item.summary}</div>
                                <span className="font-mono tabular-nums text-slate-400 shrink-0 text-[11px]">
                                  {new Date(item.occurredAt).toLocaleDateString()}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-3 gap-y-0.5">
                                {item.reportedByName && <span>Reported: {item.reportedByName}</span>}
                                {item.assignedByName && <span>Assigned: {item.assignedByName}</span>}
                                {item.performedByName && (
                                  <span>Performed: {item.performedByName}</span>
                                )}
                                {item.approvedByName && <span>Approved: {item.approvedByName}</span>}
                                {Number(item.downtimeHours) > 0 && (
                                  <span className="font-mono">Downtime: {item.downtimeHours}h</span>
                                )}
                                {Number(item.totalCost) > 0 && (
                                  <span className="font-mono text-[#0F1E36] font-medium">
                                    Cost: {currency} {item.totalCost}
                                  </span>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Accountability, Custody & Audit History */}
                  {detailAccountability && (
                    <div className="border-t border-slate-200 pt-5 no-print space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-[#0F1E36]">
                          Accountability, Custody & Audit History
                        </h3>
                        <div className="text-[11px] font-mono tabular-nums text-slate-600">
                          {detailAccountability.assignments.length} Assignments ·{' '}
                          {detailAccountability.transfers.length} Transfers ·{' '}
                          {detailAccountability.verifications.length} Verifications ·{' '}
                          {detailAccountability.findings.length} Findings
                        </div>
                      </div>

                      {detailAccountability.assignments.length === 0 &&
                      detailAccountability.transfers.length === 0 &&
                      detailAccountability.verifications.length === 0 &&
                      detailAccountability.findings.length === 0 ? (
                        <p className="text-xs text-slate-500">
                          No custody assignments, transfers, physical verifications, or audit findings recorded for this asset yet.
                        </p>
                      ) : (
                        <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                          {detailAccountability.assignments.slice(0, 6).map((a) => (
                            <div key={`assign-${a.id}`} className="p-3 text-xs space-y-1">
                              <div className="flex items-start justify-between gap-3">
                                <div className="font-medium text-slate-900">
                                  <span className="font-mono text-teal-700 mr-1.5">
                                    {a.assignmentCode}
                                  </span>
                                  Custody ({a.assignmentType.replace('_', ' ')}):{' '}
                                  {a.custodianName}
                                </div>
                                <span className="font-mono tabular-nums text-slate-400 shrink-0 text-[11px]">
                                  {a.assignedDate}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-3 gap-y-0.5">
                                <span>Status: {a.status}</span>
                                <span>Ack: {a.acknowledgementStatus}</span>
                                <span>Issued by: {a.issuingOfficerName}</span>
                                {a.expectedReturnDate && (
                                  <span>Expected return: {a.expectedReturnDate}</span>
                                )}
                                {a.returnedDate && (
                                  <span>
                                    Returned: {a.returnedDate} ({a.conditionOnReturn || 'n/a'})
                                  </span>
                                )}
                              </div>
                            </div>
                          ))}

                          {detailAccountability.transfers.slice(0, 4).map((t) => (
                            <div key={`transfer-${t.id}`} className="p-3 text-xs space-y-1">
                              <div className="flex items-start justify-between gap-3">
                                <div className="font-medium text-slate-900">
                                  <span className="font-mono text-teal-700 mr-1.5">
                                    {t.transferCode}
                                  </span>
                                  Transfer: {t.fromLocationSummary || 'Origin'} →{' '}
                                  {t.toLocationSummary || 'Destination'}
                                </div>
                                <span className="font-mono tabular-nums text-slate-400 shrink-0 text-[11px]">
                                  {new Date(t.createdAt).toLocaleDateString()}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-3 gap-y-0.5">
                                <span>Status: {t.status}</span>
                                <span>Requested by: {t.requestedByName}</span>
                                {t.approvedByName && <span>Approved by: {t.approvedByName}</span>}
                                {t.receivedByName && <span>Received by: {t.receivedByName}</span>}
                              </div>
                            </div>
                          ))}

                          {detailAccountability.verifications.slice(0, 4).map((v) => (
                            <div key={`verify-${v.id}`} className="p-3 text-xs space-y-1">
                              <div className="flex items-start justify-between gap-3">
                                <div className="font-medium text-slate-900">
                                  <span className="font-mono text-teal-700 mr-1.5">
                                    {v.verificationCode}
                                  </span>
                                  Physical Check: {v.verificationOutcome.replace('_', ' ')}
                                </div>
                                <span className="font-mono tabular-nums text-slate-400 shrink-0 text-[11px]">
                                  {v.verifiedDate}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-3 gap-y-0.5">
                                <span>By: {v.verifiedByName}</span>
                                <span>Method: {v.verificationMethod}</span>
                                {v.observedCondition && (
                                  <span>Condition: {v.observedCondition}</span>
                                )}
                              </div>
                            </div>
                          ))}

                          {detailAccountability.findings.slice(0, 4).map((f) => (
                            <div key={`finding-${f.id}`} className="p-3 text-xs space-y-1">
                              <div className="flex items-start justify-between gap-3">
                                <div className="font-medium text-red-800">
                                  <span className="font-mono mr-1.5">{f.findingCode}</span>
                                  Finding ({f.severity}): {f.title}
                                </div>
                                <span className="font-mono tabular-nums text-slate-400 shrink-0 text-[11px]">
                                  {f.status.replace('_', ' ')}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-3 gap-y-0.5">
                                <span>Reported by: {f.reportedByName}</span>
                                {f.assignedToName && <span>Assigned: {f.assignedToName}</span>}
                                {f.approvedByName && <span>Closed by: {f.approvedByName}</span>}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Lifecycle History */}
                  <div className="border-t border-slate-200 pt-5 no-print">
                    <h3 className="text-sm font-semibold text-[#0F1E36]">Asset Lifecycle History</h3>
                    <div className="mt-3 divide-y divide-slate-100">
                      {detailEvents.map((ev) => (
                        <div key={ev.id} className="py-2.5 flex items-start justify-between gap-4 text-xs">
                          <div>
                            <div className="font-medium text-slate-800">{ev.summary}</div>
                            <div className="text-slate-500 mt-0.5">Recorded by {ev.actorName}</div>
                          </div>
                          <div className="font-mono tabular-nums text-slate-400 shrink-0">
                            {new Date(ev.createdAt).toLocaleString()}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )
            )}
          </div>
        </div>
      )}

      {/* Register / Edit Modal */}
      {showFormModal && (
        <AssetFormModal
          categories={categories}
          branches={branches}
          buildings={buildings}
          departments={departments}
          editingAsset={editingAsset}
          currency={currency}
          onClose={() => {
            setShowFormModal(false);
            setEditingAsset(null);
          }}
          onSaved={async (savedId) => {
            setShowFormModal(false);
            setEditingAsset(null);
            await loadAssets();
            await openAssetDetail(savedId);
          }}
        />
      )}

      {/* Batch QR Code Badge Generator Modal */}
      {showBatchBadgeModal && (
        <Suspense fallback={null}>
          <LazyBatchQrBadgeModal
            open={showBatchBadgeModal}
            onClose={() => setShowBatchBadgeModal(false)}
            assets={rows}
            departments={departments}
            branches={branches}
            organisationName={activeOrg?.organisation.name || 'ASETRA'}
            initialSelectedIds={
              selectedBadgeIds.size > 0 ? Array.from(selectedBadgeIds) : undefined
            }
          />
        </Suspense>
      )}
    </div>
  );
};

interface AssetFormModalProps {
  categories: AssetCategory[];
  branches: Branch[];
  buildings: Building[];
  departments: Department[];
  editingAsset: AssetRecord | null;
  currency: string;
  onClose: () => void;
  onSaved: (assetId: number) => Promise<void>;
}

const AssetFormModal: React.FC<AssetFormModalProps> = ({
  categories,
  branches,
  buildings,
  departments,
  editingAsset,
  currency,
  onClose,
  onSaved,
}) => {
  const { activeOrg, getToken } = useAuth();
  const [assetCode, setAssetCode] = useState(editingAsset?.assetCode || '');
  const [name, setName] = useState(editingAsset?.name || '');
  const [categoryId, setCategoryId] = useState<string>(
    editingAsset ? String(editingAsset.categoryId) : categories[0] ? String(categories[0].id) : ''
  );
  const [serialNumber, setSerialNumber] = useState(editingAsset?.serialNumber || '');
  const [manufacturer, setManufacturer] = useState(editingAsset?.manufacturer || '');
  const [model, setModel] = useState(editingAsset?.model || '');
  const [purchaseDate, setPurchaseDate] = useState(editingAsset?.purchaseDate || '');
  const [purchaseCost, setPurchaseCost] = useState(editingAsset?.purchaseCost || '0.00');
  const [supplierName, setSupplierName] = useState(editingAsset?.supplierName || '');
  const [warrantyExpiryDate, setWarrantyExpiryDate] = useState(editingAsset?.warrantyExpiryDate || '');
  const [branchId, setBranchId] = useState<string>(
    editingAsset?.branchId ? String(editingAsset.branchId) : branches[0] ? String(branches[0].id) : ''
  );
  const [buildingId, setBuildingId] = useState<string>(
    editingAsset?.buildingId ? String(editingAsset.buildingId) : ''
  );
  const [departmentId, setDepartmentId] = useState<string>(
    editingAsset?.departmentId ? String(editingAsset.departmentId) : ''
  );
  const [floor, setFloor] = useState(editingAsset?.floor || '');
  const [room, setRoom] = useState(editingAsset?.room || '');
  const [custodianName, setCustodianName] = useState(editingAsset?.custodianName || '');
  const [custodianEmail, setCustodianEmail] = useState(editingAsset?.custodianEmail || '');
  const [condition, setCondition] = useState(editingAsset?.condition || 'good');
  const [status, setStatus] = useState(editingAsset?.status || 'active');
  const [description, setDescription] = useState(editingAsset?.description || '');
  const [photoUrl, setPhotoUrl] = useState(editingAsset?.photoUrl || '');
  const [documentUrl, setDocumentUrl] = useState(editingAsset?.documentUrl || '');
  const [step, setStep] = useState<1 | 2>(1);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isTechnicianEdit = Boolean(editingAsset && activeOrg?.role === 'technician');
  const selectedCategory = categories.find((c) => String(c.id) === categoryId);
  const filteredBuildings = branchId
    ? buildings.filter((b) => String(b.branchId) === branchId)
    : buildings;

  const validateStep1 = (): boolean => {
    setError(null);
    if (!name.trim() || name.trim().length < 2) {
      setError('Asset name must be at least 2 characters.');
      return false;
    }
    if (!categoryId) {
      setError('Please select an asset category.');
      return false;
    }
    if (selectedCategory?.requiresSerialNumber && !serialNumber.trim()) {
      setError(`Serial number is required for ${selectedCategory.name}.`);
      return false;
    }
    return true;
  };

  const handleNextStep = () => {
    if (validateStep1()) {
      setStep(2);
    }
  };

  const submitAsset = async () => {
    if (!activeOrg) return;
    if (!categoryId) {
      setError('Please create an asset category before registering an asset.');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const token = await getToken();
      const payload = isTechnicianEdit
        ? {
            description,
            condition,
            status,
            photoUrl,
          }
        : {
            assetCode: assetCode.trim() || undefined,
            name,
            categoryId: Number(categoryId),
            description,
            serialNumber,
            manufacturer,
            model,
            purchaseDate,
            purchaseCost,
            supplierName,
            warrantyExpiryDate,
            branchId: branchId ? Number(branchId) : null,
            buildingId: buildingId ? Number(buildingId) : null,
            departmentId: departmentId ? Number(departmentId) : null,
            floor,
            room,
            custodianName,
            custodianEmail,
            condition,
            status,
            photoUrl,
            documentUrl,
          };

      const res = await apiRequest<{ asset: AssetRecord }>(
        editingAsset ? `/api/assets/${editingAsset.id}` : '/api/assets',
        {
          method: editingAsset ? 'PATCH' : 'POST',
          token,
          organisationId: activeOrg.organisation.id,
          body: payload,
        }
      );

      await onSaved(res.asset.id);
    } catch (err: any) {
      setError(err?.message || 'Unable to save asset.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isTechnicianEdit && step === 1) {
      handleNextStep();
      return;
    }
    await submitAsset();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-stretch sm:items-center justify-center sm:p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 sm:rounded-lg max-w-3xl w-full min-h-[100dvh] sm:min-h-0 sm:max-h-[92dvh] p-4 sm:p-6 pt-safe pb-safe overflow-y-auto flex flex-col">
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-200">
          <div className="flex items-start gap-3 min-w-0">
            {!isTechnicianEdit && step === 2 ? (
              <BackButton
                onClick={() => {
                  setError(null);
                  setStep(1);
                }}
                label="Back"
                destinationHint="Step 1: Identity & Specs"
              />
            ) : (
              <BackButton onClick={onClose} label="Back" destinationHint="Asset Register" />
            )}
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-[#0F1E36] truncate">
                {editingAsset ? `Edit Asset ${editingAsset.assetCode}` : 'Register New Asset'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {isTechnicianEdit
                  ? 'Technician access: only Condition, Photo URL, and Description notes may be updated.'
                  : step === 1
                  ? 'Step 1 of 2 · Asset Identity, Category & Specifications'
                  : 'Step 2 of 2 · Location, Custody & Financial Metadata'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-5">
          {error && (
            <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-md text-sm text-red-800">
              {error}
            </div>
          )}

          {(isTechnicianEdit || step === 1) && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Asset Name *</label>
              <input
                type="text"
                required
                disabled={isTechnicianEdit}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Dell Latitude 5540 Workstation"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600 disabled:bg-slate-50 disabled:text-slate-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Asset ID (Optional)
              </label>
              <input
                type="text"
                disabled={isTechnicianEdit}
                value={assetCode}
                onChange={(e) => setAssetCode(e.target.value.toUpperCase())}
                placeholder="Auto-generated"
                className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-md focus:outline-none focus:border-teal-600 disabled:bg-slate-50 disabled:text-slate-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Category *</label>
              <select
                required
                disabled={isTechnicianEdit}
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600 disabled:bg-slate-50 disabled:text-slate-500"
              >
                <option value="">Select category…</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Serial Number {selectedCategory?.requiresSerialNumber ? '*' : ''}
              </label>
              <input
                type="text"
                required={Boolean(selectedCategory?.requiresSerialNumber)}
                disabled={isTechnicianEdit}
                value={serialNumber}
                onChange={(e) => setSerialNumber(e.target.value)}
                placeholder="Manufacturer S/N"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-teal-600 disabled:bg-slate-50 disabled:text-slate-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
              >
                {ASSET_STATUSES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Manufacturer</label>
              <input
                type="text"
                disabled={isTechnicianEdit}
                value={manufacturer}
                onChange={(e) => setManufacturer(e.target.value)}
                placeholder="e.g. Dell, GE Healthcare"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600 disabled:bg-slate-50 disabled:text-slate-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Model</label>
              <input
                type="text"
                disabled={isTechnicianEdit}
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="Model number"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600 disabled:bg-slate-50 disabled:text-slate-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Condition</label>
              <select
                value={condition}
                onChange={(e) => setCondition(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
              >
                {ASSET_CONDITIONS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          )}

          {(isTechnicianEdit || step === 2) && (
          <>
          <div className="border-t border-slate-200 pt-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Branch</label>
              <select
                disabled={isTechnicianEdit}
                value={branchId}
                onChange={(e) => {
                  setBranchId(e.target.value);
                  setBuildingId('');
                }}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600 disabled:bg-slate-50 disabled:text-slate-500"
              >
                <option value="">Unassigned</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Building</label>
              <select
                disabled={isTechnicianEdit}
                value={buildingId}
                onChange={(e) => setBuildingId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600 disabled:bg-slate-50 disabled:text-slate-500"
              >
                <option value="">Unassigned</option>
                {filteredBuildings.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Department</label>
              <select
                disabled={isTechnicianEdit}
                value={departmentId}
                onChange={(e) => setDepartmentId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600 disabled:bg-slate-50 disabled:text-slate-500"
              >
                <option value="">Unassigned</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Floor</label>
              <input
                type="text"
                disabled={isTechnicianEdit}
                value={floor}
                onChange={(e) => setFloor(e.target.value)}
                placeholder="e.g. 2nd Floor"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600 disabled:bg-slate-50 disabled:text-slate-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Room / Lab</label>
              <input
                type="text"
                disabled={isTechnicianEdit}
                value={room}
                onChange={(e) => setRoom(e.target.value)}
                placeholder="e.g. Suite 204"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600 disabled:bg-slate-50 disabled:text-slate-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Custodian / Assigned Staff
              </label>
              <input
                type="text"
                disabled={isTechnicianEdit}
                value={custodianName}
                onChange={(e) => setCustodianName(e.target.value)}
                placeholder="Full name"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600 disabled:bg-slate-50 disabled:text-slate-500"
              />
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4 grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Purchase Cost ({currency})
              </label>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                disabled={isTechnicianEdit}
                value={purchaseCost}
                onChange={(e) => setPurchaseCost(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:border-teal-600 disabled:bg-slate-50 disabled:text-slate-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Purchase Date</label>
              <input
                type="date"
                disabled={isTechnicianEdit}
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600 disabled:bg-slate-50 disabled:text-slate-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Warranty Expiry
              </label>
              <input
                type="date"
                disabled={isTechnicianEdit}
                value={warrantyExpiryDate}
                onChange={(e) => setWarrantyExpiryDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600 disabled:bg-slate-50 disabled:text-slate-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Supplier</label>
              <input
                type="text"
                disabled={isTechnicianEdit}
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
                placeholder="Vendor name"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600 disabled:bg-slate-50 disabled:text-slate-500"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Custodian Email
              </label>
              <input
                type="email"
                disabled={isTechnicianEdit}
                value={custodianEmail}
                onChange={(e) => setCustodianEmail(e.target.value)}
                placeholder="staff@organisation.org"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600 disabled:bg-slate-50 disabled:text-slate-500"
              />
            </div>

            <div className="sm:col-span-2">
              <PhotoCaptureField
                label="Asset Photo (Optional)"
                value={photoUrl}
                onChange={setPhotoUrl}
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Document URL (https://)
              </label>
              <input
                type="url"
                disabled={isTechnicianEdit}
                value={documentUrl}
                onChange={(e) => setDocumentUrl(e.target.value)}
                placeholder="https://..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600 disabled:bg-slate-50 disabled:text-slate-500"
              />
            </div>

            <div className="sm:col-span-4">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Description & Specifications
              </label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Configuration, accessories, or compliance notes…"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
              />
            </div>
          </div>
          </>
          )}

          <div className="sticky bottom-0 bg-white flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2.5 pt-3 pb-safe border-t border-slate-200">
            <div className="flex items-center gap-2">
              {!isTechnicianEdit && step === 2 && (
                <BackButton
                  onClick={() => {
                    setError(null);
                    setStep(1);
                  }}
                  label="Previous Step"
                  destinationHint="Step 1"
                />
              )}
              <button
                type="button"
                onClick={onClose}
                className="flex-1 sm:flex-none min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              {!isTechnicianEdit && step === 1 ? (
                <>
                  {editingAsset && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={submitAsset}
                      className="min-h-[44px] px-4 py-2 text-sm font-medium text-[#0F1E36] border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                    >
                      {submitting ? 'Saving…' : 'Save Changes'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleNextStep}
                    className="min-h-[44px] px-5 py-2 text-sm font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-md cursor-pointer"
                  >
                    Next: Location &amp; Finance
                  </button>
                </>
              ) : (
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[44px] px-5 py-2 text-sm font-semibold text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-60 rounded-md cursor-pointer"
                >
                  {submitting ? 'Saving…' : editingAsset ? 'Save Changes' : 'Register Asset'}
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
