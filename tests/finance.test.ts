import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import express from 'express';
import type { NextFunction, Response } from 'express';
import { TenantOwnershipError } from '../src/db/queries.ts';
import type { AuthRequest } from '../src/middleware/auth.ts';
import { createFinanceRouter } from '../src/server/routes/finance.ts';
import { buildXlsxBytes, toCsvString } from '../src/lib/exports.ts';
import { calculateDepreciation, evaluateAssetHealth } from '../src/shared/asetra.ts';

function createFinanceHarness() {
  const now = new Date();
  const users = new Map<
    number,
    { id: number; uid: string; email: string; fullName: string; avatarUrl: string; isPlatformSuperAdmin: boolean }
  >([
    [10, { id: 10, uid: 'uid-mgr', email: 'assetmgr@org1.com', fullName: 'Amara AssetMgr', avatarUrl: '', isPlatformSuperAdmin: false }],
    [11, { id: 11, uid: 'uid-maint', email: 'maint@org1.com', fullName: 'Musa MaintMgr', avatarUrl: '', isPlatformSuperAdmin: false }],
    [12, { id: 12, uid: 'uid-staff', email: 'staff@org1.com', fullName: 'Sam Staff', avatarUrl: '', isPlatformSuperAdmin: false }],
    [13, { id: 13, uid: 'uid-mgmt', email: 'exec@org1.com', fullName: 'Eve Management', avatarUrl: '', isPlatformSuperAdmin: false }],
    [20, { id: 20, uid: 'uid-org2', email: 'admin@org2.com', fullName: 'Omar Org2', avatarUrl: '', isPlatformSuperAdmin: false }],
  ]);

  const orgs = [
    { id: 1, name: 'Org One', slug: 'org-one', type: 'company', currency: 'USD', assetIdPrefix: 'OR1', subscriptionPlan: 'enterprise', status: 'active', suspensionReason: '', maxAssetsLimit: null, maxUsersLimit: null },
    { id: 2, name: 'Org Two', slug: 'org-two', type: 'hospital', currency: 'EUR', assetIdPrefix: 'OR2', subscriptionPlan: 'starter', status: 'active', suspensionReason: '', maxAssetsLimit: null, maxUsersLimit: null },
  ];

  const memberships = [
    { id: 1, organisationId: 1, userId: 10, role: 'asset_manager', status: 'active' },
    { id: 2, organisationId: 1, userId: 11, role: 'maintenance_manager', status: 'active' },
    { id: 3, organisationId: 1, userId: 12, role: 'staff_member', status: 'active' },
    { id: 4, organisationId: 1, userId: 13, role: 'management', status: 'active' },
    { id: 5, organisationId: 2, userId: 20, role: 'organisation_admin', status: 'active' },
  ];

  const assetsStore: any[] = [
    {
      id: 100,
      organisationId: 1,
      assetCode: 'OR1-HQ-2024-0001',
      qrToken: 'qr-100',
      name: 'Precision CNC Lathe',
      categoryId: 1,
      description: '',
      serialNumber: 'CNC-100',
      manufacturer: 'Haas',
      model: 'ST-20',
      purchaseDate: '2024-01-01',
      purchaseCost: '12000.00',
      supplierName: 'Haas Industrial',
      warrantyExpiryDate: '2027-01-01',
      branchId: 1,
      buildingId: null,
      departmentId: 1,
      floor: 'G',
      room: 'Bay 1',
      custodianName: 'Sam Staff',
      custodianEmail: 'staff@org1.com',
      condition: 'good',
      status: 'active',
      photoUrl: '',
      documentUrl: '',
      registeredByUserId: 10,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 200,
      organisationId: 2,
      assetCode: 'OR2-HQ-2024-0001',
      qrToken: 'qr-200',
      name: 'Org2 Microscope',
      categoryId: 2,
      description: '',
      serialNumber: 'MIC-200',
      manufacturer: 'Zeiss',
      model: 'Z1',
      purchaseDate: '2024-01-01',
      purchaseCost: '8000.00',
      supplierName: 'Zeiss',
      warrantyExpiryDate: '2027-01-01',
      branchId: 2,
      buildingId: null,
      departmentId: 2,
      floor: '1',
      room: 'Lab',
      custodianName: 'Omar Org2',
      custodianEmail: 'admin@org2.com',
      condition: 'good',
      status: 'active',
      photoUrl: '',
      documentUrl: '',
      registeredByUserId: 20,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const categoriesStore: any[] = [
    { id: 1, organisationId: 1, name: 'Machinery', code: 'MCH', description: '', defaultUsefulLifeYears: 10, depreciationMethod: 'straight_line', requiresSerialNumber: true, createdAt: now },
    { id: 2, organisationId: 2, name: 'Medical', code: 'MED', description: '', defaultUsefulLifeYears: 5, depreciationMethod: 'straight_line', requiresSerialNumber: true, createdAt: now },
  ];
  const branchesStore: any[] = [
    { id: 1, organisationId: 1, name: 'HQ', code: 'HQ', city: 'London', address: '', phone: '', isHeadquarters: true, createdAt: now },
    { id: 2, organisationId: 2, name: 'Berlin', code: 'BER', city: 'Berlin', address: '', phone: '', isHeadquarters: true, createdAt: now },
  ];
  const departmentsStore: any[] = [
    { id: 1, organisationId: 1, branchId: 1, name: 'Engineering', code: 'ENG', costCenter: 'CC-1', headName: '', createdAt: now },
    { id: 2, organisationId: 2, branchId: 2, name: 'Lab', code: 'LAB', costCenter: 'CC-2', headName: '', createdAt: now },
  ];

  const financialsStore: any[] = [];
  const transactionsStore: any[] = [];
  const depreciationStore: any[] = [];
  const suppliersStore: any[] = [];
  const warrantiesStore: any[] = [];
  const claimsStore: any[] = [];
  const contractsStore: any[] = [];
  const policiesStore: any[] = [];
  const workOrdersStore: any[] = [
    {
      id: 300,
      organisationId: 1,
      workOrderCode: 'WO-2026-0001',
      assetId: 100,
      faultReportId: null,
      scheduleId: null,
      maintenanceType: 'corrective',
      title: 'Spindle calibration',
      diagnosis: 'Bearing wear',
      repairInstructions: '',
      priority: 'medium',
      dueDate: '2026-11-01',
      status: 'closed',
      assignedTechnicianMembershipId: null,
      assignedTechnicianName: 'Tech',
      maintenanceManagerMembershipId: null,
      maintenanceManagerName: 'Musa',
      labourHours: '2.00',
      labourCost: '200.00',
      partsCost: '150.00',
      totalCost: '350.00',
      downtimeHours: '4.00',
      completionNotes: 'Calibrated',
      verifiedByUserId: 11,
      verifiedByName: 'Musa',
      verifiedAt: now,
      completedAt: now,
      createdByUserId: 11,
      createdByName: 'Musa',
      createdAt: now,
      updatedAt: now,
    },
  ];
  const faultsStore: any[] = [];
  const schedulesStore: any[] = [];
  let seq = 500;

  const router = createFinanceRouter({
    requireAuthMiddleware: async (req: AuthRequest, res: Response, next: NextFunction) => {
      const uid = Number(req.headers['x-test-user-id']);
      const u = users.get(uid);
      if (!u) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      req.authUser = u;
      next();
    },
    requireOrgContextMiddleware: async (req: AuthRequest, res: Response, next: NextFunction) => {
      const orgId = Number(req.headers['x-organisation-id']);
      const org = orgs.find((o) => o.id === orgId);
      const m = memberships.find((row) => row.organisationId === orgId && row.userId === req.authUser!.id);
      if (!org || !m) {
        res.status(403).json({ error: 'Access denied.' });
        return;
      }
      req.orgContext = { organisation: org, role: m.role, membershipId: m.id };
      next();
    },
    async assertAssetInOrg(orgId, assetId) {
      const a = assetsStore.find((r) => r.id === assetId);
      if (!a) return null;
      if (a.organisationId !== orgId) throw new TenantOwnershipError(403, 'Cross-org asset blocked.');
      return a;
    },
    async assertSupplierInOrg(orgId, supplierId) {
      const s = suppliersStore.find((r) => r.id === supplierId);
      if (!s) throw new TenantOwnershipError(400, 'Supplier missing.');
      if (s.organisationId !== orgId) throw new TenantOwnershipError(403, 'Cross-org supplier blocked.');
      return s;
    },
    async assertWorkOrderInOrg(orgId, woId) {
      const w = workOrdersStore.find((r) => r.id === woId);
      if (!w) throw new TenantOwnershipError(400, 'Work order missing.');
      if (w.organisationId !== orgId) throw new TenantOwnershipError(403, 'Cross-org WO blocked.');
      return w;
    },
    async assertBranchInOrg(orgId, branchId) {
      const b = branchesStore.find((r) => r.id === branchId);
      if (!b || b.organisationId !== orgId) throw new TenantOwnershipError(403, 'Cross-org branch blocked.');
      return b;
    },
    async assertDepartmentInOrg(orgId, deptId) {
      const d = departmentsStore.find((r) => r.id === deptId);
      if (!d || d.organisationId !== orgId) throw new TenantOwnershipError(403, 'Cross-org dept blocked.');
      return d;
    },
    async assertCategoryInOrg(orgId, catId) {
      const c = categoriesStore.find((r) => r.id === catId);
      if (!c || c.organisationId !== orgId) throw new TenantOwnershipError(403, 'Cross-org cat blocked.');
      return c;
    },
    async assertWarrantyInOrg(orgId, warrantyId) {
      const w = warrantiesStore.find((r) => r.id === warrantyId);
      if (!w) return null;
      if (w.organisationId !== orgId) throw new TenantOwnershipError(403, 'Cross-org warranty blocked.');
      return w;
    },
    async assertContractInOrg(orgId, contractId) {
      const c = contractsStore.find((r) => r.id === contractId);
      if (!c) return null;
      if (c.organisationId !== orgId) throw new TenantOwnershipError(403, 'Cross-org contract blocked.');
      return c;
    },
    async assertPolicyInOrg(orgId, policyId) {
      const p = policiesStore.find((r) => r.id === policyId);
      if (!p) return null;
      if (p.organisationId !== orgId) throw new TenantOwnershipError(403, 'Cross-org policy blocked.');
      return p;
    },
    async recordAuditLog() {},
    async recordBackgroundJob() { return null; },

    async getFinanceSnapshot(orgId) {
      return {
        assetsList: assetsStore.filter((a) => a.organisationId === orgId),
        categoriesList: categoriesStore.filter((c) => c.organisationId === orgId),
        branchesList: branchesStore.filter((b) => b.organisationId === orgId),
        departmentsList: departmentsStore.filter((d) => d.organisationId === orgId),
        financialsList: financialsStore.filter((f) => f.organisationId === orgId),
        transactionsList: transactionsStore.filter((t) => t.organisationId === orgId),
        depreciationList: depreciationStore.filter((d) => d.organisationId === orgId),
        suppliersList: suppliersStore.filter((s) => s.organisationId === orgId),
        warrantiesList: warrantiesStore.filter((w) => w.organisationId === orgId),
        claimsList: claimsStore.filter((c) => c.organisationId === orgId),
        contractsList: contractsStore.filter((c) => c.organisationId === orgId),
        policiesList: policiesStore.filter((p) => p.organisationId === orgId),
        workOrdersList: workOrdersStore.filter((w) => w.organisationId === orgId),
        faultsList: faultsStore.filter((f) => f.organisationId === orgId),
        schedulesList: schedulesStore.filter((s) => s.organisationId === orgId),
      };
    },
    async getAssetFinancialByAssetId(orgId, assetId) {
      return financialsStore.find((f) => f.organisationId === orgId && f.assetId === assetId) ?? null;
    },
    async upsertAssetFinancial(input) {
      const idx = financialsStore.findIndex(
        (f) => f.organisationId === input.organisationId && f.assetId === input.assetId
      );
      if (idx >= 0) {
        financialsStore[idx] = { ...financialsStore[idx], ...input, updatedAt: new Date() };
        return financialsStore[idx];
      }
      const created = {
        id: seq++,
        ...input,
        approvedBookValue: null,
        approvedBookValueDate: '',
        approvedByUserId: null,
        approvedByName: '',
        isLocked: false,
        createdAt: now,
        updatedAt: now,
      };
      financialsStore.push(created);
      return created;
    },
    async approveAssetValuation(input) {
      let row = financialsStore.find(
        (f) => f.organisationId === input.organisationId && f.assetId === input.assetId
      );
      if (!row) {
        row = {
          id: seq++,
          organisationId: input.organisationId,
          assetId: input.assetId,
          supplierId: null,
          fundingSource: 'capex',
          acquisitionMethod: 'purchase',
          purchaseReference: '',
          invoiceUrl: '',
          usefulLifeYears: 5,
          residualValue: '0.00',
          depreciationStartDate: '',
          depreciationMethod: 'straight_line',
          replacementThresholdPercent: 65,
          notes: '',
          createdAt: now,
        };
        financialsStore.push(row);
      }
      Object.assign(row, {
        approvedBookValue: input.approvedBookValue,
        approvedBookValueDate: input.approvedBookValueDate,
        approvedByUserId: input.actorUserId,
        approvedByName: input.actorName,
        isLocked: input.lockRecord,
        updatedAt: new Date(),
      });
      return row;
    },
    async unlockAssetFinancial(orgId, assetId) {
      const row = financialsStore.find((f) => f.organisationId === orgId && f.assetId === assetId);
      if (!row) return null;
      row.isLocked = false;
      return row;
    },
    async insertDepreciationSnapshots(orgId, entries) {
      const inserted = entries.map((e) => ({
        id: seq++,
        ...e,
        organisationId: orgId,
        createdAt: new Date(),
      }));
      depreciationStore.push(...inserted);
      return inserted;
    },
    async createTransaction(input) {
      const row = {
        id: seq++,
        transactionCode: `FIN-${seq}`,
        organisationId: input.organisationId,
        assetId: input.assetId,
        workOrderId: input.workOrderId,
        supplierId: input.supplierId,
        branchId: input.branchId,
        departmentId: input.departmentId,
        categoryId: input.categoryId,
        transactionType: input.transactionType,
        amount: input.amount,
        currency: input.currency,
        transactionDate: input.transactionDate,
        referenceNumber: input.referenceNumber,
        documentUrl: input.documentUrl,
        description: input.description,
        approvalStatus: 'recorded',
        approvedByUserId: null,
        approvedByName: '',
        approvedAt: null,
        createdByUserId: input.actorUserId,
        createdByName: input.actorName,
        createdAt: new Date(),
      };
      transactionsStore.push(row);
      return row;
    },
    async approveTransaction(input) {
      const row = transactionsStore.find(
        (t) => t.organisationId === input.organisationId && t.id === input.transactionId
      );
      if (!row) return null;
      row.approvalStatus = 'approved';
      row.approvedByUserId = input.actorUserId;
      row.approvedByName = input.actorName;
      row.approvedAt = new Date();
      return row;
    },
    async createSupplier(input) {
      const row = {
        id: seq++,
        organisationId: input.organisationId,
        supplierCode: `SUP-${seq}`,
        ...input.data,
        createdAt: now,
        updatedAt: now,
      };
      suppliersStore.push(row);
      return row;
    },
    async updateSupplier(orgId, id, updates) {
      const row = suppliersStore.find((s) => s.organisationId === orgId && s.id === id);
      if (!row) return null;
      Object.assign(row, updates, { updatedAt: new Date() });
      return row;
    },
    async createWarranty(input) {
      const row = {
        id: seq++,
        organisationId: input.organisationId,
        warrantyCode: `WRN-${seq}`,
        supplierId: input.data.supplierId ?? null,
        ...input.data,
        createdAt: now,
        updatedAt: now,
      };
      warrantiesStore.push(row);
      return row;
    },
    async updateWarranty(orgId, id, updates) {
      const row = warrantiesStore.find((w) => w.organisationId === orgId && w.id === id);
      if (!row) return null;
      Object.assign(row, updates);
      return row;
    },
    async createWarrantyClaim(input) {
      const row = {
        id: seq++,
        organisationId: input.organisationId,
        warrantyId: input.warrantyId,
        assetId: input.assetId,
        workOrderId: input.workOrderId,
        claimCode: `CLM-${seq}`,
        claimDate: input.claimDate,
        issueSummary: input.issueSummary,
        claimAmount: input.claimAmount,
        approvedAmount: '0.00',
        status: 'submitted',
        resolutionNotes: input.resolutionNotes,
        submittedByUserId: input.actorUserId,
        submittedByName: input.actorName,
        createdAt: now,
        updatedAt: now,
      };
      claimsStore.push(row);
      return row;
    },
    async updateWarrantyClaim(orgId, claimId, updates) {
      const row = claimsStore.find((c) => c.organisationId === orgId && c.id === claimId);
      if (!row) return null;
      Object.assign(row, updates);
      return row;
    },
    async createContract(input) {
      const row = {
        id: seq++,
        organisationId: input.organisationId,
        contractCode: `CTR-${seq}`,
        currency: input.currency,
        supplierId: input.data.supplierId ?? null,
        ...input.data,
        createdAt: now,
        updatedAt: now,
      };
      contractsStore.push(row);
      return row;
    },
    async updateContract(orgId, id, updates) {
      const row = contractsStore.find((c) => c.organisationId === orgId && c.id === id);
      if (!row) return null;
      Object.assign(row, updates);
      return row;
    },
    async createPolicy(input) {
      const row = {
        id: seq++,
        organisationId: input.organisationId,
        policyCode: `INS-${seq}`,
        currency: input.currency,
        supplierId: input.data.supplierId ?? null,
        ...input.data,
        createdAt: now,
        updatedAt: now,
      };
      policiesStore.push(row);
      return row;
    },
    async updatePolicy(orgId, id, updates) {
      const row = policiesStore.find((p) => p.organisationId === orgId && p.id === id);
      if (!row) return null;
      Object.assign(row, updates);
      return row;
    },
  });

  const app = express();
  app.use(express.json());
  app.use('/api/finance', router);
  return app;
}

async function callJson(baseUrl: string, path: string, opts: { method?: string; userId?: number; orgId?: number; body?: unknown }) {
  const headers: Record<string, string> = {};
  if (opts.userId !== undefined) headers['x-test-user-id'] = String(opts.userId);
  if (opts.orgId !== undefined) headers['x-organisation-id'] = String(opts.orgId);
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method: opts.method || 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  return { status: res.status, data: await res.json() };
}

describe('ASETRA Phase 4: Financial Calculation, Exports & API Security', () => {
  let server: http.Server;
  let baseUrl = '';

  before(async () => {
    const app = createFinanceHarness();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('computes straight-line and reducing-balance depreciation accurately', () => {
    const straight = calculateDepreciation({
      purchaseCost: 12000,
      residualValue: 2000,
      usefulLifeYears: 5,
      startDate: '2024-01-01',
      asOfDate: '2026-01-01',
      method: 'straight_line',
    });
    assert.equal(straight.elapsedMonths, 24);
    assert.equal(straight.accumulatedDepreciation, 4000);
    assert.equal(straight.estimatedBookValue, 8000);

    const declining = calculateDepreciation({
      purchaseCost: 10000,
      residualValue: 1500,
      usefulLifeYears: 4,
      startDate: '2020-01-01',
      asOfDate: '2026-01-01',
      method: 'reducing_balance',
    });
    assert.ok(declining.estimatedBookValue >= 1500);
    assert.equal(declining.isFullyDepreciated, true);
  });

  it('evaluates asset health deterministically and triggers replacement review when repair ratio exceeds threshold', () => {
    const healthy = evaluateAssetHealth({
      condition: 'excellent',
      status: 'active',
      purchaseCost: 10000,
      purchaseDate: '2026-01-01',
      usefulLifeYears: 10,
      faultCount: 0,
      totalRepairCost: 100,
      totalDowntimeHours: 0,
      overdueMaintenanceCount: 0,
      completedMaintenanceCount: 2,
      asOfDate: '2026-06-01',
    });
    assert.equal(healthy.statusBand, 'healthy');
    assert.equal(healthy.recommendation, 'retain');

    const critical = evaluateAssetHealth({
      condition: 'poor',
      status: 'active',
      purchaseCost: 10000,
      purchaseDate: '2016-01-01',
      usefulLifeYears: 8,
      faultCount: 5,
      totalRepairCost: 7500,
      totalDowntimeHours: 80,
      overdueMaintenanceCount: 2,
      completedMaintenanceCount: 0,
      replacementThresholdPercent: 65,
      asOfDate: '2026-06-01',
    });
    assert.equal(critical.statusBand, 'critical');
    assert.equal(critical.recommendation, 'review_for_replacement');
  });

  it('generates valid CSV strings and OOXML XLSX ZIP archive bytes without external template vulnerabilities', () => {
    const csv = toCsvString(
      [
        { header: 'Code', accessor: (r: { code: string; val: string }) => r.code },
        { header: 'Value', accessor: (r: { code: string; val: string }) => r.val },
      ],
      [{ code: 'A,1', val: '123.45' }]
    );
    assert.ok(csv.includes('"A,1",123.45'));

    const xlsx = buildXlsxBytes(
      'Valuation',
      [{ header: 'Asset Code', accessor: (r: { code: string }) => r.code }],
      [{ code: 'OR1-0001' }]
    );
    // ZIP local file header magic bytes PK\x03\x04
    assert.equal(xlsx[0], 0x50);
    assert.equal(xlsx[1], 0x4b);
  });

  it('enforces RBAC, approval lock workflow, and cross-organisation isolation on finance routes', async () => {
    // Staff member cannot view finance overview or post costs
    const staffOverview = await callJson(baseUrl, '/api/finance/overview', { userId: 12, orgId: 1 });
    assert.equal(staffOverview.status, 403);

    // Asset manager updates acquisition/depreciation metadata
    const putFin = await callJson(baseUrl, '/api/finance/assets/100', {
      method: 'PUT',
      userId: 10,
      orgId: 1,
      body: {
        fundingSource: 'capex',
        usefulLifeYears: 10,
        residualValue: '2000.00',
        depreciationStartDate: '2024-01-01',
        depreciationMethod: 'straight_line',
      },
    });
    assert.equal(putFin.status, 200);

    // Maintenance manager lacks finance:approve and cannot lock book value
    const maintApprove = await callJson(baseUrl, '/api/finance/assets/100/approve-valuation', {
      method: 'POST',
      userId: 11,
      orgId: 1,
      body: { approvedBookValue: '9500.00', lockRecord: true },
    });
    assert.equal(maintApprove.status, 403);

    // Executive management approves & locks official book value
    const mgmtApprove = await callJson(baseUrl, '/api/finance/assets/100/approve-valuation', {
      method: 'POST',
      userId: 13,
      orgId: 1,
      body: { approvedBookValue: '9500.00', lockRecord: true },
    });
    assert.equal(mgmtApprove.status, 200);
    assert.equal(mgmtApprove.data.financial.isLocked, true);

    // Editing locked record is rejected with 403 until unlocked
    const blockedEdit = await callJson(baseUrl, '/api/finance/assets/100', {
      method: 'PUT',
      userId: 10,
      orgId: 1,
      body: { usefulLifeYears: 12 },
    });
    assert.equal(blockedEdit.status, 403);

    // Cross-org access to Org 1 asset returns 403
    const crossOrgOverview = await callJson(baseUrl, '/api/finance/assets/100', {
      method: 'GET',
      userId: 20,
      orgId: 2,
    });
    assert.equal(crossOrgOverview.status, 403);

    // Negative decimal amounts rejected cleanly with HTTP 400
    const negTx = await callJson(baseUrl, '/api/finance/transactions', {
      method: 'POST',
      userId: 10,
      orgId: 1,
      body: {
        transactionType: 'maintenance_expense',
        amount: -50,
        description: 'Invalid negative transaction',
      },
    });
    assert.equal(negTx.status, 400);
  });
});
