import { Router } from 'express';
import type { Response } from 'express';
import { and, count, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  assets,
  auditLogs,
  backgroundJobs,
  branches,
  faultReports,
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
  getRecoveryConfigurationStatus,
  recordAuditLog,
  recordBackgroundJob,
  transferPlatformOwnership,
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
import { getPlatformTelemetrySnapshot } from '../platformTelemetry.ts';
import type { ApiTelemetrySnapshot } from '../platformTelemetry.ts';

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

  if (!host.includes('.') && !host.includes(':')) {
    return true;
  }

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
        message:
          'Webhook URL must be a valid public HTTP/HTTPS endpoint and cannot target private or loopback addresses.',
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

const transferOwnershipSchema = z
  .object({
    targetUserId: z.number().int().positive(),
    confirmTargetEmail: z.string().trim().email('Valid confirmation email is required'),
    confirmationPhrase: z.literal('TRANSFER PLATFORM OWNERSHIP'),
    reason: z.string().trim().min(8, 'Audit reason must be at least 8 characters').max(300),
  })
  .strict();

const broadcastNotificationSchema = z
  .object({
    title: z.string().trim().min(3, 'Title is required').max(140),
    message: z.string().trim().min(5, 'Message is required').max(600),
    category: z.enum(['platform_advisory', 'security_alert', 'maintenance_notice']).default('platform_advisory'),
    targetScope: z.enum(['all_active_orgs', 'single_org']).default('all_active_orgs'),
    organisationId: z.number().int().positive().optional(),
  })
  .strict()
  .refine(
    (data) => data.targetScope !== 'single_org' || typeof data.organisationId === 'number',
    { message: 'Target organisation is required for single-organisation broadcasts.', path: ['organisationId'] }
  );

function sendZodError(res: Response, parsedError: z.ZodError) {
  const first = parsedError.issues[0];
  res.status(400).json({
    error: first ? `${first.path.join('.') || 'Input'}: ${first.message}` : 'Invalid request payload.',
    issues: parsedError.issues,
  });
}

function getEffectivePlanLimits(plan: string, customAssets: number | null, customUsers: number | null) {
  const defaultAssetCap = plan === 'enterprise' ? null : plan === 'professional' ? 10000 : 500;
  const defaultUserCap = plan === 'enterprise' ? null : plan === 'professional' ? 100 : 10;
  return {
    assetLimit: customAssets ?? defaultAssetCap,
    userLimit: customUsers ?? defaultUserCap,
  };
}

function toMonthKey(dateValue: Date | string | null | undefined): string | null {
  if (!dateValue) return null;
  const parsed = dateValue instanceof Date ? dateValue : new Date(dateValue);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 7);
}

function buildGrowthTrendBuckets(input: {
  orgDates: Array<Date | string>;
  userDates: Array<Date | string>;
  assetDates: Array<Date | string>;
}) {
  const now = new Date();
  const months: string[] = [];
  for (let i = 5; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    months.push(d.toISOString().slice(0, 7));
  }

  const bucketMap = new Map<string, { month: string; organisations: number; users: number; assets: number }>();
  for (const m of months) {
    bucketMap.set(m, { month: m, organisations: 0, users: 0, assets: 0 });
  }

  for (const dt of input.orgDates) {
    const key = toMonthKey(dt);
    if (key && bucketMap.has(key)) bucketMap.get(key)!.organisations += 1;
  }
  for (const dt of input.userDates) {
    const key = toMonthKey(dt);
    if (key && bucketMap.has(key)) bucketMap.get(key)!.users += 1;
  }
  for (const dt of input.assetDates) {
    const key = toMonthKey(dt);
    if (key && bucketMap.has(key)) bucketMap.get(key)!.assets += 1;
  }

  return Array.from(bucketMap.values());
}

export interface PlatformOverviewBaseData {
  allOrgs: Array<typeof organisations.$inferSelect>;
  totalUsers: number;
  totalAssets: number;
  totalWorkOrders: number;
  totalOfflineSyncOps: number;
  databaseLatencyMs: number;
  databaseStatus: 'healthy' | 'degraded';
  settings: typeof platformSettings.$inferSelect;
  recentJobs: Array<typeof backgroundJobs.$inferSelect>;
}

export interface PlatformAlertItem {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  category: string;
  title: string;
  detail: string;
  targetSection:
    | 'organisations'
    | 'security'
    | 'infrastructure'
    | 'jobs'
    | 'notifications'
    | 'settings';
}

export interface PlatformActivityItem {
  id: string;
  source: 'audit' | 'job';
  action: string;
  summary: string;
  actor: string;
  organisationId: number | null;
  organisationName: string | null;
  severity: 'info' | 'warning' | 'critical';
  createdAt: string;
}

