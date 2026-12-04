import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import express from 'express';
import type { NextFunction, Response } from 'express';
import { createRequireOrgContext, requirePlatformSuperAdmin } from '../src/middleware/auth.ts';
import type { AuthRequest } from '../src/middleware/auth.ts';
import { createApiRouter } from '../src/server/routes/api.ts';
import { createPlatformRouter, isSafePublicWebhookUrl } from '../src/server/routes/platform.ts';
import { ORG_ASSIGNABLE_ROLES } from '../src/shared/asetra.ts';

function createPlatformAndQuotaHarness() {
  const now = new Date();
  const users = new Map<
    number,
    { id: number; uid: string; email: string; fullName: string; avatarUrl: string; isPlatformSuperAdmin: boolean }
  >([
    [1, { id: 1, uid: 'uid-super', email: 'super@asetra.app', fullName: 'Platform Root', avatarUrl: '', isPlatformSuperAdmin: true }],
    [10, { id: 10, uid: 'uid-org-admin', email: 'admin@org1.com', fullName: 'Org1 Admin', avatarUrl: '', isPlatformSuperAdmin: false }],
    [11, { id: 11, uid: 'uid-recovery', email: 'recovery@asetra.app', fullName: 'Recovery Owner', avatarUrl: '', isPlatformSuperAdmin: false }],
  ]);

  const auditEvents: Array<{ action: string; summary: string }> = [];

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
    recordAuditLog: async (entry) => {
      auditEvents.push({ action: entry.action, summary: entry.summary });
    },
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
    async listPlatformUsersData() {
      const list = Array.from(users.values()).map((u) => ({
        ...u,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
        memberships: membershipsStore
          .filter((m) => m.userId === u.id)
          .map((m) => ({
            membershipId: m.id,
            organisationId: m.organisationId,
            organisationName: orgs.find((o) => o.id === m.organisationId)?.name || 'Org',
            organisationStatus: orgs.find((o) => o.id === m.organisationId)?.status || 'active',
            role: m.role,
            status: m.status,
            invitedEmail: m.invitedEmail,
            createdAt: now.toISOString(),
          })),
      }));
      return {
        users: list,
        summary: {
          totalUsers: list.length,
          superAdminCount: list.filter((u) => u.isPlatformSuperAdmin).length,
          orgAdminCount: 1,
          activeMemberships: membershipsStore.length,
          invitedMemberships: 0,
          suspendedMemberships: 0,
          unassignedUsersCount: 1,
          roleDistribution: { organisation_admin: 1 },
          singleOwnerEnforced: true,
          recoveryStatus: {
            recoveryEmailConfigured: true,
            recoveryCodeConfigured: false,
            bootstrapEmailConfigured: true,
          },
        },
      };
    },
    async transferPlatformOwnership(input) {
      const currentOwner = users.get(input.actorUserId);
      if (!currentOwner || !currentOwner.isPlatformSuperAdmin) {
        return { status: 'not_owner' as const };
      }
      if (input.targetUserId === input.actorUserId) {
        return { status: 'same_user' as const };
      }
      const targetUser = users.get(input.targetUserId);
      if (!targetUser) {
        return { status: 'target_not_found' as const };
      }
      if (targetUser.email.trim().toLowerCase() !== input.confirmTargetEmail.trim().toLowerCase()) {
        return { status: 'email_mismatch' as const };
      }
      currentOwner.isPlatformSuperAdmin = false;
      targetUser.isPlatformSuperAdmin = true;
      auditEvents.push({
        action: 'platform.ownership_transferred',
        summary: `Transferred from ${currentOwner.email} to ${targetUser.email}`,
      });
      return {
        status: 'ok' as const,
        previousOwnerId: currentOwner.id,
        newOwner: targetUser as any,
      };
    },
    async updatePlatformUserSuperAdmin(targetUserId, isPlatformSuperAdmin) {
      const target = users.get(targetUserId);
      if (!target) return { status: 'not_found' as const };
      if (!isPlatformSuperAdmin && target.isPlatformSuperAdmin) {
        const countSupers = Array.from(users.values()).filter((u) => u.isPlatformSuperAdmin).length;
        if (countSupers <= 1) return { status: 'last_super_admin' as const };
      }
      target.isPlatformSuperAdmin = isPlatformSuperAdmin;
      return { status: 'ok' as const, user: target as any };
    },
    async getPlatformSecurityData() {
      return {
        auditLogs: [],
        syncAnomalies: [],
        orgSecurityPosture: [],
        controls: {
          firebaseTokenRevocationChecked: true,
          verifiedEmailRequiredForInvites: true,
          ssrfWebhookGuardEnabled: true,
          orgIsolationEnforced: true,
          platformAdminEmailsConfigured: false,
          singleOwnerEnforced: true,
          soleOwnerCount: Array.from(users.values()).filter((u) => u.isPlatformSuperAdmin).length,
        },
      };
    },
    async getPlatformInfrastructureData() {
      return {
        database: {
          status: 'healthy' as const,
          latencyMs: 2,
          engine: 'PostgreSQL',
          version: 'PostgreSQL 16',
          databaseSizeBytes: 1024 * 1024,
          activeConnections: 3,
          tableCounts: [{ table: 'organisations', count: orgs.length }],
        },
        api: {
          startedAt: now.toISOString(),
          uptimeSeconds: 120,
          totalRequests: 5,
          status2xx: 5,
          status4xx: 0,
          status5xx: 0,
          avgLatencyMs: 3,
          maxLatencyMs: 8,
          availabilityPercent: 100,
          recentErrors: [],
        },
        runtime: {
          nodeVersion: process.version,
          platform: process.platform,
          arch: process.arch,
          pid: process.pid,
          memoryRssMb: 80,
          heapUsedMb: 40,
          heapTotalMb: 60,
          serverTimestamp: now.toISOString(),
        },
        backups: {
          configured: false,
          provider: 'Google Cloud SQL (PostgreSQL)',
          statusLabel: 'Managed Externally in Cloud SQL',
          note: 'Managed externally.',
        },
        recentJobs: jobsStore,
      };
    },
    async getPlatformIntegrationsData() {
      return {
        firebase: { configured: true, projectId: 'demo', checkRevokedEnabled: true },
        webhook: { url: settings.webhookUrl, configured: Boolean(settings.webhookUrl), ssrfGuardActive: true, allowedProtocols: ['https:', 'http:'] },
        offlineSync: { totalOps: 0, appliedOps: 0, conflictOps: 0, rejectedOps: 0, recentOps: [] },
        endpoints: [{ path: '/api/health', scope: 'Public', description: 'Health', status: 'mounted' as const }],
      };
    },
    async getPlatformNotificationsData() {
      return {
        settings: settings as any,
        recentNotifications: [],
        summary: { total: 0, unread: 0, byCategory: {} },
      };
    },
    async broadcastPlatformNotification(input) {
      const targets =
        input.targetScope === 'single_org' && input.organisationId
          ? orgs.filter((o) => o.id === input.organisationId)
          : orgs;
      return { createdCount: targets.length, targetOrgNames: targets.map((o) => o.name) };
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
    async recoverPlatformOwnership(input) {
      if (input.actorEmail.toLowerCase() !== 'recovery@asetra.app') {
        auditEvents.push({
          action: 'platform.ownership_recovery_denied',
          summary: `Blocked unauthorized recovery by ${input.actorEmail}`,
        });
        return { status: 'forbidden' as const, message: 'Unauthorized recovery identity.' };
      }
      const actor = users.get(input.actorUserId);
      if (!actor) {
        return { status: 'forbidden' as const, message: 'User not found.' };
      }
      for (const u of users.values()) {
        u.isPlatformSuperAdmin = false;
      }
      actor.isPlatformSuperAdmin = true;
      auditEvents.push({
        action: 'platform.ownership_recovered',
        summary: `Recovered sole ownership by ${actor.email}`,
      });
      return {
        status: 'ok' as const,
        owner: actor as any,
        previousOwnerEmails: [],
      };
    },
    async queryAssets() {
      return [];
    },
    async recordAuditLog(entry) {
      auditEvents.push({ action: entry.action, summary: entry.summary });
    },
  });

  const app = express();
  app.use(express.json());
  app.use('/api/platform', platformRouter);
  app.use('/api', apiRouter);
  return { app, orgs, settings, users, auditEvents };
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
  let harnessUsers: ReturnType<typeof createPlatformAndQuotaHarness>['users'];
  let harnessAuditEvents: ReturnType<typeof createPlatformAndQuotaHarness>['auditEvents'];

  before(async () => {
    const h = createPlatformAndQuotaHarness();
    harnessUsers = h.users;
    harnessAuditEvents = h.auditEvents;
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
    const res4 = await callJson(baseUrl, '/api/platform/users', { userId: 10 });
    assert.equal(res4.status, 403);
    const res5 = await callJson(baseUrl, '/api/platform/security', { userId: 10 });
    assert.equal(res5.status, 403);
    const res6 = await callJson(baseUrl, '/api/platform/infrastructure', { userId: 10 });
    assert.equal(res6.status, 403);
    const res7 = await callJson(baseUrl, '/api/platform/integrations', { userId: 10 });
    assert.equal(res7.status, 403);
    const res8 = await callJson(baseUrl, '/api/platform/notifications', { userId: 10 });
    assert.equal(res8.status, 403);
    const res9 = await callJson(baseUrl, '/api/platform/notifications/broadcast', {
      method: 'POST',
      userId: 10,
      body: { title: 'Test', message: 'Blocked message', category: 'platform_advisory', targetScope: 'all_active_orgs' },
    });
    assert.equal(res9.status, 403);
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

  it('enforces strict Single Platform Super Administrator rules, atomic handover, and audited recovery', async () => {
    const usersRes = await callJson(baseUrl, '/api/platform/users', { userId: 1 });
    assert.equal(usersRes.status, 200);
    assert.equal(usersRes.data.summary.totalUsers, 3);
    assert.equal(usersRes.data.summary.superAdminCount, 1);
    assert.equal(usersRes.data.summary.singleOwnerEnforced, true);

    // Direct self-demotion and second super-admin toggles via PATCH /users/:id are blocked with 403
    const selfRevoke = await callJson(baseUrl, '/api/platform/users/1', {
      method: 'PATCH',
      userId: 1,
      body: { isPlatformSuperAdmin: false },
    });
    assert.equal(selfRevoke.status, 403);

    const grantBlocked = await callJson(baseUrl, '/api/platform/users/10', {
      method: 'PATCH',
      userId: 1,
      body: { isPlatformSuperAdmin: true },
    });
    assert.equal(grantBlocked.status, 403);

    // Tenant member invite or update cannot assign platform_super_admin
    const inviteSuperBlocked = await callJson(baseUrl, '/api/members', {
      method: 'POST',
      userId: 1,
      orgId: 1,
      body: { email: 'rogue@org1.com', role: 'platform_super_admin' },
    });
    assert.equal(inviteSuperBlocked.status, 403);

    const promoteMemberBlocked = await callJson(baseUrl, '/api/members/100', {
      method: 'PATCH',
      userId: 1,
      orgId: 1,
      body: { role: 'platform_super_admin' },
    });
    assert.equal(promoteMemberBlocked.status, 403);

    // Security, infrastructure, integrations & notifications telemetry
    const secRes = await callJson(baseUrl, '/api/platform/security', { userId: 1 });
    assert.equal(secRes.status, 200);
    assert.equal(secRes.data.controls.ssrfWebhookGuardEnabled, true);
    assert.equal(secRes.data.controls.singleOwnerEnforced, true);
    assert.equal(secRes.data.controls.soleOwnerCount, 1);

    const infraRes = await callJson(baseUrl, '/api/platform/infrastructure', { userId: 1 });
    assert.equal(infraRes.status, 200);
    assert.equal(infraRes.data.database.status, 'healthy');

    const intRes = await callJson(baseUrl, '/api/platform/integrations', { userId: 1 });
    assert.equal(intRes.status, 200);
    assert.equal(intRes.data.webhook.ssrfGuardActive, true);

    const notifRes = await callJson(baseUrl, '/api/platform/notifications', { userId: 1 });
    assert.equal(notifRes.status, 200);

    const broadcastRes = await callJson(baseUrl, '/api/platform/notifications/broadcast', {
      method: 'POST',
      userId: 1,
      body: {
        title: 'Maintenance Window',
        message: 'PostgreSQL maintenance starts at 02:00 UTC.',
        category: 'maintenance_notice',
        targetScope: 'all_active_orgs',
      },
    });
    assert.equal(broadcastRes.status, 201);
    assert.equal(broadcastRes.data.createdCount, 1);

    // Non-owner cannot transfer platform ownership
    const nonOwnerTransfer = await callJson(baseUrl, '/api/platform/transfer-ownership', {
      method: 'POST',
      userId: 10,
      body: {
        targetUserId: 10,
        confirmTargetEmail: 'admin@org1.com',
        confirmationPhrase: 'TRANSFER PLATFORM OWNERSHIP',
        reason: 'Attempted self promotion',
      },
    });
    assert.equal(nonOwnerTransfer.status, 403);

    // Confirmation phrase & target email mismatch validation
    const invalidPhrase = await callJson(baseUrl, '/api/platform/transfer-ownership', {
      method: 'POST',
      userId: 1,
      body: {
        targetUserId: 10,
        confirmTargetEmail: 'admin@org1.com',
        confirmationPhrase: 'WRONG',
        reason: 'Valid reason length',
      },
    });
    assert.equal(invalidPhrase.status, 400);

    // Atomic single-owner handover from user 1 -> user 10
    const transferOk = await callJson(baseUrl, '/api/platform/transfer-ownership', {
      method: 'POST',
      userId: 1,
      body: {
        targetUserId: 10,
        confirmTargetEmail: 'admin@org1.com',
        confirmationPhrase: 'TRANSFER PLATFORM OWNERSHIP',
        reason: 'Executive leadership transition',
      },
    });
    assert.equal(transferOk.status, 200);
    assert.equal(harnessUsers.get(1)!.isPlatformSuperAdmin, false);
    assert.equal(harnessUsers.get(10)!.isPlatformSuperAdmin, true);
    assert.equal(
      Array.from(harnessUsers.values()).filter((u) => u.isPlatformSuperAdmin).length,
      1
    );

    // Previous owner immediately loses /api/platform access
    const oldOwnerBlocked = await callJson(baseUrl, '/api/platform/overview', { userId: 1 });
    assert.equal(oldOwnerBlocked.status, 403);

    // Unauthorized user cannot trigger platform recovery
    const unauthorizedRecovery = await callJson(baseUrl, '/api/platform-recovery', {
      method: 'POST',
      userId: 1,
      body: { reason: 'Unauthorized recovery attempt' },
    });
    assert.equal(unauthorizedRecovery.status, 403);

    // Designated recovery identity reclaims sole ownership atomically
    const recoveryOk = await callJson(baseUrl, '/api/platform-recovery', {
      method: 'POST',
      userId: 11,
      body: { reason: 'Primary owner account locked; emergency recovery exercised' },
    });
    assert.equal(recoveryOk.status, 200);
    assert.equal(recoveryOk.data.recovered, true);
    assert.equal(harnessUsers.get(10)!.isPlatformSuperAdmin, false);
    assert.equal(harnessUsers.get(11)!.isPlatformSuperAdmin, true);
    assert.equal(
      Array.from(harnessUsers.values()).filter((u) => u.isPlatformSuperAdmin).length,
      1
    );
    // Direct creation and deletion of users (including sole owner) are blocked with 403 and audited
    const createUserBlocked = await callJson(baseUrl, '/api/platform/users', {
      method: 'POST',
      userId: 11,
      body: { email: 'extra-super@asetra.app', isPlatformSuperAdmin: true },
    });
    assert.equal(createUserBlocked.status, 403);

    const deleteOwnerBlocked = await callJson(baseUrl, '/api/platform/users/11', {
      method: 'DELETE',
      userId: 11,
    });
    assert.equal(deleteOwnerBlocked.status, 403);

    // Org assignable roles list never exposes platform_super_admin
    assert.equal(
      ORG_ASSIGNABLE_ROLES.some((r) => (r.value as string) === 'platform_super_admin'),
      false
    );

    assert.ok(harnessAuditEvents.some((e) => e.action === 'platform.ownership_transferred'));
    assert.ok(harnessAuditEvents.some((e) => e.action === 'platform.ownership_recovered'));
    assert.ok(harnessAuditEvents.some((e) => e.action === 'platform.ownership_recovery_denied'));
    assert.ok(harnessAuditEvents.some((e) => e.action === 'platform.direct_role_mutation_blocked'));
    assert.ok(harnessAuditEvents.some((e) => e.action === 'platform.user_creation_blocked'));
    assert.ok(harnessAuditEvents.some((e) => e.action === 'platform.user_deletion_blocked'));
    assert.ok(harnessAuditEvents.some((e) => e.action === 'security.privilege_escalation_blocked'));
  });
});
