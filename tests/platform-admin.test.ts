import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import express from 'express';
import type { NextFunction, Response } from 'express';
import { createRequireOrgContext, requirePlatformSuperAdmin } from '../src/middleware/auth.ts';
import type { AuthRequest } from '../src/middleware/auth.ts';
import { createApiRouter } from '../src/server/routes/api.ts';
import { createPlatformRouter, isSafePublicWebhookUrl } from '../src/server/routes/platform.ts';

function createPlatformAndQuotaHarness() {
  const now = new Date();
  const users = new Map<
    number,
    { id: number; uid: string; email: string; fullName: string; avatarUrl: string; isPlatformSuperAdmin: boolean }
  >([
    [1, { id: 1, uid: 'uid-super', email: 'super@asetra.app', fullName: 'Platform Root', avatarUrl: '', isPlatformSuperAdmin: true }],
    [10, { id: 10, uid: 'uid-org-admin', email: 'admin@org1.com', fullName: 'Org1 Admin', avatarUrl: '', isPlatformSuperAdmin: false }],
  ]);

  const orgs: any[] = [
    {
      id: 1,
      name: 'Org One',
      slug: 'org-one',
      type: 'company',
      registrationNumber: 'R1',
      email: 'ops@org1.com',
      phone: '',
      address: '',
      country: 'KE',
      currency: 'USD',
      assetIdPrefix: 'OR1',
      subscriptionPlan: 'starter',
      status: 'active',
      suspensionReason: '',
      maxAssetsLimit: 1,
      maxUsersLimit: 1,
      createdByUserId: 10,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const membershipsStore: any[] = [
    { id: 100, organisationId: 1, userId: 10, invitedEmail: 'admin@org1.com', fullName: 'Org1 Admin', role: 'organisation_admin', branchId: null, departmentId: null, status: 'active', createdAt: now, updatedAt: now },
  ];

  const categoriesStore = [
    { id: 10, organisationId: 1, name: 'IT', code: 'IT', description: '', defaultUsefulLifeYears: 4, depreciationMethod: 'straight_line', requiresSerialNumber: false, createdAt: now },
  ];

  const settings = {
    id: 1,
    settingKey: 'default',
    maintenanceMode: false,
    allowPublicOrgRegistration: true,
    defaultSubscriptionPlan: 'starter',
    supportEmail: 'support@asetra.app',
    platformNotice: '',
    webhookUrl: '',
    updatedByUserId: 1,
    updatedAt: now,
  };

  const jobsStore: any[] = [];
  let assetsCount = 1; // At limit = 1 for Org One
  let seq = 200;

  const authMiddleware = async (req: AuthRequest, res: Response, next: NextFunction) => {
    const uid = Number(req.headers['x-test-user-id']);
    const u = users.get(uid);
    if (!u) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    req.authUser = u;
    next();
  };

  const orgContextMiddleware = createRequireOrgContext({
    async getOrganisationById(orgId) {
      return orgs.find((o) => o.id === orgId) ?? null;
    },
    async getOrganisationMembership(orgId, userId) {
      const m = membershipsStore.find((row) => row.organisationId === orgId && row.userId === userId && row.status === 'active');
      const org = orgs.find((o) => o.id === orgId);
      if (!m || !org) return null;
      return { organisation: org, membership: m } as any;
    },
  });

  const platformRouter = createPlatformRouter({
    requireAuthMiddleware: authMiddleware,
    requirePlatformSuperAdminMiddleware: requirePlatformSuperAdmin,
    recordAuditLog: async () => {},
    recordBackgroundJob: async (entry) => {
      const row = { id: seq++, ...entry, createdAt: new Date() } as any;
      jobsStore.push(row);
      return row;
    },
    async getPlatformOverviewData() {
      return {
        allOrgs: orgs,
        totalUsers: users.size,
        totalAssets: assetsCount,
        totalWorkOrders: 0,
        totalOfflineSyncOps: 0,
        databaseLatencyMs: 2,
        databaseStatus: 'healthy',
        settings,
        recentJobs: jobsStore,
      };
    },
    async listPlatformOrganisationsData() {
      return orgs.map((organisation) => ({
        organisation,
        assetsCount,
        membersCount: membershipsStore.filter((m) => m.organisationId === organisation.id).length,
        branchesCount: 1,
        openWorkOrdersCount: 0,
        totalAssetValue: 1000,
      }));
    },
    async updatePlatformOrganisation(orgId, updates) {
      const org = orgs.find((o) => o.id === orgId);
      if (!org) return null;
      Object.assign(org, updates, { updatedAt: new Date() });
      return org;
    },
    async updatePlatformSettings(userId, updates) {
      Object.assign(settings, updates, { updatedByUserId: userId, updatedAt: new Date() });
      return settings;
    },
    async runExpiryScan() {
      return { expiringWarranties: 2, expiringContracts: 1, expiringPolicies: 0, notificationsCreated: 1 };
    },
  });

  const apiRouter = createApiRouter({
    requireAuthMiddleware: authMiddleware,
    requireOrgContextMiddleware: orgContextMiddleware,
    async getPlatformPublicSettings() {
      return {
        maintenanceMode: settings.maintenanceMode,
        allowPublicOrgRegistration: settings.allowPublicOrgRegistration,
        platformNotice: settings.platformNotice,
        supportEmail: settings.supportEmail,
      };
    },
    async countAssetsInOrg() {
      return assetsCount;
    },
    async countMembersInOrg(orgId) {
      return membershipsStore.filter((m) => m.organisationId === orgId).length;
    },
    async assertCategoryInOrg(orgId, categoryId) {
      return categoriesStore.find((c) => c.organisationId === orgId && c.id === categoryId)!;
    },
    async createOrganisationWithAdmin(input) {
      const org = { id: seq++, name: input.name, slug: 'new', type: input.type, currency: input.currency, assetIdPrefix: input.assetIdPrefix, subscriptionPlan: input.subscriptionPlan, status: 'active', suspensionReason: '', maxAssetsLimit: null, maxUsersLimit: null } as any;
      orgs.push(org);
      return { organisation: org, membership: { id: seq++ } as any };
    },
    async queryAssets() {
      return [];
    },
    async recordAuditLog() {},
  });

  const app = express();
  app.use(express.json());
  app.use('/api/platform', platformRouter);
  app.use('/api', apiRouter);
  return { app, orgs, settings };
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

describe('ASETRA Phase 6: Platform Super Admin, SSRF Guards & Quotas', () => {
  let server: http.Server;
  let baseUrl = '';

  before(async () => {
    const h = createPlatformAndQuotaHarness();
    await new Promise<void>((resolve) => {
      server = h.app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('blocks private/loopback/metadata SSRF URLs in platform webhook validator', () => {
    assert.equal(isSafePublicWebhookUrl('https://hooks.example.com/asetra'), true);
    assert.equal(isSafePublicWebhookUrl('http://localhost:3000/hook'), false);
    assert.equal(isSafePublicWebhookUrl('http://127.0.0.1:8080/admin'), false);
    assert.equal(isSafePublicWebhookUrl('http://169.254.169.254/latest/meta-data/'), false);
    assert.equal(isSafePublicWebhookUrl('http://10.0.0.5/internal'), false);
    assert.equal(isSafePublicWebhookUrl('https://192.168.1.1/hook'), false);
    assert.equal(isSafePublicWebhookUrl('http://metadata.google.internal/computeMetadata'), false);
    assert.equal(isSafePublicWebhookUrl('ftp://example.com/file'), false);
  });

  it('rejects non-super-admins on all /api/platform/* routes with 403', async () => {
    const res1 = await callJson(baseUrl, '/api/platform/overview', { userId: 10 });
    assert.equal(res1.status, 403);
    const res2 = await callJson(baseUrl, '/api/platform/organisations', { userId: 10 });
    assert.equal(res2.status, 403);
    const res3 = await callJson(baseUrl, '/api/platform/organisations/1', {
      method: 'PATCH',
      userId: 10,
      body: { status: 'suspended' },
    });
    assert.equal(res3.status, 403);
  });

  it('enforces asset/user quotas, disables self-registration when configured, and blocks suspended org access', async () => {
    // Quota limits reached on Org 1 (maxAssetsLimit=1, maxUsersLimit=1)
    const assetQuotaRes = await callJson(baseUrl, '/api/assets', {
      method: 'POST',
      userId: 10,
      orgId: 1,
      body: { name: 'Second Asset', categoryId: 10 },
    });
    assert.equal(assetQuotaRes.status, 403);
    assert.match(assetQuotaRes.data.error, /asset limit reached/i);

    const memberQuotaRes = await callJson(baseUrl, '/api/members', {
      method: 'POST',
      userId: 10,
      orgId: 1,
      body: { email: 'newuser@org1.com', role: 'staff_member' },
    });
    assert.equal(memberQuotaRes.status, 403);
    assert.match(memberQuotaRes.data.error, /user quota reached/i);

    // Super admin disables public org registration & rejects SSRF webhook URL
    const ssrfRes = await callJson(baseUrl, '/api/platform/settings', {
      method: 'PATCH',
      userId: 1,
      body: { webhookUrl: 'http://169.254.169.254/latest/meta-data/' },
    });
    assert.equal(ssrfRes.status, 400);

    const settingsRes = await callJson(baseUrl, '/api/platform/settings', {
      method: 'PATCH',
      userId: 1,
      body: { allowPublicOrgRegistration: false, platformNotice: 'Scheduled window' },
    });
    assert.equal(settingsRes.status, 200);

    const regBlocked = await callJson(baseUrl, '/api/organisations', {
      method: 'POST',
      userId: 10,
      body: { name: 'Blocked Tenant', type: 'company' },
    });
    assert.equal(regBlocked.status, 403);

    // Super admin suspends Org 1 -> Org 1 Admin gets 403 on tenant endpoints, Super Admin still gets 200
    const suspendRes = await callJson(baseUrl, '/api/platform/organisations/1', {
      method: 'PATCH',
      userId: 1,
      body: { status: 'suspended', suspensionReason: 'Compliance review' },
    });
    assert.equal(suspendRes.status, 200);

    const orgAdminBlocked = await callJson(baseUrl, '/api/assets', { userId: 10, orgId: 1 });
    assert.equal(orgAdminBlocked.status, 403);
    assert.match(orgAdminBlocked.data.error, /suspended/i);

    const superAdminAllowed = await callJson(baseUrl, '/api/assets', { userId: 1, orgId: 1 });
    assert.equal(superAdminAllowed.status, 200);

    // Super admin executes expiry scan background job
    const jobRes = await callJson(baseUrl, '/api/platform/jobs/run', {
      method: 'POST',
      userId: 1,
      body: { jobType: 'expiry_scan', testWebhook: false },
    });
    assert.equal(jobRes.status, 200);
    assert.equal(jobRes.data.job.itemsProcessed, 3);
  });
});
