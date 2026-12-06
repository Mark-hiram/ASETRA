import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import express from 'express';
import type { NextFunction, Response } from 'express';
import {
  TenantOwnershipError,
  buildAssetDetailQuery,
  buildAssetsQuery,
} from '../src/db/queries.ts';
import type { AuthRequest } from '../src/middleware/auth.ts';
import { createApiRouter } from '../src/server/routes/api.ts';

interface OrgFixture {
  id: number;
  name: string;
  slug: string;
  type: string;
  currency: string;
  assetIdPrefix: string;
  subscriptionPlan: string;
}

interface BranchFixture {
  id: number;
  organisationId: number;
  name: string;
  code: string;
}

interface BuildingFixture {
  id: number;
  organisationId: number;
  branchId: number;
  name: string;
  code: string;
}

interface DepartmentFixture {
  id: number;
  organisationId: number;
  branchId: number | null;
  name: string;
  code: string;
}

interface CategoryFixture {
  id: number;
  organisationId: number;
  name: string;
  code: string;
  requiresSerialNumber: boolean;
}

interface AssetFixture {
  id: number;
  organisationId: number;
  assetCode: string;
  qrToken: string;
  name: string;
  categoryId: number;
  description: string;
  serialNumber: string;
  manufacturer: string;
  model: string;
  purchaseDate: string;
  purchaseCost: string;
  supplierName: string;
  warrantyExpiryDate: string;
  branchId: number | null;
  buildingId: number | null;
  departmentId: number | null;
  floor: string;
  room: string;
  custodianName: string;
  custodianEmail: string;
  condition: string;
  status: string;
  photoUrl: string;
  documentUrl: string;
  registeredByUserId: number | null;
  createdAt: Date;
  updatedAt: Date;
}

interface MembershipFixture {
  id: number;
  organisationId: number;
  userId: number | null;
  invitedEmail: string;
  fullName: string;
  role: string;
  branchId: number | null;
  departmentId: number | null;
  status: string;
  createdAt: Date;
  updatedAt: Date;
}

