import type { AssetListRow, Department } from '../types/client';

export type BadgePresetId = 'small' | 'medium' | 'large' | 'avery-l7160' | 'custom';
export type BadgePageSizeId = 'a4' | 'letter' | 'thermal';
export type BadgePrefixMode = 'auto' | 'custom' | 'per-department';
export type BadgeSeparator = '-' | '/' | '_' | ' · ';
export type BadgeThemeId = 'teal' | 'navy' | 'mono';

export interface BadgePreset {
  id: BadgePresetId;
  label: string;
  widthMm: number;
  heightMm: number;
  description: string;
}

export const BADGE_PRESETS: readonly BadgePreset[] = [
  {
    id: 'small',
    label: 'Compact Tag',
    widthMm: 50,
    heightMm: 25,
    description: '50 × 25 mm · Cables, chargers & peripherals',
  },
  {
    id: 'medium',
    label: 'Standard Asset',
    widthMm: 65,
    heightMm: 35,
    description: '65 × 35 mm · Laptops, monitors & desks',
  },
  {
    id: 'large',
    label: 'Equipment Badge',
    widthMm: 90,
    heightMm: 50,
    description: '90 × 50 mm · Servers, racks & machinery',
  },
  {
    id: 'avery-l7160',
    label: 'Sheet 21-up (L7160)',
    widthMm: 63.5,
    heightMm: 38.1,
    description: '63.5 × 38.1 mm · 3 × 7 A4 adhesive sheet',
  },
  {
    id: 'custom',
    label: 'Custom Size',
    widthMm: 70,
    heightMm: 40,
    description: 'Set exact width & height in millimeters',
  },
] as const;

export const PAGE_SIZES: Record<
  BadgePageSizeId,
  { label: string; widthMm: number; heightMm: number; defaultMarginMm: number; defaultGapMm: number }
> = {
  a4: {
    label: 'A4 Sheet (210 × 297 mm)',
    widthMm: 210,
    heightMm: 297,
    defaultMarginMm: 6,
    defaultGapMm: 2,
  },
  letter: {
    label: 'US Letter (215.9 × 279.4 mm)',
    widthMm: 215.9,
    heightMm: 279.4,
    defaultMarginMm: 6,
    defaultGapMm: 2,
  },
  thermal: {
    label: 'Thermal Label Roll (1 per page)',
    widthMm: 0,
    heightMm: 0,
    defaultMarginMm: 0,
    defaultGapMm: 0,
  },
};

export const BADGE_THEMES: Record<
  BadgeThemeId,
  {
    label: string;
    accentHex: string;
    qrDarkHex: string;
    textHex: string;
    mutedHex: string;
    borderHex: string;
  }
> = {
  teal: {
    label: 'ASETRA Teal',
    accentHex: '#0f766e',
    qrDarkHex: '#0f1e36',
    textHex: '#0f1e36',
    mutedHex: '#475569',
    borderHex: '#cbd5e1',
  },
  navy: {
    label: 'Executive Navy',
    accentHex: '#0f1e36',
    qrDarkHex: '#0f1e36',
    textHex: '#0f1e36',
    mutedHex: '#475569',
    borderHex: '#94a3b8',
  },
  mono: {
    label: 'Thermal B&W',
    accentHex: '#000000',
    qrDarkHex: '#000000',
    textHex: '#000000',
    mutedHex: '#333333',
    borderHex: '#000000',
  },
};

export interface BadgeSizeConfig {
  widthMm: number;
  heightMm: number;
}

export interface BadgeSheetLayout {
  pageSize: BadgePageSizeId;
  pageWidthMm: number;
  pageHeightMm: number;
  badgeWidthMm: number;
  badgeHeightMm: number;
  marginMm: number;
  gapMm: number;
  columns: number;
  rows: number;
  perPage: number;
  qrSizeMm: number;
  gridWidthMm: number;
  gridHeightMm: number;
  startXMm: number;
  startYMm: number;
}

export interface BadgePrefixConfig {
  enabled: boolean;
  mode: BadgePrefixMode;
  customPrefix: string;
  fallbackPrefix: string;
  separator: BadgeSeparator;
  departmentOverrides: Record<number, string>;
}

export interface BadgeContentConfig {
  showOrgName: boolean;
  showDepartmentName: boolean;
  showSerialNumber: boolean;
  showLocation: boolean;
  showCustodian: boolean;
  showCutGuides: boolean;
  theme: BadgeThemeId;
}

export function clampBadgeSize(widthMm: number, heightMm: number): BadgeSizeConfig {
  const safeW = Number.isFinite(widthMm) ? Math.min(180, Math.max(30, widthMm)) : 65;
  const safeH = Number.isFinite(heightMm) ? Math.min(120, Math.max(20, heightMm)) : 35;
  return {
    widthMm: Math.round(safeW * 10) / 10,
    heightMm: Math.round(safeH * 10) / 10,
  };
}

