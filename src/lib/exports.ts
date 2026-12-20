
import { ASSET_CONDITIONS, ASSET_STATUSES } from '../shared/asetra';
import type { DashboardPayload } from '../types/client';

export interface ExportColumn<T> {
  header: string;
  accessor: (row: T) => string | number | boolean | null | undefined;
}

function escapeCsvCell(val: unknown): string {
  const raw = val === null || val === undefined ? '' : String(val);
  const isFormulaRisk =
    typeof val === 'string' &&
    (/^[=+\t\r@]/.test(raw) || (/^-/.test(raw) && !Number.isFinite(Number(raw))));
  const str = isFormulaRisk ? `'${raw}` : raw;
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function toCsvString<T>(
  columns: Array<ExportColumn<T>>,
  rows: T[]
): string {
  const headerLine = columns.map((c) => escapeCsvCell(c.header)).join(',');
  const dataLines = rows.map((row) =>
    columns.map((c) => escapeCsvCell(c.accessor(row))).join(',')
  );
  return '\uFEFF' + [headerLine, ...dataLines].join('\r\n');
}

export function exportToCsv<T>(
  filename: string,
  columns: Array<ExportColumn<T>>,
  rows: T[]
) {
  const content = toCsvString(columns, rows);
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  triggerBlobDownload(blob, filename.endsWith('.csv') ? filename : `${filename}.csv`);
}

// Pure-TS OOXML (.xlsx) ZIP archive builder (no external vulnerable sheet parser)
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toExcelColName(index: number): string {
  let n = index + 1;
  let name = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    name = String.fromCharCode(65 + rem) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

function createZipArchive(files: Array<{ name: string; data: Uint8Array }>): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const crc = crc32(file.data);
    const size = file.data.length;

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8
    lv.setUint16(8, 0, true); // STORE
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x5421, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, file.data);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + size;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLength = offset + centralSize + eocd.length;
  const output = new Uint8Array(totalLength);
  let cursor = 0;
  for (const part of localParts) {
    output.set(part, cursor);
    cursor += part.length;
  }
  for (const part of centralParts) {
    output.set(part, cursor);
    cursor += part.length;
  }
  output.set(eocd, cursor);
  return output;
}

