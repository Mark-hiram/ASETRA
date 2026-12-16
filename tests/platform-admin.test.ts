import 'dotenv/config';
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import express from 'express';
import type { NextFunction, Response } from 'express';
import { and, count, eq, gte, inArray } from 'drizzle-orm';
import { db } from '../src/db/index.ts';
import {
  assetCategories,
  assets,
  branches,
  organisationMemberships,
  organisations,
  platformAuditLogs,
  platformSupportSessions,
  users,
} from '../src/db/schema.ts';
import {
  getPlatformPathForSection,
  getPlatformSectionFromPath,
  isPlatformConsolePath,
  resolvePostAuthShell,
} from '../src/lib/platformRouting.ts';
import {
  getPlatformShortcutHint,
  PLATFORM_SECTION_SHORTCUTS,
  resolvePlatformShortcut,
} from '../src/lib/platformShortcuts.ts';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PlatformLoginScreen } from '../src/components/PlatformConsoleApp.tsx';
import { toFriendlyAuthError } from '../src/context/AuthContext.tsx';
import { upsertUserByUid } from '../src/db/queries.ts';
import {
  createRequireAuth,
  createRequireOrgContext,
  isFirebaseRevocationCheckEnabled,
  requirePlatformSuperAdmin,
} from '../src/middleware/auth.ts';
import type { AuthRequest } from '../src/middleware/auth.ts';
import { createApiRouter } from '../src/server/routes/api.ts';
import {
  auditProductionRevocationStartup,
  createPlatformRouter,
  isSafePublicWebhookUrl,
} from '../src/server/routes/platform.ts';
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

  const auditEvents: Array<{ action: string; summary: string; actorEmail?: string; organisationId?: number | null }> = [];
  const platformAuditLogsStore: any[] = [];
  const supportSessionsStore: any[] = [];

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
    const headerAuthTime = req.headers['x-test-auth-time'];
    req.authUser = {
      ...u,
      authTime:
        headerAuthTime !== undefined
          ? Number(headerAuthTime)
          : Math.floor(Date.now() / 1000),
    };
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
      auditEvents.push({
        action: entry.action,
        summary: entry.summary,
        actorEmail: entry.actorEmail,
        organisationId: entry.organisationId ?? null,
      });
    },
    recordPlatformAuditLog: async (entry) => {
      const row = {
        id: seq++,
        actorUserId: entry.actorUserId ?? null,
        actorEmail: entry.actorEmail,
        action: entry.action,
        targetOrganisationId: entry.targetOrganisationId ?? null,
        targetEntityType: entry.targetEntityType,
        targetEntityId: entry.targetEntityId,
        reason: entry.reason ?? '',
        summary: entry.summary,
        metadata: entry.metadata ?? null,
        createdAt: new Date(),
      };
      platformAuditLogsStore.unshift(row);
      auditEvents.push({
        action: entry.action,
        summary: entry.summary,
        actorEmail: entry.actorEmail,
        organisationId: entry.targetOrganisationId ?? null,
      });
    },
    getPlatformOrganisationById: async (orgId) => orgs.find((o) => o.id === orgId) ?? null,
    createPlatformOrganisation: async (input) => {
      const createdOrg = {
        id: seq++,
        name: input.name,
        slug: `${input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${seq}`,
        type: input.type,
        registrationNumber: input.registrationNumber || '',
        email: input.email || '',
        phone: input.phone || '',
        address: input.address || '',
        country: input.country || '',
        currency: input.currency || 'USD',
        assetIdPrefix: (input.assetIdPrefix || 'AST').toUpperCase(),
        subscriptionPlan: input.subscriptionPlan || 'starter',
        status: 'active',
        suspensionReason: '',
        maxAssetsLimit: null,
        maxUsersLimit: null,
        createdByUserId: input.actorUserId,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      orgs.push(createdOrg);
      const invitedAdminEmail = input.adminEmail?.trim().toLowerCase() || null;
      if (invitedAdminEmail) {
        membershipsStore.push({
          id: seq++,
          organisationId: createdOrg.id,
          userId: null,
          invitedEmail: invitedAdminEmail,
          fullName: '',
          role: 'organisation_admin',
          branchId: null,
          departmentId: null,
          status: 'invited',
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      }
      return { organisation: createdOrg as any, invitedAdminEmail };
    },
    deletePlatformOrganisation: async (input) => {
      const idx = orgs.findIndex((o) => o.id === input.organisationId);
      if (idx === -1) return null;
      const [removed] = orgs.splice(idx, 1);
      for (let i = membershipsStore.length - 1; i >= 0; i--) {
        if (membershipsStore[i].organisationId === input.organisationId) {
          membershipsStore.splice(i, 1);
        }
      }
      return removed;
    },
    listPlatformAuditLogsData: async () => platformAuditLogsStore,
    listSupportSessions: async (adminUserId) =>
      supportSessionsStore.filter((s) => s.adminUserId === adminUserId),
    startSupportSession: async (input) => {
      const org = orgs.find((o) => o.id === input.organisationId);
      if (!org) return null;
      const startedAt = new Date();
      const expiresAt = new Date(startedAt.getTime() + input.durationMinutes * 60_000);
      const session = {
        id: seq++,
        organisationId: org.id,
        adminUserId: input.adminUserId,
        adminEmail: input.adminEmail,
        reason: input.reason,
        status: 'active',
        startedAt,
        expiresAt,
        endedAt: null,
      };
      supportSessionsStore.unshift(session);
      auditEvents.push({
        organisationId: org.id,
        actorEmail: 'Platform support',
        action: 'platform.support_access_started',
        summary: `Platform support opened read-only support access session #${session.id}.`,
      });
      return { session: session as any, organisation: org };
    },
    endSupportSession: async (input) => {
      const s = supportSessionsStore.find(
        (item) => item.id === input.sessionId && item.adminUserId === input.adminUserId
      );
      if (!s) return null;
      if (s.status === 'active') {
        s.status = 'ended';
        s.endedAt = new Date();
        auditEvents.push({
          organisationId: s.organisationId,
          actorEmail: 'Platform support',
          action: 'platform.support_access_ended',
          summary: `Platform support ended support access session #${s.id}.`,
        });
      }
      return s;
    },
    inspectSupportOrganisation: async (input) => {
      const s = supportSessionsStore.find(
        (item) => item.id === input.sessionId && item.adminUserId === input.adminUserId
      );
      if (!s) return { status: 'not_found' as const };
      if (s.status !== 'active' || new Date(s.expiresAt).getTime() <= Date.now()) {
        if (s.status === 'active') s.status = 'expired';
        return { status: 'expired' as const, session: s };
      }
      const org = orgs.find((o) => o.id === s.organisationId);
      if (!org) return { status: 'not_found' as const };
      auditEvents.push({
        organisationId: org.id,
        actorEmail: 'Platform support',
        action: 'platform.support_access_inspected',
        summary: `Platform support viewed read-only snapshot in session #${s.id}.`,
      });
      return {
        status: 'ok' as const,
        session: s,
        organisation: org,
        metrics: {
          assetsCount,
          membersCount: membershipsStore.filter((m) => m.organisationId === org.id).length,
          openWorkOrdersCount: 0,
        },
        recentAssets: [],
        memberSummary: membershipsStore
          .filter((m) => m.organisationId === org.id)
          .map((m) => ({ id: m.id, role: m.role, status: m.status })),
      };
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
  return { app, orgs, settings, users, auditEvents, membershipsStore, platformAuditLogsStore };
}

async function callJson(
  baseUrl: string,
  path: string,
  opts: { method?: string; userId?: number; orgId?: number; authTime?: number; body?: unknown }
) {
  const headers: Record<string, string> = {};
  if (opts.userId !== undefined) headers['x-test-user-id'] = String(opts.userId);
  if (opts.orgId !== undefined) headers['x-organisation-id'] = String(opts.orgId);
  if (opts.authTime !== undefined) headers['x-test-auth-time'] = String(opts.authTime);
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
  let harnessOrgs: ReturnType<typeof createPlatformAndQuotaHarness>['orgs'];
  let harnessMemberships: ReturnType<typeof createPlatformAndQuotaHarness>['membershipsStore'];

  before(async () => {
    const h = createPlatformAndQuotaHarness();
    harnessUsers = h.users;
    harnessAuditEvents = h.auditEvents;
    harnessOrgs = h.orgs;
    harnessMemberships = h.membershipsStore;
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
    const summaryEndpoints = [
      '/api/platform/overview',
      '/api/platform/organisations',
      '/api/platform/users',
      '/api/platform/security',
      '/api/platform/infrastructure',
      '/api/platform/integrations',
      '/api/platform/notifications',
      '/api/platform/audit-logs',
      '/api/platform/audit-logs?limit=20',
      '/api/platform/support-access',
    ];
    for (const endpoint of summaryEndpoints) {
      const denied = await callJson(baseUrl, endpoint, { userId: 10 });
      assert.equal(denied.status, 403, `Expected 403 for non-admin on ${endpoint}`);
    }
    const res3 = await callJson(baseUrl, '/api/platform/organisations/1', {
      method: 'PATCH',
      userId: 10,
      body: { status: 'suspended' },
    });
    assert.equal(res3.status, 403);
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

  it('enforces Platform Console isolation, recent auth re-verification, rate limiting, org lifecycle safeguards, audit logs, and read-only Support Access Mode', async () => {
    // At this point in the suite, user 11 holds the sole platform super admin role
    // 1. X-Organisation-Id header rejected on ALL /api/platform/* routes
    const orgHeaderBlocked = await callJson(baseUrl, '/api/platform/overview', {
      userId: 11,
      orgId: 1,
    });
    assert.equal(orgHeaderBlocked.status, 403);

    // 2. POST /api/platform/auth/login returns generic 403 for non-super-admin and 200 for sole super admin
    const deniedLogin = await callJson(baseUrl, '/api/platform/auth/login', {
      method: 'POST',
      userId: 10,
    });
    assert.equal(deniedLogin.status, 403);
    assert.equal(deniedLogin.data.error, 'Access denied');

    const okLogin = await callJson(baseUrl, '/api/platform/auth/login', {
      method: 'POST',
      userId: 11,
    });
    assert.equal(okLogin.status, 200);
    assert.equal(okLogin.data.authenticated, true);
    assert.ok(okLogin.data.recoveryStatus);

    // 3. Stale authTime (>15 min) rejected with 403 code: REAUTH_REQUIRED on sensitive routes
    const staleTime = Math.floor(Date.now() / 1000) - 2000;
    const staleCreateOrg = await callJson(baseUrl, '/api/platform/organisations', {
      method: 'POST',
      userId: 11,
      authTime: staleTime,
      body: {
        name: 'Stale Auth Org',
        type: 'company',
        reason: 'Valid onboarding reason',
      },
    });
    assert.equal(staleCreateOrg.status, 403);
    assert.equal(staleCreateOrg.data.code, 'REAUTH_REQUIRED');

    // 4. POST /api/platform/organisations creates org + invites admin without adding super admin as member
    const createOrgRes = await callJson(baseUrl, '/api/platform/organisations', {
      method: 'POST',
      userId: 11,
      body: {
        name: 'Console Created Tenant',
        type: 'company',
        assetIdPrefix: 'CCT',
        subscriptionPlan: 'professional',
        adminEmail: 'owner@console-tenant.org',
        seedStarterStructure: true,
        reason: 'Enterprise onboarding approved by governance',
      },
    });
    assert.equal(createOrgRes.status, 201);
    const createdOrgId = createOrgRes.data.organisation.id;
    assert.equal(createOrgRes.data.invitedAdminEmail, 'owner@console-tenant.org');
    assert.equal(
      harnessMemberships.some((m) => m.organisationId === createdOrgId && m.userId === 11),
      false
    );

    // 5. Mandatory >=5 char justification on suspend AND reactivate
    const shortSuspend = await callJson(baseUrl, `/api/platform/organisations/${createdOrgId}`, {
      method: 'PATCH',
      userId: 11,
      body: { status: 'suspended', reason: 'no' },
    });
    assert.equal(shortSuspend.status, 400);

    const validSuspend = await callJson(baseUrl, `/api/platform/organisations/${createdOrgId}`, {
      method: 'PATCH',
      userId: 11,
      body: { status: 'suspended', reason: 'Billing compliance review pending' },
    });
    assert.equal(validSuspend.status, 200);

    const shortReactivate = await callJson(baseUrl, `/api/platform/organisations/${createdOrgId}`, {
      method: 'PATCH',
      userId: 11,
      body: { status: 'active', reason: 'ok' },
    });
    assert.equal(shortReactivate.status, 400);

    const validReactivate = await callJson(baseUrl, `/api/platform/organisations/${createdOrgId}`, {
      method: 'PATCH',
      userId: 11,
      body: { status: 'active', reason: 'Compliance verification completed' },
    });
    assert.equal(validReactivate.status, 200);

    // 6. Read-only Support Access Mode + "Platform support" org audit attribution + end/expired enforcement
    const startSupport = await callJson(baseUrl, '/api/platform/support-access/start', {
      method: 'POST',
      userId: 11,
      body: {
        organisationId: createdOrgId,
        reason: 'Investigating asset prefix ticket #412',
        durationMinutes: 30,
      },
    });
    assert.equal(startSupport.status, 201);
    const supportSessionId = startSupport.data.session.id;

    const inspectOk = await callJson(baseUrl, `/api/platform/support-access/${supportSessionId}/organisation`, {
      userId: 11,
    });
    assert.equal(inspectOk.status, 200);
    assert.equal(inspectOk.data.organisation.id, createdOrgId);
    assert.ok(
      harnessAuditEvents.some(
        (e) =>
          e.organisationId === createdOrgId &&
          e.actorEmail === 'Platform support' &&
          e.action === 'platform.support_access_inspected'
      )
    );

    const endSupport = await callJson(baseUrl, `/api/platform/support-access/${supportSessionId}/end`, {
      method: 'POST',
      userId: 11,
    });
    assert.equal(endSupport.status, 200);

    const inspectEnded = await callJson(baseUrl, `/api/platform/support-access/${supportSessionId}/organisation`, {
      userId: 11,
    });
    assert.equal(inspectEnded.status, 403);

    // 7. Delete organisation requires exact confirmName + reason >= 5 chars
    const mismatchDelete = await callJson(baseUrl, `/api/platform/organisations/${createdOrgId}`, {
      method: 'DELETE',
      userId: 11,
      body: { confirmName: 'Wrong Name', reason: 'Offboarding tenant permanently' },
    });
    assert.equal(mismatchDelete.status, 400);

    const deleteOk = await callJson(baseUrl, `/api/platform/organisations/${createdOrgId}`, {
      method: 'DELETE',
      userId: 11,
      body: { confirmName: 'Console Created Tenant', reason: 'Decommissioned test tenant after review' },
    });
    assert.equal(deleteOk.status, 200);
    assert.equal(harnessOrgs.some((o) => o.id === createdOrgId), false);

    // 8. Overview exposes recoveryStatus and /audit-logs returns immutable platform actions
    const overviewRes = await callJson(baseUrl, '/api/platform/overview', { userId: 11 });
    assert.equal(overviewRes.status, 200);
    assert.ok(overviewRes.data.recoveryStatus);

    const logsRes = await callJson(baseUrl, '/api/platform/audit-logs', { userId: 11 });
    assert.equal(logsRes.status, 200);
    assert.ok(logsRes.data.auditLogs.some((l: any) => l.action === 'platform.login_denied'));
    assert.ok(logsRes.data.auditLogs.some((l: any) => l.action === 'platform.organisation_created'));
    assert.ok(logsRes.data.auditLogs.some((l: any) => l.action === 'platform.organisation_deleted'));
    assert.ok(logsRes.data.auditLogs.some((l: any) => l.action === 'platform.support_access_started'));

    // 9. Rate limiter returns 429 when login threshold is exceeded
    const tightRouter = createPlatformRouter({
      requireAuthMiddleware: async (req: AuthRequest, _res: Response, next: NextFunction) => {
        req.authUser = {
          id: 10,
          uid: 'uid-10',
          email: 'admin@org1.com',
          fullName: 'Org1 Admin',
          avatarUrl: '',
          isPlatformSuperAdmin: false,
          authTime: Math.floor(Date.now() / 1000),
        };
        next();
      },
      requirePlatformSuperAdminMiddleware: requirePlatformSuperAdmin,
      recordAuditLog: async () => {},
      recordPlatformAuditLog: async () => {},
      rateLimitConfig: { windowMs: 60_000, login: 2, sensitive: 10, general: 20 },
    });
    const rlApp = express();
    rlApp.use(express.json());
    rlApp.use('/api/platform', tightRouter);
    const rlSrv = await new Promise<http.Server>((resolve) => {
      const s = rlApp.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const rlUrl = `http://127.0.0.1:${(rlSrv.address() as { port: number }).port}`;
      const r1 = await callJson(rlUrl, '/api/platform/auth/login', { method: 'POST' });
      const r2 = await callJson(rlUrl, '/api/platform/auth/login', { method: 'POST' });
      const r3 = await callJson(rlUrl, '/api/platform/auth/login', { method: 'POST' });
      assert.equal(r1.status, 403);
      assert.equal(r2.status, 403);
      assert.equal(r3.status, 429);
    } finally {
      await new Promise<void>((resolve) => rlSrv.close(() => resolve()));
    }
  });
});

describe('ASETRA Separate Platform Console Routing & Live Database Aggregates', () => {
  after(async () => {
    if (process.env.SQL_HOST && global._postgresPool) {
      await global._postgresPool.end();
      global._postgresPool = undefined;
    }
  });

  it('routes Platform Super Admin straight to /platform after sign-in and keeps console URLs on refresh', () => {
    // While auth is resolving, keep shell in loading state so org users never load PlatformConsoleApp
    assert.deepEqual(
      resolvePostAuthShell({
        pathname: '/',
        loading: true,
        isAuthenticated: false,
        isPlatformSuperAdmin: false,
      }),
      { shell: 'loading', redirectPath: null }
    );

    // Super admin signing in on org root / redirects immediately to /platform
    assert.deepEqual(
      resolvePostAuthShell({
        pathname: '/',
        loading: false,
        isAuthenticated: true,
        isPlatformSuperAdmin: true,
      }),
      { shell: 'platform_console', redirectPath: '/platform' }
    );

    // Super admin opening /platform or nested console routes stays inside Platform Console
    for (const path of ['/platform', '/platform/organisations', '/platform/audit-logs', '/platform/settings']) {
      assert.equal(isPlatformConsolePath(path), true);
      assert.deepEqual(
        resolvePostAuthShell({
          pathname: path,
          loading: false,
          isAuthenticated: true,
          isPlatformSuperAdmin: true,
        }),
        { shell: 'platform_console', redirectPath: null }
      );
    }

    assert.equal(getPlatformSectionFromPath('/platform'), 'overview');
    assert.equal(getPlatformSectionFromPath('/platform/organisations'), 'organisations');
    assert.equal(getPlatformSectionFromPath('/platform/audit-logs'), 'audit_logs');
    assert.equal(getPlatformPathForSection('overview'), '/platform');
    assert.equal(getPlatformPathForSection('audit_logs'), '/platform/audit-logs');
  });

  it('routes non-admin users to organisation dashboard and blocks access to /platform URLs', () => {
    assert.deepEqual(
      resolvePostAuthShell({
        pathname: '/',
        loading: false,
        isAuthenticated: true,
        isPlatformSuperAdmin: false,
      }),
      { shell: 'organisation_workspace', redirectPath: null }
    );

    for (const restrictedPath of ['/platform', '/platform/organisations', '/platform/audit-logs', '/admin']) {
      assert.deepEqual(
        resolvePostAuthShell({
          pathname: restrictedPath,
          loading: false,
          isAuthenticated: true,
          isPlatformSuperAdmin: false,
        }),
        { shell: 'organisation_workspace', redirectPath: '/' }
      );
    }
  });

  it('computes platform overview, organisations, audit logs, and support access figures directly from PostgreSQL', async (t) => {
    if (!process.env.SQL_HOST) {
      t.skip('SQL_HOST not configured in environment');
      return;
    }

    // Reuse existing sole super admin if present, otherwise temporarily seed one for the test
    const existingSuperAdmins = await db
      .select()
      .from(users)
      .where(eq(users.isPlatformSuperAdmin, true))
      .limit(1);

    let createdTempSuperAdminId: number | null = null;
    let superAdminUser = existingSuperAdmins[0];
    const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;

    if (!superAdminUser) {
      const [insertedSuper] = await db
        .insert(users)
        .values({
          uid: `test-super-uid-${suffix}`,
          email: `test-super-${suffix}@asetra.local`,
          fullName: 'Test Platform Root',
          isPlatformSuperAdmin: true,
        })
        .returning();
      superAdminUser = insertedSuper;
      createdTempSuperAdminId = insertedSuper.id;
    }

    const [nonAdminUser] = await db
      .insert(users)
      .values({
        uid: `test-nonadmin-uid-${suffix}`,
        email: `test-nonadmin-${suffix}@asetra.local`,
        fullName: 'Test Non Admin',
        isPlatformSuperAdmin: false,
      })
      .returning();

    const router = createPlatformRouter({
      requireAuthMiddleware: async (req: AuthRequest, res: Response, next: NextFunction) => {
        const actorMode = req.headers['x-test-actor'];
        if (actorMode === 'super') {
          req.authUser = {
            id: superAdminUser.id,
            uid: superAdminUser.uid,
            email: superAdminUser.email,
            fullName: superAdminUser.fullName,
            avatarUrl: superAdminUser.avatarUrl,
            isPlatformSuperAdmin: true,
            authTime: Math.floor(Date.now() / 1000),
          };
          next();
          return;
        }
        if (actorMode === 'nonadmin') {
          req.authUser = {
            id: nonAdminUser.id,
            uid: nonAdminUser.uid,
            email: nonAdminUser.email,
            fullName: nonAdminUser.fullName,
            avatarUrl: nonAdminUser.avatarUrl,
            isPlatformSuperAdmin: false,
            authTime: Math.floor(Date.now() / 1000),
          };
          next();
          return;
        }
        res.status(401).json({ error: 'Authentication required.' });
      },
      requirePlatformSuperAdminMiddleware: requirePlatformSuperAdmin,
    });

    const app = express();
    app.use(express.json());
    app.use('/api/platform', router);

    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    const createdOrgIds: number[] = [];
    const createdBranchIds: number[] = [];
    const createdCategoryIds: number[] = [];
    const createdMembershipIds: number[] = [];
    const createdAssetIds: number[] = [];
    const createdAuditLogIds: number[] = [];
    const createdSupportSessionIds: number[] = [];
    const createdUserIds: number[] = [nonAdminUser.id];
    if (createdTempSuperAdminId) createdUserIds.push(createdTempSuperAdminId);

    try {
      const port = (server.address() as { port: number }).port;
      const url = `http://127.0.0.1:${port}`;
      const callAs = async (path: string, actor: 'super' | 'nonadmin') => {
        const res = await fetch(`${url}${path}`, {
          headers: { 'x-test-actor': actor },
        });
        return { status: res.status, data: await res.json() };
      };

      // Confirm non-admin receives 403 on every read summary endpoint against real DB router
      for (const path of [
        '/api/platform/overview',
        '/api/platform/organisations',
        '/api/platform/users',
        '/api/platform/security',
        '/api/platform/infrastructure',
        '/api/platform/integrations',
        '/api/platform/notifications',
        '/api/platform/audit-logs?limit=20',
        '/api/platform/support-access',
      ]) {
        const denied = await callAs(path, 'nonadmin');
        assert.equal(denied.status, 403, `Expected 403 for non-admin on ${path}`);
      }

      // 1. Capture live baseline counts
      const baselineRes = await callAs('/api/platform/overview', 'super');
      assert.equal(baselineRes.status, 200);
      const baselineStats = baselineRes.data.stats;

      // 2. Insert a second user, known organisations, member, branch, category, assets (1 current month, 1 prior month), audit log & support session
      const [insertedMemberUser] = await db
        .insert(users)
        .values({
          uid: `test-member-uid-${suffix}`,
          email: `test-member-${suffix}@asetra.local`,
          fullName: 'Test Org Member',
          isPlatformSuperAdmin: false,
        })
        .returning();
      createdUserIds.push(insertedMemberUser.id);

      const [activeOrg] = await db
        .insert(organisations)
        .values({
          name: `Test Active Org ${suffix}`,
          slug: `test-active-org-${suffix}`,
          type: 'company',
          currency: 'USD',
          assetIdPrefix: 'TAO',
          subscriptionPlan: 'professional',
          status: 'active',
          createdByUserId: insertedMemberUser.id,
        })
        .returning();
      createdOrgIds.push(activeOrg.id);

      const [suspendedOrg] = await db
        .insert(organisations)
        .values({
          name: `Test Suspended Org ${suffix}`,
          slug: `test-suspended-org-${suffix}`,
          type: 'ngo',
          currency: 'USD',
          assetIdPrefix: 'TSO',
          subscriptionPlan: 'starter',
          status: 'suspended',
          suspensionReason: 'Test suspension verification',
          createdByUserId: insertedMemberUser.id,
        })
        .returning();
      createdOrgIds.push(suspendedOrg.id);

      const [member] = await db
        .insert(organisationMemberships)
        .values({
          organisationId: activeOrg.id,
          userId: insertedMemberUser.id,
          invitedEmail: insertedMemberUser.email,
          fullName: insertedMemberUser.fullName,
          role: 'organisation_admin',
          status: 'active',
        })
        .returning();
      createdMembershipIds.push(member.id);

      const [branch] = await db
        .insert(branches)
        .values({
          organisationId: activeOrg.id,
          name: 'Test HQ',
          code: `HQ-${suffix}`,
        })
        .returning();
      createdBranchIds.push(branch.id);

      const [category] = await db
        .insert(assetCategories)
        .values({
          organisationId: activeOrg.id,
          name: 'Test Equipment',
          code: `TEQ-${suffix}`,
        })
        .returning();
      createdCategoryIds.push(category.id);

      const now = new Date();
      const prevMonthDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15, 12, 0, 0));

      const [currentMonthAsset] = await db
        .insert(assets)
        .values({
          organisationId: activeOrg.id,
          assetCode: `TAO-001-${suffix}`,
          qrToken: `qr-curr-${suffix}`,
          name: 'Current Month Microscope',
          categoryId: category.id,
          branchId: branch.id,
          purchaseCost: '2000.00',
          status: 'active',
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      createdAssetIds.push(currentMonthAsset.id);

      const [priorMonthAsset] = await db
        .insert(assets)
        .values({
          organisationId: activeOrg.id,
          assetCode: `TAO-002-${suffix}`,
          qrToken: `qr-prev-${suffix}`,
          name: 'Previous Month Centrifuge',
          categoryId: category.id,
          branchId: branch.id,
          purchaseCost: '1500.00',
          status: 'active',
          createdAt: prevMonthDate,
          updatedAt: prevMonthDate,
        })
        .returning();
      createdAssetIds.push(priorMonthAsset.id);

      const [insertedAudit] = await db
        .insert(platformAuditLogs)
        .values({
          actorUserId: superAdminUser.id,
          actorEmail: superAdminUser.email,
          action: 'platform.db_aggregate_test',
          targetOrganisationId: activeOrg.id,
          targetEntityType: 'organisation',
          targetEntityId: String(activeOrg.id),
          reason: 'Automated PostgreSQL dashboard aggregate verification',
          summary: `Verified DB audit log ${suffix}`,
          metadataJson: '{}',
        })
        .returning();
      createdAuditLogIds.push(insertedAudit.id);

      const expiresAt = new Date(Date.now() + 30 * 60_000);
      const [insertedSupport] = await db
        .insert(platformSupportSessions)
        .values({
          organisationId: activeOrg.id,
          adminUserId: superAdminUser.id,
          adminEmail: superAdminUser.email,
          reason: `Support ticket DB verification ${suffix}`,
          status: 'active',
          expiresAt,
        })
        .returning();
      createdSupportSessionIds.push(insertedSupport.id);

      // 3. Re-query summary endpoints and verify against both deltas and live PostgreSQL counts
      const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
      const readDbCounts = async () => {
        const [[orgRow], [activeRow], [suspRow], [usrRow], [assetRow], [monthRow]] = await Promise.all([
          db.select({ value: count() }).from(organisations),
          db.select({ value: count() }).from(organisations).where(eq(organisations.status, 'active')),
          db.select({ value: count() }).from(organisations).where(eq(organisations.status, 'suspended')),
          db.select({ value: count() }).from(users),
          db.select({ value: count() }).from(assets),
          db.select({ value: count() }).from(assets).where(gte(assets.createdAt, monthStart)),
        ]);
        return {
          totalOrganisations: Number(orgRow?.value ?? 0),
          activeOrganisations: Number(activeRow?.value ?? 0),
          suspendedOrganisations: Number(suspRow?.value ?? 0),
          totalUsers: Number(usrRow?.value ?? 0),
          totalAssets: Number(assetRow?.value ?? 0),
          assetsAddedThisMonth: Number(monthRow?.value ?? 0),
        };
      };

      const countsBefore = await readDbCounts();
      const updatedOverview = await callAs('/api/platform/overview', 'super');
      const countsAfter = await readDbCounts();
      assert.equal(updatedOverview.status, 200);

      const assertWithinWindow = (actual: number, before: number, after: number, label: string) => {
        const min = Math.min(before, after);
        const max = Math.max(before, after);
        assert.ok(actual >= min && actual <= max, `${label}: expected ${actual} between ${min} and ${max}`);
      };

      assertWithinWindow(
        updatedOverview.data.stats.totalOrganisations,
        countsBefore.totalOrganisations,
        countsAfter.totalOrganisations,
        'totalOrganisations'
      );
      assertWithinWindow(
        updatedOverview.data.stats.activeOrganisations,
        countsBefore.activeOrganisations,
        countsAfter.activeOrganisations,
        'activeOrganisations'
      );
      assertWithinWindow(
        updatedOverview.data.stats.suspendedOrganisations,
        countsBefore.suspendedOrganisations,
        countsAfter.suspendedOrganisations,
        'suspendedOrganisations'
      );
      assertWithinWindow(
        updatedOverview.data.stats.totalUsers,
        countsBefore.totalUsers,
        countsAfter.totalUsers,
        'totalUsers'
      );
      assertWithinWindow(
        updatedOverview.data.stats.totalAssets,
        countsBefore.totalAssets,
        countsAfter.totalAssets,
        'totalAssets'
      );
      assertWithinWindow(
        updatedOverview.data.stats.assetsAddedThisMonth,
        countsBefore.assetsAddedThisMonth,
        countsAfter.assetsAddedThisMonth,
        'assetsAddedThisMonth'
      );

      // Assert inserted rows increased counts relative to baseline when DB was otherwise idle
      assert.ok(updatedOverview.data.stats.totalOrganisations >= Math.min(baselineStats.totalOrganisations + 2, countsAfter.totalOrganisations));
      assert.ok(updatedOverview.data.stats.totalUsers >= Math.min(baselineStats.totalUsers + 1, countsAfter.totalUsers));
      assert.ok(updatedOverview.data.stats.totalAssets >= Math.min(baselineStats.totalAssets + 2, countsAfter.totalAssets));
      assert.ok(updatedOverview.data.stats.assetsAddedThisMonth >= Math.min(baselineStats.assetsAddedThisMonth + 1, countsAfter.assetsAddedThisMonth));
      assert.equal(
        updatedOverview.data.health.firebaseTokenRevocationChecked,
        isFirebaseRevocationCheckEnabled()
      );
      assert.equal(
        updatedOverview.data.health.backups.statusLabel,
        process.env.CLOUDSQL_BACKUP_API ? 'Configured' : 'Not configured'
      );

      const orgsRes = await callAs('/api/platform/organisations', 'super');
      assert.equal(orgsRes.status, 200);
      const activeOrgSummary = orgsRes.data.organisations.find(
        (row: any) => row.organisation.id === activeOrg.id
      );
      assert.ok(activeOrgSummary, 'Inserted active organisation must appear in /api/platform/organisations');
      assert.equal(activeOrgSummary.assetsCount, 2);
      assert.equal(activeOrgSummary.membersCount, 1);
      assert.equal(activeOrgSummary.branchesCount, 1);
      assert.equal(activeOrgSummary.totalAssetValue, 3500);

      const auditRes = await callAs('/api/platform/audit-logs?limit=20', 'super');
      assert.equal(auditRes.status, 200);
      assert.ok(auditRes.data.auditLogs.length <= 20);
      assert.ok(
        auditRes.data.auditLogs.some((row: any) => row.id === insertedAudit.id),
        'Inserted audit log must appear in recent 20 audit logs'
      );

      const supportRes = await callAs('/api/platform/support-access', 'super');
      assert.equal(supportRes.status, 200);
      const activeSessionRow = supportRes.data.sessions.find(
        (s: any) => s.id === insertedSupport.id
      );
      assert.ok(activeSessionRow, 'Inserted support session must appear in /api/platform/support-access');
      assert.equal(activeSessionRow.status, 'active');
      assert.equal(activeSessionRow.reason, `Support ticket DB verification ${suffix}`);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));

      // FK-safe cleanup in reverse dependency order
      if (createdAssetIds.length > 0) {
        await db.delete(assets).where(inArray(assets.id, createdAssetIds));
      }
      if (createdCategoryIds.length > 0) {
        await db.delete(assetCategories).where(inArray(assetCategories.id, createdCategoryIds));
      }
      if (createdMembershipIds.length > 0) {
        await db
          .delete(organisationMemberships)
          .where(inArray(organisationMemberships.id, createdMembershipIds));
      }
      if (createdBranchIds.length > 0) {
        await db.delete(branches).where(inArray(branches.id, createdBranchIds));
      }
      if (createdSupportSessionIds.length > 0) {
        await db
          .delete(platformSupportSessions)
          .where(inArray(platformSupportSessions.id, createdSupportSessionIds));
      }
      if (createdAuditLogIds.length > 0) {
        await db
          .delete(platformAuditLogs)
          .where(inArray(platformAuditLogs.id, createdAuditLogIds));
      }
      if (createdOrgIds.length > 0) {
        await db.delete(organisations).where(inArray(organisations.id, createdOrgIds));
      }
      if (createdUserIds.length > 0) {
        await db.delete(users).where(inArray(users.id, createdUserIds));
      }
    }
  });

  it('enforces Google-only, verified-email, single-UID Platform Console login, audits denied attempts without tokens, and renders login screen without password or org links', async () => {
    const auditLogsWritten: Array<{
      actorEmail: string;
      action: string;
      reason: string;
      summary: string;
      metadataJson: string;
    }> = [];
    const observedCheckRevoked: Array<boolean | undefined> = [];

    const soleOwnerDbRecord = {
      id: 901,
      uid: 'uid-sole-owner-google',
      email: 'sole.owner@asetra.app',
      fullName: 'Sole Platform Owner',
      avatarUrl: '',
      isPlatformSuperAdmin: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const strictAuthGuard = createRequireAuth({
      checkRevoked: true,
      requireGoogleProvider: true,
      async verifyIdToken(token, checkRevoked) {
        observedCheckRevoked.push(checkRevoked);
        if (token === 'secret-non-admin-google-token') {
          return {
            uid: 'uid-org-google-user',
            email: 'user@tenant.org',
            email_verified: true,
            name: 'Org Google User',
            auth_time: Math.floor(Date.now() / 1000),
            firebase: { sign_in_provider: 'google.com' },
          } as any;
        }
        if (token === 'secret-password-admin-token') {
          return {
            uid: soleOwnerDbRecord.uid,
            email: soleOwnerDbRecord.email,
            email_verified: true,
            name: 'Password Login Attempt',
            auth_time: Math.floor(Date.now() / 1000),
            firebase: { sign_in_provider: 'password' },
          } as any;
        }
        if (token === 'secret-unverified-google-token') {
          return {
            uid: soleOwnerDbRecord.uid,
            email: soleOwnerDbRecord.email,
            email_verified: false,
            name: 'Unverified Email Attempt',
            auth_time: Math.floor(Date.now() / 1000),
            firebase: { sign_in_provider: 'google.com' },
          } as any;
        }
        if (token === 'secret-wrong-uid-google-token') {
          return {
            uid: 'uid-impostor-different-firebase-user',
            email: soleOwnerDbRecord.email,
            email_verified: true,
            name: 'Different UID Same Email',
            auth_time: Math.floor(Date.now() / 1000),
            firebase: { sign_in_provider: 'google.com' },
          } as any;
        }
        if (token === 'secret-valid-owner-google-token') {
          return {
            uid: soleOwnerDbRecord.uid,
            email: soleOwnerDbRecord.email,
            email_verified: true,
            name: soleOwnerDbRecord.fullName,
            auth_time: Math.floor(Date.now() / 1000),
            firebase: { sign_in_provider: 'google.com' },
          } as any;
        }
        throw new Error('Invalid token');
      },
      async upsertUserByUid(uid, email) {
        if (uid === soleOwnerDbRecord.uid && email === soleOwnerDbRecord.email) {
          return soleOwnerDbRecord;
        }
        return {
          id: 902,
          uid,
          email,
          fullName: 'Non Owner',
          avatarUrl: '',
          isPlatformSuperAdmin: false,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
      },
      onAuthRejected: async (event) => {
        auditLogsWritten.push({
          actorEmail: event.actorEmail || 'anonymous',
          action: 'platform.login_denied',
          reason: event.reasonCode,
          summary: `Denied (${event.reasonCode})`,
          metadataJson: JSON.stringify({ reasonCode: event.reasonCode }),
        });
      },
    });

    const platformRouter = createPlatformRouter({
      requireAuthMiddleware: strictAuthGuard,
      requirePlatformSuperAdminMiddleware: requirePlatformSuperAdmin,
      verifyPlatformOwnerIdentity: async (uid, email) => {
        if (uid !== soleOwnerDbRecord.uid) return { ok: false, reasonCode: 'uid_mismatch' };
        if (email.toLowerCase() !== soleOwnerDbRecord.email) return { ok: false, reasonCode: 'email_mismatch' };
        return { ok: true };
      },
      recordAuditLog: async () => {},
      recordPlatformAuditLog: async (entry) => {
        auditLogsWritten.push({
          actorEmail: entry.actorEmail,
          action: entry.action,
          reason: entry.reason ?? '',
          summary: entry.summary,
          metadataJson: JSON.stringify(entry.metadata ?? {}),
        });
      },
      getPlatformOverviewData: async () => ({
        allOrgs: [],
        totalUsers: 1,
        totalAssets: 0,
        assetsAddedThisMonth: 0,
        totalWorkOrders: 0,
        totalOfflineSyncOps: 0,
        databaseLatencyMs: 2,
        databaseStatus: 'healthy',
        settings: {
          id: 1,
          settingKey: 'default',
          maintenanceMode: false,
          allowPublicOrgRegistration: true,
          defaultSubscriptionPlan: 'starter',
          supportEmail: 'support@asetra.app',
          platformNotice: '',
          webhookUrl: '',
          updatedByUserId: null,
          updatedAt: new Date(),
        },
        recentJobs: [],
      }),
    });

    const app = express();
    app.use(express.json());
    app.use('/api/platform', platformRouter);
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));

    const prevNodeEnv = process.env.NODE_ENV;
    const prevRevoked = process.env.FIREBASE_CHECK_REVOKED;

    try {
      const addr = server.address() as { port: number };
      const baseUrl = `http://127.0.0.1:${addr.port}`;

      // 1. Non-admin Google user refused with generic Access denied
      const nonAdminRes = await fetch(`${baseUrl}/api/platform/auth/login`, {
        method: 'POST',
        headers: { Authorization: 'Bearer secret-non-admin-google-token' },
      });
      assert.equal(nonAdminRes.status, 403);
      const nonAdminBody = (await nonAdminRes.json()) as { error: string };
      assert.equal(nonAdminBody.error, 'Access denied');

      // 2. Email/password provider token with admin email is refused
      const passwordRes = await fetch(`${baseUrl}/api/platform/auth/login`, {
        method: 'POST',
        headers: { Authorization: 'Bearer secret-password-admin-token' },
      });
      assert.equal(passwordRes.status, 403);
      const passwordBody = (await passwordRes.json()) as { error: string };
      assert.equal(passwordBody.error, 'Access denied');

      // 3. Unverified email token is refused
      const unverifiedRes = await fetch(`${baseUrl}/api/platform/auth/login`, {
        method: 'POST',
        headers: { Authorization: 'Bearer secret-unverified-google-token' },
      });
      assert.equal(unverifiedRes.status, 403);
      const unverifiedBody = (await unverifiedRes.json()) as { error: string };
      assert.equal(unverifiedBody.error, 'Access denied');

      // 4. Different Firebase UID with same admin email is refused (even bypassing upsert to simulate stolen/colliding identity)
      const diffUidRes = await fetch(`${baseUrl}/api/platform/overview`, {
        headers: { Authorization: 'Bearer secret-wrong-uid-google-token' },
      });
      assert.equal(diffUidRes.status, 403);
      const diffUidBody = (await diffUidRes.json()) as { error: string };
      assert.equal(diffUidBody.error, 'Access denied');

      // Also verify direct UID-mismatch check rejects even if a synthetic authUser object sets isPlatformSuperAdmin: true
      const uidMismatchApp = express();
      uidMismatchApp.use(
        '/api/platform',
        createPlatformRouter({
          requireAuthMiddleware: async (req: AuthRequest, _res: Response, next: NextFunction) => {
            req.authUser = {
              id: 999,
              uid: 'uid-forged-different-uid',
              email: soleOwnerDbRecord.email,
              fullName: 'Forged Admin',
              avatarUrl: '',
              isPlatformSuperAdmin: true,
              signInProvider: 'google.com',
              emailVerified: true,
              authTime: Math.floor(Date.now() / 1000),
            };
            next();
          },
          requirePlatformSuperAdminMiddleware: requirePlatformSuperAdmin,
          verifyPlatformOwnerIdentity: async (uid) =>
            uid === soleOwnerDbRecord.uid ? { ok: true } : { ok: false, reasonCode: 'uid_mismatch' },
          recordAuditLog: async () => {},
          recordPlatformAuditLog: async (entry) => {
            auditLogsWritten.push({
              actorEmail: entry.actorEmail,
              action: entry.action,
              reason: entry.reason ?? '',
              summary: entry.summary,
              metadataJson: JSON.stringify(entry.metadata ?? {}),
            });
          },
        })
      );
      const uidSrv = http.createServer(uidMismatchApp);
      await new Promise<void>((resolve) => uidSrv.listen(0, '127.0.0.1', () => resolve()));
      try {
        const uidAddr = uidSrv.address() as { port: number };
        const mismatchRes = await fetch(`http://127.0.0.1:${uidAddr.port}/api/platform/auth/login`, {
          method: 'POST',
        });
        assert.equal(mismatchRes.status, 403);
        const mismatchJson = (await mismatchRes.json()) as { error: string };
        assert.equal(mismatchJson.error, 'Access denied');
      } finally {
        await new Promise<void>((resolve) => uidSrv.close(() => resolve()));
      }

      // 5. Legitimate Google sole Super Admin succeeds
      const okRes = await fetch(`${baseUrl}/api/platform/auth/login`, {
        method: 'POST',
        headers: { Authorization: 'Bearer secret-valid-owner-google-token' },
      });
      assert.equal(okRes.status, 200);
      assert.ok(observedCheckRevoked.every((flag) => flag === true));

      // Verify audit logs contain reason codes for every failure & success and ZERO raw bearer tokens
      assert.ok(auditLogsWritten.some((l) => l.action === 'platform.login_denied' && l.reason === 'not_super_admin'));
      assert.ok(auditLogsWritten.some((l) => l.action === 'platform.login_denied' && l.reason === 'non_google_provider'));
      assert.ok(auditLogsWritten.some((l) => l.action === 'platform.login_denied' && l.reason === 'unverified_email'));
      assert.ok(auditLogsWritten.some((l) => l.action === 'platform.login_denied' && l.reason === 'uid_mismatch'));
      assert.ok(auditLogsWritten.some((l) => l.action === 'platform.login_succeeded' && l.reason === 'google_super_admin_verified'));
      const serializedLogs = JSON.stringify(auditLogsWritten);
      assert.equal(serializedLogs.includes('secret-'), false, 'Audit logs must never persist tokens');

      // 6. Production warning when FIREBASE_CHECK_REVOKED !== "true"
      process.env.NODE_ENV = 'production';
      delete process.env.FIREBASE_CHECK_REVOKED;
      const overviewWarnRes = await fetch(`${baseUrl}/api/platform/overview`, {
        headers: { Authorization: 'Bearer secret-valid-owner-google-token' },
      });
      assert.equal(overviewWarnRes.status, 200);
      const overviewWarnBody = (await overviewWarnRes.json()) as any;
      assert.equal(overviewWarnBody.health.revocationCheckWarningInProduction, true);

      const startupWarnings: any[] = [];
      const loggedStartupWarning = await auditProductionRevocationStartup(async (entry) => {
        startupWarnings.push(entry);
      });
      assert.equal(loggedStartupWarning, true);
      assert.equal(startupWarnings.length, 1);
      assert.equal(startupWarnings[0].action, 'platform.revocation_check_warning');
      assert.equal(startupWarnings[0].reason, 'production_revocation_check_disabled');
    } finally {
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
      if (prevRevoked === undefined) delete process.env.FIREBASE_CHECK_REVOKED;
      else process.env.FIREBASE_CHECK_REVOKED = prevRevoked;
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }

    // 7. Live PostgreSQL check: a second Google account CANNOT claim Super Admin even if PLATFORM_ADMIN_EMAILS matches
    if (process.env.SQL_HOST) {
      const existingOwners = await db
        .select({ id: users.id, email: users.email })
        .from(users)
        .where(eq(users.isPlatformSuperAdmin, true));
      if (existingOwners.length === 1) {
        const prevAdmins = process.env.PLATFORM_ADMIN_EMAILS;
        const secondGoogleEmail = `second-google-${Date.now()}@asetra.app`;
        process.env.PLATFORM_ADMIN_EMAILS = `${secondGoogleEmail},${existingOwners[0].email}`;
        let createdSecondUserId: number | null = null;
        try {
          const secondUser = await upsertUserByUid(
            `uid-second-google-${Date.now()}`,
            secondGoogleEmail,
            'Second Google User',
            '',
            {
              emailVerified: true,
              signInProvider: 'google.com',
              skipInvitationLinking: true,
            }
          );
          createdSecondUserId = secondUser.id;
          assert.equal(
            secondUser.isPlatformSuperAdmin,
            false,
            'A second Google account must never become Super Admin when a sole owner already exists'
          );
        } finally {
          if (createdSecondUserId !== null) {
            await db.delete(users).where(eq(users.id, createdSecondUserId));
          }
          if (prevAdmins === undefined) delete process.env.PLATFORM_ADMIN_EMAILS;
          else process.env.PLATFORM_ADMIN_EMAILS = prevAdmins;
        }
      }
    }

    // 8. /platform/login UI renders ONLY "Continue with Google" with zero password, Register, Forgot password, or org links
    const loginHtml = renderToStaticMarkup(
      React.createElement(PlatformLoginScreen, {
        onGoogleSignIn: () => {},
        authError: toFriendlyAuthError({ code: 'auth/cancelled-popup-request' }, 'signin'),
      })
    );
    assert.ok(loginHtml.includes('Continue with Google'));
    assert.equal(loginHtml.includes('type="password"'), false);
    assert.equal(loginHtml.includes('Forgot password'), false);
    assert.equal(loginHtml.includes('Register'), false);
    assert.equal(loginHtml.includes('Organisation Sign-In'), false);
    assert.equal(loginHtml.includes('href="/"'), false);
    assert.equal(loginHtml.includes('auth/'), false, 'Login screen must never display raw Firebase codes');
    assert.equal(
      toFriendlyAuthError({ code: 'auth/internal-error', message: 'Firebase: Error (auth/internal-error).' }),
      'Authentication verification service is temporarily unavailable. Please try again shortly.'
    );
  });

  it('resolves global Platform Console keyboard shortcuts and ignores editable inputs', () => {
    // Alt+1 -> Overview, Alt+2 -> Organisations, Alt+3 -> Audit Logs
    assert.deepEqual(
      resolvePlatformShortcut({ key: '1', code: 'Digit1', altKey: true }),
      { type: 'navigate', section: 'overview' }
    );
    assert.deepEqual(
      resolvePlatformShortcut({ key: '2', code: 'Digit2', altKey: true }),
      { type: 'navigate', section: 'organisations' }
    );
    assert.deepEqual(
      resolvePlatformShortcut({ key: '3', code: 'Digit3', altKey: true }),
      { type: 'navigate', section: 'audit_logs' }
    );

    // Works on macOS Option+<digit> where event.key is a composed glyph while event.code is DigitN
    assert.deepEqual(
      resolvePlatformShortcut({ key: '™', code: 'Digit2', altKey: true }),
      { type: 'navigate', section: 'organisations' }
    );

    // Every platform section has a unique shortcut hint
    const hints = new Set(PLATFORM_SECTION_SHORTCUTS.map((s) => s.keyDisplay));
    assert.equal(hints.size, PLATFORM_SECTION_SHORTCUTS.length);
    assert.equal(getPlatformShortcutHint('overview'), 'Alt+1');
    assert.equal(getPlatformShortcutHint('organisations'), 'Alt+2');
    assert.equal(getPlatformShortcutHint('audit_logs'), 'Alt+3');

    // Actions: Alt+R refreshes, ? toggles help, Escape closes open help
    assert.deepEqual(
      resolvePlatformShortcut({ key: 'r', code: 'KeyR', altKey: true }),
      { type: 'refresh' }
    );
    assert.deepEqual(
      resolvePlatformShortcut({ key: '?' }),
      { type: 'toggle_help' }
    );
    assert.deepEqual(
      resolvePlatformShortcut({ key: 'Escape' }, { helpOpen: true }),
      { type: 'close_help' }
    );
    assert.equal(resolvePlatformShortcut({ key: 'Escape' }, { helpOpen: false }), null);

    // Ignores shortcuts inside form inputs, textareas, selects, contentEditable, or when disabled
    assert.equal(
      resolvePlatformShortcut({
        key: '1',
        code: 'Digit1',
        altKey: true,
        target: { tagName: 'INPUT' },
      }),
      null
    );
    assert.equal(
      resolvePlatformShortcut({
        key: '?',
        target: { tagName: 'TEXTAREA' },
      }),
      null
    );
    assert.equal(
      resolvePlatformShortcut({
        key: '3',
        code: 'Digit3',
        altKey: true,
        target: { isContentEditable: true },
      }),
      null
    );
    assert.equal(
      resolvePlatformShortcut(
        { key: '1', code: 'Digit1', altKey: true },
        { disabled: true }
      ),
      null
    );

    // Ignores AltGr / Ctrl+Alt / Meta+Alt conflicts
    assert.equal(
      resolvePlatformShortcut({
        key: '1',
        code: 'Digit1',
        altKey: true,
        ctrlKey: true,
      }),
      null
    );
  });
});