export function sanitizeDepartmentPrefix(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 16);
}

export function deriveDepartmentPrefix(department: Pick<Department, 'code' | 'name'> | null | undefined): string {
  if (!department) return '';
  if (department.code && department.code.trim()) {
    return sanitizeDepartmentPrefix(department.code);
  }
  const letters = department.name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word[0] || '')
    .join('');
  return sanitizeDepartmentPrefix(letters || department.name.slice(0, 4));
}

export function resolveAssetDepartmentPrefix(
  row: Pick<AssetListRow, 'asset' | 'departmentName'>,
  departmentsById: Map<number, Department>,
  config: BadgePrefixConfig
): string {
  if (!config.enabled) return '';

  if (config.mode === 'custom') {
    return sanitizeDepartmentPrefix(config.customPrefix);
  }

  const deptId = row.asset.departmentId;
  if (config.mode === 'per-department' && deptId != null) {
    const override = config.departmentOverrides[deptId];
    if (override !== undefined) {
      return sanitizeDepartmentPrefix(override);
    }
  }

  const dept = deptId != null ? departmentsById.get(deptId) : undefined;
  const derived = dept
    ? deriveDepartmentPrefix(dept)
    : row.departmentName
    ? sanitizeDepartmentPrefix(row.departmentName.slice(0, 4))
    : '';

  return derived || sanitizeDepartmentPrefix(config.fallbackPrefix);
}

export function formatBadgeDisplayCode(
  assetCode: string,
  prefix: string,
  separator: BadgeSeparator
): string {
  const cleanCode = assetCode.trim().toUpperCase();
  const cleanPrefix = sanitizeDepartmentPrefix(prefix);
  if (!cleanPrefix) return cleanCode;
  // Avoid duplicating an identical prefix (e.g. IT-IT-001).
  if (
    cleanCode === cleanPrefix ||
    cleanCode.startsWith(`${cleanPrefix}-`) ||
    cleanCode.startsWith(`${cleanPrefix}/`) ||
    cleanCode.startsWith(`${cleanPrefix}_`)
  ) {
    return cleanCode;
  }
  return `${cleanPrefix}${separator}${cleanCode}`;
}

export function buildBadgeVerifyUrl(qrToken: string, origin?: string): string {
  const base = (
    origin ??
    (typeof window !== 'undefined' ? window.location.origin : '')
  ).replace(/\/+$/, '');
  const query = `/?verify=${encodeURIComponent(qrToken)}`;
  return base ? `${base}${query}` : query;
}

export function computeBadgeSheetLayout(
  size: BadgeSizeConfig,
  pageSize: BadgePageSizeId,
  marginMm?: number,
  gapMm?: number
): BadgeSheetLayout {
  const { widthMm: badgeWidthMm, heightMm: badgeHeightMm } = clampBadgeSize(
    size.widthMm,
    size.heightMm
  );

  if (pageSize === 'thermal') {
    const pad = Math.min(2, Math.max(1, Math.min(badgeWidthMm, badgeHeightMm) * 0.06));
    const qrSizeMm = Math.round(Math.max(12, Math.min(badgeHeightMm - pad * 2.6, badgeWidthMm * 0.42)) * 10) / 10;
    return {
      pageSize,
      pageWidthMm: badgeWidthMm,
      pageHeightMm: badgeHeightMm,
      badgeWidthMm,
      badgeHeightMm,
      marginMm: 0,
      gapMm: 0,
      columns: 1,
      rows: 1,
      perPage: 1,
      qrSizeMm,
      gridWidthMm: badgeWidthMm,
      gridHeightMm: badgeHeightMm,
      startXMm: 0,
      startYMm: 0,
    };
  }

  const page = PAGE_SIZES[pageSize];
  const safeMargin = Math.max(0, Math.min(25, marginMm ?? page.defaultMarginMm));
  const safeGap = Math.max(0, Math.min(15, gapMm ?? page.defaultGapMm));

  const availW = Math.max(badgeWidthMm, page.widthMm - safeMargin * 2);
  const availH = Math.max(badgeHeightMm, page.heightMm - safeMargin * 2);

  const columns = Math.max(1, Math.floor((availW + safeGap) / (badgeWidthMm + safeGap)));
  const rows = Math.max(1, Math.floor((availH + safeGap) / (badgeHeightMm + safeGap)));
  const perPage = columns * rows;

  const gridWidthMm = columns * badgeWidthMm + (columns - 1) * safeGap;
  const gridHeightMm = rows * badgeHeightMm + (rows - 1) * safeGap;
  const startXMm = Math.max(0, (page.widthMm - gridWidthMm) / 2);
  const startYMm = Math.max(safeMargin, (page.heightMm - gridHeightMm) / 2);

  const qrSizeMm =
    Math.round(
      Math.max(12, Math.min(badgeHeightMm - 6, badgeWidthMm * 0.42)) * 10
    ) / 10;

  return {
    pageSize,
    pageWidthMm: page.widthMm,
    pageHeightMm: page.heightMm,
    badgeWidthMm,
    badgeHeightMm,
    marginMm: safeMargin,
    gapMm: safeGap,
    columns,
    rows,
    perPage,
    qrSizeMm,
    gridWidthMm,
    gridHeightMm,
    startXMm,
    startYMm,
  };
}