export function buildXlsxBytes<T>(
  sheetName: string,
  columns: Array<ExportColumn<T>>,
  rows: T[]
): Uint8Array {
  const safeSheetName = (sheetName || 'Report')
    .replace(/[\\/*?:[\]]/g, '')
    .slice(0, 31) || 'Report';

  const rowXmlParts: string[] = [];
  const headerCells = columns
    .map(
      (col, idx) =>
        `<c r="${toExcelColName(idx)}1" s="1" t="inlineStr"><is><t>${escapeXml(
          col.header
        )}</t></is></c>`
    )
    .join('');
  rowXmlParts.push(`<row r="1">${headerCells}</row>`);

  rows.forEach((row, rIdx) => {
    const rowNum = rIdx + 2;
    const cells = columns
      .map((col, cIdx) => {
        const ref = `${toExcelColName(cIdx)}${rowNum}`;
        const val = col.accessor(row);
        if (typeof val === 'number' && Number.isFinite(val)) {
          return `<c r="${ref}"><v>${val}</v></c>`;
        }
        const textVal = val === null || val === undefined ? '' : String(val);
        return `<c r="${ref}" t="inlineStr"><is><t>${escapeXml(textVal)}</t></is></c>`;
      })
      .join('');
    rowXmlParts.push(`<row r="${rowNum}">${cells}</row>`);
  });

  const encoder = new TextEncoder();
  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="${escapeXml(safeSheetName)}" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0F1E36"/></patternFill></fill>
  </fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="2">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
  </cellXfs>
</styleSheet>`;

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>${rowXmlParts.join('')}</sheetData>
</worksheet>`;

  return createZipArchive([
    { name: '[Content_Types].xml', data: encoder.encode(contentTypesXml) },
    { name: '_rels/.rels', data: encoder.encode(rootRelsXml) },
    { name: 'xl/workbook.xml', data: encoder.encode(workbookXml) },
    { name: 'xl/_rels/workbook.xml.rels', data: encoder.encode(workbookRelsXml) },
    { name: 'xl/styles.xml', data: encoder.encode(stylesXml) },
    { name: 'xl/worksheets/sheet1.xml', data: encoder.encode(sheetXml) },
  ]);
}

export function exportToXlsx<T>(
  filename: string,
  sheetName: string,
  columns: Array<ExportColumn<T>>,
  rows: T[]
) {
  const bytes = buildXlsxBytes(sheetName, columns, rows);
  const blob = new Blob([bytes.buffer as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerBlobDownload(blob, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export async function exportToPdf<T>(
  filename: string,
  title: string,
  subtitle: string,
  columns: Array<ExportColumn<T>>,
  rows: T[]
): Promise<void> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const doc = new jsPDF({
    orientation: columns.length > 6 ? 'landscape' : 'portrait',
    unit: 'pt',
    format: 'a4',
  });

  doc.setFillColor(15, 30, 54);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 56, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text(`ASETRA — ${title}`, 32, 26);

  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(203, 213, 225);
  doc.text(subtitle, 32, 42);

  const head = [columns.map((c) => c.header)];
  const body = rows.map((row) =>
    columns.map((c) => {
      const val = c.accessor(row);
      return val === null || val === undefined ? '—' : String(val);
    })
  );

  autoTable(doc, {
    startY: 70,
    head,
    body,
    styles: {
      fontSize: 8,
      cellPadding: 5,
      textColor: [30, 41, 59],
    },
    headStyles: {
      fillColor: [15, 30, 54],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    margin: { left: 32, right: 32, bottom: 36 },
    didDrawPage: (data) => {
      const pageCount = doc.getNumberOfPages();
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `Generated ${new Date().toISOString().slice(0, 10)} · Page ${data.pageNumber} of ${pageCount}`,
        32,
        doc.internal.pageSize.getHeight() - 16
      );
    },
  });

  doc.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}

export interface DashboardExportRow {
  section: string;
  metric: string;
  value: string | number;
  details: string;
}

export interface DashboardExportOptions {
  organisationName: string;
  currency: string;
  generatedAt?: Date;
}

function formatExportMoney(amount: number, currency: string): string {
  const code = currency || 'USD';
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: code,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${code} ${amount.toFixed(2)}`;
  }
}

export function makeExportFilename(
  prefix: string,
  organisationName: string,
  ext: 'csv' | 'pdf',
  dateStr?: string
): string {
  const slug = organisationName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const stamp = (dateStr || new Date().toISOString().slice(0, 10)).replace(/[^0-9-]/g, '');
  const parts = [prefix, slug, stamp].filter(Boolean);
  return `${parts.join('-')}.${ext}`;
}

export function buildDashboardExportRows(
  data: DashboardPayload,
  options: DashboardExportOptions
): DashboardExportRow[] {
  const currency = options.currency || 'USD';
  const generatedDate = (options.generatedAt ?? new Date()).toISOString().slice(0, 10);
  const totalAssets = data.summary.totalAssets || 0;
  const availabilityPct =
    totalAssets > 0 ? Math.round((data.summary.activeAssets / totalAssets) * 100) : 0;

  const statusLabels = new Map<string, string>(ASSET_STATUSES.map((s) => [s.value, s.label]));
  const conditionLabels = new Map<string, string>(
    ASSET_CONDITIONS.map((c) => [c.value, c.label])
  );

  const rows: DashboardExportRow[] = [
    {
      section: 'Report Metadata',
      metric: 'Organisation',
      value: options.organisationName,
      details: `Currency: ${currency} | Generated: ${generatedDate}`,
    },
    {
      section: 'Summary',
      metric: 'Registered Assets',
      value: data.summary.totalAssets,
      details: `Across ${data.summary.categoriesCount} active categories`,
    },
    {
      section: 'Summary',
      metric: 'Active & In Use',
      value: data.summary.activeAssets,
      details:
        totalAssets > 0
          ? `${availabilityPct}% operational availability`
          : 'No assets registered yet',
    },
    {
      section: 'Summary',
      metric: 'Maintenance / Attention',
      value: data.summary.maintenanceOrAttention,
      details: 'In maintenance, missing, poor, or damaged',
    },
    {
      section: 'Summary',
      metric: `Total Acquisition Value (${currency})`,
      value: formatExportMoney(data.summary.totalValue, currency),
      details: `Raw amount: ${Number(data.summary.totalValue || 0).toFixed(2)} ${currency}`,
    },
    {
      section: 'Structure',
      metric: 'Branches',
      value: data.summary.branchesCount,
      details: 'Configured locations',
    },
    {
      section: 'Structure',
      metric: 'Departments',
      value: data.summary.departmentsCount,
      details: 'Configured organisational units',
    },
    {
      section: 'Structure',
      metric: 'Asset Categories',
      value: data.summary.categoriesCount,
      details: 'Active classification groups',
    },
  ];

  for (const [status, count] of Object.entries(data.statusBreakdown || {})) {
    const pct = totalAssets > 0 ? Math.round((count / totalAssets) * 100) : 0;
    rows.push({
      section: 'Status Distribution',
      metric: statusLabels.get(status) || status,
      value: count,
      details: `${pct}% of registered assets`,
    });
  }

  for (const [condition, count] of Object.entries(data.conditionBreakdown || {})) {
    const pct = totalAssets > 0 ? Math.round((count / totalAssets) * 100) : 0;
    rows.push({
      section: 'Condition Breakdown',
      metric: conditionLabels.get(condition) || condition,
      value: count,
      details: `${pct}% of registered assets`,
    });
  }

  for (const cat of data.categoryBreakdown || []) {
    const pct = totalAssets > 0 ? Math.round((cat.count / totalAssets) * 100) : 0;
    rows.push({
      section: 'Assets by Category',
      metric: `${cat.name} (${cat.code})`,
      value: cat.count,
      details: `${pct}% share | Value: ${formatExportMoney(cat.value, currency)}`,
    });
  }

  if ((data.expiringWarranties || []).length === 0) {
    rows.push({
      section: 'Warranty Expiry Watchlist (90 Days)',
      metric: 'No expiring warranties',
      value: 0,
      details: 'No assets expiring within the next 90 days',
    });
  } else {
    for (const item of data.expiringWarranties) {
      const statusText =
        item.daysRemaining < 0
          ? `Expired (${Math.abs(item.daysRemaining)}d ago)`
          : `${item.daysRemaining}d left`;
      rows.push({
        section: 'Warranty Expiry Watchlist (90 Days)',
        metric: `${item.assetCode} - ${item.name}`,
        value: statusText,
        details: `Expiry date: ${item.warrantyExpiryDate}`,
      });
    }
  }

  for (const ev of data.recentEvents || []) {
    const eventDate = ev.createdAt ? ev.createdAt.slice(0, 10) : '';
    rows.push({
      section: 'Recent Asset Activity',
      metric: `${ev.assetCode} - ${ev.assetName}`,
      value: eventDate,
      details: `${ev.summary} (by ${ev.actorName})`,
    });
  }

  return rows;
}

export const DASHBOARD_EXPORT_COLUMNS: Array<ExportColumn<DashboardExportRow>> = [
  { header: 'Section', accessor: (r) => r.section },
  { header: 'Metric / Item', accessor: (r) => r.metric },
  { header: 'Value', accessor: (r) => r.value },
  { header: 'Details', accessor: (r) => r.details },
];

export function exportDashboardSummaryCsv(
  data: DashboardPayload,
  options: DashboardExportOptions
): string {
  const generatedAt = options.generatedAt ?? new Date();
  const filename = makeExportFilename(
    'asetra-dashboard-summary',
    options.organisationName,
    'csv',
    generatedAt.toISOString().slice(0, 10)
  );
  const rows = buildDashboardExportRows(data, { ...options, generatedAt });
  exportToCsv(filename, DASHBOARD_EXPORT_COLUMNS, rows);
  return filename;
}

export async function exportDashboardSummaryPdf(
  data: DashboardPayload,
  options: DashboardExportOptions
): Promise<string> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);

  const generatedAt = options.generatedAt ?? new Date();
  const dateStamp = generatedAt.toISOString().slice(0, 10);
  const currency = options.currency || 'USD';
  const totalAssets = data.summary.totalAssets || 0;
  const availabilityPct =
    totalAssets > 0 ? Math.round((data.summary.activeAssets / totalAssets) * 100) : 0;
  const statusLabels = new Map<string, string>(ASSET_STATUSES.map((s) => [s.value, s.label]));
  const conditionLabels = new Map<string, string>(
    ASSET_CONDITIONS.map((c) => [c.value, c.label])
  );

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 32;
  const contentWidth = pageWidth - marginX * 2;

  // Header banner
  doc.setFillColor(15, 30, 54);
  doc.rect(0, 0, pageWidth, 68, 'F');
  doc.setFillColor(13, 148, 136);
  doc.rect(0, 68, pageWidth, 3, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(15);
  doc.setFont('helvetica', 'bold');
  doc.text('ASETRA — Dashboard Summary Report', marginX, 29);

  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(203, 213, 225);
  doc.text(
    `${options.organisationName} · ${data.summary.branchesCount} branches · ${data.summary.departmentsCount} departments · ${data.summary.categoriesCount} categories`,
    marginX,
    46
  );
  doc.text(`Currency: ${currency} · Generated: ${dateStamp}`, marginX, 59);

  // 4 KPI Summary Cards
  const cardY = 88;
  const cardGap = 10;
  const cardWidth = (contentWidth - cardGap * 3) / 4;
  const cardHeight = 58;
  const kpis = [
    {
      label: 'REGISTERED ASSETS',
      value: String(data.summary.totalAssets),
      sub: `${data.summary.categoriesCount} active categories`,
      color: [15, 30, 54] as [number, number, number],
    },
    {
      label: 'ACTIVE & IN USE',
      value: String(data.summary.activeAssets),
      sub: totalAssets > 0 ? `${availabilityPct}% availability` : 'No assets yet',
      color: [4, 120, 87] as [number, number, number],
    },
    {
      label: 'NEEDS ATTENTION',
      value: String(data.summary.maintenanceOrAttention),
      sub: 'Maint. / missing / poor',
      color: [180, 83, 9] as [number, number, number],
    },
    {
      label: 'ACQUISITION VALUE',
      value: formatExportMoney(data.summary.totalValue, currency),
      sub: `Purchase cost (${currency})`,
      color: [15, 30, 54] as [number, number, number],
    },
  ];

  kpis.forEach((kpi, idx) => {
    const x = marginX + idx * (cardWidth + cardGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, cardY, cardWidth, cardHeight, 4, 4, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text(kpi.label, x + 8, cardY + 14);

    doc.setFontSize(kpi.value.length > 12 ? 9.5 : 13);
    doc.setTextColor(kpi.color[0], kpi.color[1], kpi.color[2]);
    doc.text(kpi.value, x + 8, cardY + 34, { maxWidth: cardWidth - 16 });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(kpi.sub, x + 8, cardY + 49, { maxWidth: cardWidth - 16 });
  });

  let cursorY = cardY + cardHeight + 18;

  const drawSectionHeading = (title: string, minRemaining = 90) => {
    if (cursorY > pageHeight - minRemaining) {
      doc.addPage();
      cursorY = 40;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 30, 54);
    doc.text(title, marginX, cursorY);
    cursorY += 6;
  };

  const getLastTableEndY = (): number => {
    const last = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable;
    return (last?.finalY ?? cursorY) + 18;
  };

  const commonTableStyles = {
    styles: {
      fontSize: 8,
      cellPadding: 4.5,
      textColor: [30, 41, 59] as [number, number, number],
      lineColor: [226, 232, 240] as [number, number, number],
      lineWidth: 0.5,
    },
    headStyles: {
      fillColor: [15, 30, 54] as [number, number, number],
      textColor: [255, 255, 255] as [number, number, number],
      fontStyle: 'bold' as const,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252] as [number, number, number],
    },
    margin: { left: marginX, right: marginX, bottom: 38 },
  };

  // Status Distribution
  const statusEntries = Object.entries(data.statusBreakdown || {});
  if (statusEntries.length > 0) {
    drawSectionHeading('Status Distribution');
    autoTable(doc, {
      ...commonTableStyles,
      startY: cursorY,
      head: [['Status', 'Asset Count', 'Share']],
      body: statusEntries.map(([status, count]) => [
        statusLabels.get(status) || status,
        String(count),
        totalAssets > 0 ? `${Math.round((count / totalAssets) * 100)}%` : '0%',
      ]),
      columnStyles: {
        1: { halign: 'right' },
        2: { halign: 'right' },
      },
    });
    cursorY = getLastTableEndY();
  }

  // Condition Breakdown
  const conditionEntries = Object.entries(data.conditionBreakdown || {});
  if (conditionEntries.length > 0) {
    drawSectionHeading('Condition Breakdown');
    autoTable(doc, {
      ...commonTableStyles,
      startY: cursorY,
      head: [['Condition', 'Asset Count', 'Share']],
      body: conditionEntries.map(([condition, count]) => [
        conditionLabels.get(condition) || condition,
        String(count),
        totalAssets > 0 ? `${Math.round((count / totalAssets) * 100)}%` : '0%',
      ]),
      columnStyles: {
        1: { halign: 'right' },
        2: { halign: 'right' },
      },
    });
    cursorY = getLastTableEndY();
  }

  // Assets by Category
  drawSectionHeading('Assets by Category');
  autoTable(doc, {
    ...commonTableStyles,
    startY: cursorY,
    head: [['Category', 'Code', 'Count', 'Share', `Value (${currency})`]],
    body:
      (data.categoryBreakdown || []).length > 0
        ? data.categoryBreakdown.map((cat) => [
            cat.name,
            cat.code,
            String(cat.count),
            totalAssets > 0 ? `${Math.round((cat.count / totalAssets) * 100)}%` : '0%',
            formatExportMoney(cat.value, currency),
          ])
        : [['No category data available', '—', '0', '0%', formatExportMoney(0, currency)]],
    columnStyles: {
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
    },
  });
  cursorY = getLastTableEndY();

  // Warranty Expiry Watchlist
  drawSectionHeading('Warranty Expiry Watchlist (90 Days)');
  autoTable(doc, {
    ...commonTableStyles,
    startY: cursorY,
    head: [['Asset Code', 'Asset Name', 'Expiry Date', 'Status']],
    body:
      (data.expiringWarranties || []).length > 0
        ? data.expiringWarranties.map((item) => [
            item.assetCode,
            item.name,
            item.warrantyExpiryDate,
            item.daysRemaining < 0
              ? `Expired (${Math.abs(item.daysRemaining)}d ago)`
              : `${item.daysRemaining}d left`,
          ])
        : [['—', 'No warranties expiring within 90 days', '—', 'OK']],
  });
  cursorY = getLastTableEndY();

  // Recent Asset Activity
  if ((data.recentEvents || []).length > 0) {
    drawSectionHeading('Recent Asset Activity');
    autoTable(doc, {
      ...commonTableStyles,
      startY: cursorY,
      head: [['Date', 'Asset Code', 'Asset', 'Activity', 'Actor']],
      body: data.recentEvents.map((ev) => [
        ev.createdAt ? ev.createdAt.slice(0, 10) : '—',
        ev.assetCode,
        ev.assetName,
        ev.summary,
        ev.actorName,
      ]),
    });
  }

  // Stamp consistent page footers across all pages
  const totalPages = doc.getNumberOfPages();
  for (let page = 1; page <= totalPages; page += 1) {
    doc.setPage(page);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `ASETRA · ${options.organisationName} · Generated ${dateStamp}`,
      marginX,
      pageHeight - 16
    );
    doc.text(`Page ${page} of ${totalPages}`, pageWidth - marginX, pageHeight - 16, {
      align: 'right',
    });
  }

  const filename = makeExportFilename(
    'asetra-dashboard-summary',
    options.organisationName,
    'pdf',
    dateStamp
  );
  doc.save(filename);
  return filename;
}
