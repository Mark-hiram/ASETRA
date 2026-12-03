import { Router } from 'express';
import type { Response } from 'express';
import { count, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  assets,
  backgroundJobs,
  branches,
  insurancePolicies,
  notifications,
  offlineSyncOperations,
  organisationMemberships,
  organisations,
  platformSettings,
  serviceContracts,
  users,
  warranties,
  workOrders,
} from '../../db/schema.ts';
import {
  getPlatformSettings,
  recordAuditLog,
  recordBackgroundJob,
} from '../../db/queries.ts';
import {
  requireAuth,
  requirePlatformSuperAdmin,
} from '../../middleware/auth.ts';
import type { AuthRequest } from '../../middleware/auth.ts';
import {
  ORGANISATION_STATUSES,
  SUBSCRIPTION_PLANS,
  getTodayIsoDate,
} from '../../shared/asetra.ts';

const orgStatusValues = ORGANISATION_STATUSES.map((s) => s.value) as [string, ...string[]];
const planValues = SUBSCRIPTION_PLANS.map((p) => p.value) as [string, ...string[]];

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return true;
  }

  // Require at least one dot for public DNS hostnames or IPv4 addresses
  if (!host.includes('.') && !host.includes(':')) {
    return true;
  }

  // IPv4 private / link-local / loopback / CGNAT / metadata checks
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const [a, b, c, d] = ipv4Match.slice(1).map(Number);
    if ([a, b, c, d].some((oct) => oct < 0 || oct > 255)) return true;
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
  }

  // IPv6 loopback / ULA / link-local / v4-mapped checks
  if (host.includes(':')) {
    if (
      host === '::1' ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe80') ||
      host.startsWith('::ffff:')
    ) {
      return true;
    }
  }

  return false;
}