function createIsolationHarness() {
  const now = new Date();
  const users = new Map<number, { id: number; uid: string; email: string; fullName: string; avatarUrl: string; isPlatformSuperAdmin: boolean }>([
    [
      100,
      {
        id: 100,
        uid: 'uid-org-a-admin',
        email: 'admin.a@alpha.edu',
        fullName: 'Alice Alpha',
        avatarUrl: '',
        isPlatformSuperAdmin: false,
      },
    ],
    [
      101,
      {
        id: 101,
        uid: 'uid-org-a-staff',
        email: 'staff.a@alpha.edu',
        fullName: 'Sam Alpha',
        avatarUrl: '',
        isPlatformSuperAdmin: false,
      },
    ],
    [
      200,
      {
        id: 200,
        uid: 'uid-org-b-admin',
        email: 'admin.b@beta.org',
        fullName: 'Bob Beta',
        avatarUrl: '',
        isPlatformSuperAdmin: false,
      },
    ],
  ]);

  const orgs: OrgFixture[] = [
    {
      id: 1,
      name: 'Alpha University',
      slug: 'alpha-university',
      type: 'university',
      currency: 'USD',
      assetIdPrefix: 'ALP',
      subscriptionPlan: 'enterprise',
    },
    {
      id: 2,
      name: 'Beta Hospital',
      slug: 'beta-hospital',
      type: 'hospital',
      currency: 'USD',
      assetIdPrefix: 'BET',
      subscriptionPlan: 'professional',
    },
  ];

  const branches: BranchFixture[] = [
    { id: 10, organisationId: 1, name: 'Alpha HQ', code: 'HQ' },
    { id: 11, organisationId: 1, name: 'Alpha Science Campus', code: 'SCI' },
    { id: 12, organisationId: 2, name: 'Beta Main Campus', code: 'MAIN' },
  ];

  const buildings: BuildingFixture[] = [
    { id: 20, organisationId: 1, branchId: 10, name: 'Alpha Admin Block', code: 'ADM' },
    { id: 21, organisationId: 1, branchId: 11, name: 'Alpha Lab Wing', code: 'LAB' },
    { id: 22, organisationId: 2, branchId: 12, name: 'Beta Surgical Block', code: 'SUR' },
  ];

  const departments: DepartmentFixture[] = [
    { id: 30, organisationId: 1, branchId: 10, name: 'Alpha IT', code: 'ICT' },
    { id: 31, organisationId: 1, branchId: 11, name: 'Alpha Chemistry', code: 'CHM' },
    { id: 32, organisationId: 2, branchId: 12, name: 'Beta Radiology', code: 'RAD' },
  ];

  const categories: CategoryFixture[] = [
    { id: 40, organisationId: 1, name: 'IT Equipment', code: 'ICT', requiresSerialNumber: true },
    { id: 41, organisationId: 1, name: 'Furniture', code: 'FRN', requiresSerialNumber: false },
    { id: 42, organisationId: 2, name: 'Medical Imaging', code: 'MED', requiresSerialNumber: true },
  ];

  const assetsStore: AssetFixture[] = [
    {
      id: 50,
      organisationId: 1,
      assetCode: 'ALP-HQ-2026-0001',
      qrToken: 'qr-token-alpha-1',
      name: 'Core Network Switch',
      categoryId: 40,
      description: 'Campus distribution switch',
      serialNumber: 'SN-ALP-001',
      manufacturer: 'Cisco',
      model: 'Catalyst 9300',
      purchaseDate: '2026-01-15',
      purchaseCost: '4500.00',
      supplierName: 'Alpha Tech Supplies',
      warrantyExpiryDate: '2029-01-15',
      branchId: 10,
      buildingId: 20,
      departmentId: 30,
      floor: '2',
      room: 'Server Room A',
      custodianName: 'Alice Alpha',
      custodianEmail: 'admin.a@alpha.edu',
      condition: 'good',
      status: 'active',
      photoUrl: '',
      documentUrl: '',
      registeredByUserId: 100,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 52,
      organisationId: 2,
      assetCode: 'BET-MAIN-2026-0001',
      qrToken: 'qr-token-beta-1',
      name: 'Portable Ultrasound Scanner',
      categoryId: 42,
      description: 'Diagnostic imaging unit',
      serialNumber: 'SN-BET-999',
      manufacturer: 'GE HealthCare',
      model: 'LOGIQ e',
      purchaseDate: '2026-02-10',
      purchaseCost: '28000.00',
      supplierName: 'MedEquip Ltd',
      warrantyExpiryDate: '2028-02-10',
      branchId: 12,
      buildingId: 22,
      departmentId: 32,
      floor: '1',
      room: 'Ward 4B',
      custodianName: 'Bob Beta',
      custodianEmail: 'admin.b@beta.org',
      condition: 'excellent',
      status: 'in_use',
      photoUrl: '',
      documentUrl: '',
      registeredByUserId: 200,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const memberships: MembershipFixture[] = [
    {
      id: 60,
      organisationId: 1,
      userId: 100,
      invitedEmail: 'admin.a@alpha.edu',
      fullName: 'Alice Alpha',
      role: 'organisation_admin',
      branchId: 10,
      departmentId: 30,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 61,
      organisationId: 1,
      userId: 101,
      invitedEmail: 'staff.a@alpha.edu',
      fullName: 'Sam Alpha',
      role: 'staff_member',
      branchId: 10,
      departmentId: 30,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 62,
      organisationId: 2,
      userId: 200,
      invitedEmail: 'admin.b@beta.org',
      fullName: 'Bob Beta',
      role: 'organisation_admin',
      branchId: 12,
      departmentId: 32,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
  ];

  const auditEvents: Array<{ organisationId: number | null; action: string; entityId: string }> = [];
  let nextAssetId = 100;
  let nextMembershipId = 100;

  const router = createApiRouter({
    requireAuthMiddleware: async (req: AuthRequest, res: Response, next: NextFunction) => {
      const userId = Number(req.headers['x-test-user-id']);
      const user = users.get(userId);
      if (!user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      req.authUser = user;
      next();
    },

    requireOrgContextMiddleware: async (req: AuthRequest, res: Response, next: NextFunction) => {
      const rawOrgId = req.headers['x-organisation-id'];
      const orgIdStr = Array.isArray(rawOrgId) ? rawOrgId[0] : rawOrgId;
      const orgId = Number(orgIdStr);
      if (!orgIdStr || !Number.isInteger(orgId) || orgId <= 0) {
        res.status(400).json({ error: 'Valid X-Organisation-Id header is required.' });
        return;
      }
      const org = orgs.find((o) => o.id === orgId);
      const membership = memberships.find(
        (m) => m.organisationId === orgId && m.userId === req.authUser!.id && m.status === 'active'
      );
      if (!org || !membership) {
        res.status(403).json({
          error: 'Access denied: you are not an active member of this organisation.',
        });
        return;
      }
      req.orgContext = {
        organisation: org,
        role: membership.role,
        membershipId: membership.id,
      };
      next();
    },

    async assertAssetInOrg(organisationId, assetId) {
      const asset = assetsStore.find((a) => a.id === assetId);
      if (!asset) return null;
      if (asset.organisationId !== organisationId) {
        throw new TenantOwnershipError(
          403,
          'Access denied: referenced asset belongs to another organisation.'
        );
      }
      return asset;
    },

    async assertCategoryInOrg(organisationId, categoryId) {
      const cat = categories.find((c) => c.id === categoryId);
      if (!cat) throw new TenantOwnershipError(400, 'Selected asset category does not exist.');
      if (cat.organisationId !== organisationId) {
        throw new TenantOwnershipError(
          403,
          'Access denied: selected asset category belongs to another organisation.'
        );
      }
      return { ...cat, description: '', defaultUsefulLifeYears: 5, depreciationMethod: 'straight_line', createdAt: now };
    },

    async assertBranchInOrg(organisationId, branchId) {
      const branch = branches.find((b) => b.id === branchId);
      if (!branch) throw new TenantOwnershipError(400, 'Selected branch does not exist.');
      if (branch.organisationId !== organisationId) {
        throw new TenantOwnershipError(
          403,
          'Access denied: selected branch belongs to another organisation.'
        );
      }
      return { ...branch, city: '', address: '', phone: '', isHeadquarters: false, createdAt: now };
    },

    async assertBuildingInOrg(organisationId, buildingId, expectedBranchId) {
      const building = buildings.find((b) => b.id === buildingId);
      if (!building) throw new TenantOwnershipError(400, 'Selected building does not exist.');
      if (building.organisationId !== organisationId) {
        throw new TenantOwnershipError(
          403,
          'Access denied: selected building belongs to another organisation.'
        );
      }
      if (expectedBranchId !== undefined && expectedBranchId !== null && building.branchId !== expectedBranchId) {
        throw new TenantOwnershipError(400, 'Selected building does not belong to the selected branch.');
      }
      return { ...building, floorsCount: 1, description: '', createdAt: now };
    },

    async assertDepartmentInOrg(organisationId, departmentId, expectedBranchId) {
      const dept = departments.find((d) => d.id === departmentId);
      if (!dept) throw new TenantOwnershipError(400, 'Selected department does not exist.');
      if (dept.organisationId !== organisationId) {
        throw new TenantOwnershipError(
          403,
          'Access denied: selected department belongs to another organisation.'
        );
      }
      if (
        expectedBranchId !== undefined &&
        expectedBranchId !== null &&
        dept.branchId !== null &&
        dept.branchId !== expectedBranchId
      ) {
        throw new TenantOwnershipError(400, 'Selected department does not belong to the selected branch.');
      }
      return { ...dept, costCenter: '', headName: '', createdAt: now };
    },

    async assertMembershipInOrg(organisationId, membershipId) {
      const member = memberships.find((m) => m.id === membershipId);
      if (!member) return null;
      if (member.organisationId !== organisationId) {
        throw new TenantOwnershipError(
          403,
          'Access denied: target membership belongs to another organisation.'
        );
      }
      return member;
    },

    async queryAssets(organisationId) {
      return assetsStore
        .filter((a) => a.organisationId === organisationId)
        .map((a) => {
          const cat = categories.find((c) => c.id === a.categoryId && c.organisationId === organisationId);
          const br = branches.find((b) => b.id === a.branchId && b.organisationId === organisationId);
          const bld = buildings.find((b) => b.id === a.buildingId && b.organisationId === organisationId);
          const dept = departments.find((d) => d.id === a.departmentId && d.organisationId === organisationId);
          return {
            asset: a,
            categoryName: cat?.name ?? null,
            categoryCode: cat?.code ?? null,
            branchName: br?.name ?? null,
            branchCode: br?.code ?? null,
            buildingName: bld?.name ?? null,
            departmentName: dept?.name ?? null,
          };
        });
    },

    async getAssetDetails(organisationId, assetId) {
      const a = assetsStore.find((item) => item.id === assetId && item.organisationId === organisationId);
      if (!a) return null;
      const cat = categories.find((c) => c.id === a.categoryId && c.organisationId === organisationId);
      const br = branches.find((b) => b.id === a.branchId && b.organisationId === organisationId);
      const bld = buildings.find((b) => b.id === a.buildingId && b.organisationId === organisationId);
      const dept = departments.find((d) => d.id === a.departmentId && d.organisationId === organisationId);
      return {
        asset: a,
        categoryName: cat?.name ?? null,
        categoryCode: cat?.code ?? null,
        branchName: br?.name ?? null,
        branchCode: br?.code ?? null,
        buildingName: bld?.name ?? null,
        departmentName: dept?.name ?? null,
        events: [],
      };
    },

    async generateNextAssetCode(_orgId, prefix, branchCode) {
      return `${prefix}-${branchCode || 'HQ'}-2026-0999`;
    },

    async createAssetInOrg(input) {
      const created: AssetFixture = {
        id: nextAssetId++,
        ...input,
        assetCode: input.assetCode || `${input.assetIdPrefix || 'AST'}-${input.branchCode || 'HQ'}-2026-${nextAssetId}`,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      assetsStore.push(created);
      return created;
    },

    async updateAssetInOrg(organisationId, assetId, _existing, updates) {
      const idx = assetsStore.findIndex((a) => a.id === assetId && a.organisationId === organisationId);
      assert.ok(idx !== -1, 'Asset must exist in active organisation');
      const updated = { ...assetsStore[idx], ...updates } as AssetFixture;
      assetsStore[idx] = updated;
      return updated;
    },

    async insertMemberInOrg(values) {
      const created: MembershipFixture = {
        id: nextMembershipId++,
        organisationId: values.organisationId,
        userId: null,
        invitedEmail: values.invitedEmail,
        fullName: values.fullName,
        role: values.role,
        branchId: values.branchId,
        departmentId: values.departmentId,
        status: values.status,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      memberships.push(created);
      return created;
    },

    async updateMemberInOrg(organisationId, membershipId, updates) {
      const idx = memberships.findIndex(
        (m) => m.id === membershipId && m.organisationId === organisationId
      );
      if (idx === -1) return null;
      const updated = { ...memberships[idx], ...updates } as MembershipFixture;
      memberships[idx] = updated;
      return updated;
    },

    async recordAuditLog(entry) {
      auditEvents.push({
        organisationId: entry.organisationId,
        action: entry.action,
        entityId: entry.entityId,
      });
    },
  });

  const app = express();
  app.use(express.json());
  app.use('/api', router);

  return { app, assetsStore, memberships, auditEvents };
}

async function requestJson(
  baseUrl: string,
  method: string,
  path: string,
  headers: Record<string, string>,
  body?: unknown
) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = (await response.json()) as Record<string, any>;
  return { status: response.status, data };
}

describe('ASETRA SQL join tenant isolation', () => {
  it('enforces organisation_id inside every leftJoin and where clause of buildAssetsQuery', () => {
    const compiled = buildAssetsQuery(101, { search: 'switch' }).toSQL();
    assert.match(compiled.sql, /left join "asset_categories" on \("assets"\."category_id" = "asset_categories"\."id" and "asset_categories"\."organisation_id" = \$\d+\)/i);
    assert.match(compiled.sql, /left join "branches" on \("assets"\."branch_id" = "branches"\."id" and "branches"\."organisation_id" = \$\d+\)/i);
    assert.match(compiled.sql, /left join "buildings" on \("assets"\."building_id" = "buildings"\."id" and "buildings"\."organisation_id" = \$\d+\)/i);
    assert.match(compiled.sql, /left join "departments" on \("assets"\."department_id" = "departments"\."id" and "departments"\."organisation_id" = \$\d+\)/i);
    assert.match(compiled.sql, /where \("assets"\."organisation_id" = \$\d+/i);
    const orgParamMatches = compiled.params.filter((p) => p === 101);
    assert.equal(orgParamMatches.length, 5, 'Expected organisationId bound for all 4 leftJoins and root WHERE');
  });

  it('enforces organisation_id inside every leftJoin and where clause of buildAssetDetailQuery', () => {
    const compiled = buildAssetDetailQuery(202, 55).toSQL();
    assert.match(compiled.sql, /left join "asset_categories" on \("assets"\."category_id" = "asset_categories"\."id" and "asset_categories"\."organisation_id" = \$\d+\)/i);
    assert.match(compiled.sql, /left join "branches" on \("assets"\."branch_id" = "branches"\."id" and "branches"\."organisation_id" = \$\d+\)/i);
    assert.match(compiled.sql, /left join "buildings" on \("assets"\."building_id" = "buildings"\."id" and "buildings"\."organisation_id" = \$\d+\)/i);
    assert.match(compiled.sql, /left join "departments" on \("assets"\."department_id" = "departments"\."id" and "departments"\."organisation_id" = \$\d+\)/i);
    assert.match(compiled.sql, /where \("assets"\."organisation_id" = \$\d+ and "assets"\."id" = \$\d+\)/i);
    assert.equal(compiled.params.filter((p) => p === 202).length, 5);
    assert.ok(compiled.params.includes(55));
  });
});

describe('ASETRA multi-organisation API isolation', () => {
  let server: http.Server;
  let baseUrl: string;
  let harness: ReturnType<typeof createIsolationHarness>;

  const orgAAdminHeaders = { 'x-test-user-id': '100', 'x-organisation-id': '1' };
  const orgBAdminHeaders = { 'x-test-user-id': '200', 'x-organisation-id': '2' };

  before(async () => {
    harness = createIsolationHarness();
    server = http.createServer(harness.app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('rejects spoofing X-Organisation-Id to access Organisation B', async () => {
    const res = await requestJson(baseUrl, 'GET', '/api/assets', {
      'x-test-user-id': '100',
      'x-organisation-id': '2',
    });
    assert.equal(res.status, 403);
    assert.match(res.data.error, /not an active member/i);
  });

  it('prevents Organisation A from reading Organisation B asset detail or QR label', async () => {
    const detailRes = await requestJson(baseUrl, 'GET', '/api/assets/52', orgAAdminHeaders);
    assert.equal(detailRes.status, 403);

    const qrRes = await requestJson(baseUrl, 'GET', '/api/assets/52/qr', orgAAdminHeaders);
    assert.equal(qrRes.status, 403);
  });

  it('prevents Organisation A from patching Organisation B asset', async () => {
    const beforeSnapshot = { ...harness.assetsStore.find((a) => a.id === 52)! };
    const res = await requestJson(baseUrl, 'PATCH', '/api/assets/52', orgAAdminHeaders, {
      name: 'Tampered Ultrasound',
    });
    assert.equal(res.status, 403);
    assert.deepEqual(harness.assetsStore.find((a) => a.id === 52), beforeSnapshot);
  });

  it('blocks PATCH /api/assets/:id when referencing Organisation B category, branch, building, or department', async () => {
    const orgAAssetBefore = { ...harness.assetsStore.find((a) => a.id === 50)! };

    const crossCategory = await requestJson(baseUrl, 'PATCH', '/api/assets/50', orgAAdminHeaders, {
      categoryId: 42,
    });
    assert.equal(crossCategory.status, 403);

    const crossBranch = await requestJson(baseUrl, 'PATCH', '/api/assets/50', orgAAdminHeaders, {
      branchId: 12,
    });
    assert.equal(crossBranch.status, 403);

    const crossBuilding = await requestJson(baseUrl, 'PATCH', '/api/assets/50', orgAAdminHeaders, {
      buildingId: 22,
    });
    assert.equal(crossBuilding.status, 403);

    const crossDepartment = await requestJson(baseUrl, 'PATCH', '/api/assets/50', orgAAdminHeaders, {
      departmentId: 32,
    });
    assert.equal(crossDepartment.status, 403);

    assert.deepEqual(harness.assetsStore.find((a) => a.id === 50), orgAAssetBefore);
  });

  it('rejects PATCH /api/assets/:id with injected organisationId or branch-mismatched buildingId', async () => {
    const injectedOrg = await requestJson(baseUrl, 'PATCH', '/api/assets/50', orgAAdminHeaders, {
      organisationId: 2,
      name: 'Attempted Reassign',
    });
    assert.equal(injectedOrg.status, 400);

    const mismatchedBuilding = await requestJson(baseUrl, 'PATCH', '/api/assets/50', orgAAdminHeaders, {
      branchId: 10,
      buildingId: 21, // belongs to branch 11 in Org A, not branch 10
    });
    assert.equal(mismatchedBuilding.status, 400);
    assert.match(mismatchedBuilding.data.error, /does not belong to the selected branch/i);
  });

  it('blocks POST /api/assets when referencing Organisation B records', async () => {
    const res = await requestJson(baseUrl, 'POST', '/api/assets', orgAAdminHeaders, {
      name: 'Cross-Tenant Laptop',
      categoryId: 40,
      serialNumber: 'SN-CROSS-1',
      branchId: 12, // Org B branch
    });
    assert.equal(res.status, 403);
  });

  it('blocks POST /api/members with Organisation B branchId/departmentId or injected fields', async () => {
    const crossBranchMember = await requestJson(baseUrl, 'POST', '/api/members', orgAAdminHeaders, {
      email: 'new.user@alpha.edu',
      fullName: 'New User',
      role: 'staff_member',
      branchId: 12, // Org B branch
    });
    assert.equal(crossBranchMember.status, 403);

    const crossDeptMember = await requestJson(baseUrl, 'POST', '/api/members', orgAAdminHeaders, {
      email: 'new.user2@alpha.edu',
      fullName: 'New User 2',
      role: 'staff_member',
      departmentId: 32, // Org B department
    });
    assert.equal(crossDeptMember.status, 403);

    const injectedUserMember = await requestJson(baseUrl, 'POST', '/api/members', orgAAdminHeaders, {
      email: 'injected@alpha.edu',
      fullName: 'Injected',
      role: 'staff_member',
      organisationId: 2,
      userId: 200,
    });
    assert.equal(injectedUserMember.status, 400);
  });

  it('blocks PATCH /api/members/:id targeting Organisation B membership or referencing Organisation B branch/department', async () => {
    const orgBMemberBefore = { ...harness.memberships.find((m) => m.id === 62)! };
    const orgAMemberBefore = { ...harness.memberships.find((m) => m.id === 61)! };

    const crossMembership = await requestJson(baseUrl, 'PATCH', '/api/members/62', orgAAdminHeaders, {
      status: 'suspended',
    });
    assert.equal(crossMembership.status, 403);
    assert.deepEqual(harness.memberships.find((m) => m.id === 62), orgBMemberBefore);

    const crossBranchUpdate = await requestJson(baseUrl, 'PATCH', '/api/members/61', orgAAdminHeaders, {
      branchId: 12,
    });
    assert.equal(crossBranchUpdate.status, 403);

    const crossDeptUpdate = await requestJson(baseUrl, 'PATCH', '/api/members/61', orgAAdminHeaders, {
      departmentId: 32,
    });
    assert.equal(crossDeptUpdate.status, 403);

    const missingMember = await requestJson(baseUrl, 'PATCH', '/api/members/9999', orgAAdminHeaders, {
      status: 'suspended',
    });
    assert.equal(missingMember.status, 404);

    assert.deepEqual(harness.memberships.find((m) => m.id === 61), orgAMemberBefore);
  });

  it('allows legitimate same-organisation asset and member operations', async () => {
    const listA = await requestJson(baseUrl, 'GET', '/api/assets', orgAAdminHeaders);
    assert.equal(listA.status, 200);
    assert.equal(listA.data.assets.length, 1);
    assert.equal(listA.data.assets[0].asset.organisationId, 1);

    const listB = await requestJson(baseUrl, 'GET', '/api/assets', orgBAdminHeaders);
    assert.equal(listB.status, 200);
    assert.equal(listB.data.assets.length, 1);
    assert.equal(listB.data.assets[0].asset.organisationId, 2);

    const createAssetA = await requestJson(baseUrl, 'POST', '/api/assets', orgAAdminHeaders, {
      name: 'Chemistry Lab Balance',
      categoryId: 40,
      serialNumber: 'SN-ALP-002',
      branchId: 11,
      buildingId: 21,
      departmentId: 31,
      room: 'Lab 204',
    });
    assert.equal(createAssetA.status, 201);
    assert.equal(createAssetA.data.asset.organisationId, 1);

    const patchAssetA = await requestJson(baseUrl, 'PATCH', '/api/assets/50', orgAAdminHeaders, {
      branchId: 11,
      buildingId: 21,
      departmentId: 31,
      status: 'in_use',
    });
    assert.equal(patchAssetA.status, 200);
    assert.equal(patchAssetA.data.asset.branchId, 11);
    assert.equal(patchAssetA.data.asset.status, 'in_use');

    const inviteMemberA = await requestJson(baseUrl, 'POST', '/api/members', orgAAdminHeaders, {
      email: 'tech.a@alpha.edu',
      fullName: 'Tina Tech',
      role: 'technician',
      branchId: 11,
      departmentId: 31,
    });
    assert.equal(inviteMemberA.status, 201);
    assert.equal(inviteMemberA.data.member.organisationId, 1);
    assert.equal(inviteMemberA.data.member.branchId, 11);

    const patchMemberA = await requestJson(baseUrl, 'PATCH', '/api/members/61', orgAAdminHeaders, {
      role: 'auditor',
      branchId: 11,
      departmentId: 31,
    });
    assert.equal(patchMemberA.status, 200);
    assert.equal(patchMemberA.data.member.role, 'auditor');
    assert.equal(patchMemberA.data.member.branchId, 11);
  });
});
