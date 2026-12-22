import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  Printer,
  QrCode,
  Search,
  Square,
  X,
} from 'lucide-react';
import {
  BADGE_PRESETS,
  BADGE_THEMES,
  PAGE_SIZES,
  buildBadgeItems,
  clampBadgeSize,
  computeBadgeSheetLayout,
  deriveDepartmentPrefix,
  exportBadgesToPdf,
  paginateBadges,
  sanitizeDepartmentPrefix,
  type BadgeContentConfig,
  type BadgePageSizeId,
  type BadgePrefixConfig,
  type BadgePrefixMode,
  type BadgePresetId,
  type BadgeSeparator,
  type BadgeThemeId,
  type RenderedBadgeItem,
} from '../lib/qrBadges';
import type { AssetListRow, Branch, Department } from '../types/client';

export interface BatchQrBadgeModalProps {
  open: boolean;
  onClose: () => void;
  assets: AssetListRow[];
  departments: Department[];
  branches: Branch[];
  organisationName: string;
  initialSelectedIds?: number[];
}

const PREVIEW_MM_TO_PX = 2.6;

interface BadgeCardViewProps {
  badge: RenderedBadgeItem;
  widthMm: number;
  heightMm: number;
  qrSizeMm: number;
  content: BadgeContentConfig;
  organisationName: string;
  scale?: number;
}