export function isSafePublicWebhookUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    if (parsed.username || parsed.password) return false;
    if (isPrivateOrLoopbackHost(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

const updatePlatformOrgSchema = z
  .object({
    status: z.enum(orgStatusValues).optional(),
    suspensionReason: z.string().trim().max(300).optional(),
    subscriptionPlan: z.enum(planValues).optional(),
    maxAssetsLimit: z.number().int().min(1).max(10000000).nullable().optional(),
    maxUsersLimit: z.number().int().min(1).max(1000000).nullable().optional(),
  })
  .strict();

const updatePlatformSettingsSchema = z
  .object({
    maintenanceMode: z.boolean().optional(),
    allowPublicOrgRegistration: z.boolean().optional(),
    defaultSubscriptionPlan: z.enum(planValues).optional(),
    supportEmail: z.string().trim().email('Valid support email required').or(z.literal('')).optional(),
    platformNotice: z.string().trim().max(500).optional(),
    webhookUrl: z
      .string()
      .trim()
      .max(500)
      .refine((v) => isSafePublicWebhookUrl(v), {
        message: 'Webhook URL must be a valid public HTTP/HTTPS endpoint and cannot target private or loopback addresses.',
      })
      .optional(),
  })
  .strict();

const runJobSchema = z
  .object({
    jobType: z.enum(['expiry_scan', 'health_check']).default('expiry_scan'),
    testWebhook: z.boolean().default(false),
  })
  .strict();

function sendZodError(res: Response, parsedError: z.ZodError) {
  const first = parsedError.issues[0];
  res.status(400).json({
    error: first ? `${first.path.join('.') || 'Input'}: ${first.message}` : 'Invalid request payload.',
    issues: parsedError.issues,
  });
}

export interface PlatformRouterDeps {
  requireAuthMiddleware: typeof requireAuth;
  requirePlatformSuperAdminMiddleware: typeof requirePlatformSuperAdmin;
  recordAuditLog: typeof recordAuditLog;
  recordBackgroundJob: typeof recordBackgroundJob;
  getPlatformOverviewData: () => Promise<{
    allOrgs: Array<typeof organisations.$inferSelect>;
    totalUsers: number;
    totalAssets: number;
    totalWorkOrders: number;
    totalOfflineSyncOps: number;
    databaseLatencyMs: number;
    databaseStatus: 'healthy' | 'degraded';
    settings: typeof platformSettings.$inferSelect;
    recentJobs: Array<typeof backgroundJobs.$inferSelect>;
  }>;
  listPlatformOrganisationsData: () => Promise<
    Array<{
      organisation: typeof organisations.$inferSelect;
      assetsCount: number;
      membersCount: number;
      branchesCount: number;
      openWorkOrdersCount: number;
      totalAssetValue: number;
    }>
  >;
  updatePlatformOrganisation: (
    organisationId: number,
    updates: Record<string, unknown>
  ) => Promise<typeof organisations.$inferSelect | null>;
  updatePlatformSettings: (
    userId: number,
    updates: Record<string, unknown>
  ) => Promise<typeof platformSettings.$inferSelect>;
  runExpiryScan: () => Promise<{
    expiringWarranties: number;
    expiringContracts: number;
    expiringPolicies: number;
    notificationsCreated: number;
  }>;
  dispatchWebhook: (url: string, payload: Record<string, unknown>) => Promise<{ ok: boolean; status?: number; message: string }>;
}

const defaultPlatformDeps: PlatformRouterDeps = {
  requireAuthMiddleware: requireAuth,
  requirePlatformSuperAdminMiddleware: requirePlatformSuperAdmin,
  recordAuditLog,
  recordBackgroundJob,

  async getPlatformOverviewData() {
    const start = Date.now();
    let databaseStatus: 'healthy' | 'degraded' = 'healthy';
    try {
      await db.execute(sql`SELECT 1`);
    } catch {
      databaseStatus = 'degraded';
    }
    const databaseLatencyMs = Date.now() - start;

    const [
      allOrgs,
      [{ totalUsers }],
      [{ totalAssets }],
      [{ totalWorkOrders }],
      [{ totalOfflineSyncOps }],
      settings,
      recentJobs,
    ] = await Promise.all([
      db.select().from(organisations).orderBy(organisations.name),
      db.select({ totalUsers: count() }).from(users),
      db.select({ totalAssets: count() }).from(assets),
      db.select({ totalWorkOrders: count() }).from(workOrders),
      db.select({ totalOfflineSyncOps: count() }).from(offlineSyncOperations),
      getPlatformSettings(),
      db.select().from(backgroundJobs).orderBy(desc(backgroundJobs.createdAt)).limit(20),
    ]);

    return {
      allOrgs,
      totalUsers: Number(totalUsers),
      totalAssets: Number(totalAssets),
      totalWorkOrders: Number(totalWorkOrders),
      totalOfflineSyncOps: Number(totalOfflineSyncOps),
      databaseLatencyMs,
      databaseStatus,
      settings,
      recentJobs,
    };
  },

  async listPlatformOrganisationsData() {
    const [allOrgs, allAssets, allMembers, allBranches, allWos] = await Promise.all([
      db.select().from(organisations).orderBy(organisations.name),
      db
        .select({
          organisationId: assets.organisationId,
          purchaseCost: assets.purchaseCost,
        })
        .from(assets),
      db
        .select({
          organisationId: organisationMemberships.organisationId,
        })
        .from(organisationMemberships),
      db
        .select({
          organisationId: branches.organisationId,
        })
        .from(branches),
      db
        .select({
          organisationId: workOrders.organisationId,
          status: workOrders.status,
        })
        .from(workOrders),
    ]);

    return allOrgs.map((org) => {
      const orgAssets = allAssets.filter((a) => a.organisationId === org.id);
      const totalAssetValue = orgAssets.reduce((sum, a) => sum + (Number(a.purchaseCost) || 0), 0);
      const membersCount = allMembers.filter((m) => m.organisationId === org.id).length;
      const branchesCount = allBranches.filter((b) => b.organisationId === org.id).length;
      const openWorkOrdersCount = allWos.filter(
        (w) => w.organisationId === org.id && !['completed', 'closed', 'cancelled'].includes(w.status)
      ).length;

      return {
        organisation: org,
        assetsCount: orgAssets.length,
        membersCount,
        branchesCount,
        openWorkOrdersCount,
        totalAssetValue: Number(totalAssetValue.toFixed(2)),
      };
    });
  },

  async updatePlatformOrganisation(organisationId, updates) {
    const [updated] = await db
      .update(organisations)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(organisations.id, organisationId))
      .returning();
    return updated ?? null;
  },

  async updatePlatformSettings(userId, updates) {
    await getPlatformSettings();
    const [updated] = await db
      .update(platformSettings)
      .set({ ...updates, updatedByUserId: userId, updatedAt: new Date() })
      .where(eq(platformSettings.settingKey, 'default'))
      .returning();
    return updated;
  },

  async runExpiryScan() {
    const todayStr = getTodayIsoDate();
    const horizon = new Date();
    horizon.setUTCDate(horizon.getUTCDate() + 30);
    const horizonStr = horizon.toISOString().slice(0, 10);

    const [allWarranties, allContracts, allPolicies] = await Promise.all([
      db.select().from(warranties).where(eq(warranties.status, 'active')),
      db.select().from(serviceContracts).where(eq(serviceContracts.status, 'active')),
      db.select().from(insurancePolicies).where(eq(insurancePolicies.status, 'active')),
    ]);

    const expWarranties = allWarranties.filter(
      (w) => w.expiryDate && w.expiryDate >= todayStr && w.expiryDate <= horizonStr
    );
    const expContracts = allContracts.filter(
      (c) => c.renewalDate && c.renewalDate >= todayStr && c.renewalDate <= horizonStr
    );
    const expPolicies = allPolicies.filter(
      (p) => p.expiryDate && p.expiryDate >= todayStr && p.expiryDate <= horizonStr
    );

    const orgAlertCounts = new Map<number, { warranties: number; contracts: number; policies: number }>();
    const bump = (orgId: number, key: 'warranties' | 'contracts' | 'policies') => {
      const current = orgAlertCounts.get(orgId) || { warranties: 0, contracts: 0, policies: 0 };
      current[key] += 1;
      orgAlertCounts.set(orgId, current);
    };

    for (const w of expWarranties) bump(w.organisationId, 'warranties');
    for (const c of expContracts) bump(c.organisationId, 'contracts');
    for (const p of expPolicies) bump(p.organisationId, 'policies');

    let notificationsCreated = 0;
    for (const [orgId, counts] of orgAlertCounts.entries()) {
      const parts: string[] = [];
      if (counts.warranties > 0) parts.push(`${counts.warranties} warranty(ies)`);
      if (counts.contracts > 0) parts.push(`${counts.contracts} service contract(s)`);
      if (counts.policies > 0) parts.push(`${counts.policies} insurance policy(ies)`);
      if (parts.length === 0) continue;

      await db.insert(notifications).values({
        organisationId: orgId,
        recipientRole: 'organisation_admin',
        category: 'coverage_expiry',
        title: 'Upcoming Financial Coverage Expiries (30 Days)',
        message: `Platform scan identified ${parts.join(', ')} expiring within 30 days.`,
        entityType: 'finance_overview',
        entityId: String(orgId),
      });
      notificationsCreated += 1;
    }

    return {
      expiringWarranties: expWarranties.length,
      expiringContracts: expContracts.length,
      expiringPolicies: expPolicies.length,
      notificationsCreated,
    };
  },

  async dispatchWebhook(url, payload) {
    if (!url || !isSafePublicWebhookUrl(url)) {
      return { ok: false, message: 'Blocked unsafe or empty webhook URL.' };
    }
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'ASETRA-Platform/1.0' },
        body: JSON.stringify(payload),
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      });
      return {
        ok: res.ok,
        status: res.status,
        message: res.ok ? `Delivered (HTTP ${res.status})` : `Target returned HTTP ${res.status}`,
      };
    } catch (err: any) {
      return { ok: false, message: err?.message || 'Webhook delivery failed' };
    }
  },
};

