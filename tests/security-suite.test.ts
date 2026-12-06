import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import express from 'express';
import type { NextFunction, Response } from 'express';
import { TenantOwnershipError } from '../src/db/queries.ts';
import type { AuthRequest } from '../src/middleware/auth.ts';
import { createApiRouter } from '../src/server/routes/api.ts';
import { USER_ROLES, getDisallowedAssetFieldsForRole, hasPermission } from '../src/shared/asetra.ts';

function createSecurityHarness() {
  const now = new Date();
  const users = new Map<
    number,
    {
      id: number;
      uid: string;
      email: string;
      fullName: string;
      avatarUrl: string;
      isPlatformSuperAdmin: boolean;
    }
  >([
    [
      1,
      {
        id: 1,
        uid: 'uid-super',
        email: 'super@asetra.app',
        fullName: 'Platform Super',
        avatarUrl: '',
        isPlatformSuperAdmin: true,
      },
    ],
    [10, { id: 10, uid: 'uid-admin', email: 'admin@org1.com', fullName: 'Org1 Admin', avatarUrl: '', isPlatformSuperAdmin: false }],
    [11, { id: 11, uid: 'uid-asset-mgr', email: 'assetmgr@org1.com', fullName: 'Asset Manager', avatarUrl: '', isPlatformSuperAdmin: false }],
    [12, { id: 12, uid: 'uid-ict-mgr', email: 'ictmgr@org1.com', fullName: 'ICT Manager', avatarUrl: '', isPlatformSuperAdmin: false }],
    [13, { id: 13, uid: 'uid-maint-mgr', email: 'maintmgr@org1.com', fullName: 'Maint Manager', avatarUrl: '', isPlatformSuperAdmin: false }],
    [14, { id: 14, uid: 'uid-tech', email: 'tech@org1.com', fullName: 'Field Tech', avatarUrl: '', isPlatformSuperAdmin: false }],
    [15, { id: 15, uid: 'uid-dept-head', email: 'depthead@org1.com', fullName: 'Dept Head', avatarUrl: '', isPlatformSuperAdmin: false }],
    [16, { id: 16, uid: 'uid-staff', email: 'staff@org1.com', fullName: 'Staff User', avatarUrl: '', isPlatformSuperAdmin: false }],
    [17, { id: 17, uid: 'uid-auditor', email: 'auditor@org1.com', fullName: 'Auditor User', avatarUrl: '', isPlatformSuperAdmin: false }],
    [18, { id: 18, uid: 'uid-mgmt', email: 'mgmt@org1.com', fullName: 'Mgmt User', avatarUrl: '', isPlatformSuperAdmin: false }],
    [20, { id: 20, uid: 'uid-org2-admin', email: 'admin@org2.com', fullName: 'Org2 Admin', avatarUrl: '', isPlatformSuperAdmin: false }],
  ]);

  const orgs = [
    {
      id: 1,
      name: 'Org One',
      slug: 'org-one',
      type: 'company',
      registrationNumber: 'REG-1',
      email: 'ops@org1.com',
      phone: '+1000',
      address: '1 Main St',
      country: 'UK',
      currency: 'USD',
      assetIdPrefix: 'OR1',
      subscriptionPlan: 'enterprise',
      status: 'active',
      suspensionReason: '',
      maxAssetsLimit: null,
      maxUsersLimit: null,
      createdByUserId: 10,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 2,
      name: 'Org Two',
      slug: 'org-two',
      type: 'hospital',
      registrationNumber: 'REG-2',
      email: 'ops@org2.com',
      phone: '+2000',
      address: '2 Second St',
      country: 'UK',
      currency: 'EUR',
      assetIdPrefix: 'OR2',
      subscriptionPlan: 'starter',
      status: 'active',
      suspensionReason: '',
      maxAssetsLimit: null,
      maxUsersLimit: null,
      createdByUserId: 20,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const branchesStore = [
    { id: 100, organisationId: 1, name: 'Org1 HQ', code: 'HQ1', city: 'London', address: '', phone: '', isHeadquarters: true, createdAt: now },
    { id: 200, organisationId: 2, name: 'Org2 HQ', code: 'HQ2', city: 'Berlin', address: '', phone: '', isHeadquarters: true, createdAt: now },
  ];

  const buildingsStore = [
    { id: 110, organisationId: 1, branchId: 100, name: 'Org1 Block A', code: 'B1A', floorsCount: 3, description: '', createdAt: now },
    { id: 210, organisationId: 2, branchId: 200, name: 'Org2 Wing B', code: 'B2B', floorsCount: 2, description: '', createdAt: now },
  ];

  const departmentsStore: Array<{
    id: number;
    organisationId: number;
    branchId: number | null;
    name: string;
    code: string;
    costCenter: string;
    headName: string;
    createdAt: Date;
  }> = [
    { id: 120, organisationId: 1, branchId: 100, name: 'Org1 Ops', code: 'OPS1', costCenter: 'C1', headName: '', createdAt: now },
    { id: 220, organisationId: 2, branchId: 200, name: 'Org2 Surgery', code: 'SUR2', costCenter: 'C2', headName: '', createdAt: now },
  ];

  const categoriesStore = [
    { id: 130, organisationId: 1, name: 'Org1 ICT', code: 'ICT1', description: '', defaultUsefulLifeYears: 4, depreciationMethod: 'straight_line', requiresSerialNumber: true, createdAt: now },
    { id: 230, organisationId: 2, name: 'Org2 Med', code: 'MED2', description: '', defaultUsefulLifeYears: 8, depreciationMethod: 'straight_line', requiresSerialNumber: true, createdAt: now },
  ];

  const assetsStore: Array<Record<string, any>> = [
    {
      id: 140,
      organisationId: 1,
      assetCode: 'OR1-HQ1-2026-0001',
      qrToken: 'qr-org1-0001',
      name: 'Org1 Server Rack',
      categoryId: 130,
      description: 'Primary rack',
      serialNumber: 'SN-OR1-01',
      manufacturer: 'Dell',
      model: 'PowerEdge',
      purchaseDate: '2026-01-10',
      purchaseCost: '5200.00',
      supplierName: 'TechVendor',
      warrantyExpiryDate: '2028-01-10',
      branchId: 100,
      buildingId: 110,
      departmentId: 120,
      floor: '1',
      room: '101',
      custodianName: 'Staff User',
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
      id: 240,
      organisationId: 2,
      assetCode: 'OR2-HQ2-2026-0001',
      qrToken: 'qr-org2-0001',
      name: 'Org2 MRI Scanner',
      categoryId: 230,
      description: 'Imaging suite',
      serialNumber: 'SN-OR2-01',
      manufacturer: 'Siemens',
      model: 'Magnetom',
      purchaseDate: '2026-01-12',
      purchaseCost: '95000.00',
      supplierName: 'MedVendor',
      warrantyExpiryDate: '2030-01-12',
      branchId: 200,
      buildingId: 210,
      departmentId: 220,
      floor: '2',
      room: '205',
      custodianName: 'Org2 Admin',
      custodianEmail: 'admin@org2.com',
      condition: 'excellent',
      status: 'in_use',
      photoUrl: '',
      documentUrl: '',
      registeredByUserId: 20,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const membershipsStore: Array<{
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
  }> = [
    { id: 10, organisationId: 1, userId: 10, invitedEmail: 'admin@org1.com', fullName: 'Org1 Admin', role: 'organisation_admin', branchId: 100, departmentId: 120, status: 'active', createdAt: now, updatedAt: now },
    { id: 11, organisationId: 1, userId: 11, invitedEmail: 'assetmgr@org1.com', fullName: 'Asset Manager', role: 'asset_manager', branchId: 100, departmentId: 120, status: 'active', createdAt: now, updatedAt: now },
    { id: 12, organisationId: 1, userId: 12, invitedEmail: 'ictmgr@org1.com', fullName: 'ICT Manager', role: 'ict_manager', branchId: 100, departmentId: 120, status: 'active', createdAt: now, updatedAt: now },
    { id: 13, organisationId: 1, userId: 13, invitedEmail: 'maintmgr@org1.com', fullName: 'Maint Manager', role: 'maintenance_manager', branchId: 100, departmentId: 120, status: 'active', createdAt: now, updatedAt: now },
    { id: 14, organisationId: 1, userId: 14, invitedEmail: 'tech@org1.com', fullName: 'Field Tech', role: 'technician', branchId: 100, departmentId: 120, status: 'active', createdAt: now, updatedAt: now },
    { id: 15, organisationId: 1, userId: 15, invitedEmail: 'depthead@org1.com', fullName: 'Dept Head', role: 'department_head', branchId: 100, departmentId: 120, status: 'active', createdAt: now, updatedAt: now },
    { id: 16, organisationId: 1, userId: 16, invitedEmail: 'staff@org1.com', fullName: 'Staff User', role: 'staff_member', branchId: 100, departmentId: 120, status: 'active', createdAt: now, updatedAt: now },
    { id: 17, organisationId: 1, userId: 17, invitedEmail: 'auditor@org1.com', fullName: 'Auditor User', role: 'auditor', branchId: 100, departmentId: 120, status: 'active', createdAt: now, updatedAt: now },
    { id: 18, organisationId: 1, userId: 18, invitedEmail: 'mgmt@org1.com', fullName: 'Mgmt User', role: 'management', branchId: 100, departmentId: 120, status: 'active', createdAt: now, updatedAt: now },
    { id: 20, organisationId: 2, userId: 20, invitedEmail: 'admin@org2.com', fullName: 'Org2 Admin', role: 'organisation_admin', branchId: 200, departmentId: 220, status: 'active', createdAt: now, updatedAt: now },
  ];

  const auditLogsStore: Array<{
    id: number;
    organisationId: number | null;
    actorUserId: number | null;
    actorEmail: string;
    action: string;
    entityType: string;
    entityId: string;
    summary: string;
    createdAt: Date;
  }> = [
    { id: 1, organisationId: 1, actorUserId: 10, actorEmail: 'admin@org1.com', action: 'org.created', entityType: 'organisation', entityId: '1', summary: 'Org1 created', createdAt: now },
    { id: 2, organisationId: 2, actorUserId: 20, actorEmail: 'admin@org2.com', action: 'org.created', entityType: 'organisation', entityId: '2', summary: 'Org2 created', createdAt: now },
  ];

  let seqId = 500;
  // Async mutex per org to emulate SELECT ... FOR UPDATE row locking during concurrent requests
  const orgLocks = new Map<number, Promise<void>>();
  async function withOrgTxLock<T>(orgId: number, fn: () => Promise<T>): Promise<T> {
    const prev = orgLocks.get(orgId) || Promise.resolve();
    let release!: () => void;
    const nextLock = new Promise<void>((resolve) => {
      release = resolve;
    });
    orgLocks.set(orgId, prev.then(() => nextLock));
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }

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
      if (!org) {
        res.status(404).json({ error: 'Organisation not found.' });
        return;
      }
      if (req.authUser!.isPlatformSuperAdmin) {
        req.orgContext = { organisation: org, role: 'platform_super_admin', membershipId: null };
        next();
        return;
      }
      const membership = membershipsStore.find(
        (m) => m.organisationId === orgId && m.userId === req.authUser!.id && m.status === 'active'
      );
      if (!membership) {
        res.status(403).json({
          error: 'Access denied: you are not an active member of this organisation.',
        });
        return;
      }
      req.orgContext = { organisation: org, role: membership.role, membershipId: membership.id };
      next();
    },

    async getUserOrganisations(userId, isSuperAdmin) {
      if (isSuperAdmin) {
        return orgs.map((o) => ({ organisation: o, role: 'platform_super_admin', membershipId: 0, status: 'active' }));
      }
      return membershipsStore
        .filter((m) => m.userId === userId && m.status === 'active')
        .map((m) => ({
          organisation: orgs.find((o) => o.id === m.organisationId)!,
          role: m.role,
          membershipId: m.id,
          status: m.status,
        }));
    },

    async getOrganisationProfile(organisationId) {
      return orgs.find((o) => o.id === organisationId) ?? null;
    },

    async updateOrganisationProfile(organisationId, updatePayload) {
      const idx = orgs.findIndex((o) => o.id === organisationId);
      orgs[idx] = { ...orgs[idx], ...updatePayload } as any;
      return orgs[idx];
    },

    async getDashboardSnapshot(organisationId) {
      return {
        allAssets: assetsStore.filter((a) => a.organisationId === organisationId) as any,
        allCategories: categoriesStore.filter((c) => c.organisationId === organisationId),
        allBranches: branchesStore.filter((b) => b.organisationId === organisationId),
        allDepartments: departmentsStore.filter((d) => d.organisationId === organisationId),
        recentEvents: [],
      };
    },

    async getOrgStructure(organisationId) {
      return {
        branches: branchesStore.filter((b) => b.organisationId === organisationId),
        buildings: buildingsStore.filter((b) => b.organisationId === organisationId),
        departments: departmentsStore.filter((d) => d.organisationId === organisationId),
      };
    },

    async createBranchInOrg(organisationId, data) {
      const created = { id: seqId++, organisationId, ...data, code: data.code.toUpperCase(), createdAt: new Date() };
      branchesStore.push(created);
      return created;
    },

    async deleteBranchInOrg(organisationId, branchId) {
      const idx = branchesStore.findIndex((b) => b.id === branchId && b.organisationId === organisationId);
      if (idx === -1) return null;
      const [removed] = branchesStore.splice(idx, 1);
      return removed;
    },

    async createBuildingInOrg(organisationId, data) {
      const created = { id: seqId++, organisationId, ...data, code: data.code.toUpperCase(), createdAt: new Date() };
      buildingsStore.push(created);
      return created;
    },

    async deleteBuildingInOrg(organisationId, buildingId) {
      const idx = buildingsStore.findIndex((b) => b.id === buildingId && b.organisationId === organisationId);
      if (idx === -1) return null;
      const [removed] = buildingsStore.splice(idx, 1);
      return removed;
    },

    async createDepartmentInOrg(organisationId, data) {
      const created = { id: seqId++, organisationId, branchId: data.branchId ?? null, name: data.name, code: data.code.toUpperCase(), costCenter: data.costCenter, headName: data.headName, createdAt: new Date() };
      departmentsStore.push(created);
      return created;
    },

    async deleteDepartmentInOrg(organisationId, deptId) {
      const idx = departmentsStore.findIndex((d) => d.id === deptId && d.organisationId === organisationId);
      if (idx === -1) return null;
      const [removed] = departmentsStore.splice(idx, 1);
      return removed;
    },

    async listCategoriesInOrg(organisationId) {
      return categoriesStore.filter((c) => c.organisationId === organisationId);
    },

    async createCategoryInOrg(organisationId, data) {
      const created = { id: seqId++, organisationId, ...data, code: data.code.toUpperCase(), createdAt: new Date() };
      categoriesStore.push(created);
      return created;
    },

    async deleteCategoryInOrg(organisationId, categoryId) {
      if (assetsStore.some((a) => a.organisationId === organisationId && a.categoryId === categoryId)) {
        return 'in_use';
      }
      const idx = categoriesStore.findIndex((c) => c.id === categoryId && c.organisationId === organisationId);
      if (idx === -1) return 'not_found';
      categoriesStore.splice(idx, 1);
      return 'deleted';
    },

    async assertAssetInOrg(organisationId, assetId) {
      const asset = assetsStore.find((a) => a.id === assetId);
      if (!asset) return null;
      if (asset.organisationId !== organisationId) {
        throw new TenantOwnershipError(403, 'Access denied: referenced asset belongs to another organisation.');
      }
      return asset as any;
    },

    async assertCategoryInOrg(organisationId, categoryId) {
      const cat = categoriesStore.find((c) => c.id === categoryId);
      if (!cat) throw new TenantOwnershipError(400, 'Selected asset category does not exist.');
      if (cat.organisationId !== organisationId) {
        throw new TenantOwnershipError(403, 'Access denied: selected asset category belongs to another organisation.');
      }
      return cat;
    },

    async assertBranchInOrg(organisationId, branchId) {
      const branch = branchesStore.find((b) => b.id === branchId);
      if (!branch) throw new TenantOwnershipError(400, 'Selected branch does not exist.');
      if (branch.organisationId !== organisationId) {
        throw new TenantOwnershipError(403, 'Access denied: selected branch belongs to another organisation.');
      }
      return branch;
    },

    async assertBuildingInOrg(organisationId, buildingId, expectedBranchId) {
      const building = buildingsStore.find((b) => b.id === buildingId);
      if (!building) throw new TenantOwnershipError(400, 'Selected building does not exist.');
      if (building.organisationId !== organisationId) {
        throw new TenantOwnershipError(403, 'Access denied: selected building belongs to another organisation.');
      }
      if (expectedBranchId !== undefined && expectedBranchId !== null && building.branchId !== expectedBranchId) {
        throw new TenantOwnershipError(400, 'Selected building does not belong to the selected branch.');
      }
      return building;
    },

    async assertDepartmentInOrg(organisationId, departmentId, expectedBranchId) {
      const dept = departmentsStore.find((d) => d.id === departmentId);
      if (!dept) throw new TenantOwnershipError(400, 'Selected department does not exist.');
      if (dept.organisationId !== organisationId) {
        throw new TenantOwnershipError(403, 'Access denied: selected department belongs to another organisation.');
      }
      if (expectedBranchId !== undefined && expectedBranchId !== null && dept.branchId !== null && dept.branchId !== expectedBranchId) {
        throw new TenantOwnershipError(400, 'Selected department does not belong to the selected branch.');
      }
      return dept;
    },

    async assertMembershipInOrg(organisationId, membershipId) {
      const member = membershipsStore.find((m) => m.id === membershipId);
      if (!member) return null;
      if (member.organisationId !== organisationId) {
        throw new TenantOwnershipError(403, 'Access denied: target membership belongs to another organisation.');
      }
      return member;
    },

    async queryAssets(organisationId) {
      return assetsStore
        .filter((a) => a.organisationId === organisationId)
        .map((a) => ({
          asset: a as any,
          categoryName: categoriesStore.find((c) => c.id === a.categoryId && c.organisationId === organisationId)?.name ?? null,
          categoryCode: null,
          branchName: branchesStore.find((b) => b.id === a.branchId && b.organisationId === organisationId)?.name ?? null,
          branchCode: null,
          buildingName: buildingsStore.find((b) => b.id === a.buildingId && b.organisationId === organisationId)?.name ?? null,
          departmentName: departmentsStore.find((d) => d.id === a.departmentId && d.organisationId === organisationId)?.name ?? null,
        }));
    },

    async getAssetDetails(organisationId, assetId) {
      const a = assetsStore.find((item) => item.id === assetId && item.organisationId === organisationId);
      if (!a) return null;
      return {
        asset: a as any,
        categoryName: null,
        categoryCode: null,
        branchName: null,
        branchCode: null,
        buildingName: null,
        departmentName: null,
        events: [],
      };
    },

    async generateNextAssetCode(_orgId, prefix, branchCode) {
      return `${prefix}-${branchCode || 'HQ'}-2026-${seqId++}`;
    },

    async createAssetInOrg(input) {
      const created = {
        id: seqId++,
        ...input,
        assetCode: input.assetCode || `${input.assetIdPrefix || 'AST'}-${input.branchCode || 'HQ'}-2026-${seqId}`,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      assetsStore.push(created);
      return created;
    },

    async updateAssetInOrg(organisationId, assetId, _existing, updates) {
      const idx = assetsStore.findIndex((a) => a.id === assetId && a.organisationId === organisationId);
      const updated = { ...assetsStore[idx], ...updates };
      assetsStore[idx] = updated as any;
      return updated as any;
    },

    async findAssetForVerification(allowedOrgIds, codeOrToken) {
      const asset = assetsStore.find(
        (a) =>
          allowedOrgIds.includes(a.organisationId) &&
          (a.qrToken === codeOrToken || a.assetCode === codeOrToken.toUpperCase())
      );
      if (!asset) return null;
      const org = orgs.find((o) => o.id === asset.organisationId)!;
      return {
        asset: asset as any,
        organisationName: org.name,
        organisationCurrency: org.currency,
        categoryName: null,
        branchName: null,
        buildingName: null,
        departmentName: null,
      };
    },

    async recordAssetVerificationEvent() {},

    async listMembersInOrg(organisationId) {
      return membershipsStore.filter((m) => m.organisationId === organisationId);
    },

    async insertMemberInOrg(values) {
      const created = {
        id: seqId++,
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
      membershipsStore.push(created);
      return created;
    },

    async updateMemberInOrg(organisationId, membershipId, updates) {
      return withOrgTxLock(organisationId, async () => {
        // Artificial micro-yield to widen race window if locking weren't present
        await new Promise((r) => setTimeout(r, 10));
        const idx = membershipsStore.findIndex(
          (m) => m.id === membershipId && m.organisationId === organisationId
        );
        if (idx === -1) return null;
        const existing = membershipsStore[idx];
        const nextRole = typeof updates.role === 'string' ? updates.role : existing.role;
        const nextStatus = typeof updates.status === 'string' ? updates.status : existing.status;

        const wasActiveAdmin = existing.role === 'organisation_admin' && existing.status === 'active';
        const staysActiveAdmin = nextRole === 'organisation_admin' && nextStatus === 'active';

        if (wasActiveAdmin && !staysActiveAdmin) {
          const activeAdminCount = membershipsStore.filter(
            (m) =>
              m.organisationId === organisationId &&
              m.role === 'organisation_admin' &&
              m.status === 'active'
          ).length;
          if (activeAdminCount <= 1) {
            throw new TenantOwnershipError(
              409,
              'Cannot demote or suspend the last active Organisation Administrator. Appoint another active Organisation Administrator first.'
            );
          }
        }

        const updated = { ...existing, ...updates };
        membershipsStore[idx] = updated as any;
        return updated as any;
      });
    },

    async listAuditLogsInOrg(organisationId) {
      return auditLogsStore.filter((l) => l.organisationId === organisationId);
    },

    async recordAuditLog(entry) {
      auditLogsStore.push({ id: seqId++, ...entry, createdAt: new Date() });
    },
  });

  const app = express();
  app.use(express.json());
  app.use('/api', router);

  return { app, membershipsStore, assetsStore };
}

async function reqJson(
  baseUrl: string,
  method: string,
  path: string,
  headers: Record<string, string>,
  body?: unknown
) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json()) as Record<string, any>;
  return { status: res.status, data };
}

describe('ASETRA Security Suite: RBAC, Technician Field Guards & Last-Admin Protection', () => {
  let server: http.Server;
  let baseUrl: string;
  let harness: ReturnType<typeof createSecurityHarness>;

  before(async () => {
    harness = createSecurityHarness();
    server = http.createServer(harness.app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  });

  it('verifies full 10-role permission baseline and cross-org isolation across all routes', async () => {
    assert.equal(USER_ROLES.length, 10);

    // Org 1 user cannot access Org 2 structure, categories, audit-logs, verification, or dashboard
    const org1Admin = { 'x-test-user-id': '10', 'x-organisation-id': '1' };
    const spoofedOrg2 = { 'x-test-user-id': '10', 'x-organisation-id': '2' };

    for (const ep of [
      '/api/organisation',
      '/api/dashboard',
      '/api/structure',
      '/api/categories',
      '/api/members',
      '/api/audit-logs',
      '/api/assets',
    ]) {
      const res = await reqJson(baseUrl, 'GET', ep, spoofedOrg2);
      assert.equal(res.status, 403, `Expected 403 on ${ep} with spoofed org header`);
    }

    // Cannot delete Org 2 resources from Org 1 context
    assert.equal((await reqJson(baseUrl, 'DELETE', '/api/branches/200', org1Admin)).status, 404);
    assert.equal((await reqJson(baseUrl, 'DELETE', '/api/buildings/210', org1Admin)).status, 404);
    assert.equal((await reqJson(baseUrl, 'DELETE', '/api/departments/220', org1Admin)).status, 404);
    assert.equal((await reqJson(baseUrl, 'DELETE', '/api/categories/230', org1Admin)).status, 404);

    // QR verify cannot return Org 2 asset for Org 1 admin
    const crossVerify = await reqJson(baseUrl, 'GET', '/api/assets/verify/qr-org2-0001', org1Admin);
    assert.equal(crossVerify.status, 404);

    // RBAC matrix tests across roles on Org 1
    // Management cannot verify QR or mutate assets/users
    const mgmtHeaders = { 'x-test-user-id': '18', 'x-organisation-id': '1' };
    assert.equal(hasPermission('management', 'assets:verify'), false);
    assert.equal((await reqJson(baseUrl, 'GET', '/api/assets/verify/qr-org1-0001', mgmtHeaders)).status, 403);
    assert.equal((await reqJson(baseUrl, 'POST', '/api/assets', mgmtHeaders, { name: 'X', categoryId: 130 })).status, 403);
    assert.equal((await reqJson(baseUrl, 'GET', '/api/audit-logs', mgmtHeaders)).status, 200);

    // Staff member can verify QR & read assets, cannot read audit logs or create/update assets or read members
    const staffHeaders = { 'x-test-user-id': '16', 'x-organisation-id': '1' };
    assert.equal((await reqJson(baseUrl, 'GET', '/api/assets', staffHeaders)).status, 200);
    assert.equal((await reqJson(baseUrl, 'GET', '/api/assets/verify/qr-org1-0001', staffHeaders)).status, 200);
    assert.equal((await reqJson(baseUrl, 'GET', '/api/audit-logs', staffHeaders)).status, 403);
    assert.equal((await reqJson(baseUrl, 'GET', '/api/members', staffHeaders)).status, 403);
    assert.equal((await reqJson(baseUrl, 'PATCH', '/api/assets/140', staffHeaders, { status: 'in_maintenance' })).status, 403);

    // Auditor can read audit logs and verify assets, cannot create or update assets
    const auditorHeaders = { 'x-test-user-id': '17', 'x-organisation-id': '1' };
    assert.equal((await reqJson(baseUrl, 'GET', '/api/audit-logs', auditorHeaders)).status, 200);
    assert.equal((await reqJson(baseUrl, 'GET', '/api/assets/verify/qr-org1-0001', auditorHeaders)).status, 200);
    assert.equal((await reqJson(baseUrl, 'PATCH', '/api/assets/140', auditorHeaders, { condition: 'poor' })).status, 403);

    // ICT Manager can create assets & categories, cannot manage org structure or members
    const ictHeaders = { 'x-test-user-id': '12', 'x-organisation-id': '1' };
    assert.equal((await reqJson(baseUrl, 'POST', '/api/categories', ictHeaders, { name: 'Peripherals', code: 'PRP' })).status, 201);
    assert.equal((await reqJson(baseUrl, 'POST', '/api/branches', ictHeaders, { name: 'West', code: 'WST' })).status, 403);
    assert.equal((await reqJson(baseUrl, 'POST', '/api/members', ictHeaders, { email: 'x@org1.com', role: 'staff_member' })).status, 403);

    // Asset manager cannot update org profile or manage users
    const assetMgrHeaders = { 'x-test-user-id': '11', 'x-organisation-id': '1' };
    assert.equal((await reqJson(baseUrl, 'PATCH', '/api/organisation', assetMgrHeaders, { name: 'Hijacked' })).status, 403);
    assert.equal((await reqJson(baseUrl, 'POST', '/api/branches', assetMgrHeaders, { name: 'North', code: 'NTH' })).status, 201);
  });

  it('restricts Technician PATCH /api/assets/:id to permitted fields only and rejects restricted fields with 403', async () => {
    const techHeaders = { 'x-test-user-id': '14', 'x-organisation-id': '1' };

    assert.deepEqual(
      getDisallowedAssetFieldsForRole('technician', ['condition', 'status', 'description', 'photoUrl']),
      ['status']
    );

    const restrictedPayloads: Array<Record<string, unknown>> = [
      { name: 'Renamed Server' },
      { assetCode: 'OR1-HACK-0001' },
      { categoryId: 130 },
      { serialNumber: 'SN-TAMPER' },
      { purchaseCost: 1 },
      { purchaseDate: '2025-01-01' },
      { supplierName: 'Evil Corp' },
      { warrantyExpiryDate: '2099-01-01' },
      { branchId: 100 },
      { buildingId: 110 },
      { departmentId: 120 },
      { custodianName: 'Nobody' },
      { custodianEmail: 'nobody@org1.com' },
      { documentUrl: 'https://example.com/doc.pdf' },
      { status: 'disposed' },
      { status: 'in_maintenance' },
      { organisationId: 2, status: 'in_maintenance' },
    ];

    for (const payload of restrictedPayloads) {
      const res = await reqJson(baseUrl, 'PATCH', '/api/assets/140', techHeaders, payload);
      assert.equal(res.status, 403, `Expected 403 for technician payload keys ${Object.keys(payload).join(',')}`);
    }

    // Permitted fields update succeeds cleanly without modifying status
    const allowedRes = await reqJson(baseUrl, 'PATCH', '/api/assets/140', techHeaders, {
      condition: 'poor',
      description: 'PSU fan replacement underway',
      photoUrl: 'https://assets.org1.com/psu-repair.jpg',
    });
    assert.equal(allowedRes.status, 200);
    assert.equal(allowedRes.data.asset.status, 'active');
    assert.equal(allowedRes.data.asset.condition, 'poor');
    assert.equal(allowedRes.data.asset.purchaseCost, '5200.00');
  });

  it('protects the last active organisation_admin against demotion, suspension, and concurrent race removal', async () => {
    const org1AdminHeaders = { 'x-test-user-id': '10', 'x-organisation-id': '1' };

    // Single remaining active admin (id 10) cannot be demoted or suspended
    const demoteLast = await reqJson(baseUrl, 'PATCH', '/api/members/10', org1AdminHeaders, {
      role: 'staff_member',
    });
    assert.equal(demoteLast.status, 409);

    const suspendLast = await reqJson(baseUrl, 'PATCH', '/api/members/10', org1AdminHeaders, {
      status: 'suspended',
    });
    assert.equal(suspendLast.status, 409);

    // Appoint member 11 (already active) as a second active organisation_admin
    const promoteSecond = await reqJson(baseUrl, 'PATCH', '/api/members/11', org1AdminHeaders, {
      role: 'organisation_admin',
    });
    assert.equal(promoteSecond.status, 200);
    assert.equal(promoteSecond.data.member.role, 'organisation_admin');

    // Now simulate two concurrent requests trying to remove admin privileges from BOTH member 10 and member 11 at once
    const [resA, resB] = await Promise.all([
      reqJson(baseUrl, 'PATCH', '/api/members/10', org1AdminHeaders, { role: 'asset_manager' }),
      reqJson(baseUrl, 'PATCH', '/api/members/11', org1AdminHeaders, { status: 'suspended' }),
    ]);

    const statuses = [resA.status, resB.status].sort();
    assert.deepEqual(statuses, [200, 409], 'One concurrent demotion must succeed and the second must fail with 409');

    const remainingActiveAdmins = harness.membershipsStore.filter(
      (m) => m.organisationId === 1 && m.role === 'organisation_admin' && m.status === 'active'
    );
    assert.equal(remainingActiveAdmins.length, 1, 'Organisation must always retain at least one active administrator');
  });
});