export interface PlatformRouterDeps {
  requireAuthMiddleware: typeof requireAuth;
  requirePlatformSuperAdminMiddleware: typeof requirePlatformSuperAdmin;
  recordAuditLog: typeof recordAuditLog;
  recordBackgroundJob: typeof recordBackgroundJob;
  getPlatformOverviewData: () => Promise<PlatformOverviewBaseData>;
  getOverviewAnalytics: (base: PlatformOverviewBaseData) => Promise<{
    growthTrend: Array<{ month: string; organisations: number; users: number; assets: number }>;
    activityFeed: PlatformActivityItem[];
    criticalAlerts: PlatformAlertItem[];
  }>;
  listPlatformOrganisationsData: () => Promise<
    Array<{
      organisation: typeof organisations.$inferSelect;
      assetsCount: number;
      membersCount: number;
      branchesCount: number;
      openWorkOrdersCount: number;
      totalAssetValue: number;
      adminCount?: number;
      activeMembersCount?: number;
      invitedMembersCount?: number;
      suspendedMembersCount?: number;
      lastActivityAt?: string | null;
      healthIndicator?: 'healthy' | 'attention' | 'suspended';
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
  dispatchWebhook: (
    url: string,
    payload: Record<string, unknown>
  ) => Promise<{ ok: boolean; status?: number; message: string }>;
  listPlatformUsersData: () => Promise<{
    users: Array<{
      id: number;
      uid: string;
      email: string;
      fullName: string;
      avatarUrl: string;
      isPlatformSuperAdmin: boolean;
      createdAt: string;
      updatedAt: string;
      memberships: Array<{
        membershipId: number;
        organisationId: number;
        organisationName: string;
        organisationStatus: string;
        role: string;
        status: string;
        invitedEmail: string;
        createdAt: string;
      }>;
    }>;
    summary: {
      totalUsers: number;
      superAdminCount: number;
      orgAdminCount: number;
      activeMemberships: number;
      invitedMemberships: number;
      suspendedMemberships: number;
      unassignedUsersCount: number;
      roleDistribution: Record<string, number>;
      singleOwnerEnforced?: boolean;
      recoveryStatus?: {
        recoveryEmailConfigured: boolean;
        recoveryCodeConfigured: boolean;
        bootstrapEmailConfigured: boolean;
      };
    };
  }>;
  transferPlatformOwnership: typeof transferPlatformOwnership;
  updatePlatformUserSuperAdmin: (
    targetUserId: number,
    isPlatformSuperAdmin: boolean
  ) => Promise<{ status: 'ok'; user: typeof users.$inferSelect } | { status: 'not_found' } | { status: 'last_super_admin' }>;
  getPlatformSecurityData: () => Promise<{
    auditLogs: Array<{
      id: number;
      organisationId: number | null;
      organisationName: string | null;
      actorUserId: number | null;
      actorEmail: string;
      action: string;
      entityType: string;
      entityId: string;
      summary: string;
      createdAt: string;
    }>;
    syncAnomalies: Array<{
      id: number;
      organisationId: number;
      organisationName: string | null;
      userId: number;
      operationId: string;
      operationType: string;
      status: string;
      summary: string;
      createdAt: string;
    }>;
    orgSecurityPosture: Array<{
      organisationId: number;
      organisationName: string;
      status: string;
      activeMembers: number;
      invitedMembers: number;
      suspendedMembers: number;
      adminCount: number;
      rejectedSyncOps: number;
      lastAuditAt: string | null;
      flags: string[];
    }>;
    controls: {
      firebaseTokenRevocationChecked: boolean;
      verifiedEmailRequiredForInvites: boolean;
      ssrfWebhookGuardEnabled: boolean;
      orgIsolationEnforced: boolean;
      platformAdminEmailsConfigured: boolean;
      singleOwnerEnforced?: boolean;
      soleOwnerCount?: number;
    };
  }>;
  getPlatformInfrastructureData: () => Promise<{
    database: {
      status: 'healthy' | 'degraded';
      latencyMs: number;
      engine: string;
      version: string | null;
      databaseSizeBytes: number | null;
      activeConnections: number | null;
      tableCounts: Array<{ table: string; count: number }>;
    };
    api: ApiTelemetrySnapshot;
    runtime: {
      nodeVersion: string;
      platform: string;
      arch: string;
      pid: number;
      memoryRssMb: number;
      heapUsedMb: number;
      heapTotalMb: number;
      serverTimestamp: string;
    };
    backups: {
      configured: boolean;
      provider: string;
      statusLabel: string;
      note: string;
    };
    recentJobs: Array<typeof backgroundJobs.$inferSelect>;
  }>;
  getPlatformIntegrationsData: () => Promise<{
    firebase: {
      configured: boolean;
      projectId: string | null;
      checkRevokedEnabled: boolean;
    };
    webhook: {
      url: string;
      configured: boolean;
      ssrfGuardActive: boolean;
      allowedProtocols: string[];
    };
    offlineSync: {
      totalOps: number;
      appliedOps: number;
      conflictOps: number;
      rejectedOps: number;
      recentOps: Array<{
        id: number;
        organisationId: number;
        organisationName: string | null;
        operationId: string;
        operationType: string;
        status: string;
        summary: string;
        createdAt: string;
      }>;
    };
    endpoints: Array<{
      path: string;
      scope: string;
      description: string;
      status: 'mounted';
    }>;
  }>;
  getPlatformNotificationsData: () => Promise<{
    settings: typeof platformSettings.$inferSelect;
    recentNotifications: Array<{
      id: number;
      organisationId: number;
      organisationName: string | null;
      recipientRole: string;
      category: string;
      title: string;
      message: string;
      entityType: string;
      entityId: string;
      isRead: boolean;
      createdAt: string;
    }>;
    summary: {
      total: number;
      unread: number;
      byCategory: Record<string, number>;
    };
  }>;
  broadcastPlatformNotification: (input: {
    title: string;
    message: string;
    category: string;
    targetScope: 'all_active_orgs' | 'single_org';
    organisationId?: number;
  }) => Promise<{ createdCount: number; targetOrgNames: string[] }>;
}

const defaultPlatformDeps: PlatformRouterDeps = {
  requireAuthMiddleware: requireAuth,
  requirePlatformSuperAdminMiddleware: requirePlatformSuperAdmin,
  recordAuditLog,
  recordBackgroundJob,
  transferPlatformOwnership,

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

  async getOverviewAnalytics(base) {
    const [
      userDatesRows,
      assetDatesRows,
      recentAudits,
      membersRows,
      assetCountsRows,
      syncRejectsRows,
    ] = await Promise.all([
      db.select({ createdAt: users.createdAt }).from(users),
      db.select({ createdAt: assets.createdAt }).from(assets),
      db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(20),
      db
        .select({
          organisationId: organisationMemberships.organisationId,
          role: organisationMemberships.role,
          status: organisationMemberships.status,
        })
        .from(organisationMemberships),
      db
        .select({
          organisationId: assets.organisationId,
          cnt: count(),
        })
        .from(assets)
        .groupBy(assets.organisationId),
      db
        .select({
          id: offlineSyncOperations.id,
          status: offlineSyncOperations.status,
        })
        .from(offlineSyncOperations)
        .where(inArray(offlineSyncOperations.status, ['conflict', 'rejected'])),
    ]);

    const orgMap = new Map<number, string>();
    for (const o of base.allOrgs) orgMap.set(o.id, o.name);

    const growthTrend = buildGrowthTrendBuckets({
      orgDates: base.allOrgs.map((o) => o.createdAt),
      userDates: userDatesRows.map((u) => u.createdAt),
      assetDates: assetDatesRows.map((a) => a.createdAt),
    });

    const auditItems: PlatformActivityItem[] = recentAudits.map((row) => ({
      id: `audit-${row.id}`,
      source: 'audit',
      action: row.action,
      summary: row.summary,
      actor: row.actorEmail || 'System',
      organisationId: row.organisationId ?? null,
      organisationName: row.organisationId ? orgMap.get(row.organisationId) ?? `Org #${row.organisationId}` : 'Platform',
      severity:
        row.action.includes('suspended') || row.action.includes('privilege')
          ? 'warning'
          : 'info',
      createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
    }));

    const jobItems: PlatformActivityItem[] = base.recentJobs.slice(0, 10).map((job) => ({
      id: `job-${job.id}`,
      source: 'job',
      action: `job.${job.jobType}`,
      summary: job.summary,
      actor: job.triggeredByName || 'System',
      organisationId: job.organisationId ?? null,
      organisationName: job.organisationId
        ? orgMap.get(job.organisationId) ?? `Org #${job.organisationId}`
        : 'Platform',
      severity:
        job.status === 'failed' ? 'critical' : job.status === 'warning' ? 'warning' : 'info',
      createdAt: job.createdAt instanceof Date ? job.createdAt.toISOString() : String(job.createdAt),
    }));

    const activityFeed = [...auditItems, ...jobItems]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 20);

    const criticalAlerts: PlatformAlertItem[] = [];

    if (base.databaseStatus !== 'healthy') {
      criticalAlerts.push({
        id: 'db-degraded',
        severity: 'critical',
        category: 'Infrastructure',
        title: 'PostgreSQL Health Degraded',
        detail: `Database health check returned degraded status (${base.databaseLatencyMs} ms).`,
        targetSection: 'infrastructure',
      });
    }

    if (base.settings.maintenanceMode) {
      criticalAlerts.push({
        id: 'maintenance-mode',
        severity: 'warning',
        category: 'Availability',
        title: 'Maintenance Mode Enabled',
        detail: base.settings.platformNotice || 'Global maintenance advisory banner is active for tenants.',
        targetSection: 'settings',
      });
    }

    const suspendedOrgs = base.allOrgs.filter((o) => o.status === 'suspended');
    if (suspendedOrgs.length > 0) {
      criticalAlerts.push({
        id: 'suspended-orgs',
        severity: 'warning',
        category: 'Governance',
        title: `${suspendedOrgs.length} Organisation(s) Suspended`,
        detail: suspendedOrgs.map((o) => o.name).slice(0, 3).join(', '),
        targetSection: 'organisations',
      });
    }

    const assetCountByOrg = new Map<number, number>();
    for (const r of assetCountsRows) {
      assetCountByOrg.set(r.organisationId, Number(r.cnt));
    }

    const quotaPressureOrgs: string[] = [];
    const zeroAdminOrgs: string[] = [];
    for (const org of base.allOrgs) {
      const orgMembers = membersRows.filter((m) => m.organisationId === org.id);
      const activeAdmins = orgMembers.filter(
        (m) => m.status === 'active' && m.role === 'organisation_admin'
      );
      if (org.status !== 'suspended' && activeAdmins.length === 0) {
        zeroAdminOrgs.push(org.name);
      }

      const limits = getEffectivePlanLimits(
        org.subscriptionPlan,
        org.maxAssetsLimit,
        org.maxUsersLimit
      );
      const aCount = assetCountByOrg.get(org.id) ?? 0;
      const mCount = orgMembers.length;
      if (
        (limits.assetLimit !== null && aCount / limits.assetLimit >= 0.85) ||
        (limits.userLimit !== null && mCount / limits.userLimit >= 0.85)
      ) {
        quotaPressureOrgs.push(org.name);
      }
    }

    if (zeroAdminOrgs.length > 0) {
      criticalAlerts.push({
        id: 'zero-admin-orgs',
        severity: 'critical',
        category: 'Access Governance',
        title: `${zeroAdminOrgs.length} Active Org(s) Without Admin`,
        detail: zeroAdminOrgs.slice(0, 3).join(', '),
        targetSection: 'security',
      });
    }

    if (quotaPressureOrgs.length > 0) {
      criticalAlerts.push({
        id: 'quota-pressure',
        severity: 'warning',
        category: 'Subscriptions',
        title: `${quotaPressureOrgs.length} Tenant(s) Above 85% Quota`,
        detail: quotaPressureOrgs.slice(0, 3).join(', '),
        targetSection: 'organisations',
      });
    }

    const failedJobs = base.recentJobs.filter((j) => j.status === 'failed' || j.status === 'warning');
    if (failedJobs.length > 0) {
      criticalAlerts.push({
        id: 'job-warnings',
        severity: failedJobs.some((j) => j.status === 'failed') ? 'critical' : 'warning',
        category: 'Background Jobs',
        title: `${failedJobs.length} Recent Job Warning/Failure(s)`,
        detail: failedJobs[0].summary,
        targetSection: 'jobs',
      });
    }

    if (syncRejectsRows.length > 0) {
      criticalAlerts.push({
        id: 'sync-anomalies',
        severity: 'warning',
        category: 'Offline Sync',
        title: `${syncRejectsRows.length} Sync Conflict / Rejected Op(s)`,
        detail: 'Review rejected or conflicted mobile sync mutations in Security Centre.',
        targetSection: 'security',
      });
    }

    return { growthTrend, activityFeed, criticalAlerts };
  },