const BadgeCardView: React.FC<BadgeCardViewProps> = ({
  badge,
  widthMm,
  heightMm,
  qrSizeMm,
  content,
  organisationName,
  scale = 1,
}) => {
  const theme = BADGE_THEMES[content.theme];
  const isCompact = heightMm < 30 || widthMm < 56;
  const unit = scale === 1 ? 'mm' : 'px';
  const dim = (mm: number) => `${(mm * scale).toFixed(2)}${unit}`;

  const headerText = content.showOrgName
    ? organisationName
    : content.showDepartmentName && badge.departmentName
    ? badge.departmentName
    : 'ASETRA ASSET';

  const detailLines: string[] = [];
  if (content.showDepartmentName && badge.departmentName && content.showOrgName) {
    detailLines.push(`Dept: ${badge.departmentName}`);
  }
  if (content.showSerialNumber && badge.serialNumber) {
    detailLines.push(`SN: ${badge.serialNumber}`);
  }
  if (content.showLocation && badge.location) {
    detailLines.push(badge.location);
  }
  if (content.showCustodian && badge.custodianName) {
    detailLines.push(`Cust: ${badge.custodianName}`);
  }

  return (
    <div
      className="bg-white overflow-hidden flex flex-col box-border select-none"
      style={{
        width: dim(widthMm),
        height: dim(heightMm),
        borderWidth: content.showCutGuides ? (scale === 1 ? '0.25mm' : '1px') : 0,
        borderStyle: content.showCutGuides ? 'solid' : 'none',
        borderColor: theme.borderHex,
      }}
    >
      <div
        className="shrink-0 w-full"
        style={{
          height: dim(isCompact ? 1.6 : 2.2),
          backgroundColor: theme.accentHex,
        }}
      />
      <div
        className="flex-1 min-h-0 flex items-center"
        style={{
          padding: dim(isCompact ? 1.6 : 2.3),
          gap: dim(isCompact ? 1.6 : 2.2),
        }}
      >
        <div
          className="shrink-0 flex items-center justify-center bg-white"
          style={{
            width: dim(Math.min(qrSizeMm, heightMm - (isCompact ? 6.2 : 8.2))),
            height: dim(Math.min(qrSizeMm, heightMm - (isCompact ? 6.2 : 8.2))),
          }}
        >
          {badge.qrDataUrl ? (
            <img
              src={badge.qrDataUrl}
              alt={`QR code for ${badge.displayCode}`}
              className="w-full h-full object-contain"
            />
          ) : (
            <div
              className="w-full h-full flex items-center justify-center border border-dashed border-slate-300"
              aria-hidden="true"
            >
              <QrCode className="w-1/2 h-1/2 text-slate-300" />
            </div>
          )}
        </div>

        <div className="flex-1 min-w-0 h-full flex flex-col justify-between overflow-hidden">
          <div className="min-w-0">
            <div
              className="font-bold uppercase tracking-wide truncate leading-tight"
              style={{
                color: theme.accentHex,
                fontSize: dim(isCompact ? 1.85 : 2.15),
              }}
            >
              {headerText}
            </div>
            <div
              className="font-mono font-bold leading-tight truncate"
              style={{
                color: theme.textHex,
                fontSize: dim(
                  isCompact ? 2.65 : badge.displayCode.length > 14 ? 2.75 : 3.25
                ),
                marginTop: dim(0.5),
              }}
            >
              {badge.displayCode}
            </div>
            <div
              className={`font-semibold leading-tight ${isCompact ? 'truncate' : 'line-clamp-2'}`}
              style={{
                color: theme.textHex,
                fontSize: dim(isCompact ? 2.05 : 2.4),
                marginTop: dim(0.45),
              }}
            >
              {badge.name}
            </div>
            {detailLines.length > 0 && (
              <div
                className="overflow-hidden"
                style={{
                  marginTop: dim(0.55),
                  color: theme.mutedHex,
                  fontSize: dim(isCompact ? 1.7 : 1.95),
                  lineHeight: 1.22,
                }}
              >
                {detailLines.slice(0, isCompact ? 2 : 3).map((line, i) => (
                  <div key={i} className="truncate">
                    {line}
                  </div>
                ))}
              </div>
            )}
          </div>

          {!isCompact && (
            <div
              className="font-mono truncate"
              style={{
                color: theme.mutedHex,
                fontSize: dim(1.65),
              }}
            >
              ID: {badge.qrToken.slice(0, 8).toUpperCase()}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const BatchQrBadgeModal: React.FC<BatchQrBadgeModalProps> = ({
  open,
  onClose,
  assets,
  departments,
  branches,
  organisationName,
  initialSelectedIds,
}) => {
  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());
  const [assetSearch, setAssetSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [branchFilter, setBranchFilter] = useState('');

  // Sizing state
  const [presetId, setPresetId] = useState<BadgePresetId>('medium');
  const [customWidthMm, setCustomWidthMm] = useState(65);
  const [customHeightMm, setCustomHeightMm] = useState(35);
  const [pageSize, setPageSize] = useState<BadgePageSizeId>('a4');
  const [marginMm, setMarginMm] = useState(PAGE_SIZES.a4.defaultMarginMm);
  const [gapMm, setGapMm] = useState(PAGE_SIZES.a4.defaultGapMm);

  // Department prefix state
  const [prefixEnabled, setPrefixEnabled] = useState(true);
  const [prefixMode, setPrefixMode] = useState<BadgePrefixMode>('auto');
  const [customPrefix, setCustomPrefix] = useState('HQ');
  const [fallbackPrefix, setFallbackPrefix] = useState('GEN');
  const [separator, setSeparator] = useState<BadgeSeparator>('-');
  const [departmentOverrides, setDepartmentOverrides] = useState<Record<number, string>>({});

  // Badge display content
  const [content, setContent] = useState<BadgeContentConfig>({
    showOrgName: true,
    showDepartmentName: true,
    showSerialNumber: true,
    showLocation: true,
    showCustodian: false,
    showCutGuides: true,
    theme: 'teal',
  });

  // Preview, QR cache, & export state
  const [previewPage, setPreviewPage] = useState(1);
  const [qrMap, setQrMap] = useState<Record<string, string>>({});
  const [generatingQr, setGeneratingQr] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusSuccess, setStatusSuccess] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'assets' | 'layout' | 'preview'>('assets');
  const wasOpenRef = useRef(false);
  const printStyleRef = useRef<HTMLStyleElement | null>(null);

  // Initialize selection each time modal transitions from closed -> open.
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      if (initialSelectedIds && initialSelectedIds.length > 0) {
        setSelectedIds(new Set(initialSelectedIds));
      } else {
        setSelectedIds(new Set(assets.map((row) => row.asset.id)));
      }
      setPreviewPage(1);
      setStatusError(null);
      setStatusSuccess(null);
      setActiveTab('layout');
    }
    wasOpenRef.current = open;
  }, [open, initialSelectedIds, assets]);

  // Close on Escape key
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const handleSelectPreset = (nextPreset: BadgePresetId) => {
    setPresetId(nextPreset);
    const preset = BADGE_PRESETS.find((p) => p.id === nextPreset);
    if (preset && nextPreset !== 'custom') {
      setCustomWidthMm(preset.widthMm);
      setCustomHeightMm(preset.heightMm);
    }
    setPreviewPage(1);
  };

  const handlePageSizeChange = (nextPage: BadgePageSizeId) => {
    setPageSize(nextPage);
    setMarginMm(PAGE_SIZES[nextPage].defaultMarginMm);
    setGapMm(PAGE_SIZES[nextPage].defaultGapMm);
    setPreviewPage(1);
  };

  const activeSize = useMemo(
    () => clampBadgeSize(customWidthMm, customHeightMm),
    [customWidthMm, customHeightMm]
  );

  const layout = useMemo(
    () => computeBadgeSheetLayout(activeSize, pageSize, marginMm, gapMm),
    [activeSize, pageSize, marginMm, gapMm]
  );

  const prefixConfig: BadgePrefixConfig = useMemo(
    () => ({
      enabled: prefixEnabled,
      mode: prefixMode,
      customPrefix,
      fallbackPrefix,
      separator,
      departmentOverrides,
    }),
    [prefixEnabled, prefixMode, customPrefix, fallbackPrefix, separator, departmentOverrides]
  );

  const filteredAssetRows = useMemo(() => {
    const q = assetSearch.trim().toLowerCase();
    return assets.filter((row) => {
      if (deptFilter && String(row.asset.departmentId ?? '') !== deptFilter) {
        return false;
      }
      if (branchFilter && String(row.asset.branchId ?? '') !== branchFilter) {
        return false;
      }
      if (!q) return true;
      return (
        row.asset.assetCode.toLowerCase().includes(q) ||
        row.asset.name.toLowerCase().includes(q) ||
        (row.asset.serialNumber || '').toLowerCase().includes(q) ||
        (row.departmentName || '').toLowerCase().includes(q) ||
        (row.branchName || '').toLowerCase().includes(q)
      );
    });
  }, [assets, assetSearch, deptFilter, branchFilter]);

  const selectedRows = useMemo(
    () => assets.filter((row) => selectedIds.has(row.asset.id)),
    [assets, selectedIds]
  );

  const badgeItems = useMemo(
    () => buildBadgeItems(selectedRows, departments, prefixConfig, qrMap),
    [selectedRows, departments, prefixConfig, qrMap]
  );

  const badgePages = useMemo(
    () => paginateBadges(badgeItems, layout.perPage),
    [badgeItems, layout.perPage]
  );

  const totalPreviewPages = Math.max(1, badgePages.length);
  const safePreviewPage = Math.min(previewPage, totalPreviewPages);
  const currentPreviewBadges = badgePages[safePreviewPage - 1] ?? [];

  // Generate QR data URLs client-side via dynamic qrcode import (cached by token + theme).
  useEffect(() => {
    if (!open || selectedRows.length === 0) return;
    const qrDark = BADGE_THEMES[content.theme].qrDarkHex;
    const cacheNeedsTheme = selectedRows.filter(
      (row) => !qrMap[`${row.asset.qrToken}:${qrDark}`]
    );
    if (cacheNeedsTheme.length === 0) return;

    let cancelled = false;
    setGeneratingQr(true);
    setStatusError(null);

    (async () => {
      try {
        const QRCode = (await import('qrcode')).default;
        const additions: Record<string, string> = {};
        const origin = typeof window !== 'undefined' ? window.location.origin : '';

        // Process in small batches so UI stays responsive for large selections
        const batchSize = 12;
        for (let i = 0; i < cacheNeedsTheme.length; i += batchSize) {
          if (cancelled) return;
          const slice = cacheNeedsTheme.slice(i, i + batchSize);
          await Promise.all(
            slice.map(async (row) => {
              const verifyUrl = `${origin}/?verify=${encodeURIComponent(row.asset.qrToken)}`;
              const dataUrl = await QRCode.toDataURL(verifyUrl, {
                width: 360,
                margin: 1,
                errorCorrectionLevel: 'M',
                color: { dark: qrDark, light: '#ffffff' },
              });
              additions[`${row.asset.qrToken}:${qrDark}`] = dataUrl;
            })
          );
        }

        if (!cancelled && Object.keys(additions).length > 0) {
          setQrMap((prev) => ({ ...prev, ...additions }));
        }
      } catch (err: any) {
        if (!cancelled) {
          setStatusError(err?.message || 'Failed to generate QR codes.');
        }
      } finally {
        if (!cancelled) {
          setGeneratingQr(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, selectedRows, content.theme, qrMap]);

  // Build theme-scoped QR map passed into preview & PDF export
  const themedBadgeItems = useMemo(() => {
    const qrDark = BADGE_THEMES[content.theme].qrDarkHex;
    return badgeItems.map((item) => ({
      ...item,
      qrDataUrl: qrMap[`${item.qrToken}:${qrDark}`] || '',
    }));
  }, [badgeItems, qrMap, content.theme]);

  const themedBadgePages = useMemo(
    () => paginateBadges(themedBadgeItems, layout.perPage),
    [themedBadgeItems, layout.perPage]
  );

  const visiblePreviewBadges = themedBadgePages[safePreviewPage - 1] ?? [];

  const toggleAsset = (assetId: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(assetId)) next.delete(assetId);
      else next.add(assetId);
      return next;
    });
    setPreviewPage(1);
  };

  const selectAllFiltered = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const row of filteredAssetRows) {
        next.add(row.asset.id);
      }
      return next;
    });
    setPreviewPage(1);
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
    setPreviewPage(1);
  };

  const cleanupPrintState = () => {
    if (typeof document === 'undefined') return;
    document.body.classList.remove('printing-badges');
    if (printStyleRef.current) {
      printStyleRef.current.remove();
      printStyleRef.current = null;
    }
  };

  useEffect(() => {
    return () => cleanupPrintState();
  }, []);

  const handlePrintSheet = () => {
    if (themedBadgeItems.length === 0) return;
    setStatusError(null);
    setStatusSuccess(null);

    if (typeof document === 'undefined' || typeof window === 'undefined') return;

    cleanupPrintState();
    const styleEl = document.createElement('style');
    styleEl.textContent = `@page { size: ${layout.pageWidthMm}mm ${layout.pageHeightMm}mm; margin: 0; }`;
    document.head.appendChild(styleEl);
    printStyleRef.current = styleEl;
    document.body.classList.add('printing-badges');

    const onAfterPrint = () => {
      cleanupPrintState();
      window.removeEventListener('afterprint', onAfterPrint);
    };
    window.addEventListener('afterprint', onAfterPrint);

    window.setTimeout(() => {
      window.print();
      // Fallback cleanup in case a browser does not fire afterprint
      window.setTimeout(cleanupPrintState, 1500);
    }, 60);
  };

  const handleDownloadPdf = async () => {
    if (themedBadgeItems.length === 0) return;
    setExportingPdf(true);
    setStatusError(null);
    setStatusSuccess(null);
    try {
      const filename = await exportBadgesToPdf({
        badges: themedBadgeItems,
        layout,
        content,
        organisationName,
      });
      setStatusSuccess(`Downloaded ${filename} (${themedBadgeItems.length} labels)`);
    } catch (err: any) {
      setStatusError(err?.message || 'Unable to export badge PDF.');
    } finally {
      setExportingPdf(false);
    }
  };

  if (!open) return null;

  const previewScale =
    pageSize === 'thermal'
      ? Math.min(3.8, Math.max(2.0, 260 / Math.max(layout.pageWidthMm, layout.pageHeightMm)))
      : Math.min(PREVIEW_MM_TO_PX, 460 / layout.pageWidthMm);

  const missingQrCount = themedBadgeItems.filter((item) => !item.qrDataUrl).length;
  const actionsDisabled = selectedRows.length === 0 || generatingQr || missingQrCount > 0 || exportingPdf;

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="batch-qr-modal-title"
        className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-0 sm:p-4 no-print"
      >
        <div className="bg-white w-full h-full sm:h-[92vh] sm:max-w-6xl sm:rounded-xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
          {/* Header */}
          <div className="px-4 sm:px-6 py-3.5 bg-[#0F1E36] text-white flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-teal-500/20 border border-teal-400/35 flex items-center justify-center shrink-0">
                <QrCode className="w-5 h-5 text-teal-300" />
              </div>
              <div className="min-w-0">
                <h2
                  id="batch-qr-modal-title"
                  className="text-sm sm:text-base font-bold font-display truncate"
                >
                  Batch QR Code Badge Generator
                </h2>
                <p className="text-[11px] text-slate-300 truncate">
                  {selectedRows.length} asset{selectedRows.length === 1 ? '' : 's'} selected ·{' '}
                  {layout.badgeWidthMm} × {layout.badgeHeightMm} mm · {layout.columns} × {layout.rows}{' '}
                  ({layout.perPage}/page) · {totalPreviewPages} page
                  {totalPreviewPages === 1 ? '' : 's'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close batch QR badge generator"
              className="p-2 text-slate-300 hover:text-white hover:bg-white/10 rounded-md cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Mobile section tabs (< lg) */}
          <div className="lg:hidden grid grid-cols-3 border-b border-slate-200 bg-slate-50 text-xs font-semibold shrink-0">
            {(
              [
                { id: 'assets', label: `Assets (${selectedRows.length})` },
                { id: 'layout', label: 'Size & Prefix' },
                { id: 'preview', label: 'Preview' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`py-2.5 px-2 border-b-2 cursor-pointer transition-colors ${
                  activeTab === tab.id
                    ? 'border-teal-600 text-teal-800 bg-white'
                    : 'border-transparent text-slate-600'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Main 3-column body */}
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
            {/* Column 1: Asset selection */}
            <div
              className={`${
                activeTab === 'assets' ? 'flex' : 'hidden'
              } lg:flex lg:col-span-4 flex-col min-h-0 border-r border-slate-200 bg-white`}
            >
              <div className="p-3.5 border-b border-slate-200 space-y-2.5 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#0F1E36]">
                    1. Select Assets ({selectedRows.length}/{assets.length})
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={selectAllFiltered}
                      className="text-[11px] font-semibold text-teal-700 hover:underline cursor-pointer"
                    >
                      Select filtered
                    </button>
                    <span className="text-slate-300">·</span>
                    <button
                      type="button"
                      onClick={clearSelection}
                      className="text-[11px] font-medium text-slate-600 hover:underline cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={assetSearch}
                    onChange={(e) => setAssetSearch(e.target.value)}
                    placeholder="Filter by code, name, serial…"
                    className="w-full pl-8 pr-2.5 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:border-teal-600"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={deptFilter}
                    onChange={(e) => setDeptFilter(e.target.value)}
                    aria-label="Filter by department"
                    className="px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
                  >
                    <option value="">All Departments</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={branchFilter}
                    onChange={(e) => setBranchFilter(e.target.value)}
                    aria-label="Filter by branch"
                    className="px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:border-teal-600"
                  >
                    <option value="">All Branches</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
                {filteredAssetRows.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    No assets match your current filter.
                  </div>
                ) : (
                  filteredAssetRows.map((row) => {
                    const checked = selectedIds.has(row.asset.id);
                    const badgePreview = badgeItems.find((b) => b.assetId === row.asset.id);
                    return (
                      <button
                        key={row.asset.id}
                        type="button"
                        onClick={() => toggleAsset(row.asset.id)}
                        className={`w-full px-3.5 py-2.5 flex items-start gap-2.5 text-left hover:bg-slate-50 transition-colors cursor-pointer ${
                          checked ? 'bg-teal-50/45' : ''
                        }`}
                      >
                        {checked ? (
                          <CheckSquare className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-xs font-semibold text-[#0F1E36] truncate">
                              {badgePreview ? badgePreview.displayCode : row.asset.assetCode}
                            </span>
                            {row.departmentName && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 shrink-0 max-w-[110px] truncate">
                                {row.departmentName}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-700 truncate mt-0.5">
                            {row.asset.name}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Column 2: Sizing, Department Prefix, & Display options */}
            <div
              className={`${
                activeTab === 'layout' ? 'block' : 'hidden'
              } lg:block lg:col-span-3 overflow-y-auto border-r border-slate-200 bg-slate-50/60 p-4 space-y-5`}
            >
              {/* Sizing */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-bold text-[#0F1E36] uppercase tracking-wider">
                  2. Label Size & Paper
                </h3>
                <div className="space-y-1.5">
                  {BADGE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectPreset(preset.id)}
                      className={`w-full text-left px-3 py-2 rounded-md border text-xs transition-colors cursor-pointer ${
                        presetId === preset.id
                          ? 'bg-teal-50 border-teal-600 text-[#0F1E36]'
                          : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                      }`}
                    >
                      <div className="font-semibold flex items-center justify-between gap-2">
                        <span>{preset.label}</span>
                        {preset.id !== 'custom' && (
                          <span className="font-mono text-[10px] text-slate-500">
                            {preset.widthMm}×{preset.heightMm}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{preset.description}</div>
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <label className="text-[11px] font-medium text-slate-700">
                    Width (mm)
                    <input
                      type="number"
                      min={30}
                      max={180}
                      step={0.5}
                      value={customWidthMm}
                      onChange={(e) => {
                        setPresetId('custom');
                        setCustomWidthMm(Number(e.target.value) || 30);
                      }}
                      className="mt-1 w-full px-2 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
                    />
                  </label>
                  <label className="text-[11px] font-medium text-slate-700">
                    Height (mm)
                    <input
                      type="number"
                      min={20}
                      max={120}
                      step={0.5}
                      value={customHeightMm}
                      onChange={(e) => {
                        setPresetId('custom');
                        setCustomHeightMm(Number(e.target.value) || 20);
                      }}
                      className="mt-1 w-full px-2 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
                    />
                  </label>
                </div>

                <label className="block text-[11px] font-medium text-slate-700">
                  Paper / Printer Target
                  <select
                    value={pageSize}
                    onChange={(e) => handlePageSizeChange(e.target.value as BadgePageSizeId)}
                    className="mt-1 w-full px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                  >
                    {(Object.keys(PAGE_SIZES) as BadgePageSizeId[]).map((key) => (
                      <option key={key} value={key}>
                        {PAGE_SIZES[key].label}
                      </option>
                    ))}
                  </select>
                </label>

                {pageSize !== 'thermal' && (
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-[11px] font-medium text-slate-700">
                      Margin (mm)
                      <input
                        type="number"
                        min={0}
                        max={25}
                        step={0.5}
                        value={marginMm}
                        onChange={(e) => setMarginMm(Math.max(0, Number(e.target.value) || 0))}
                        className="mt-1 w-full px-2 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
                      />
                    </label>
                    <label className="text-[11px] font-medium text-slate-700">
                      Gap (mm)
                      <input
                        type="number"
                        min={0}
                        max={15}
                        step={0.5}
                        value={gapMm}
                        onChange={(e) => setGapMm(Math.max(0, Number(e.target.value) || 0))}
                        className="mt-1 w-full px-2 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
                      />
                    </label>
                  </div>
                )}
              </div>

              {/* Department Prefix */}
              <div className="space-y-2.5 pt-4 border-t border-slate-200">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-[#0F1E36] uppercase tracking-wider">
                    3. Department Prefix
                  </h3>
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={prefixEnabled}
                      onChange={(e) => setPrefixEnabled(e.target.checked)}
                      className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                    />
                    <span>Enable</span>
                  </label>
                </div>

                {prefixEnabled && (
                  <div className="space-y-2.5">
                    <select
                      aria-label="Department prefix mode"
                      value={prefixMode}
                      onChange={(e) => setPrefixMode(e.target.value as BadgePrefixMode)}
                      className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                    >
                      <option value="auto">Auto from department code</option>
                      <option value="custom">Single custom prefix</option>
                      <option value="per-department">Custom per department</option>
                    </select>

                    {prefixMode === 'custom' && (
                      <label className="block text-[11px] font-medium text-slate-700">
                        Batch Prefix
                        <input
                          type="text"
                          value={customPrefix}
                          maxLength={16}
                          onChange={(e) => setCustomPrefix(sanitizeDepartmentPrefix(e.target.value))}
                          placeholder="e.g. HQ-IT"
                          className="mt-1 w-full px-2 py-1.5 text-xs font-mono uppercase border border-slate-300 rounded-md bg-white"
                        />
                      </label>
                    )}

                    {prefixMode === 'auto' && (
                      <label className="block text-[11px] font-medium text-slate-700">
                        Unassigned Fallback Prefix
                        <input
                          type="text"
                          value={fallbackPrefix}
                          maxLength={16}
                          onChange={(e) =>
                            setFallbackPrefix(sanitizeDepartmentPrefix(e.target.value))
                          }
                          placeholder="e.g. GEN"
                          className="mt-1 w-full px-2 py-1.5 text-xs font-mono uppercase border border-slate-300 rounded-md bg-white"
                        />
                      </label>
                    )}

                    {prefixMode === 'per-department' && (
                      <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                        {departments.length === 0 ? (
                          <div className="text-[11px] text-slate-500">
                            No departments configured yet.
                          </div>
                        ) : (
                          departments.map((dept) => (
                            <div key={dept.id} className="flex items-center justify-between gap-2">
                              <span className="text-[11px] text-slate-700 truncate flex-1">
                                {dept.name}
                              </span>
                              <input
                                type="text"
                                maxLength={16}
                                value={
                                  departmentOverrides[dept.id] ?? deriveDepartmentPrefix(dept)
                                }
                                onChange={(e) =>
                                  setDepartmentOverrides((prev) => ({
                                    ...prev,
                                    [dept.id]: sanitizeDepartmentPrefix(e.target.value),
                                  }))
                                }
                                className="w-20 px-2 py-1 text-[11px] font-mono uppercase border border-slate-300 rounded bg-white"
                              />
                            </div>
                          ))
                        )}
                      </div>
                    )}

                    <label className="block text-[11px] font-medium text-slate-700">
                      Separator
                      <select
                        value={separator}
                        onChange={(e) => setSeparator(e.target.value as BadgeSeparator)}
                        className="mt-1 w-full px-2 py-1.5 text-xs font-mono border border-slate-300 rounded-md bg-white"
                      >
                        <option value="-">Hyphen (IT-AST-001)</option>
                        <option value="/">Slash (IT/AST-001)</option>
                        <option value="_">Underscore (IT_AST-001)</option>
                        <option value=" · ">Dot (IT · AST-001)</option>
                      </select>
                    </label>
                    <p className="text-[10px] text-slate-500 leading-relaxed">
                      Prefix is printed on the badge label only. Each QR code stays linked to the
                      asset&apos;s permanent verification token.
                    </p>
                  </div>
                )}
              </div>

              {/* Theme & Fields */}
              <div className="space-y-2.5 pt-4 border-t border-slate-200">
                <h3 className="text-xs font-bold text-[#0F1E36] uppercase tracking-wider">
                  4. Style & Fields
                </h3>
                <div className="grid grid-cols-3 gap-1.5">
                  {(Object.keys(BADGE_THEMES) as BadgeThemeId[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setContent((c) => ({ ...c, theme: t }))}
                      className={`px-2 py-1.5 rounded border text-[11px] font-semibold cursor-pointer ${
                        content.theme === t
                          ? 'border-teal-600 bg-teal-50 text-[#0F1E36]'
                          : 'border-slate-200 bg-white text-slate-600'
                      }`}
                    >
                      {t === 'teal' ? 'Teal' : t === 'navy' ? 'Navy' : 'B&W'}
                    </button>
                  ))}
                </div>

                <div className="space-y-1.5 text-xs text-slate-700 pt-1">
                  {(
                    [
                      { key: 'showOrgName', label: 'Organisation header' },
                      { key: 'showDepartmentName', label: 'Department name' },
                      { key: 'showSerialNumber', label: 'Serial number' },
                      { key: 'showLocation', label: 'Branch / room location' },
                      { key: 'showCustodian', label: 'Custodian name' },
                      { key: 'showCutGuides', label: 'Border / cut guides' },
                    ] as const
                  ).map((field) => (
                    <label
                      key={field.key}
                      className="flex items-center gap-2 text-[11px] cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={content[field.key]}
                        onChange={(e) =>
                          setContent((prev) => ({ ...prev, [field.key]: e.target.checked }))
                        }
                        className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                      />
                      <span>{field.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            {/* Column 3: Live Sheet Preview */}
            <div
              className={`${
                activeTab === 'preview' ? 'flex' : 'hidden'
              } lg:flex lg:col-span-5 flex-col min-h-0 bg-slate-200/70`}
            >
              <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
                <span className="text-xs font-bold text-[#0F1E36]">
                  Live Preview ({PAGE_SIZES[pageSize].label.split(' (')[0]})
                </span>
                <div className="flex items-center gap-1.5 text-xs">
                  {generatingQr && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-teal-700 mr-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Generating QR…
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={safePreviewPage <= 1}
                    onClick={() => setPreviewPage((p) => Math.max(1, p - 1))}
                    aria-label="Previous preview page"
                    className="p-1 border border-slate-300 rounded hover:bg-slate-50 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="font-mono tabular-nums text-[11px] text-slate-700 px-1">
                    {safePreviewPage}/{totalPreviewPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePreviewPage >= totalPreviewPages}
                    onClick={() => setPreviewPage((p) => Math.min(totalPreviewPages, p + 1))}
                    aria-label="Next preview page"
                    className="p-1 border border-slate-300 rounded hover:bg-slate-50 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-auto p-4 flex items-start justify-center">
                {selectedRows.length === 0 ? (
                  <div className="m-auto text-center text-xs text-slate-600 bg-white border border-slate-200 rounded-lg p-8 max-w-xs">
                    <QrCode className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="font-semibold text-slate-800">No assets selected</p>
                    <p className="mt-1 text-[11px] text-slate-500">
                      Select one or more assets from the list to preview printable badges.
                    </p>
                  </div>
                ) : (
                  <div
                    className="bg-white shadow-md border border-slate-300 shrink-0"
                    style={{
                      width: `${(layout.pageWidthMm * previewScale).toFixed(1)}px`,
                      height: `${(layout.pageHeightMm * previewScale).toFixed(1)}px`,
                      paddingTop: `${(layout.startYMm * previewScale).toFixed(1)}px`,
                      paddingLeft: `${(layout.startXMm * previewScale).toFixed(1)}px`,
                    }}
                  >
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: `repeat(${layout.columns}, ${(
                          layout.badgeWidthMm * previewScale
                        ).toFixed(2)}px)`,
                        columnGap: `${(layout.gapMm * previewScale).toFixed(2)}px`,
                        rowGap: `${(layout.gapMm * previewScale).toFixed(2)}px`,
                      }}
                    >
                      {visiblePreviewBadges.map((badge) => (
                        <BadgeCardView
                          key={badge.assetId}
                          badge={badge}
                          widthMm={layout.badgeWidthMm}
                          heightMm={layout.badgeHeightMm}
                          qrSizeMm={layout.qrSizeMm}
                          content={content}
                          organisationName={organisationName}
                          scale={previewScale}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {currentPreviewBadges.length > 0 && (
                <div className="px-4 py-2 bg-white border-t border-slate-200 text-[11px] text-slate-500 flex items-center justify-between gap-2 shrink-0">
                  <span>
                    Showing {currentPreviewBadges.length} of {themedBadgeItems.length} labels
                  </span>
                  <span className="font-mono tabular-nums">
                    Print at 100% scale (actual size)
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Footer actions */}
          <div className="px-4 sm:px-6 py-3 bg-white border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
            <div className="text-xs min-h-[18px]">
              {statusError ? (
                <span role="alert" className="text-rose-700 font-medium">
                  {statusError}
                </span>
              ) : statusSuccess ? (
                <span role="status" className="text-emerald-700 font-medium">
                  {statusSuccess}
                </span>
              ) : (
                <span className="text-slate-500">
                  {generatingQr
                    ? `Preparing QR codes (${themedBadgeItems.length - missingQrCount}/${themedBadgeItems.length})…`
                    : `${themedBadgeItems.length} label${
                        themedBadgeItems.length === 1 ? '' : 's'
                      } ready across ${totalPreviewPages} page${
                        totalPreviewPages === 1 ? '' : 's'
                      }`}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] sm:min-h-0 px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={handlePrintSheet}
                disabled={actionsDisabled}
                className="min-h-[40px] sm:min-h-0 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0F1E36] bg-white border border-slate-300 hover:bg-slate-50 rounded-md disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Sheet</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadPdf}
                disabled={actionsDisabled}
                className="min-h-[40px] sm:min-h-0 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-600 hover:bg-teal-700 rounded-md disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
              >
                {exportingPdf ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>{exportingPdf ? 'Exporting PDF…' : 'Download PDF'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Dedicated iframe-safe print portal (hidden on screen, sole content under body.printing-badges) */}
      {typeof document !== 'undefined' &&
        createPortal(
          <div id="asetra-badge-print-root" className="badge-print-only" aria-hidden="true">
            {themedBadgePages.map((pageBadges, pageIdx) => (
              <div
                key={pageIdx}
                className="badge-print-page bg-white box-border"
                style={{
                  width: `${layout.pageWidthMm}mm`,
                  height: `${layout.pageHeightMm}mm`,
                  paddingTop: `${layout.startYMm}mm`,
                  paddingLeft: `${layout.startXMm}mm`,
                }}
              >
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: `repeat(${layout.columns}, ${layout.badgeWidthMm}mm)`,
                    columnGap: `${layout.gapMm}mm`,
                    rowGap: `${layout.gapMm}mm`,
                  }}
                >
                  {pageBadges.map((badge) => (
                    <BadgeCardView
                      key={badge.assetId}
                      badge={badge}
                      widthMm={layout.badgeWidthMm}
                      heightMm={layout.badgeHeightMm}
                      qrSizeMm={layout.qrSizeMm}
                      content={content}
                      organisationName={organisationName}
                      scale={1}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>,
          document.body
        )}
    </>
  );
};
