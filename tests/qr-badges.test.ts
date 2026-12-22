import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  buildBadgeItems,
  buildBadgeVerifyUrl,
  clampBadgeSize,
  computeBadgeSheetLayout,
  deriveDepartmentPrefix,
  formatBadgeDisplayCode,
  paginateBadges,
  resolveAssetDepartmentPrefix,
  sanitizeDepartmentPrefix,
  type BadgePrefixConfig,
} from '../src/lib/qrBadges';
import { BatchQrBadgeModal } from '../src/components/BatchQrBadgeModal';
import type { AssetListRow, Branch, Department } from '../src/types/client';

const departments: Department[] = [
  {
    id: 1,
    organisationId: 1,
    branchId: 1,
    name: 'Information Technology',
    code: 'IT',
    costCenter: 'CC-100',
    headName: 'Alice',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 2,
    organisationId: 1,
    branchId: 1,
    name: 'Human Resources',
    code: '',
    costCenter: 'CC-200',
    headName: 'Bob',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

const branches: Branch[] = [
  {
    id: 1,
    organisationId: 1,
    name: 'HQ Nairobi',
    code: 'HQ',
    city: 'Nairobi',
    address: '1 Main St',
    phone: '+254700000000',
    isHeadquarters: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

function makeAssetRow(overrides: {
  id: number;
  assetCode: string;
  name: string;
  departmentId: number | null;
  departmentName: string | null;
  qrToken: string;
  serialNumber?: string;
}): AssetListRow {
  return {
    asset: {
      id: overrides.id,
      organisationId: 1,
      assetCode: overrides.assetCode,
      qrToken: overrides.qrToken,
      name: overrides.name,
      categoryId: 1,
      description: '',
      serialNumber: overrides.serialNumber ?? `SN-${overrides.id}`,
      manufacturer: 'Dell',
      model: 'Latitude',
      purchaseDate: '2026-01-10',
      purchaseCost: '1200.00',
      supplierName: 'Supplier',
      warrantyExpiryDate: '2028-01-10',
      branchId: 1,
      buildingId: null,
      departmentId: overrides.departmentId,
      floor: '2',
      room: '204',
      custodianName: 'Jane Doe',
      custodianEmail: 'jane@example.com',
      condition: 'good',
      status: 'in_use',
      photoUrl: '',
      documentUrl: '',
      createdAt: '2026-01-10T00:00:00.000Z',
      updatedAt: '2026-01-10T00:00:00.000Z',
    },
    categoryName: 'Laptops',
    categoryCode: 'LAP',
    branchName: 'HQ Nairobi',
    branchCode: 'HQ',
    buildingName: 'Main Block',
    departmentName: overrides.departmentName,
  };
}

describe('QR badge generator pure helpers', () => {
  it('clampBadgeSize enforces min/max bounds and handles non-finite inputs', () => {
    assert.deepEqual(clampBadgeSize(10, 5), { widthMm: 30, heightMm: 20 });
    assert.deepEqual(clampBadgeSize(300, 250), { widthMm: 180, heightMm: 120 });
    assert.deepEqual(clampBadgeSize(Number.NaN, 35.67), { widthMm: 65, heightMm: 35.7 });
  });

  it('sanitizeDepartmentPrefix and deriveDepartmentPrefix normalize codes cleanly', () => {
    assert.equal(sanitizeDepartmentPrefix('  it & ops!  '), 'ITOPS');
    assert.equal(sanitizeDepartmentPrefix('hq-finance-dept-extra-chars'), 'HQ-FINANCE-DEPT-');
    assert.equal(deriveDepartmentPrefix(departments[0]), 'IT');
    assert.equal(deriveDepartmentPrefix(departments[1]), 'HR');
    assert.equal(deriveDepartmentPrefix(null), '');
  });

  it('resolveAssetDepartmentPrefix handles auto, custom, per-department, fallback, and disabled', () => {
    const deptMap = new Map(departments.map((d) => [d.id, d]));
    const itRow = makeAssetRow({
      id: 1,
      assetCode: 'AST-001',
      name: 'Laptop',
      departmentId: 1,
      departmentName: 'Information Technology',
      qrToken: 'tok-1',
    });
    const unassignedRow = makeAssetRow({
      id: 2,
      assetCode: 'AST-002',
      name: 'Projector',
      departmentId: null,
      departmentName: null,
      qrToken: 'tok-2',
    });

    const autoCfg: BadgePrefixConfig = {
      enabled: true,
      mode: 'auto',
      customPrefix: 'HQ',
      fallbackPrefix: 'GEN',
      separator: '-',
      departmentOverrides: {},
    };
    assert.equal(resolveAssetDepartmentPrefix(itRow, deptMap, autoCfg), 'IT');
    assert.equal(resolveAssetDepartmentPrefix(unassignedRow, deptMap, autoCfg), 'GEN');

    assert.equal(
      resolveAssetDepartmentPrefix(itRow, deptMap, { ...autoCfg, mode: 'custom', customPrefix: 'hq-a' }),
      'HQ-A'
    );
    assert.equal(
      resolveAssetDepartmentPrefix(itRow, deptMap, {
        ...autoCfg,
        mode: 'per-department',
        departmentOverrides: { 1: 'INFO' },
      }),
      'INFO'
    );
    assert.equal(
      resolveAssetDepartmentPrefix(itRow, deptMap, { ...autoCfg, enabled: false }),
      ''
    );
  });

  it('formatBadgeDisplayCode avoids duplicate prefixes and applies separators', () => {
    assert.equal(formatBadgeDisplayCode('AST-001', 'IT', '-'), 'IT-AST-001');
    assert.equal(formatBadgeDisplayCode('ast-002', 'FIN', '/'), 'FIN/AST-002');
    assert.equal(formatBadgeDisplayCode('IT-003', 'IT', '-'), 'IT-003');
    assert.equal(formatBadgeDisplayCode('AST-004', '', '-'), 'AST-004');
  });

  it('computeBadgeSheetLayout returns exact 3x7=21 labels per page for L7160 A4 and standard Letter defaults', () => {
    const a4L7160 = computeBadgeSheetLayout({ widthMm: 63.5, heightMm: 38.1 }, 'a4');
    assert.equal(a4L7160.columns, 3);
    assert.equal(a4L7160.rows, 7);
    assert.equal(a4L7160.perPage, 21);

    const thermal = computeBadgeSheetLayout({ widthMm: 70, heightMm: 40 }, 'thermal');
    assert.equal(thermal.columns, 1);
    assert.equal(thermal.rows, 1);
    assert.equal(thermal.perPage, 1);
    assert.equal(thermal.pageWidthMm, 70);
    assert.equal(thermal.pageHeightMm, 40);

    const letter = computeBadgeSheetLayout({ widthMm: 65, heightMm: 35 }, 'letter');
    assert.equal(letter.columns, 3);
    assert.equal(letter.rows, 7);
    assert.equal(letter.perPage, 21);
  });

  it('buildBadgeItems preserves exact verification URL token while applying display prefix', () => {
    const rows = [
      makeAssetRow({
        id: 1,
        assetCode: 'AST-010',
        name: 'MacBook Pro',
        departmentId: 1,
        departmentName: 'Information Technology',
        qrToken: 'uuid-abc-123',
      }),
    ];
    const items = buildBadgeItems(
      rows,
      departments,
      {
        enabled: true,
        mode: 'auto',
        customPrefix: '',
        fallbackPrefix: 'GEN',
        separator: '-',
        departmentOverrides: {},
      },
      { 'uuid-abc-123': 'data:image/png;base64,AAA' },
      'https://asetra.example.com'
    );
    assert.equal(items.length, 1);
    assert.equal(items[0].displayCode, 'IT-AST-010');
    assert.equal(items[0].assetCode, 'AST-010');
    assert.equal(items[0].verifyUrl, 'https://asetra.example.com/?verify=uuid-abc-123');
    assert.equal(
      buildBadgeVerifyUrl('a b/c', 'https://asetra.example.com/'),
      'https://asetra.example.com/?verify=a%20b%2Fc'
    );

    const pages = paginateBadges([1, 2, 3, 4, 5], 2);
    assert.deepEqual(pages, [[1, 2], [3, 4], [5]]);
  });
});

describe('BatchQrBadgeModal SSR rendering', () => {
  it('renders nothing when closed and renders full controls when open', () => {
    const closedHtml = renderToStaticMarkup(
      React.createElement(BatchQrBadgeModal, {
        open: false,
        onClose: () => {},
        assets: [],
        departments,
        branches,
        organisationName: 'Acme Corp',
      })
    );
    assert.equal(closedHtml, '');

    const rows = [
      makeAssetRow({
        id: 1,
        assetCode: 'AST-001',
        name: 'ThinkPad X1',
        departmentId: 1,
        departmentName: 'Information Technology',
        qrToken: 'tok-abc-1234',
      }),
    ];
    const openHtml = renderToStaticMarkup(
      React.createElement(BatchQrBadgeModal, {
        open: true,
        onClose: () => {},
        assets: rows,
        departments,
        branches,
        organisationName: 'Acme Corp',
      })
    );
    assert.ok(openHtml.includes('Batch QR Code Badge Generator'));
    assert.ok(openHtml.includes('Label Size &amp; Paper'));
    assert.ok(openHtml.includes('Department Prefix'));
    assert.ok(openHtml.includes('Print Sheet'));
    assert.ok(openHtml.includes('Download PDF'));
  });
});