export function paginateBadges<T>(items: T[], perPage: number): T[][] {
  if (items.length === 0) return [];
  const size = Math.max(1, Math.floor(perPage));
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    pages.push(items.slice(i, i + size));
  }
  return pages;
}

export interface RenderedBadgeItem {
  assetId: number;
  displayCode: string;
  assetCode: string;
  departmentPrefix: string;
  departmentName: string;
  name: string;
  serialNumber: string;
  location: string;
  custodianName: string;
  qrToken: string;
  verifyUrl: string;
  qrDataUrl: string;
}

export function buildBadgeItems(
  rows: AssetListRow[],
  departments: Department[],
  prefixConfig: BadgePrefixConfig,
  qrMap: Record<string, string>,
  origin?: string
): RenderedBadgeItem[] {
  const deptMap = new Map<number, Department>();
  for (const dept of departments) {
    deptMap.set(dept.id, dept);
  }

  return rows.map((row) => {
    const prefix = resolveAssetDepartmentPrefix(row, deptMap, prefixConfig);
    const displayCode = formatBadgeDisplayCode(
      row.asset.assetCode,
      prefix,
      prefixConfig.separator
    );
    const location = [row.branchName, row.buildingName, row.asset.room]
      .filter(Boolean)
      .join(' / ');
    return {
      assetId: row.asset.id,
      displayCode,
      assetCode: row.asset.assetCode,
      departmentPrefix: prefix,
      departmentName: row.departmentName || '',
      name: row.asset.name,
      serialNumber: row.asset.serialNumber || '',
      location,
      custodianName: row.asset.custodianName || '',
      qrToken: row.asset.qrToken,
      verifyUrl: buildBadgeVerifyUrl(row.asset.qrToken, origin),
      qrDataUrl: qrMap[row.asset.qrToken] || '',
    };
  });
}