  async listPlatformOrganisationsData() {
    const [allOrgs, allAssets, allMembers, allBranches, allWos, latestAudits] = await Promise.all([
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
          role: organisationMemberships.role,
          status: organisationMemberships.status,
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
      db
        .select({
          organisationId: auditLogs.organisationId,
          lastCreatedAt: sql<string>`MAX(${auditLogs.createdAt})`,
        })
        .from(auditLogs)
        .groupBy(auditLogs.organisationId),
    ]);

    const auditMap = new Map<number, string>();
    for (const row of latestAudits) {
      if (row.organisationId && row.lastCreatedAt) {
        auditMap.set(row.organisationId, new Date(row.lastCreatedAt).toISOString());
      }
    }

    return allOrgs.map((org) => {
      const orgAssets = allAssets.filter((a) => a.organisationId === org.id);
      const totalAssetValue = orgAssets.reduce((sum, a) => sum + (Number(a.purchaseCost) || 0), 0);
      const orgMembers = allMembers.filter((m) => m.organisationId === org.id);
      const membersCount = orgMembers.length;
      const activeMembersCount = orgMembers.filter((m) => m.status === 'active').length;
      const invitedMembersCount = orgMembers.filter((m) => m.status === 'invited').length;
      const suspendedMembersCount = orgMembers.filter((m) => m.status === 'suspended').length;
      const adminCount = orgMembers.filter(
        (m) => m.status === 'active' && m.role === 'organisation_admin'
      ).length;
      const branchesCount = allBranches.filter((b) => b.organisationId === org.id).length;
      const openWorkOrdersCount = allWos.filter(
        (w) => w.organisationId === org.id && !['completed', 'closed', 'cancelled'].includes(w.status)
      ).length;

      const limits = getEffectivePlanLimits(
        org.subscriptionPlan,
        org.maxAssetsLimit,
        org.maxUsersLimit
      );
      const overAssetWarn = limits.assetLimit !== null && orgAssets.length / limits.assetLimit >= 0.85;
      const overUserWarn = limits.userLimit !== null && membersCount / limits.userLimit >= 0.85;

      let healthIndicator: 'healthy' | 'attention' | 'suspended' = 'healthy';
      if (org.status === 'suspended') {
        healthIndicator = 'suspended';
      } else if (adminCount === 0 || overAssetWarn || overUserWarn || org.status === 'onboarding') {
        healthIndicator = 'attention';
      }

      return {
        organisation: org,
        assetsCount: orgAssets.length,
        membersCount,
        branchesCount,
        openWorkOrdersCount,
        totalAssetValue: Number(totalAssetValue.toFixed(2)),
        adminCount,
        activeMembersCount,
        invitedMembersCount,
        suspendedMembersCount,
        lastActivityAt: auditMap.get(org.id) ?? null,
        healthIndicator,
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

  async listPlatformUsersData() {
    const [allUsers, allMemberships, allOrgs] = await Promise.all([
      db.select().from(users).orderBy(desc(users.createdAt)),
      db.select().from(organisationMemberships).orderBy(organisationMemberships.createdAt),
      db.select().from(organisations),
    ]);

    const orgMap = new Map<number, typeof organisations.$inferSelect>();
    for (const o of allOrgs) orgMap.set(o.id, o);

    const roleDistribution: Record<string, number> = {};
    let activeMemberships = 0;
    let invitedMemberships = 0;
    let suspendedMemberships = 0;
    let orgAdminCount = 0;

    for (const m of allMemberships) {
      roleDistribution[m.role] = (roleDistribution[m.role] || 0) + 1;
      if (m.status === 'active') activeMemberships += 1;
      else if (m.status === 'invited') invitedMemberships += 1;
      else if (m.status === 'suspended') suspendedMemberships += 1;
      if (m.status === 'active' && m.role === 'organisation_admin') orgAdminCount += 1;
    }

    const userRows = allUsers.map((u) => {
      const userMems = allMemberships
        .filter((m) => m.userId === u.id)
        .map((m) => {
          const org = orgMap.get(m.organisationId);
          return {
            membershipId: m.id,
            organisationId: m.organisationId,
            organisationName: org?.name || `Organisation #${m.organisationId}`,
            organisationStatus: org?.status || 'active',
            role: m.role,
            status: m.status,
            invitedEmail: m.invitedEmail,
            createdAt: m.createdAt instanceof Date ? m.createdAt.toISOString() : String(m.createdAt),
          };
        });

      return {
        id: u.id,
        uid: u.uid,
        email: u.email,
        fullName: u.fullName,
        avatarUrl: u.avatarUrl,
        isPlatformSuperAdmin: u.isPlatformSuperAdmin,
        createdAt: u.createdAt instanceof Date ? u.createdAt.toISOString() : String(u.createdAt),
        updatedAt: u.updatedAt instanceof Date ? u.updatedAt.toISOString() : String(u.updatedAt),
        memberships: userMems,
      };
    });

    const superAdminCount = allUsers.filter((u) => u.isPlatformSuperAdmin).length;
    const unassignedUsersCount = userRows.filter(
      (u) => !u.isPlatformSuperAdmin && u.memberships.length === 0
    ).length;

    return {
      users: userRows,
      summary: {
        totalUsers: allUsers.length,
        superAdminCount,
        orgAdminCount,
        activeMemberships,
        invitedMemberships,
        suspendedMemberships,
        unassignedUsersCount,
        roleDistribution,
        singleOwnerEnforced: true,
        recoveryStatus: getRecoveryConfigurationStatus(),
      },
    };
  },

  async updatePlatformUserSuperAdmin() {
    // Direct super-admin toggling is permanently disabled; ownership transitions must use transferPlatformOwnership or recoverPlatformOwnership.
    return { status: 'last_super_admin' as const };
  },

  async getPlatformSecurityData() {
    const [allOrgs, recentAudits, anomalies, allMembers, allAuditOrgLatest] = await Promise.all([
      db.select().from(organisations).orderBy(organisations.name),
      db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(100),
      db
        .select()
        .from(offlineSyncOperations)
        .where(inArray(offlineSyncOperations.status, ['conflict', 'rejected']))
        .orderBy(desc(offlineSyncOperations.createdAt))
        .limit(30),
      db.select().from(organisationMemberships),
      db
        .select({
          organisationId: auditLogs.organisationId,
          lastAuditAt: sql<string>`MAX(${auditLogs.createdAt})`,
        })
        .from(auditLogs)
        .groupBy(auditLogs.organisationId),
    ]);

    const orgMap = new Map<number, string>();
    for (const o of allOrgs) orgMap.set(o.id, o.name);

    const lastAuditMap = new Map<number, string>();
    for (const row of allAuditOrgLatest) {
      if (row.organisationId && row.lastAuditAt) {
        lastAuditMap.set(row.organisationId, new Date(row.lastAuditAt).toISOString());
      }
    }

    const orgSecurityPosture = allOrgs.map((org) => {
      const mems = allMembers.filter((m) => m.organisationId === org.id);
      const activeMembers = mems.filter((m) => m.status === 'active').length;
      const invitedMembers = mems.filter((m) => m.status === 'invited').length;
      const suspendedMembers = mems.filter((m) => m.status === 'suspended').length;
      const adminCount = mems.filter(
        (m) => m.status === 'active' && m.role === 'organisation_admin'
      ).length;
      const rejectedSyncOps = anomalies.filter(
        (a) => a.organisationId === org.id && a.status === 'rejected'
      ).length;

      const flags: string[] = [];
      if (org.status === 'suspended') flags.push('Organisation suspended');
      if (org.status !== 'suspended' && adminCount === 0) flags.push('No active Org Admin');
      if (invitedMembers > 0) flags.push(`${invitedMembers} pending invite(s)`);
      if (rejectedSyncOps > 0) flags.push(`${rejectedSyncOps} rejected sync op(s)`);

      return {
        organisationId: org.id,
        organisationName: org.name,
        status: org.status,
        activeMembers,
        invitedMembers,
        suspendedMembers,
        adminCount,
        rejectedSyncOps,
        lastAuditAt: lastAuditMap.get(org.id) ?? null,
        flags,
      };
    });

    const [{ soleOwnerCount }] = await db
      .select({ soleOwnerCount: count() })
      .from(users)
      .where(eq(users.isPlatformSuperAdmin, true));

    const platformAdminEmailsConfigured = Boolean(
      String(process.env.PLATFORM_ADMIN_EMAILS || '').trim()
    );

    return {
      auditLogs: recentAudits.map((row) => ({
        id: row.id,
        organisationId: row.organisationId ?? null,
        organisationName: row.organisationId ? orgMap.get(row.organisationId) ?? `Org #${row.organisationId}` : 'Platform Global',
        actorUserId: row.actorUserId ?? null,
        actorEmail: row.actorEmail,
        action: row.action,
        entityType: row.entityType,
        entityId: row.entityId,
        summary: row.summary,
        createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
      })),
      syncAnomalies: anomalies.map((row) => ({
        id: row.id,
        organisationId: row.organisationId,
        organisationName: orgMap.get(row.organisationId) ?? `Org #${row.organisationId}`,
        userId: row.userId,
        operationId: row.operationId,
        operationType: row.operationType,
        status: row.status,
        summary: row.summary,
        createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
      })),
      orgSecurityPosture,
      controls: {
        firebaseTokenRevocationChecked: true,
        verifiedEmailRequiredForInvites: true,
        ssrfWebhookGuardEnabled: true,
        orgIsolationEnforced: true,
        platformAdminEmailsConfigured,
        singleOwnerEnforced: true,
        soleOwnerCount: Number(soleOwnerCount),
      },
    };
  },

  async getPlatformInfrastructureData() {
    const start = Date.now();
    let status: 'healthy' | 'degraded' = 'healthy';
    let version: string | null = null;
    let databaseSizeBytes: number | null = null;
    let activeConnections: number | null = null;

    try {
      const verRes = await db.execute(sql`SELECT version() AS version`);
      const row = verRes.rows[0] as { version?: string } | undefined;
      version = row?.version ? String(row.version).split(',')[0] : null;
    } catch {
      status = 'degraded';
    }
    const latencyMs = Date.now() - start;

    try {
      const sizeRes = await db.execute(sql`SELECT pg_database_size(current_database()) AS bytes`);
      const row = sizeRes.rows[0] as { bytes?: string | number } | undefined;
      if (row?.bytes !== undefined) databaseSizeBytes = Number(row.bytes);
    } catch {
      databaseSizeBytes = null;
    }

    try {
      const connRes = await db.execute(
        sql`SELECT count(*)::int AS active FROM pg_stat_activity WHERE datname = current_database()`
      );
      const row = connRes.rows[0] as { active?: number } | undefined;
      if (row?.active !== undefined) activeConnections = Number(row.active);
    } catch {
      activeConnections = null;
    }

    const [
      [{ orgCnt }],
      [{ userCnt }],
      [{ assetCnt }],
      [{ woCnt }],
      [{ faultCnt }],
      [{ auditCnt }],
      [{ syncCnt }],
      [{ jobCnt }],
      recentJobs,
    ] = await Promise.all([
      db.select({ orgCnt: count() }).from(organisations),
      db.select({ userCnt: count() }).from(users),
      db.select({ assetCnt: count() }).from(assets),
      db.select({ woCnt: count() }).from(workOrders),
      db.select({ faultCnt: count() }).from(faultReports),
      db.select({ auditCnt: count() }).from(auditLogs),
      db.select({ syncCnt: count() }).from(offlineSyncOperations),
      db.select({ jobCnt: count() }).from(backgroundJobs),
      db.select().from(backgroundJobs).orderBy(desc(backgroundJobs.createdAt)).limit(20),
    ]);

    const mem = process.memoryUsage();
    const backupsConfigured = Boolean(process.env.CLOUDSQL_BACKUP_API);

    return {
      database: {
        status,
        latencyMs,
        engine: 'PostgreSQL',
        version,
        databaseSizeBytes,
        activeConnections,
        tableCounts: [
          { table: 'organisations', count: Number(orgCnt) },
          { table: 'users', count: Number(userCnt) },
          { table: 'assets', count: Number(assetCnt) },
          { table: 'work_orders', count: Number(woCnt) },
          { table: 'fault_reports', count: Number(faultCnt) },
          { table: 'audit_logs', count: Number(auditCnt) },
          { table: 'offline_sync_operations', count: Number(syncCnt) },
          { table: 'background_jobs', count: Number(jobCnt) },
        ],
      },
      api: getPlatformTelemetrySnapshot(),
      runtime: {
        nodeVersion: process.version,
        platform: process.platform,
        arch: process.arch,
        pid: process.pid,
        memoryRssMb: Number((mem.rss / (1024 * 1024)).toFixed(1)),
        heapUsedMb: Number((mem.heapUsed / (1024 * 1024)).toFixed(1)),
        heapTotalMb: Number((mem.heapTotal / (1024 * 1024)).toFixed(1)),
        serverTimestamp: new Date().toISOString(),
      },
      backups: {
        configured: backupsConfigured,
        provider: 'Google Cloud SQL (PostgreSQL)',
        statusLabel: backupsConfigured ? 'Connected' : 'Managed Externally in Cloud SQL',
        note: backupsConfigured
          ? 'Cloud SQL automated backup telemetry is connected.'
          : 'Automated backups and point-in-time recovery are managed by Google Cloud SQL; direct backup schedule API telemetry is not attached to this runtime.',
      },
      recentJobs,
    };
  },

  async getPlatformIntegrationsData() {
    const [settings, allOrgs, syncOps] = await Promise.all([
      getPlatformSettings(),
      db.select({ id: organisations.id, name: organisations.name }).from(organisations),
      db.select().from(offlineSyncOperations).orderBy(desc(offlineSyncOperations.createdAt)).limit(50),
    ]);

    const orgMap = new Map<number, string>();
    for (const o of allOrgs) orgMap.set(o.id, o.name);

    const projectId =
      process.env.FIREBASE_PROJECT_ID ||
      process.env.GOOGLE_CLOUD_PROJECT ||
      process.env.GCLOUD_PROJECT ||
      null;

    const [{ totalOps }] = await db.select({ totalOps: count() }).from(offlineSyncOperations);
    const [{ appliedOps }] = await db
      .select({ appliedOps: count() })
      .from(offlineSyncOperations)
      .where(eq(offlineSyncOperations.status, 'applied'));
    const [{ conflictOps }] = await db
      .select({ conflictOps: count() })
      .from(offlineSyncOperations)
      .where(eq(offlineSyncOperations.status, 'conflict'));
    const [{ rejectedOps }] = await db
      .select({ rejectedOps: count() })
      .from(offlineSyncOperations)
      .where(eq(offlineSyncOperations.status, 'rejected'));

    return {
      firebase: {
        configured: Boolean(projectId),
        projectId,
        checkRevokedEnabled: true,
      },
      webhook: {
        url: settings.webhookUrl || '',
        configured: Boolean(settings.webhookUrl),
        ssrfGuardActive: true,
        allowedProtocols: ['https:', 'http:'],
      },
      offlineSync: {
        totalOps: Number(totalOps),
        appliedOps: Number(appliedOps),
        conflictOps: Number(conflictOps),
        rejectedOps: Number(rejectedOps),
        recentOps: syncOps.slice(0, 20).map((op) => ({
          id: op.id,
          organisationId: op.organisationId,
          organisationName: orgMap.get(op.organisationId) ?? `Org #${op.organisationId}`,
          operationId: op.operationId,
          operationType: op.operationType,
          status: op.status,
          summary: op.summary,
          createdAt: op.createdAt instanceof Date ? op.createdAt.toISOString() : String(op.createdAt),
        })),
      },
      endpoints: [
        { path: '/api/health', scope: 'Public', description: 'Service availability probe', status: 'mounted' as const },
        { path: '/api/me', scope: 'Authenticated', description: 'Firebase session verification & memberships', status: 'mounted' as const },
        { path: '/api/assets', scope: 'Organisation', description: 'Asset registry, QR verification & quotas', status: 'mounted' as const },
        { path: '/api/maintenance', scope: 'Organisation', description: 'Faults, work orders, schedules & parts', status: 'mounted' as const },
        { path: '/api/accountability', scope: 'Organisation', description: 'Assignments, transfers & audit campaigns', status: 'mounted' as const },
        { path: '/api/finance', scope: 'Organisation', description: 'Valuations, depreciation, warranties & contracts', status: 'mounted' as const },
        { path: '/api/offline', scope: 'Organisation', description: 'PWA offline snapshot & sync mutation queue', status: 'mounted' as const },
        { path: '/api/platform', scope: 'Super Admin', description: 'Multi-tenant governance, telemetry & global config', status: 'mounted' as const },
      ],
    };
  },

  async getPlatformNotificationsData() {
    const [settings, allOrgs, rows] = await Promise.all([
      getPlatformSettings(),
      db.select({ id: organisations.id, name: organisations.name }).from(organisations),
      db.select().from(notifications).orderBy(desc(notifications.createdAt)).limit(80),
    ]);

    const orgMap = new Map<number, string>();
    for (const o of allOrgs) orgMap.set(o.id, o.name);

    const byCategory: Record<string, number> = {};
    let unread = 0;
    for (const n of rows) {
      byCategory[n.category] = (byCategory[n.category] || 0) + 1;
      if (!n.isRead) unread += 1;
    }

    return {
      settings,
      recentNotifications: rows.map((n) => ({
        id: n.id,
        organisationId: n.organisationId,
        organisationName: orgMap.get(n.organisationId) ?? `Org #${n.organisationId}`,
        recipientRole: n.recipientRole || 'organisation_admin',
        category: n.category,
        title: n.title,
        message: n.message,
        entityType: n.entityType,
        entityId: n.entityId,
        isRead: n.isRead,
        createdAt: n.createdAt instanceof Date ? n.createdAt.toISOString() : String(n.createdAt),
      })),
      summary: {
        total: rows.length,
        unread,
        byCategory,
      },
    };
  },

  async broadcastPlatformNotification(input) {
    const targetOrgs =
      input.targetScope === 'single_org' && input.organisationId
        ? await db
            .select()
            .from(organisations)
            .where(eq(organisations.id, input.organisationId))
        : await db
            .select()
            .from(organisations)
            .where(eq(organisations.status, 'active'));

    if (targetOrgs.length === 0) {
      return { createdCount: 0, targetOrgNames: [] };
    }

    await db.insert(notifications).values(
      targetOrgs.map((org) => ({
        organisationId: org.id,
        recipientRole: 'organisation_admin',
        category: input.category,
        title: input.title,
        message: input.message,
        entityType: 'platform_broadcast',
        entityId: String(org.id),
      }))
    );

    return {
      createdCount: targetOrgs.length,
      targetOrgNames: targetOrgs.map((o) => o.name),
    };
  },
};

function buildFallbackOverviewAnalytics(base: PlatformOverviewBaseData) {
  const orgMap = new Map<number, string>();
  for (const o of base.allOrgs) orgMap.set(o.id, o.name);

  const growthTrend = buildGrowthTrendBuckets({
    orgDates: base.allOrgs.map((o) => o.createdAt),
    userDates: [],
    assetDates: [],
  });

  const activityFeed: PlatformActivityItem[] = base.recentJobs.slice(0, 15).map((job) => ({
    id: `job-${job.id}`,
    source: 'job',
    action: `job.${job.jobType}`,
    summary: job.summary,
    actor: job.triggeredByName || 'System',
    organisationId: job.organisationId ?? null,
    organisationName: job.organisationId
      ? orgMap.get(job.organisationId) ?? `Org #${job.organisationId}`
      : 'Platform',
    severity: job.status === 'failed' ? 'critical' : job.status === 'warning' ? 'warning' : 'info',
    createdAt: job.createdAt instanceof Date ? job.createdAt.toISOString() : String(job.createdAt),
  }));

  const criticalAlerts: PlatformAlertItem[] = [];
  if (base.settings.maintenanceMode) {
    criticalAlerts.push({
      id: 'maintenance-mode',
      severity: 'warning',
      category: 'Availability',
      title: 'Maintenance Mode Enabled',
      detail: base.settings.platformNotice || 'Global maintenance advisory is enabled.',
      targetSection: 'settings',
    });
  }
  const suspended = base.allOrgs.filter((o) => o.status === 'suspended');
  if (suspended.length > 0) {
    criticalAlerts.push({
      id: 'suspended-orgs',
      severity: 'warning',
      category: 'Governance',
      title: `${suspended.length} Organisation(s) Suspended`,
      detail: suspended.map((o) => o.name).join(', '),
      targetSection: 'organisations',
    });
  }

  return { growthTrend, activityFeed, criticalAlerts };
}

export function createPlatformRouter(overrides: Partial<PlatformRouterDeps> = {}) {
  const deps: PlatformRouterDeps = { ...defaultPlatformDeps, ...overrides };
  const usingCustomOverviewData =
    Boolean(overrides.getPlatformOverviewData) && !overrides.getOverviewAnalytics;
  const authGuard = deps.requireAuthMiddleware;
  const superAdminGuard = deps.requirePlatformSuperAdminMiddleware;
  const router = Router();

  router.use(authGuard, superAdminGuard);

  router.get('/overview', async (_req: AuthRequest, res: Response) => {
    try {
      const data = await deps.getPlatformOverviewData();
      const analytics = usingCustomOverviewData
        ? buildFallbackOverviewAnalytics(data)
        : await deps.getOverviewAnalytics(data);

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
        apiTelemetry: getPlatformTelemetrySnapshot(),
        settings: data.settings,
        recentJobs: data.recentJobs,
        growthTrend: analytics.growthTrend,
        activityFeed: analytics.activityFeed,
        criticalAlerts: analytics.criticalAlerts,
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

  router.get('/users', async (_req: AuthRequest, res: Response) => {
    try {
      const payload = await deps.listPlatformUsersData();
      res.json(payload);
    } catch (error) {
      console.error('Platform users load failed:', error);
      res.status(500).json({ error: 'Failed to load platform users.' });
    }
  });

  router.post('/users', async (req: AuthRequest, res: Response) => {
    await deps.recordAuditLog({
      organisationId: null,
      actorUserId: req.authUser?.id ?? null,
      actorEmail: req.authUser?.email ?? 'unknown',
      action: 'platform.user_creation_blocked',
      entityType: 'user',
      entityId: 'new',
      summary: `Blocked attempt by ${req.authUser?.email ?? 'unknown'} to directly create a platform user account.`,
    });
    res.status(403).json({
      error:
        'Direct platform user or additional super administrator creation is disabled. Only one active Platform Super Administrator is permitted.',
    });
  });

  router.patch('/users/:id', async (req: AuthRequest, res: Response) => {
    await deps.recordAuditLog({
      organisationId: null,
      actorUserId: req.authUser?.id ?? null,
      actorEmail: req.authUser?.email ?? 'unknown',
      action: 'platform.direct_role_mutation_blocked',
      entityType: 'user',
      entityId: String(req.params.id),
      summary: `Blocked direct super-admin privilege toggle on user #${req.params.id} by ${req.authUser?.email ?? 'unknown'}.`,
    });
    res.status(403).json({
      error:
        'ASETRA permits only one active Platform Super Administrator. Direct promotion or self-demotion is disabled; use the audited Ownership Transfer procedure.',
    });
  });

  router.delete('/users/:id', async (req: AuthRequest, res: Response) => {
    await deps.recordAuditLog({
      organisationId: null,
      actorUserId: req.authUser?.id ?? null,
      actorEmail: req.authUser?.email ?? 'unknown',
      action: 'platform.user_deletion_blocked',
      entityType: 'user',
      entityId: String(req.params.id),
      summary: `Blocked attempt to delete user #${req.params.id} by ${req.authUser?.email ?? 'unknown'}.`,
    });
    res.status(403).json({
      error:
        'Account deletion is disabled. The sole Platform Super Administrator is protected against accidental deletion, suspension, or demotion.',
    });
  });

  router.post('/transfer-ownership', async (req: AuthRequest, res: Response) => {
    const parsed = transferOwnershipSchema.safeParse(req.body);
    if (!parsed.success) {
      await deps.recordAuditLog({
        organisationId: null,
        actorUserId: req.authUser?.id ?? null,
        actorEmail: req.authUser?.email ?? 'unknown',
        action: 'platform.ownership_transfer_denied',
        entityType: 'user',
        entityId: String(req.body?.targetUserId ?? 'unknown'),
        summary: `Platform ownership transfer validation failed for ${req.authUser?.email ?? 'unknown'}.`,
      });
      sendZodError(res, parsed.error);
      return;
    }

    try {
      const result = await deps.transferPlatformOwnership({
        actorUserId: req.authUser!.id,
        targetUserId: parsed.data.targetUserId,
        confirmTargetEmail: parsed.data.confirmTargetEmail,
        reason: parsed.data.reason,
      });

      if (result.status === 'not_owner') {
        res.status(403).json({ error: 'Only the active sole Platform Super Administrator can transfer ownership.' });
        return;
      }
      if (result.status === 'same_user') {
        res.status(400).json({ error: 'Target successor must be a different verified account.' });
        return;
      }
      if (result.status === 'target_not_found') {
        res.status(404).json({ error: 'Target successor account not found.' });
        return;
      }
      if (result.status === 'email_mismatch') {
        res.status(400).json({ error: 'Confirmation email does not match the selected successor account.' });
        return;
      }

      res.json({
        transferred: true,
        previousOwnerId: result.previousOwnerId,
        newOwner: result.newOwner,
      });
    } catch (error) {
      console.error('Platform ownership transfer failed:', error);
      res.status(500).json({ error: 'Failed to complete atomic ownership transfer.' });
    }
  });

  router.get('/security', async (_req: AuthRequest, res: Response) => {
    try {
      const payload = await deps.getPlatformSecurityData();
      res.json(payload);
    } catch (error) {
      console.error('Platform security data load failed:', error);
      res.status(500).json({ error: 'Failed to load security and audit data.' });
    }
  });

  router.get('/infrastructure', async (_req: AuthRequest, res: Response) => {
    try {
      const payload = await deps.getPlatformInfrastructureData();
      res.json(payload);
    } catch (error) {
      console.error('Platform infrastructure load failed:', error);
      res.status(500).json({ error: 'Failed to load infrastructure health telemetry.' });
    }
  });

  router.get('/integrations', async (_req: AuthRequest, res: Response) => {
    try {
      const payload = await deps.getPlatformIntegrationsData();
      res.json(payload);
    } catch (error) {
      console.error('Platform integrations load failed:', error);
      res.status(500).json({ error: 'Failed to load integration diagnostics.' });
    }
  });

  router.get('/notifications', async (_req: AuthRequest, res: Response) => {
    try {
      const payload = await deps.getPlatformNotificationsData();
      res.json(payload);
    } catch (error) {
      console.error('Platform notifications load failed:', error);
      res.status(500).json({ error: 'Failed to load platform notifications.' });
    }
  });

  router.post('/notifications/broadcast', async (req: AuthRequest, res: Response) => {
    const parsed = broadcastNotificationSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }

    try {
      const result = await deps.broadcastPlatformNotification(parsed.data);
      if (result.createdCount === 0) {
        res.status(404).json({ error: 'No matching target organisation found for broadcast.' });
        return;
      }

      await deps.recordAuditLog({
        organisationId:
          parsed.data.targetScope === 'single_org' && parsed.data.organisationId
            ? parsed.data.organisationId
            : null,
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        action: 'platform.notification_broadcast',
        entityType: 'notification',
        entityId: String(parsed.data.organisationId ?? 'all'),
        summary: `Broadcast "${parsed.data.title}" (${parsed.data.category}) to ${result.createdCount} organisation(s).`,
      });

      res.status(201).json(result);
    } catch (error) {
      console.error('Platform broadcast notification failed:', error);
      res.status(500).json({ error: 'Failed to dispatch platform broadcast.' });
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