export function createPlatformRouter(overrides: Partial<PlatformRouterDeps> = {}) {
  const deps: PlatformRouterDeps = { ...defaultPlatformDeps, ...overrides };
  const authGuard = deps.requireAuthMiddleware;
  const superAdminGuard = deps.requirePlatformSuperAdminMiddleware;
  const router = Router();

  router.use(authGuard, superAdminGuard);

  router.get('/overview', async (_req: AuthRequest, res: Response) => {
    try {
      const data = await deps.getPlatformOverviewData();
      const planBreakdown: Record<string, number> = {};
      let activeOrganisations = 0;
      let suspendedOrganisations = 0;
      let onboardingOrganisations = 0;

      for (const org of data.allOrgs) {
        const plan = org.subscriptionPlan || 'starter';
        planBreakdown[plan] = (planBreakdown[plan] || 0) + 1;
        if (org.status === 'suspended') suspendedOrganisations += 1;
        else if (org.status === 'onboarding') onboardingOrganisations += 1;
        else activeOrganisations += 1;
      }

      const firebaseAdminConfigured = Boolean(
        process.env.FIREBASE_PROJECT_ID ||
          process.env.GOOGLE_CLOUD_PROJECT ||
          process.env.GCLOUD_PROJECT
      );

      res.json({
        stats: {
          totalOrganisations: data.allOrgs.length,
          activeOrganisations,
          suspendedOrganisations,
          onboardingOrganisations,
          totalUsers: data.totalUsers,
          totalAssets: data.totalAssets,
          totalWorkOrders: data.totalWorkOrders,
          totalOfflineSyncOps: data.totalOfflineSyncOps,
          planBreakdown,
        },
        health: {
          databaseStatus: data.databaseStatus,
          databaseLatencyMs: data.databaseLatencyMs,
          firebaseAdminConfigured,
          serverTimestamp: new Date().toISOString(),
          nodeVersion: process.version,
        },
        settings: data.settings,
        recentJobs: data.recentJobs,
      });
    } catch (error) {
      console.error('Platform overview load failed:', error);
      res.status(500).json({ error: 'Failed to load platform overview.' });
    }
  });

  router.get('/organisations', async (_req: AuthRequest, res: Response) => {
    try {
      const items = await deps.listPlatformOrganisationsData();
      res.json({ organisations: items });
    } catch (error) {
      console.error('Platform organisations load failed:', error);
      res.status(500).json({ error: 'Failed to load platform organisations.' });
    }
  });

  router.patch('/organisations/:id', async (req: AuthRequest, res: Response) => {
    const orgId = Number(req.params.id);
    if (!Number.isInteger(orgId) || orgId <= 0) {
      res.status(400).json({ error: 'Invalid organisation ID.' });
      return;
    }

    const parsed = updatePlatformOrgSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }

    const updates: Record<string, unknown> = { ...parsed.data };
    if (parsed.data.status === 'active' && parsed.data.suspensionReason === undefined) {
      updates.suspensionReason = '';
    }

    try {
      const updated = await deps.updatePlatformOrganisation(orgId, updates);
      if (!updated) {
        res.status(404).json({ error: 'Organisation not found.' });
        return;
      }

      await deps.recordAuditLog({
        organisationId: orgId,
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        action: 'platform.organisation_updated',
        entityType: 'organisation',
        entityId: String(orgId),
        summary: `Platform admin updated "${updated.name}": status=${updated.status}, plan=${updated.subscriptionPlan}`,
      });

      res.json({ organisation: updated });
    } catch (error) {
      console.error('Platform organisation update failed:', error);
      res.status(500).json({ error: 'Failed to update organisation governance settings.' });
    }
  });

  router.patch('/settings', async (req: AuthRequest, res: Response) => {
    const parsed = updatePlatformSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }

    try {
      const updated = await deps.updatePlatformSettings(req.authUser!.id, parsed.data);

      await deps.recordAuditLog({
        organisationId: null,
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        action: 'platform.settings_updated',
        entityType: 'platform_settings',
        entityId: String(updated.id),
        summary: `Updated platform settings (maintenanceMode=${updated.maintenanceMode}, publicRegistration=${updated.allowPublicOrgRegistration})`,
      });

      res.json({ settings: updated });
    } catch (error) {
      console.error('Platform settings update failed:', error);
      res.status(500).json({ error: 'Failed to update platform settings.' });
    }
  });

  router.post('/jobs/run', async (req: AuthRequest, res: Response) => {
    const parsed = runJobSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }

    const started = Date.now();
    const actorName = req.authUser!.fullName || req.authUser!.email;

    try {
      const overview = await deps.getPlatformOverviewData();
      let summary = '';
      let itemsProcessed = 0;
      let status: 'completed' | 'warning' | 'failed' = 'completed';

      if (parsed.data.jobType === 'expiry_scan') {
        const scan = await deps.runExpiryScan();
        itemsProcessed =
          scan.expiringWarranties + scan.expiringContracts + scan.expiringPolicies;
        summary = `30-day expiry scan found ${scan.expiringWarranties} warranties, ${scan.expiringContracts} contracts, ${scan.expiringPolicies} policies; created ${scan.notificationsCreated} admin notice(s).`;
      } else {
        itemsProcessed = overview.allOrgs.length;
        status = overview.databaseStatus === 'healthy' ? 'completed' : 'warning';
        summary = `Platform health check: DB ${overview.databaseStatus} (${overview.databaseLatencyMs}ms), ${overview.allOrgs.length} organisations monitored.`;
      }

      let webhookDispatched: { ok: boolean; status?: number; message: string } | null = null;
      if (parsed.data.testWebhook && overview.settings.webhookUrl) {
        webhookDispatched = await deps.dispatchWebhook(overview.settings.webhookUrl, {
          event: `asetra.${parsed.data.jobType}`,
          timestamp: new Date().toISOString(),
          summary,
        });
        summary += ` Webhook: ${webhookDispatched.message}.`;
        if (!webhookDispatched.ok && status === 'completed') {
          status = 'warning';
        }
      }

      const job = await deps.recordBackgroundJob({
        organisationId: null,
        jobType: parsed.data.jobType,
        status,
        itemsProcessed,
        summary,
        triggeredByUserId: req.authUser!.id,
        triggeredByName: actorName,
        durationMs: Date.now() - started,
      });

      await deps.recordAuditLog({
        organisationId: null,
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        action: `platform.job_${parsed.data.jobType}`,
        entityType: 'background_job',
        entityId: String(job?.id ?? '0'),
        summary,
      });

      res.json({ job, webhookDispatched });
    } catch (error) {
      console.error('Platform job failed:', error);
      res.status(500).json({ error: 'Failed to execute platform job.' });
    }
  });

  return router;
}

export const platformRouter = createPlatformRouter();
