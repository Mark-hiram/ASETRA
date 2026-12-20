import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DASHBOARD_EXPORT_COLUMNS,
  buildDashboardExportRows,
  makeExportFilename,
  toCsvString,
} from '../src/lib/exports.ts';
import type { DashboardPayload } from '../src/types/client.ts';

const SAMPLE_DASHBOARD: DashboardPayload = {
  summary: {
    totalAssets: 20,
    activeAssets: 15,
    maintenanceOrAttention: 3,
    totalValue: 48500.5,
    branchesCount: 2,
    departmentsCount: 4,
    categoriesCount: 3,
  },
  statusBreakdown: {
    active: 15,
    in_maintenance: 2,
    missing: 1,
    retired: 2,
  },
  conditionBreakdown: {
    good: 14,
    fair: 3,
    poor: 3,
  },
  categoryBreakdown: [
    { id: 1, name: 'Laptops & PCs', code: 'IT', count: 12, value: 30000 },
    { id: 2, name: 'Lab Equipment', code: 'LAB', count: 8, value: 18500.5 },
  ],
  expiringWarranties: [
    {
      id: 101,
      assetCode: 'ACM-HQ-2025-0001',
      name: 'ThinkPad X1 Carbon',
      warrantyExpiryDate: '2026-12-10',
      daysRemaining: -10,
    },
    {
      id: 102,
      assetCode: 'ACM-HQ-2025-0002',
      name: 'Centrifuge C300',
      warrantyExpiryDate: '2027-01-15',
      daysRemaining: 26,
    },
  ],
  recentEvents: [
    {
      id: 501,
      assetId: 101,
      eventType: 'status_changed',
      summary: '=SUM(A1:A2) status review, "approved"',
      actorName: 'Alice Admin',
      createdAt: '2026-12-19T10:15:00.000Z',
      assetCode: 'ACM-HQ-2025-0001',
      assetName: 'ThinkPad X1 Carbon',
    },
  ],
};

describe('ASETRA Dashboard Summary CSV & PDF Export Helpers', () => {
  it('builds safe slugged export filenames for CSV and PDF reports', () => {
    assert.equal(
      makeExportFilename('asetra-dashboard-summary', 'Acme Corp & Labs!', 'csv', '2026-12-20'),
      'asetra-dashboard-summary-acme-corp-labs-2026-12-20.csv'
    );
    assert.equal(
      makeExportFilename('asetra-dashboard-summary', 'North Hospital', 'pdf', '2026-12-20'),
      'asetra-dashboard-summary-north-hospital-2026-12-20.pdf'
    );
  });

  it('builds structured rows for summary, structure, status, condition, category, warranties, and activity', () => {
    const rows = buildDashboardExportRows(SAMPLE_DASHBOARD, {
      organisationName: 'Acme Corp',
      currency: 'USD',
      generatedAt: new Date('2026-12-20T00:00:00.000Z'),
    });

    const findMetric = (section: string, metric: string) =>
      rows.find((r) => r.section === section && r.metric === metric);

    assert.equal(findMetric('Report Metadata', 'Organisation')?.value, 'Acme Corp');
    assert.equal(findMetric('Summary', 'Registered Assets')?.value, 20);
    assert.equal(findMetric('Summary', 'Active & In Use')?.details, '75% operational availability');
    assert.equal(findMetric('Summary', 'Maintenance / Attention')?.value, 3);
    assert.equal(findMetric('Summary', 'Total Acquisition Value (USD)')?.value, '$48,500.50');
    assert.equal(findMetric('Structure', 'Branches')?.value, 2);
    assert.equal(findMetric('Structure', 'Departments')?.value, 4);
    assert.equal(findMetric('Status Distribution', 'In Maintenance')?.details, '10% of registered assets');
    assert.equal(findMetric('Condition Breakdown', 'Poor')?.value, 3);
    assert.equal(findMetric('Assets by Category', 'Laptops & PCs (IT)')?.details, '60% share | Value: $30,000.00');
    assert.equal(
      findMetric('Warranty Expiry Watchlist (90 Days)', 'ACM-HQ-2025-0001 - ThinkPad X1 Carbon')?.value,
      'Expired (10d ago)'
    );
    assert.equal(
      findMetric('Warranty Expiry Watchlist (90 Days)', 'ACM-HQ-2025-0002 - Centrifuge C300')?.value,
      '26d left'
    );
    assert.equal(
      findMetric('Recent Asset Activity', 'ACM-HQ-2025-0001 - ThinkPad X1 Carbon')?.value,
      '2026-12-19'
    );
  });

  it('handles an empty zero-asset dashboard cleanly without NaN percentages', () => {
    const empty: DashboardPayload = {
      summary: {
        totalAssets: 0,
        activeAssets: 0,
        maintenanceOrAttention: 0,
        totalValue: 0,
        branchesCount: 1,
        departmentsCount: 0,
        categoriesCount: 0,
      },
      statusBreakdown: {},
      conditionBreakdown: {},
      categoryBreakdown: [],
      expiringWarranties: [],
      recentEvents: [],
    };

    const rows = buildDashboardExportRows(empty, {
      organisationName: 'Starter Org',
      currency: 'EUR',
      generatedAt: new Date('2026-12-20T00:00:00.000Z'),
    });

    const active = rows.find((r) => r.metric === 'Active & In Use');
    assert.equal(active?.details, 'No assets registered yet');
    const warranty = rows.find((r) => r.section === 'Warranty Expiry Watchlist (90 Days)');
    assert.equal(warranty?.metric, 'No expiring warranties');
  });

  it('serializes dashboard CSV with UTF-8 BOM, RFC 4180 quoting, and formula-injection protection', () => {
    const rows = buildDashboardExportRows(SAMPLE_DASHBOARD, {
      organisationName: 'Acme Corp',
      currency: 'USD',
      generatedAt: new Date('2026-12-20T00:00:00.000Z'),
    });
    const csv = toCsvString(DASHBOARD_EXPORT_COLUMNS, rows);

    assert.ok(csv.startsWith('\uFEFFSection,Metric / Item,Value,Details\r\n'));
    assert.ok(csv.includes('"$48,500.50"'));

    // Formula risk starting with '=' is prefixed with single quote inside CSV cell
    const formulaCsv = toCsvString(
      [{ header: 'Note', accessor: (r: { note: string | number }) => r.note }],
      [{ note: '=SUM(A1:A2)' }, { note: -42 }, { note: 'Plain, "quoted"' }]
    );
    assert.ok(formulaCsv.includes("'=SUM(A1:A2)"));
    assert.ok(formulaCsv.includes('\r\n-42\r\n'));
    assert.ok(formulaCsv.includes('"Plain, ""quoted"""'));
  });
});