function truncateText(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, Math.max(1, maxLen - 1))}…`;
}

function hexToRgb(hex: string): [number, number, number] {
  const cleaned = hex.replace('#', '');
  const r = parseInt(cleaned.slice(0, 2), 16) || 0;
  const g = parseInt(cleaned.slice(2, 4), 16) || 0;
  const b = parseInt(cleaned.slice(4, 6), 16) || 0;
  return [r, g, b];
}

export async function exportBadgesToPdf(params: {
  badges: RenderedBadgeItem[];
  layout: BadgeSheetLayout;
  content: BadgeContentConfig;
  organisationName: string;
}): Promise<string> {
  const { badges, layout, content, organisationName } = params;
  if (badges.length === 0) {
    throw new Error('Select at least one asset to generate badges.');
  }

  const { jsPDF } = await import('jspdf');
  const orientation =
    layout.pageWidthMm > layout.pageHeightMm ? 'landscape' : 'portrait';
  const doc = new jsPDF({
    orientation,
    unit: 'mm',
    format: [layout.pageWidthMm, layout.pageHeightMm],
    compress: true,
  });

  const theme = BADGE_THEMES[content.theme];
  const [accentR, accentG, accentB] = hexToRgb(theme.accentHex);
  const [textR, textG, textB] = hexToRgb(theme.textHex);
  const [mutedR, mutedG, mutedB] = hexToRgb(theme.mutedHex);
  const [borderR, borderG, borderB] = hexToRgb(theme.borderHex);

  const pages = paginateBadges(badges, layout.perPage);
  const isCompact = layout.badgeHeightMm < 30 || layout.badgeWidthMm < 56;
  const pad = isCompact ? 1.8 : 2.5;
  const accentHeight = isCompact ? 1.6 : 2.2;

  pages.forEach((pageBadges, pageIdx) => {
    if (pageIdx > 0) {
      doc.addPage([layout.pageWidthMm, layout.pageHeightMm], orientation);
    }

    pageBadges.forEach((badge, idx) => {
      const col = idx % layout.columns;
      const row = Math.floor(idx / layout.columns);
      const x = layout.startXMm + col * (layout.badgeWidthMm + layout.gapMm);
      const y = layout.startYMm + row * (layout.badgeHeightMm + layout.gapMm);
      const w = layout.badgeWidthMm;
      const h = layout.badgeHeightMm;

      // White label background + optional cut border
      doc.setFillColor(255, 255, 255);
      doc.rect(x, y, w, h, 'F');

      if (content.showCutGuides) {
        doc.setDrawColor(borderR, borderG, borderB);
        doc.setLineWidth(0.2);
        doc.rect(x, y, w, h, 'S');
      }

      // Top accent strip
      doc.setFillColor(accentR, accentG, accentB);
      doc.rect(x, y, w, accentHeight, 'F');

      // QR code box on the left
      const innerTop = y + accentHeight + pad * 0.8;
      const innerBottom = y + h - pad * 0.8;
      const maxQrH = Math.max(10, innerBottom - innerTop);
      const qrDim = Math.min(layout.qrSizeMm, maxQrH);
      const qrY = innerTop + (maxQrH - qrDim) / 2;
      const qrX = x + pad;

      if (badge.qrDataUrl) {
        doc.addImage(badge.qrDataUrl, 'PNG', qrX, qrY, qrDim, qrDim);
      } else {
        doc.setDrawColor(borderR, borderG, borderB);
        doc.rect(qrX, qrY, qrDim, qrDim, 'S');
      }

      // Text column on the right
      const textX = qrX + qrDim + pad;
      const textW = Math.max(12, x + w - pad - textX);
      let cursorY = innerTop + (isCompact ? 2.4 : 3.2);

      const headerLine = content.showOrgName
        ? organisationName
        : content.showDepartmentName && badge.departmentName
        ? badge.departmentName
        : 'ASETRA ASSET';
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(isCompact ? 4.8 : 5.8);
      doc.setTextColor(accentR, accentG, accentB);
      doc.text(truncateText(headerLine.toUpperCase(), Math.max(14, Math.floor(textW * 0.9))), textX, cursorY, {
        maxWidth: textW,
      });
      cursorY += isCompact ? 3.2 : 4.2;

      // Display code (with department prefix)
      const codeFontSize = isCompact ? 7.2 : badge.displayCode.length > 14 ? 7.6 : 9.2;
      doc.setFont('courier', 'bold');
      doc.setFontSize(codeFontSize);
      doc.setTextColor(textR, textG, textB);
      doc.text(badge.displayCode, textX, cursorY, { maxWidth: textW });
      cursorY += isCompact ? 2.9 : 3.6;

      // Asset name
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(isCompact ? 5.6 : 6.6);
      doc.setTextColor(textR, textG, textB);
      const nameLines = doc.splitTextToSize(badge.name, textW).slice(0, isCompact ? 1 : 2);
      doc.text(nameLines, textX, cursorY);
      cursorY += nameLines.length * (isCompact ? 2.3 : 2.8) + 0.5;

      // Optional detail lines
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(isCompact ? 4.6 : 5.3);
      doc.setTextColor(mutedR, mutedG, mutedB);

      const details: string[] = [];
      if (content.showDepartmentName && badge.departmentName && content.showOrgName) {
        details.push(`Dept: ${badge.departmentName}`);
      }
      if (content.showSerialNumber && badge.serialNumber) {
        details.push(`SN: ${badge.serialNumber}`);
      }
      if (content.showLocation && badge.location) {
        details.push(badge.location);
      }
      if (content.showCustodian && badge.custodianName) {
        details.push(`Cust: ${badge.custodianName}`);
      }

      const bottomLimit = y + h - pad * 0.9;
      for (const line of details) {
        if (cursorY > bottomLimit) break;
        doc.text(truncateText(line, Math.max(16, Math.floor(textW * 0.95))), textX, cursorY, {
          maxWidth: textW,
        });
        cursorY += isCompact ? 2.0 : 2.45;
      }

      // Short verification token footer aligned at bottom right
      if (!isCompact && cursorY <= bottomLimit + 1.2) {
        doc.setFont('courier', 'normal');
        doc.setFontSize(4.4);
        doc.setTextColor(mutedR, mutedG, mutedB);
        doc.text(`ID: ${badge.qrToken.slice(0, 8).toUpperCase()}`, textX, y + h - pad * 0.55);
      }
    });
  });

  const slug = organisationName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'org';
  const dateStamp = new Date().toISOString().slice(0, 10);
  const filename = `asetra-qr-badges-${slug}-${layout.badgeWidthMm}x${layout.badgeHeightMm}mm-${dateStamp}.pdf`;
  doc.save(filename);
  return filename;
}
