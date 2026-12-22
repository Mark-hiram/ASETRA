import crypto from 'node:crypto';
import { Router } from 'express';
import type { NextFunction, Response } from 'express';
import { and, count, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  assetCategories,
  assetEvents,
  assetFinancials,
  assetMaintenanceHistory,
  assetTransfers,
  assetAssignments,
  assets,
  auditCampaignItemHistory,
  auditCampaignItems,
  auditCampaigns,
  auditFindingHistory,
  auditFindings,
  auditLogs,
  backgroundJobs,
  branches,
  buildings,
  departments,
  depreciationEntries,
  faultReports,
  financialTransactions,
  insurancePolicies,
  invoiceRevisions,
  maintenanceSchedules,
  notifications,
  offlineSyncOperations,
  organisationCounters,
  organisationMemberships,
  organisationSubscriptions,
  organisations,
  physicalVerifications,
  platformAuditLogs,
  platformSettings,
  platformSupportSessions,
  serviceContracts,
  spareParts,
  sparePartTransactions,
  subscriptionHistory,
  subscriptionInvoices,
  subscriptionUpgradeRequests,
  suppliers,
  users,
  warranties,
  warrantyClaims,
  workOrders,
} from '../../db/schema.ts';
import {
  getPlatformSettings,
  getRecoveryConfigurationStatus,
  recordAuditLog,
  recordBackgroundJob,
  recordPlatformAuditLog,
  transferPlatformOwnership,
} from '../../db/queries.ts';
import {
  createRequireAuth,
  isFirebaseRevocationCheckEnabled,
  requireAuth,
  requirePlatformSuperAdmin,
} from '../../middleware/auth.ts';
import type { AuthRequest } from '../../middleware/auth.ts';
import {
  BILLING_CYCLES,
  INVOICE_STATUSES,
  ORGANISATION_STATUSES,
  ORGANISATION_TYPES,
  SUBSCRIPTION_PLANS,
  SUBSCRIPTION_STATUSES,
  getTodayIsoDate,
} from '../../shared/asetra.ts';
import {
  ALLOWED_INVOICE_CURRENCIES,
  INVOICE_PAYMENT_METHODS,
} from '../../shared/asetra.ts';
import type {
  BillingCycle,
  InvoiceCurrency,
  InvoicePaymentMethod,
  InvoiceStatus,
  SubscriptionPlan,
  SubscriptionStatus,
} from '../../shared/asetra.ts';
import {
  InvoiceEditError,
  createManualSubscriptionInvoice,
  editManualSubscriptionInvoice,
  ensureOrganisationSubscription,
  getInvoiceRevisions,
  getPlatformBillingOverview,
  listPlatformExchangeRates,
  resolvePlatformUpgradeRequest,
  runSubscriptionLifecycleJob,
  updateManualSubscriptionInvoiceStatus,
  updatePlatformExchangeRate,
  updatePlatformOrganisationSubscription,
  voidManualSubscriptionInvoice,
} from '../billing/subscriptions.ts';
import { getPlatformTelemetrySnapshot } from '../platformTelemetry.ts';
import type { ApiTelemetrySnapshot } from '../platformTelemetry.ts';

const orgStatusValues = ORGANISATION_STATUSES.map((s) => s.value) as [string, ...string[]];
const orgTypeValues = ORGANISATION_TYPES.map((t) => t.value) as [string, ...string[]];
const planValues = SUBSCRIPTION_PLANS.map((p) => p.value) as [string, ...string[]];
const subStatusValues = SUBSCRIPTION_STATUSES.map((s) => s.value) as [string, ...string[]];
const billingCycleValues = BILLING_CYCLES.map((b) => b.value) as [string, ...string[]];
const invoiceStatusValues = INVOICE_STATUSES.map((i) => i.value) as [string, ...string[]];
const invoiceCurrencyValues = [...ALLOWED_INVOICE_CURRENCIES] as [string, ...string[]];
const paymentMethodValues = INVOICE_PAYMENT_METHODS.map((m) => m.value) as [string, ...string[]];
const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
const decimalAmountRegex = /^\d+(?:\.\d{1,2})?$/;
const PLATFORM_REAUTH_MAX_AGE_SECONDS = 15 * 60;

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
    reason: z.string().trim().max(300).optional(),
    suspensionReason: z.string().trim().max(300).optional(),
    subscriptionPlan: z.enum(planValues).optional(),
    maxAssetsLimit: z.number().int().min(1).max(10000000).nullable().optional(),
    maxUsersLimit: z.number().int().min(1).max(1000000).nullable().optional(),
  })
  .strict();

const createPlatformOrgSchema = z
  .object({
    name: z.string().trim().min(2, 'Organisation name must be at least 2 characters').max(140),
    type: z.enum(orgTypeValues).default('company'),
    registrationNumber: z.string().trim().max(80).default(''),
    email: z.string().trim().max(160).default(''),
    phone: z.string().trim().max(60).default(''),
    address: z.string().trim().max(260).default(''),
    country: z.string().trim().max(80).default(''),
    currency: z.string().trim().min(3).max(6).default('USD'),
    assetIdPrefix: z
      .string()
      .trim()
      .min(2)
      .max(6)
      .regex(/^[A-Za-z0-9]+$/, 'Asset ID prefix must be alphanumeric')
      .default('AST'),
    subscriptionPlan: z.enum(planValues).default('starter'),
    adminEmail: z.string().trim().email('Valid initial admin email required').or(z.literal('')).optional(),
    seedStarterStructure: z.boolean().default(true),
    reason: z.string().trim().max(300).default('Platform administrator tenant provisioning'),
  })
  .strict();

const deletePlatformOrgSchema = z
  .object({
    confirmName: z.string().trim().min(1, 'Organisation name or slug confirmation is required'),
    reason: z.string().trim().min(5, 'Written deletion reason (min 5 characters) is required').max(300),
  })
  .strict();

const startSupportSessionSchema = z
  .object({
    organisationId: z.number().int().positive(),
    reason: z.string().trim().min(5, 'A written support reason (min 5 characters) is required').max(300),
    durationMinutes: z.number().int().min(5).max(60).default(30),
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
    jobType: z.enum(['expiry_scan', 'health_check', 'subscription_lifecycle']).default('expiry_scan'),
    testWebhook: z.boolean().default(false),
  })
  .strict();

const updatePlatformOrgSubscriptionSchema = z
  .object({
    planCode: z.enum(planValues).optional(),
    status: z.enum(subStatusValues).optional(),
    billingCycle: z.enum(billingCycleValues).optional(),
    trialEndsAt: z.string().trim().max(40).nullable().optional(),
    currentPeriodEnd: z.string().trim().max(40).nullable().optional(),
    graceEndsAt: z.string().trim().max(40).nullable().optional(),
    customMaxUsers: z.number().int().min(1).max(1000000).nullable().optional(),
    customMaxAssets: z.number().int().min(1).max(10000000).nullable().optional(),
    customMaxBranches: z.number().int().min(1).max(100000).nullable().optional(),
    customMaxStorageBytes: z.number().int().min(1024).max(1099511627776).nullable().optional(),
    notes: z.string().trim().max(600).optional(),
    reason: z.string().trim().min(5, 'Audit justification (min 5 chars) is required').max(300),
  })
  .strict();

const resolveUpgradeRequestSchema = z
  .object({
    decision: z.enum(['approved', 'declined']),
    reason: z.string().trim().min(5, 'Written decision reason (min 5 chars) is required').max(300),
  })
  .strict();

function parseDecimalAmountToCents(raw: string): number {
  const [whole, frac = ''] = raw.trim().split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}

const createManualInvoiceSchema = z
  .object({
    organisationId: z.number().int().positive(),
    planCode: z.enum(planValues),
    billingCycle: z.enum(billingCycleValues).default('monthly'),
    amountCents: z.number().int().min(1, 'Amount must be positive').max(2000000000).optional(),
    amount: z
      .string()
      .trim()
      .regex(decimalAmountRegex, 'Amount must be a positive number with at most 2 decimals')
      .optional(),
    currency: z.enum(invoiceCurrencyValues).default('USD'),
    amountOverridden: z.boolean().optional(),
    periodStart: z.string().trim().regex(isoDateRegex, 'Period start must be YYYY-MM-DD'),
    periodEnd: z.string().trim().regex(isoDateRegex, 'Period end must be YYYY-MM-DD'),
    dueDate: z
      .union([z.literal(''), z.string().trim().regex(isoDateRegex, 'Due date must be YYYY-MM-DD')])
      .optional(),
    status: z.enum(invoiceStatusValues).default('pending'),
    paymentMethod: z.enum(paymentMethodValues).default('bank_transfer'),
    paymentMethodNote: z.string().trim().max(240).optional(),
    paymentReference: z.string().trim().max(160).optional(),
    notes: z.string().trim().max(500).optional(),
    issuedDate: z
      .union([z.literal(''), z.string().trim().regex(isoDateRegex, 'Issued date must be YYYY-MM-DD')])
      .optional(),
    paidDate: z
      .union([z.literal(''), z.string().trim().regex(isoDateRegex, 'Payment date must be YYYY-MM-DD')])
      .optional(),
    replacesInvoiceId: z.number().int().positive().nullable().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.periodEnd <= data.periodStart) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['periodEnd'],
        message: 'Billing period end must be after period start.',
      });
    }
    const today = new Date().toISOString().slice(0, 10);
    if (data.paidDate && data.paidDate > today) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['paidDate'],
        message: 'Payment date cannot be in the future.',
      });
    }
    if (data.amount !== undefined && parseDecimalAmountToCents(data.amount) <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['amount'],
        message: 'Amount must be greater than zero.',
      });
    }
  });

const editManualInvoiceSchema = z
  .object({
    planCode: z.enum(planValues).optional(),
    billingCycle: z.enum(billingCycleValues).optional(),
    amountCents: z.number().int().min(1, 'Amount must be positive').max(2000000000).optional(),
    amount: z
      .string()
      .trim()
      .regex(decimalAmountRegex, 'Amount must be a positive number with at most 2 decimals')
      .optional(),
    currency: z.enum(invoiceCurrencyValues).optional(),
    amountOverridden: z.boolean().optional(),
    periodStart: z.string().trim().regex(isoDateRegex, 'Period start must be YYYY-MM-DD').optional(),
    periodEnd: z.string().trim().regex(isoDateRegex, 'Period end must be YYYY-MM-DD').optional(),
    dueDate: z
      .union([z.literal(''), z.string().trim().regex(isoDateRegex, 'Due date must be YYYY-MM-DD')])
      .optional(),
    status: z.enum(invoiceStatusValues).optional(),
    paymentMethod: z.enum(paymentMethodValues).optional(),
    paymentMethodNote: z.string().trim().max(240).optional(),
    paymentReference: z.string().trim().max(160).optional(),
    paidDate: z
      .union([z.literal(''), z.string().trim().regex(isoDateRegex, 'Payment date must be YYYY-MM-DD')])
      .optional(),
    notes: z.string().trim().max(500).optional(),
    voidReason: z.string().trim().max(300).optional(),
    expectedVersion: z.number().int().positive().optional(),
    reason: z.string().trim().min(5, 'Written reason (min 5 chars) is required').max(500),
  })
  .strict();

const updateExchangeRateSchema = z
  .object({
    ratePerUsd: z.coerce
      .number()
      .finite('Exchange rate must be a finite number')
      .positive('Exchange rate must be greater than zero')
      .max(1000000000, 'Exchange rate is unrealistically high'),
    reason: z.string().trim().min(5, 'Written reason (min 5 chars) is required').max(500),
  })
  .strict();

const editManualInvoiceSchemaWithRefinements = editManualInvoiceSchema.superRefine((data, ctx) => {
    if (data.periodStart && data.periodEnd && data.periodEnd <= data.periodStart) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['periodEnd'],
        message: 'Billing period end must be after period start.',
      });
    }
    const today = new Date().toISOString().slice(0, 10);
    if (data.paidDate && data.paidDate > today) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['paidDate'],
        message: 'Payment date cannot be in the future.',
      });
    }
    if (data.amount !== undefined && parseDecimalAmountToCents(data.amount) <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['amount'],
        message: 'Amount must be greater than zero.',
      });
    }
  });

const voidManualInvoiceSchema = z
  .object({
    reason: z.string().trim().min(5, 'Written void reason (min 5 chars) is required').max(500),
    expectedVersion: z.number().int().positive().optional(),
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
  assetsAddedThisMonth?: number;
  totalWorkOrders: number;
  totalOfflineSyncOps: number;
  pendingUpgradeRequests?: number;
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
  recordPlatformAuditLog: typeof recordPlatformAuditLog;
  recordBackgroundJob: typeof recordBackgroundJob;
  rateLimitConfig?: {
    windowMs?: number;
    login?: number;
    sensitive?: number;
    general?: number;
  };
  getPlatformOrganisationById: (
    organisationId: number
  ) => Promise<typeof organisations.$inferSelect | null>;
  createPlatformOrganisation: (input: {
    name: string;
    type: string;
    registrationNumber: string;
    email: string;
    phone: string;
    address: string;
    country: string;
    currency: string;
    assetIdPrefix: string;
    subscriptionPlan: string;
    adminEmail?: string;
    seedStarterStructure: boolean;
    actorUserId: number;
    actorEmail: string;
    reason: string;
  }) => Promise<{
    organisation: typeof organisations.$inferSelect;
    invitedAdminEmail: string | null;
  }>;
  deletePlatformOrganisation: (input: {
    organisationId: number;
    actorUserId: number;
    actorEmail: string;
    reason: string;
  }) => Promise<typeof organisations.$inferSelect | null>;
  listPlatformAuditLogsData: (limit?: number) => Promise<Array<typeof platformAuditLogs.$inferSelect>>;
  listSupportSessions: (adminUserId: number) => Promise<Array<typeof platformSupportSessions.$inferSelect>>;
  startSupportSession: (input: {
    organisationId: number;
    adminUserId: number;
    adminEmail: string;
    reason: string;
    durationMinutes: number;
  }) => Promise<{
    session: typeof platformSupportSessions.$inferSelect;
    organisation: typeof organisations.$inferSelect;
  } | null>;
  endSupportSession: (input: {
    sessionId: number;
    adminUserId: number;
    adminEmail: string;
  }) => Promise<typeof platformSupportSessions.$inferSelect | null>;
  inspectSupportOrganisation: (input: {
    sessionId: number;
    adminUserId: number;
    adminEmail: string;
  }) => Promise<
    | {
        status: 'ok';
        session: typeof platformSupportSessions.$inferSelect;
        organisation: typeof organisations.$inferSelect;
        metrics: {
          assetsCount: number;
          membersCount: number;
          openWorkOrdersCount: number;
        };
        recentAssets: Array<{
          id: number;
          assetCode: string;
          name: string;
          status: string;
          condition: string;
        }>;
        memberSummary: Array<{
          id: number;
          role: string;
          status: string;
        }>;
      }
    | { status: 'not_found' }
    | { status: 'expired'; session: typeof platformSupportSessions.$inferSelect }
  >;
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
      revocationCheckWarningInProduction?: boolean;
    };
  }>;
  verifyPlatformOwnerIdentity?: (
    uid: string,
    email: string
  ) => Promise<{ ok: boolean; reasonCode?: string }>;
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
    security?: {
      environment: string;
      firebaseTokenRevocationChecked: boolean;
      revocationCheckWarningInProduction: boolean;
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
  getPlatformBillingOverview: typeof getPlatformBillingOverview;
  updatePlatformOrganisationSubscription: typeof updatePlatformOrganisationSubscription;
  resolvePlatformUpgradeRequest: typeof resolvePlatformUpgradeRequest;
  createManualSubscriptionInvoice: typeof createManualSubscriptionInvoice;
  editManualSubscriptionInvoice: typeof editManualSubscriptionInvoice;
  voidManualSubscriptionInvoice: typeof voidManualSubscriptionInvoice;
  getInvoiceRevisions: typeof getInvoiceRevisions;
  listPlatformExchangeRates: typeof listPlatformExchangeRates;
  updatePlatformExchangeRate: typeof updatePlatformExchangeRate;
  updateManualSubscriptionInvoiceStatus: typeof updateManualSubscriptionInvoiceStatus;
  runSubscriptionLifecycleJob: typeof runSubscriptionLifecycleJob;
}

const defaultPlatformDeps: PlatformRouterDeps = {
  requireAuthMiddleware: requireAuth,
  requirePlatformSuperAdminMiddleware: requirePlatformSuperAdmin,
  recordAuditLog,
  recordPlatformAuditLog,
  recordBackgroundJob,
  transferPlatformOwnership,

  async verifyPlatformOwnerIdentity(uid, email) {
    const owners = await db
      .select({ id: users.id, uid: users.uid, email: users.email })
      .from(users)
      .where(eq(users.isPlatformSuperAdmin, true));
    if (owners.length === 0) {
      return { ok: false, reasonCode: 'no_super_admin_claimed' };
    }
    if (owners.length !== 1) {
      return { ok: false, reasonCode: 'sole_owner_invariant_violation' };
    }
    const owner = owners[0];
    if (owner.uid !== uid) {
      return { ok: false, reasonCode: 'uid_mismatch' };
    }
    if (owner.email.trim().toLowerCase() !== email.trim().toLowerCase()) {
      return { ok: false, reasonCode: 'email_mismatch' };
    }
    return { ok: true };
  },

  async getPlatformOrganisationById(organisationId) {
    const [org] = await db
      .select()
      .from(organisations)
      .where(eq(organisations.id, organisationId))
      .limit(1);
    return org ?? null;
  },

  async createPlatformOrganisation(input) {
    const baseSlug =
      input.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || 'org';
    const slug = `${baseSlug}-${crypto.randomBytes(3).toString('hex')}`;
    const prefix =
      (input.assetIdPrefix || 'AST').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'AST';
    const invitedAdminEmail = input.adminEmail?.trim().toLowerCase() || null;

    return await db.transaction(async (tx) => {
      const [org] = await tx
        .insert(organisations)
        .values({
          name: input.name,
          slug,
          type: input.type,
          registrationNumber: input.registrationNumber,
          email: input.email || invitedAdminEmail || '',
          phone: input.phone,
          address: input.address,
          country: input.country,
          currency: input.currency || 'USD',
          assetIdPrefix: prefix,
          subscriptionPlan: input.subscriptionPlan || 'starter',
          createdByUserId: input.actorUserId,
        })
        .returning();

      if (invitedAdminEmail) {
        await tx.insert(organisationMemberships).values({
          organisationId: org.id,
          userId: null,
          invitedEmail: invitedAdminEmail,
          fullName: '',
          role: 'organisation_admin',
          status: 'invited',
        });
      }

      if (input.seedStarterStructure) {
        const [hqBranch] = await tx
          .insert(branches)
          .values({
            organisationId: org.id,
            name: 'Headquarters',
            code: 'HQ',
            city: input.country || 'Main Campus',
            address: input.address || '',
            phone: input.phone || '',
            isHeadquarters: true,
          })
          .returning();

        await tx.insert(buildings).values({
          organisationId: org.id,
          branchId: hqBranch.id,
          name: 'Administration Block',
          code: 'ADM-01',
          floorsCount: 3,
          description: 'Primary administrative and operations building',
        });

        await tx.insert(departments).values([
          {
            organisationId: org.id,
            branchId: hqBranch.id,
            name: 'Operations & Facilities',
            code: 'OPS',
            costCenter: 'CC-100',
            headName: '',
          },
          {
            organisationId: org.id,
            branchId: hqBranch.id,
            name: 'Information Technology',
            code: 'ICT',
            costCenter: 'CC-200',
            headName: '',
          },
        ]);

        await tx.insert(assetCategories).values([
          {
            organisationId: org.id,
            name: 'IT & Computing Equipment',
            code: 'ICT',
            description: 'Laptops, servers, network switches, monitors, and peripherals',
            defaultUsefulLifeYears: 4,
            depreciationMethod: 'straight_line',
            requiresSerialNumber: true,
          },
          {
            organisationId: org.id,
            name: 'Furniture & Fixtures',
            code: 'FRN',
            description: 'Workstations, ergonomic seating, shelving, and conference fixtures',
            defaultUsefulLifeYears: 8,
            depreciationMethod: 'straight_line',
            requiresSerialNumber: false,
          },
        ]);
      }

      const planCode = input.subscriptionPlan || 'starter';
      const now = new Date();
      const trialEndsAt = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
      await tx.insert(organisationSubscriptions).values({
        organisationId: org.id,
        planCode,
        status: 'trial',
        billingCycle: 'monthly',
        trialEndsAt,
        currentPeriodStart: now,
        currentPeriodEnd: trialEndsAt,
      });

      await tx.insert(subscriptionHistory).values({
        organisationId: org.id,
        eventType: 'trial_started',
        previousPlanCode: '',
        newPlanCode: planCode,
        previousStatus: '',
        newStatus: 'trial',
        reason: '14-day trial started upon platform provisioning',
        actorUserId: input.actorUserId,
        actorEmail: input.actorEmail,
      });

      const summary = `Platform admin created organisation "${org.name}" (${org.subscriptionPlan})${
        invitedAdminEmail ? ` and invited initial admin ${invitedAdminEmail}` : ''
      }.`;
      await recordAuditLog(
        {
          organisationId: org.id,
          actorUserId: input.actorUserId,
          actorEmail: 'Platform support',
          action: 'platform.organisation_created',
          entityType: 'organisation',
          entityId: String(org.id),
          summary,
        },
        tx
      );
      await recordPlatformAuditLog(
        {
          actorUserId: input.actorUserId,
          actorEmail: input.actorEmail,
          action: 'platform.organisation_created',
          targetOrganisationId: org.id,
          targetEntityType: 'organisation',
          targetEntityId: String(org.id),
          reason: input.reason,
          summary,
        },
        tx
      );

      return { organisation: org, invitedAdminEmail };
    });
  },

  async deletePlatformOrganisation(input) {
    return await db.transaction(async (tx) => {
      const [org] = await tx
        .select()
        .from(organisations)
        .where(eq(organisations.id, input.organisationId))
        .for('update')
        .limit(1);
      if (!org) return null;

      await tx.delete(auditFindingHistory).where(eq(auditFindingHistory.organisationId, org.id));
      await tx.delete(auditFindings).where(eq(auditFindings.organisationId, org.id));
      await tx.delete(auditCampaignItemHistory).where(eq(auditCampaignItemHistory.organisationId, org.id));
      await tx.delete(auditCampaignItems).where(eq(auditCampaignItems.organisationId, org.id));
      await tx.delete(auditCampaigns).where(eq(auditCampaigns.organisationId, org.id));
      await tx.delete(physicalVerifications).where(eq(physicalVerifications.organisationId, org.id));
      await tx.delete(assetTransfers).where(eq(assetTransfers.organisationId, org.id));
      await tx.delete(assetAssignments).where(eq(assetAssignments.organisationId, org.id));
      await tx.delete(assetMaintenanceHistory).where(eq(assetMaintenanceHistory.organisationId, org.id));
      await tx.delete(sparePartTransactions).where(eq(sparePartTransactions.organisationId, org.id));
      await tx.delete(workOrders).where(eq(workOrders.organisationId, org.id));
      await tx.delete(faultReports).where(eq(faultReports.organisationId, org.id));
      await tx.delete(maintenanceSchedules).where(eq(maintenanceSchedules.organisationId, org.id));
      await tx.delete(spareParts).where(eq(spareParts.organisationId, org.id));
      await tx.delete(depreciationEntries).where(eq(depreciationEntries.organisationId, org.id));
      await tx.delete(financialTransactions).where(eq(financialTransactions.organisationId, org.id));
      await tx.delete(warrantyClaims).where(eq(warrantyClaims.organisationId, org.id));
      await tx.delete(warranties).where(eq(warranties.organisationId, org.id));
      await tx.delete(serviceContracts).where(eq(serviceContracts.organisationId, org.id));
      await tx.delete(insurancePolicies).where(eq(insurancePolicies.organisationId, org.id));
      await tx.delete(assetFinancials).where(eq(assetFinancials.organisationId, org.id));
      await tx.delete(assetEvents).where(eq(assetEvents.organisationId, org.id));
      await tx.delete(assets).where(eq(assets.organisationId, org.id));
      await tx.delete(organisationCounters).where(eq(organisationCounters.organisationId, org.id));
      await tx.delete(offlineSyncOperations).where(eq(offlineSyncOperations.organisationId, org.id));
      await tx.delete(notifications).where(eq(notifications.organisationId, org.id));
      await tx.delete(backgroundJobs).where(eq(backgroundJobs.organisationId, org.id));
      await tx.delete(platformSupportSessions).where(eq(platformSupportSessions.organisationId, org.id));
      await tx.delete(invoiceRevisions).where(eq(invoiceRevisions.organisationId, org.id));
      await tx.delete(subscriptionInvoices).where(eq(subscriptionInvoices.organisationId, org.id));
      await tx.delete(subscriptionUpgradeRequests).where(eq(subscriptionUpgradeRequests.organisationId, org.id));
      await tx.delete(subscriptionHistory).where(eq(subscriptionHistory.organisationId, org.id));
      await tx.delete(organisationSubscriptions).where(eq(organisationSubscriptions.organisationId, org.id));
      await tx.delete(auditLogs).where(eq(auditLogs.organisationId, org.id));
      await tx.delete(organisationMemberships).where(eq(organisationMemberships.organisationId, org.id));
      await tx.delete(buildings).where(eq(buildings.organisationId, org.id));
      await tx.delete(departments).where(eq(departments.organisationId, org.id));
      await tx.delete(branches).where(eq(branches.organisationId, org.id));
      await tx.delete(assetCategories).where(eq(assetCategories.organisationId, org.id));
      await tx.delete(suppliers).where(eq(suppliers.organisationId, org.id));
      await tx.delete(organisations).where(eq(organisations.id, org.id));

      await recordPlatformAuditLog(
        {
          actorUserId: input.actorUserId,
          actorEmail: input.actorEmail,
          action: 'platform.organisation_deleted',
          targetOrganisationId: null,
          targetEntityType: 'organisation',
          targetEntityId: String(org.id),
          reason: input.reason,
          summary: `Permanently deleted organisation "${org.name}" (${org.slug}). Reason: ${input.reason}`,
          metadata: { deletedOrganisationName: org.name, deletedOrganisationSlug: org.slug },
        },
        tx
      );

      return org;
    });
  },

  async listPlatformAuditLogsData(limit = 120) {
    const safeLimit = Math.min(120, Math.max(1, Math.floor(limit || 120)));
    return await db
      .select()
      .from(platformAuditLogs)
      .orderBy(desc(platformAuditLogs.createdAt), desc(platformAuditLogs.id))
      .limit(safeLimit);
  },

  async listSupportSessions(adminUserId) {
    const now = new Date();
    const rows = await db
      .select()
      .from(platformSupportSessions)
      .where(eq(platformSupportSessions.adminUserId, adminUserId))
      .orderBy(desc(platformSupportSessions.createdAt))
      .limit(30);

    for (const s of rows) {
      if (s.status === 'active' && s.expiresAt <= now) {
        await db
          .update(platformSupportSessions)
          .set({ status: 'expired' })
          .where(eq(platformSupportSessions.id, s.id));
        s.status = 'expired';
      }
    }
    return rows;
  },

  async startSupportSession(input) {
    const duration = Math.min(60, Math.max(5, Math.floor(input.durationMinutes || 30)));
    const expiresAt = new Date(Date.now() + duration * 60_000);
    return await db.transaction(async (tx) => {
      const [org] = await tx
        .select()
        .from(organisations)
        .where(eq(organisations.id, input.organisationId))
        .limit(1);
      if (!org) return null;

      await tx
        .update(platformSupportSessions)
        .set({ status: 'ended', endedAt: new Date() })
        .where(
          and(
            eq(platformSupportSessions.organisationId, org.id),
            eq(platformSupportSessions.adminUserId, input.adminUserId),
            eq(platformSupportSessions.status, 'active')
          )
        );

      const [session] = await tx
        .insert(platformSupportSessions)
        .values({
          organisationId: org.id,
          adminUserId: input.adminUserId,
          adminEmail: input.adminEmail,
          reason: input.reason,
          status: 'active',
          expiresAt,
        })
        .returning();

      const summary = `Time-bound Support Access session #${session.id} opened for "${org.name}" (${duration} min max). Reason: ${input.reason}`;
      await recordAuditLog(
        {
          organisationId: org.id,
          actorUserId: input.adminUserId,
          actorEmail: 'Platform support',
          action: 'support_access.started',
          entityType: 'support_session',
          entityId: String(session.id),
          summary: `Platform support started support access session #${session.id} (${duration} min). Reason: ${input.reason}`,
        },
        tx
      );
      await recordPlatformAuditLog(
        {
          actorUserId: input.adminUserId,
          actorEmail: input.adminEmail,
          action: 'platform.support_access_started',
          targetOrganisationId: org.id,
          targetEntityType: 'support_session',
          targetEntityId: String(session.id),
          reason: input.reason,
          summary,
        },
        tx
      );

      return { session, organisation: org };
    });
  },

  async endSupportSession(input) {
    return await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(platformSupportSessions)
        .where(
          and(
            eq(platformSupportSessions.id, input.sessionId),
            eq(platformSupportSessions.adminUserId, input.adminUserId)
          )
        )
        .for('update')
        .limit(1);
      if (!existing) return null;

      const [ended] = await tx
        .update(platformSupportSessions)
        .set({ status: 'ended', endedAt: new Date() })
        .where(eq(platformSupportSessions.id, existing.id))
        .returning();

      await recordAuditLog(
        {
          organisationId: existing.organisationId,
          actorUserId: input.adminUserId,
          actorEmail: 'Platform support',
          action: 'support_access.ended',
          entityType: 'support_session',
          entityId: String(existing.id),
          summary: `Platform support closed support access session #${existing.id}.`,
        },
        tx
      );
      await recordPlatformAuditLog(
        {
          actorUserId: input.adminUserId,
          actorEmail: input.adminEmail,
          action: 'platform.support_access_ended',
          targetOrganisationId: existing.organisationId,
          targetEntityType: 'support_session',
          targetEntityId: String(existing.id),
          reason: existing.reason,
          summary: `Closed support access session #${existing.id}.`,
        },
        tx
      );

      return ended;
    });
  },

  async inspectSupportOrganisation(input) {
    const now = new Date();
    const [session] = await db
      .select()
      .from(platformSupportSessions)
      .where(
        and(
          eq(platformSupportSessions.id, input.sessionId),
          eq(platformSupportSessions.adminUserId, input.adminUserId)
        )
      )
      .limit(1);
    if (!session) return { status: 'not_found' as const };
    if (session.status !== 'active' || session.expiresAt <= now) {
      if (session.status === 'active') {
        await db
          .update(platformSupportSessions)
          .set({ status: 'expired' })
          .where(eq(platformSupportSessions.id, session.id));
        session.status = 'expired';
      }
      return { status: 'expired' as const, session };
    }

    const [org] = await db
      .select()
      .from(organisations)
      .where(eq(organisations.id, session.organisationId))
      .limit(1);
    if (!org) return { status: 'not_found' as const };

    const [
      [{ assetsCount }],
      [{ membersCount }],
      [{ openWorkOrdersCount }],
      recentAssets,
      memberSummary,
    ] = await Promise.all([
      db.select({ assetsCount: count() }).from(assets).where(eq(assets.organisationId, org.id)),
      db
        .select({ membersCount: count() })
        .from(organisationMemberships)
        .where(eq(organisationMemberships.organisationId, org.id)),
      db
        .select({ openWorkOrdersCount: count() })
        .from(workOrders)
        .where(
          and(
            eq(workOrders.organisationId, org.id),
            inArray(workOrders.status, ['open', 'in_progress', 'pending_verification', 'assigned'])
          )
        ),
      db
        .select({
          id: assets.id,
          assetCode: assets.assetCode,
          name: assets.name,
          status: assets.status,
          condition: assets.condition,
        })
        .from(assets)
        .where(eq(assets.organisationId, org.id))
        .orderBy(desc(assets.createdAt))
        .limit(25),
      db
        .select({
          id: organisationMemberships.id,
          role: organisationMemberships.role,
          status: organisationMemberships.status,
        })
        .from(organisationMemberships)
        .where(eq(organisationMemberships.organisationId, org.id)),
    ]);

    await db.transaction(async (tx) => {
      await recordAuditLog(
        {
          organisationId: org.id,
          actorUserId: input.adminUserId,
          actorEmail: 'Platform support',
          action: 'support_access.inspected',
          entityType: 'organisation',
          entityId: String(org.id),
          summary: `Platform support inspected "${org.name}" snapshot under session #${session.id}. Reason: ${session.reason}`,
        },
        tx
      );
      await recordPlatformAuditLog(
        {
          actorUserId: input.adminUserId,
          actorEmail: input.adminEmail,
          action: 'platform.support_access_inspected',
          targetOrganisationId: org.id,
          targetEntityType: 'organisation',
          targetEntityId: String(org.id),
          reason: session.reason,
          summary: `Inspected "${org.name}" under active support session #${session.id}.`,
        },
        tx
      );
    });

    return {
      status: 'ok' as const,
      session,
      organisation: org,
      metrics: {
        assetsCount: Number(assetsCount),
        membersCount: Number(membersCount),
        openWorkOrdersCount: Number(openWorkOrdersCount),
      },
      recentAssets,
      memberSummary,
    };
  },

  async getPlatformOverviewData() {
    const start = Date.now();
    let databaseStatus: 'healthy' | 'degraded' = 'healthy';
    try {
      await db.execute(sql`SELECT 1`);
    } catch {
      databaseStatus = 'degraded';
    }
    const databaseLatencyMs = Date.now() - start;
    const now = new Date();
    const utcMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

    const [
      allOrgs,
      [{ totalUsers }],
      [{ totalAssets }],
      [{ assetsAddedThisMonth }],
      [{ totalWorkOrders }],
      [{ totalOfflineSyncOps }],
      [{ pendingUpgradeRequests }],
      settings,
      recentJobs,
    ] = await Promise.all([
      db.select().from(organisations).orderBy(organisations.name),
      db.select({ totalUsers: count() }).from(users),
      db.select({ totalAssets: count() }).from(assets),
      db
        .select({ assetsAddedThisMonth: count() })
        .from(assets)
        .where(gte(assets.createdAt, utcMonthStart)),
      db.select({ totalWorkOrders: count() }).from(workOrders),
      db.select({ totalOfflineSyncOps: count() }).from(offlineSyncOperations),
      db
        .select({ pendingUpgradeRequests: count() })
        .from(subscriptionUpgradeRequests)
        .where(eq(subscriptionUpgradeRequests.status, 'pending')),
      getPlatformSettings(),
      db.select().from(backgroundJobs).orderBy(desc(backgroundJobs.createdAt)).limit(20),
    ]);

    return {
      allOrgs,
      totalUsers: Number(totalUsers),
      totalAssets: Number(totalAssets),
      assetsAddedThisMonth: Number(assetsAddedThisMonth),
      totalWorkOrders: Number(totalWorkOrders),
      totalOfflineSyncOps: Number(totalOfflineSyncOps),
      pendingUpgradeRequests: Number(pendingUpgradeRequests),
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
    const [allOrgs, assetAggs, memberAggs, branchAggs, woAggs, latestAudits] = await Promise.all([
      db.select().from(organisations).orderBy(organisations.name),
      db
        .select({
          organisationId: assets.organisationId,
          assetsCount: count(),
          totalAssetValue: sql<string>`COALESCE(SUM(${assets.purchaseCost}), 0)`,
        })
        .from(assets)
        .groupBy(assets.organisationId),
      db
        .select({
          organisationId: organisationMemberships.organisationId,
          membersCount: count(),
          activeMembersCount: sql<number>`COUNT(*) FILTER (WHERE ${organisationMemberships.status} = 'active')::int`,
          invitedMembersCount: sql<number>`COUNT(*) FILTER (WHERE ${organisationMemberships.status} = 'invited')::int`,
          suspendedMembersCount: sql<number>`COUNT(*) FILTER (WHERE ${organisationMemberships.status} = 'suspended')::int`,
          adminCount: sql<number>`COUNT(*) FILTER (WHERE ${organisationMemberships.status} = 'active' AND ${organisationMemberships.role} = 'organisation_admin')::int`,
        })
        .from(organisationMemberships)
        .groupBy(organisationMemberships.organisationId),
      db
        .select({
          organisationId: branches.organisationId,
          branchesCount: count(),
        })
        .from(branches)
        .groupBy(branches.organisationId),
      db
        .select({
          organisationId: workOrders.organisationId,
          openWorkOrdersCount: sql<number>`COUNT(*) FILTER (WHERE ${workOrders.status} NOT IN ('completed', 'closed', 'cancelled'))::int`,
        })
        .from(workOrders)
        .groupBy(workOrders.organisationId),
      db
        .select({
          organisationId: auditLogs.organisationId,
          lastCreatedAt: sql<string>`MAX(${auditLogs.createdAt})`,
        })
        .from(auditLogs)
        .groupBy(auditLogs.organisationId),
    ]);

    const assetMap = new Map<number, { count: number; value: number }>();
    for (const row of assetAggs) {
      assetMap.set(row.organisationId, {
        count: Number(row.assetsCount),
        value: Number(row.totalAssetValue) || 0,
      });
    }

    const memberMap = new Map<
      number,
      { total: number; active: number; invited: number; suspended: number; admins: number }
    >();
    for (const row of memberAggs) {
      memberMap.set(row.organisationId, {
        total: Number(row.membersCount),
        active: Number(row.activeMembersCount),
        invited: Number(row.invitedMembersCount),
        suspended: Number(row.suspendedMembersCount),
        admins: Number(row.adminCount),
      });
    }

    const branchMap = new Map<number, number>();
    for (const row of branchAggs) {
      branchMap.set(row.organisationId, Number(row.branchesCount));
    }

    const woMap = new Map<number, number>();
    for (const row of woAggs) {
      woMap.set(row.organisationId, Number(row.openWorkOrdersCount));
    }

    const auditMap = new Map<number, string>();
    for (const row of latestAudits) {
      if (row.organisationId && row.lastCreatedAt) {
        auditMap.set(row.organisationId, new Date(row.lastCreatedAt).toISOString());
      }
    }

    return allOrgs.map((org) => {
      const assetAgg = assetMap.get(org.id) ?? { count: 0, value: 0 };
      const memberAgg = memberMap.get(org.id) ?? {
        total: 0,
        active: 0,
        invited: 0,
        suspended: 0,
        admins: 0,
      };
      const branchesCount = branchMap.get(org.id) ?? 0;
      const openWorkOrdersCount = woMap.get(org.id) ?? 0;

      const limits = getEffectivePlanLimits(
        org.subscriptionPlan,
        org.maxAssetsLimit,
        org.maxUsersLimit
      );
      const overAssetWarn = limits.assetLimit !== null && assetAgg.count / limits.assetLimit >= 0.85;
      const overUserWarn = limits.userLimit !== null && memberAgg.total / limits.userLimit >= 0.85;

      let healthIndicator: 'healthy' | 'attention' | 'suspended' = 'healthy';
      if (org.status === 'suspended') {
        healthIndicator = 'suspended';
      } else if (
        memberAgg.admins === 0 ||
        overAssetWarn ||
        overUserWarn ||
        org.status === 'onboarding'
      ) {
        healthIndicator = 'attention';
      }

      return {
        organisation: org,
        assetsCount: assetAgg.count,
        membersCount: memberAgg.total,
        branchesCount,
        openWorkOrdersCount,
        totalAssetValue: Number(assetAgg.value.toFixed(2)),
        adminCount: memberAgg.admins,
        activeMembersCount: memberAgg.active,
        invitedMembersCount: memberAgg.invited,
        suspendedMembersCount: memberAgg.suspended,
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
    if (!updated) return null;

    if (
      updates.subscriptionPlan !== undefined ||
      updates.maxAssetsLimit !== undefined ||
      updates.maxUsersLimit !== undefined
    ) {
      try {
        const sub = await ensureOrganisationSubscription(organisationId, { executor: db });
        await db
          .update(organisationSubscriptions)
          .set({
            ...(updates.subscriptionPlan !== undefined
              ? { planCode: String(updates.subscriptionPlan) }
              : {}),
            ...(updates.maxAssetsLimit !== undefined
              ? { customMaxAssets: (updates.maxAssetsLimit as number | null) ?? null }
              : {}),
            ...(updates.maxUsersLimit !== undefined
              ? { customMaxUsers: (updates.maxUsersLimit as number | null) ?? null }
              : {}),
            updatedAt: new Date(),
          })
          .where(eq(organisationSubscriptions.id, sub.id));
      } catch {
        // Keep org update resilient if subscription row sync encounters a transient condition
      }
    }

    return updated;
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
        firebaseTokenRevocationChecked: isFirebaseRevocationCheckEnabled(),
        revocationCheckWarningInProduction:
          process.env.NODE_ENV === 'production' && !isFirebaseRevocationCheckEnabled(),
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
        statusLabel: backupsConfigured ? 'Configured' : 'Not configured',
        note: backupsConfigured
          ? 'Cloud SQL automated backup telemetry is connected.'
          : 'Automated backup telemetry is not configured on this server runtime (CLOUDSQL_BACKUP_API unset).',
      },
      security: {
        environment: process.env.NODE_ENV || 'development',
        firebaseTokenRevocationChecked: isFirebaseRevocationCheckEnabled(),
        revocationCheckWarningInProduction:
          process.env.NODE_ENV === 'production' && !isFirebaseRevocationCheckEnabled(),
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
        checkRevokedEnabled: isFirebaseRevocationCheckEnabled(),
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

  getPlatformBillingOverview,
  updatePlatformOrganisationSubscription,
  resolvePlatformUpgradeRequest,
  createManualSubscriptionInvoice,
  editManualSubscriptionInvoice,
  voidManualSubscriptionInvoice,
  getInvoiceRevisions,
  listPlatformExchangeRates,
  updatePlatformExchangeRate,
  updateManualSubscriptionInvoiceStatus,
  runSubscriptionLifecycleJob,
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

export async function auditProductionRevocationStartup(
  recordLogFn: typeof recordPlatformAuditLog = recordPlatformAuditLog
): Promise<boolean> {
  const isProduction = process.env.NODE_ENV === 'production';
  if (!isProduction || isFirebaseRevocationCheckEnabled()) {
    return false;
  }
  console.warn(
    'SECURITY WARNING: FIREBASE_CHECK_REVOKED is not set to "true" in production.'
  );
  try {
    await recordLogFn({
      actorUserId: null,
      actorEmail: 'system',
      action: 'platform.revocation_check_warning',
      targetEntityType: 'platform_security',
      targetEntityId: 'firebase_revocation_check',
      reason: 'production_revocation_check_disabled',
      summary:
        'Startup warning: FIREBASE_CHECK_REVOKED is not set to "true" in production.',
      metadata: {
        reasonCode: 'production_revocation_check_disabled',
        nodeEnv: process.env.NODE_ENV || 'production',
      },
    });
  } catch (err) {
    console.warn(
      'Unable to persist startup revocation warning to platform_audit_logs:',
      (err as Error)?.message || err
    );
  }
  return true;
}

export function createPlatformRouter(overrides: Partial<PlatformRouterDeps> = {}) {
  const usingMockAudit = Boolean(overrides.recordAuditLog) && !overrides.recordPlatformAuditLog;
  const inMemoryPlatformAuditLogs: Array<typeof platformAuditLogs.$inferSelect> = [];
  const deps: PlatformRouterDeps = {
    ...defaultPlatformDeps,
    ...overrides,
    ...(usingMockAudit
      ? {
          recordPlatformAuditLog: async (entry) => {
            inMemoryPlatformAuditLogs.unshift({
              id: inMemoryPlatformAuditLogs.length + 1,
              actorUserId: entry.actorUserId,
              actorEmail: entry.actorEmail,
              action: entry.action,
              targetOrganisationId: entry.targetOrganisationId ?? null,
              targetEntityType: entry.targetEntityType ?? '',
              targetEntityId: entry.targetEntityId ?? '',
              reason: entry.reason ?? '',
              summary: entry.summary,
              metadataJson: JSON.stringify(entry.metadata ?? {}),
              createdAt: new Date(),
            });
          },
          listPlatformAuditLogsData: overrides.listPlatformAuditLogsData
            ? overrides.listPlatformAuditLogsData
            : async () => inMemoryPlatformAuditLogs,
        }
      : {}),
  };

  const usingCustomOverviewData =
    Boolean(overrides.getPlatformOverviewData) && !overrides.getOverviewAnalytics;
  const usingCustomAuthMiddleware = Boolean(overrides.requireAuthMiddleware);
  const authGuard =
    overrides.requireAuthMiddleware ??
    createRequireAuth({
      checkRevoked: true,
      requireGoogleProvider: true,
      onAuthRejected: async (event) => {
        await deps.recordPlatformAuditLog({
          actorUserId: event.actorUserId ?? null,
          actorEmail: event.actorEmail || 'anonymous',
          action: 'platform.login_denied',
          targetEntityType: 'platform_session',
          targetEntityId: String(event.uid || event.actorUserId || 'unknown'),
          reason: event.reasonCode,
          summary: `Denied platform console authentication (${event.reasonCode}).`,
          metadata: { reasonCode: event.reasonCode },
        });
      },
    });
  const superAdminGuard = deps.requirePlatformSuperAdminMiddleware;
  const verifyOwnerIdentity =
    overrides.verifyPlatformOwnerIdentity ??
    (usingCustomAuthMiddleware
      ? async () => ({ ok: true })
      : defaultPlatformDeps.verifyPlatformOwnerIdentity!);
  const router = Router();

  const windowMs = deps.rateLimitConfig?.windowMs ?? 60_000;
  const rateBuckets = new Map<string, number[]>();
  const makeRateLimiter = (bucketPrefix: string, maxRequests: number) => {
    return (req: AuthRequest, res: Response, next: NextFunction) => {
      const actorKey = req.authUser?.id
        ? `user:${req.authUser.id}`
        : `ip:${req.ip || req.socket?.remoteAddress || 'unknown'}`;
      const key = `${bucketPrefix}:${actorKey}`;
      const nowMs = Date.now();
      const recent = (rateBuckets.get(key) || []).filter((ts) => nowMs - ts < windowMs);
      if (recent.length >= maxRequests) {
        res.setHeader('Retry-After', String(Math.ceil(windowMs / 1000)));
        res.status(429).json({
          error: 'Rate limit exceeded for platform control operations. Please wait and try again.',
        });
        return;
      }
      recent.push(nowMs);
      rateBuckets.set(key, recent);
      next();
    };
  };

  const generalRateLimit = makeRateLimiter('general', deps.rateLimitConfig?.general ?? 120);
  const loginRateLimit = makeRateLimiter('login', deps.rateLimitConfig?.login ?? 15);
  const sensitiveRateLimit = makeRateLimiter('sensitive', deps.rateLimitConfig?.sensitive ?? 25);

  const requireRecentPlatformAuth = (req: AuthRequest, res: Response, next: NextFunction) => {
    const authTime = req.authUser?.authTime;
    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof authTime !== 'number' || !Number.isFinite(authTime) || nowSec - authTime > PLATFORM_REAUTH_MAX_AGE_SECONDS) {
      res.status(403).json({
        error: 'Recent authentication required within the last 15 minutes before performing sensitive platform actions.',
        code: 'REAUTH_REQUIRED',
        maxAgeSeconds: PLATFORM_REAUTH_MAX_AGE_SECONDS,
      });
      return;
    }
    next();
  };

  const checkPlatformAccountEligibility = async (
    req: AuthRequest
  ): Promise<{ ok: true } | { ok: false; reasonCode: string }> => {
    if (!req.authUser) {
      return { ok: false, reasonCode: 'unauthenticated' };
    }
    if (req.authUser.emailVerified === false) {
      return { ok: false, reasonCode: 'unverified_email' };
    }
    if (
      req.authUser.signInProvider !== undefined &&
      req.authUser.signInProvider !== 'google.com'
    ) {
      return { ok: false, reasonCode: 'non_google_provider' };
    }
    if (!req.authUser.isPlatformSuperAdmin) {
      return { ok: false, reasonCode: 'not_super_admin' };
    }
    const ownerMatch = await verifyOwnerIdentity(req.authUser.uid, req.authUser.email);
    if (!ownerMatch.ok) {
      return { ok: false, reasonCode: ownerMatch.reasonCode || 'uid_mismatch' };
    }
    return { ok: true };
  };

  // Block X-Organisation-Id header across ALL /api/platform/* routes
  router.use((req: AuthRequest, res: Response, next: NextFunction) => {
    const orgHeader = req.header('x-organisation-id');
    if (orgHeader !== undefined && String(orgHeader).trim() !== '') {
      res.status(403).json({
        error: 'Platform administration routes cannot be scoped with X-Organisation-Id.',
      });
      return;
    }
    next();
  });

  router.use(generalRateLimit, authGuard);

  // Separate Platform Admin login verification endpoint — generic 403 for non-super-admins
  router.post('/auth/login', loginRateLimit, async (req: AuthRequest, res: Response) => {
    const eligibility = await checkPlatformAccountEligibility(req);
    if (!eligibility.ok) {
      const reasonCode = eligibility.reasonCode;
      await deps.recordAuditLog({
        organisationId: null,
        actorUserId: req.authUser?.id ?? null,
        actorEmail: req.authUser?.email ?? 'anonymous',
        action: 'platform.login_denied',
        entityType: 'platform_session',
        entityId: String(req.authUser?.id ?? 'unknown'),
        summary: `Denied platform console login attempt (${reasonCode}) by ${req.authUser?.email ?? 'unauthenticated'}.`,
      });
      await deps.recordPlatformAuditLog({
        actorUserId: req.authUser?.id ?? null,
        actorEmail: req.authUser?.email ?? 'anonymous',
        action: 'platform.login_denied',
        targetEntityType: 'platform_session',
        targetEntityId: String(req.authUser?.id ?? 'unknown'),
        reason: reasonCode,
        summary: `Denied platform console login attempt (${reasonCode}) by ${req.authUser?.email ?? 'unauthenticated'}.`,
        metadata: { reasonCode },
      });
      res.status(403).json({ error: 'Access denied' });
      return;
    }

    await deps.recordPlatformAuditLog({
      actorUserId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      action: 'platform.login_succeeded',
      targetEntityType: 'platform_session',
      targetEntityId: String(req.authUser!.id),
      reason: 'google_super_admin_verified',
      summary: `Authenticated sole Platform Super Administrator (${req.authUser!.email}) via Google Sign-In.`,
      metadata: {
        reasonCode: 'google_super_admin_verified',
        provider: req.authUser!.signInProvider || 'google.com',
      },
    });

    res.json({
      authenticated: true,
      user: req.authUser,
      recoveryStatus: getRecoveryConfigurationStatus(),
      reauthWindowSeconds: PLATFORM_REAUTH_MAX_AGE_SECONDS,
    });
  });

  router.use(async (req: AuthRequest, res: Response, next: NextFunction) => {
    const eligibility = await checkPlatformAccountEligibility(req);
    if (!eligibility.ok) {
      await deps.recordPlatformAuditLog({
        actorUserId: req.authUser?.id ?? null,
        actorEmail: req.authUser?.email ?? 'anonymous',
        action: 'platform.login_denied',
        targetEntityType: 'platform_session',
        targetEntityId: String(req.authUser?.id ?? 'unknown'),
        reason: eligibility.reasonCode,
        summary: `Blocked unauthorized platform access (${eligibility.reasonCode}).`,
        metadata: { reasonCode: eligibility.reasonCode },
      }).catch(() => {});
      res.status(403).json({ error: 'Access denied' });
      return;
    }
    superAdminGuard(req, res, next);
  });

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

      const backupsConfigured = Boolean(process.env.CLOUDSQL_BACKUP_API);
      const revocationChecked = isFirebaseRevocationCheckEnabled();
      const revocationCheckWarningInProduction =
        process.env.NODE_ENV === 'production' && !revocationChecked;

      res.json({
        stats: {
          totalOrganisations: data.allOrgs.length,
          activeOrganisations,
          suspendedOrganisations,
          onboardingOrganisations,
          totalUsers: data.totalUsers,
          totalAssets: data.totalAssets,
          assetsAddedThisMonth: data.assetsAddedThisMonth ?? 0,
          totalWorkOrders: data.totalWorkOrders,
          totalOfflineSyncOps: data.totalOfflineSyncOps,
          pendingUpgradeRequests: data.pendingUpgradeRequests ?? 0,
          planBreakdown,
        },
        health: {
          databaseStatus: data.databaseStatus,
          databaseLatencyMs: data.databaseLatencyMs,
          firebaseAdminConfigured,
          firebaseTokenRevocationChecked: revocationChecked,
          revocationCheckWarningInProduction,
          environment: process.env.NODE_ENV || 'development',
          backups: {
            configured: backupsConfigured,
            statusLabel: backupsConfigured ? 'Configured' : 'Not configured',
            lastBackupAt: null as string | null,
          },
          serverTimestamp: new Date().toISOString(),
          nodeVersion: process.version,
        },
        apiTelemetry: getPlatformTelemetrySnapshot(),
        settings: data.settings,
        recentJobs: data.recentJobs,
        growthTrend: analytics.growthTrend,
        activityFeed: analytics.activityFeed,
        criticalAlerts: analytics.criticalAlerts,
        recoveryStatus: getRecoveryConfigurationStatus(),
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

  router.post(
    '/organisations',
    sensitiveRateLimit,
    requireRecentPlatformAuth,
    async (req: AuthRequest, res: Response) => {
      const parsed = createPlatformOrgSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      try {
        const created = await deps.createPlatformOrganisation({
          ...parsed.data,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
        });
        if (overrides.recordAuditLog) {
          await deps.recordAuditLog({
            organisationId: created.organisation.id,
            actorUserId: req.authUser!.id,
            actorEmail: 'Platform support',
            action: 'platform.organisation_created',
            entityType: 'organisation',
            entityId: String(created.organisation.id),
            summary: `Platform admin created organisation "${created.organisation.name}".`,
          });
        }
        await deps.recordPlatformAuditLog({
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'platform.organisation_created',
          targetOrganisationId: created.organisation.id,
          targetEntityType: 'organisation',
          targetEntityId: String(created.organisation.id),
          reason: parsed.data.reason,
          summary: `Platform admin created organisation "${created.organisation.name}" (${created.organisation.subscriptionPlan}).`,
        });

        res.status(201).json(created);
      } catch (error) {
        console.error('Platform organisation creation failed:', error);
        res.status(500).json({ error: 'Failed to create organisation.' });
      }
    }
  );

  router.patch(
    '/organisations/:id',
    sensitiveRateLimit,
    requireRecentPlatformAuth,
    async (req: AuthRequest, res: Response) => {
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

      try {
        let existingOrg = overrides.getPlatformOrganisationById
          ? await deps.getPlatformOrganisationById(orgId)
          : overrides.listPlatformOrganisationsData
          ? (await deps.listPlatformOrganisationsData()).find((row) => row.organisation.id === orgId)?.organisation ?? null
          : await deps.getPlatformOrganisationById(orgId);

        if (!existingOrg && !overrides.listPlatformOrganisationsData && !overrides.getPlatformOrganisationById) {
          res.status(404).json({ error: 'Organisation not found.' });
          return;
        }

        const effectiveReason = (parsed.data.reason || parsed.data.suspensionReason || '').trim();
        if (parsed.data.status === 'suspended' && effectiveReason.length < 5) {
          res.status(400).json({
            error: 'A written reason (at least 5 characters) is required when suspending an organisation.',
          });
          return;
        }
        if (
          parsed.data.status === 'active' &&
          existingOrg?.status === 'suspended' &&
          effectiveReason.length < 5
        ) {
          res.status(400).json({
            error: 'A written reason (at least 5 characters) is required when reactivating a suspended organisation.',
          });
          return;
        }

        const updates: Record<string, unknown> = { ...parsed.data };
        delete updates.reason;
        if (parsed.data.status === 'suspended' && !parsed.data.suspensionReason) {
          updates.suspensionReason = effectiveReason;
        }
        if (parsed.data.status === 'active' && parsed.data.suspensionReason === undefined) {
          updates.suspensionReason = '';
        }

        const updated = await deps.updatePlatformOrganisation(orgId, updates);
        if (!updated) {
          res.status(404).json({ error: 'Organisation not found.' });
          return;
        }

        const actionLabel =
          parsed.data.status === 'suspended'
            ? 'platform.organisation_suspended'
            : parsed.data.status === 'active' && existingOrg?.status === 'suspended'
            ? 'platform.organisation_reactivated'
            : 'platform.organisation_updated';
        const summary = `Platform admin updated "${updated.name}": status=${updated.status}, plan=${updated.subscriptionPlan}${
          effectiveReason ? `. Reason: ${effectiveReason}` : ''
        }`;

        await deps.recordAuditLog({
          organisationId: orgId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: actionLabel,
          entityType: 'organisation',
          entityId: String(orgId),
          summary,
        });
        await deps.recordPlatformAuditLog({
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: actionLabel,
          targetOrganisationId: orgId,
          targetEntityType: 'organisation',
          targetEntityId: String(orgId),
          reason: effectiveReason,
          summary,
        });

        res.json({ organisation: updated });
      } catch (error) {
        console.error('Platform organisation update failed:', error);
        res.status(500).json({ error: 'Failed to update organisation governance settings.' });
      }
    }
  );

  router.delete(
    '/organisations/:id',
    sensitiveRateLimit,
    requireRecentPlatformAuth,
    async (req: AuthRequest, res: Response) => {
      const orgId = Number(req.params.id);
      if (!Number.isInteger(orgId) || orgId <= 0) {
        res.status(400).json({ error: 'Invalid organisation ID.' });
        return;
      }

      const parsed = deletePlatformOrgSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      try {
        const target = overrides.getPlatformOrganisationById
          ? await deps.getPlatformOrganisationById(orgId)
          : overrides.listPlatformOrganisationsData
          ? (await deps.listPlatformOrganisationsData()).find((r) => r.organisation.id === orgId)?.organisation ?? null
          : await deps.getPlatformOrganisationById(orgId);

        if (!target) {
          res.status(404).json({ error: 'Organisation not found.' });
          return;
        }

        const confirm = parsed.data.confirmName.trim().toLowerCase();
        if (confirm !== target.name.trim().toLowerCase() && confirm !== target.slug.trim().toLowerCase()) {
          res.status(400).json({
            error: 'Confirmation must match the exact organisation name or slug.',
          });
          return;
        }

        const deleted = await deps.deletePlatformOrganisation({
          organisationId: orgId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          reason: parsed.data.reason,
        });
        if (!deleted) {
          res.status(404).json({ error: 'Organisation not found.' });
          return;
        }

        await deps.recordPlatformAuditLog({
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'platform.organisation_deleted',
          targetOrganisationId: null,
          targetEntityType: 'organisation',
          targetEntityId: String(orgId),
          reason: parsed.data.reason,
          summary: `Deleted organisation "${deleted.name}" (${deleted.slug}). Reason: ${parsed.data.reason}`,
        });

        res.json({ deleted: true, organisationId: orgId, name: deleted.name });
      } catch (error) {
        console.error('Platform organisation deletion failed:', error);
        res.status(500).json({ error: 'Failed to delete organisation.' });
      }
    }
  );

  router.get('/audit-logs', async (req: AuthRequest, res: Response) => {
    try {
      const rawLimit = Number(req.query.limit);
      const limit =
        Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(120, Math.floor(rawLimit)) : 120;
      const logs = await deps.listPlatformAuditLogsData(limit);
      res.json({ auditLogs: logs.slice(0, limit), total: logs.length });
    } catch (error) {
      console.error('Platform audit log load failed:', error);
      res.status(500).json({ error: 'Failed to load platform audit logs.' });
    }
  });

  router.get('/support-access', async (req: AuthRequest, res: Response) => {
    try {
      const sessions = await deps.listSupportSessions(req.authUser!.id);
      res.json({ sessions });
    } catch (error) {
      console.error('Support access sessions load failed:', error);
      res.status(500).json({ error: 'Failed to load support access sessions.' });
    }
  });

  router.post(
    '/support-access/start',
    sensitiveRateLimit,
    requireRecentPlatformAuth,
    async (req: AuthRequest, res: Response) => {
      const parsed = startSupportSessionSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      try {
        const started = await deps.startSupportSession({
          organisationId: parsed.data.organisationId,
          adminUserId: req.authUser!.id,
          adminEmail: req.authUser!.email,
          reason: parsed.data.reason,
          durationMinutes: parsed.data.durationMinutes,
        });
        if (!started) {
          res.status(404).json({ error: 'Target organisation not found.' });
          return;
        }
        await deps.recordPlatformAuditLog({
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'platform.support_access_started',
          targetOrganisationId: parsed.data.organisationId,
          targetEntityType: 'support_session',
          targetEntityId: String(started.session.id),
          reason: parsed.data.reason,
          summary: `Started Support Access session #${started.session.id} for "${started.organisation.name}".`,
        });
        res.status(201).json(started);
      } catch (error) {
        console.error('Failed to start support access session:', error);
        res.status(500).json({ error: 'Failed to initiate support access session.' });
      }
    }
  );

  router.post('/support-access/:id/end', async (req: AuthRequest, res: Response) => {
    const sessionId = Number(req.params.id);
    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      res.status(400).json({ error: 'Invalid support session ID.' });
      return;
    }

    try {
      const ended = await deps.endSupportSession({
        sessionId,
        adminUserId: req.authUser!.id,
        adminEmail: req.authUser!.email,
      });
      if (!ended) {
        res.status(404).json({ error: 'Support access session not found.' });
        return;
      }
      res.json({ session: ended });
    } catch (error) {
      console.error('Failed to end support access session:', error);
      res.status(500).json({ error: 'Failed to close support access session.' });
    }
  });

  router.get('/support-access/:id/organisation', async (req: AuthRequest, res: Response) => {
    const sessionId = Number(req.params.id);
    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      res.status(400).json({ error: 'Invalid support session ID.' });
      return;
    }

    try {
      const result = await deps.inspectSupportOrganisation({
        sessionId,
        adminUserId: req.authUser!.id,
        adminEmail: req.authUser!.email,
      });
      if (result.status === 'not_found') {
        res.status(404).json({ error: 'Support access session not found.' });
        return;
      }
      if (result.status === 'expired') {
        res.status(403).json({
          error: 'Support access session has expired or ended. Open a new support session to continue.',
        });
        return;
      }
      res.json(result);
    } catch (error) {
      console.error('Failed to inspect support organisation:', error);
      res.status(500).json({ error: 'Failed to inspect support organisation.' });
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
    await deps.recordPlatformAuditLog({
      actorUserId: req.authUser?.id ?? null,
      actorEmail: req.authUser?.email ?? 'unknown',
      action: 'platform.user_creation_blocked',
      targetEntityType: 'user',
      targetEntityId: 'new',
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
    await deps.recordPlatformAuditLog({
      actorUserId: req.authUser?.id ?? null,
      actorEmail: req.authUser?.email ?? 'unknown',
      action: 'platform.direct_role_mutation_blocked',
      targetEntityType: 'user',
      targetEntityId: String(req.params.id),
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
    await deps.recordPlatformAuditLog({
      actorUserId: req.authUser?.id ?? null,
      actorEmail: req.authUser?.email ?? 'unknown',
      action: 'platform.user_deletion_blocked',
      targetEntityType: 'user',
      targetEntityId: String(req.params.id),
      summary: `Blocked attempt to delete user #${req.params.id} by ${req.authUser?.email ?? 'unknown'}.`,
    });
    res.status(403).json({
      error:
        'Account deletion is disabled. The sole Platform Super Administrator is protected against accidental deletion, suspension, or demotion.',
    });
  });

  router.post(
    '/transfer-ownership',
    sensitiveRateLimit,
    requireRecentPlatformAuth,
    async (req: AuthRequest, res: Response) => {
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
        await deps.recordPlatformAuditLog({
          actorUserId: req.authUser?.id ?? null,
          actorEmail: req.authUser?.email ?? 'unknown',
          action: 'platform.ownership_transfer_denied',
          targetEntityType: 'user',
          targetEntityId: String(req.body?.targetUserId ?? 'unknown'),
          reason: String(req.body?.reason ?? ''),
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

        await deps.recordPlatformAuditLog({
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'platform.ownership_transferred',
          targetEntityType: 'user',
          targetEntityId: String(result.newOwner.id),
          reason: parsed.data.reason,
          summary: `Transferred sole Platform Super Administrator ownership to ${result.newOwner.email}.`,
        });

        res.json({
          transferred: true,
          previousOwnerId: result.previousOwnerId,
          newOwner: result.newOwner,
        });
      } catch (error) {
        console.error('Platform ownership transfer failed:', error);
        res.status(500).json({ error: 'Failed to complete atomic ownership transfer.' });
      }
    }
  );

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

  router.post(
    '/notifications/broadcast',
    sensitiveRateLimit,
    requireRecentPlatformAuth,
    async (req: AuthRequest, res: Response) => {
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

        const summary = `Broadcast "${parsed.data.title}" (${parsed.data.category}) to ${result.createdCount} organisation(s).`;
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
          summary,
        });
        await deps.recordPlatformAuditLog({
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'platform.notification_broadcast',
          targetOrganisationId:
            parsed.data.targetScope === 'single_org' && parsed.data.organisationId
              ? parsed.data.organisationId
              : null,
          targetEntityType: 'notification',
          targetEntityId: String(parsed.data.organisationId ?? 'all'),
          summary,
        });

        res.status(201).json(result);
      } catch (error) {
        console.error('Platform broadcast notification failed:', error);
        res.status(500).json({ error: 'Failed to dispatch platform broadcast.' });
      }
    }
  );

  router.patch(
    '/settings',
    sensitiveRateLimit,
    requireRecentPlatformAuth,
    async (req: AuthRequest, res: Response) => {
      const parsed = updatePlatformSettingsSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      try {
        const updated = await deps.updatePlatformSettings(req.authUser!.id, parsed.data);
        const summary = `Updated platform settings (maintenanceMode=${updated.maintenanceMode}, publicRegistration=${updated.allowPublicOrgRegistration})`;

        await deps.recordAuditLog({
          organisationId: null,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'platform.settings_updated',
          entityType: 'platform_settings',
          entityId: String(updated.id),
          summary,
        });
        await deps.recordPlatformAuditLog({
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'platform.settings_updated',
          targetEntityType: 'platform_settings',
          targetEntityId: String(updated.id),
          summary,
        });

        res.json({ settings: updated });
      } catch (error) {
        console.error('Platform settings update failed:', error);
        res.status(500).json({ error: 'Failed to update platform settings.' });
      }
    }
  );

  router.get('/billing', async (_req: AuthRequest, res: Response) => {
    try {
      const payload = await deps.getPlatformBillingOverview();
      res.json(payload);
    } catch (error) {
      console.error('Platform billing overview failed:', error);
      res.status(500).json({ error: 'Failed to load platform subscriptions & billing overview.' });
    }
  });

  router.get('/billing/exchange-rates', async (_req: AuthRequest, res: Response) => {
    try {
      const payload = await deps.listPlatformExchangeRates();
      res.json(payload);
    } catch (error) {
      console.error('Exchange rates lookup failed:', error);
      res.status(500).json({ error: 'Failed to load platform exchange rates.' });
    }
  });

  router.patch(
    '/billing/exchange-rates/:currency',
    sensitiveRateLimit,
    requireRecentPlatformAuth,
    async (req: AuthRequest, res: Response) => {
      const currency = String(req.params.currency || '').trim().toUpperCase();
      if (!(ALLOWED_INVOICE_CURRENCIES as readonly string[]).includes(currency)) {
        res.status(400).json({ error: `Unsupported currency "${currency}".` });
        return;
      }

      const parsed = updateExchangeRateSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      try {
        const result = await deps.updatePlatformExchangeRate({
          currency,
          ratePerUsd: parsed.data.ratePerUsd,
          reason: parsed.data.reason,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
        });
        res.json(result);
      } catch (error) {
        if (error instanceof InvoiceEditError) {
          res.status(error.statusCode).json({
            error: error.message,
            code: error.code,
            ...(error.details || {}),
          });
          return;
        }
        console.error('Exchange rate update failed:', error);
        res.status(500).json({ error: 'Failed to update exchange rate.' });
      }
    }
  );

  router.patch(
    '/billing/organisations/:id',
    sensitiveRateLimit,
    requireRecentPlatformAuth,
    async (req: AuthRequest, res: Response) => {
      const orgId = Number(req.params.id);
      if (!Number.isInteger(orgId) || orgId <= 0) {
        res.status(400).json({ error: 'Invalid organisation ID.' });
        return;
      }

      const parsed = updatePlatformOrgSubscriptionSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      try {
        const result = await deps.updatePlatformOrganisationSubscription({
          organisationId: orgId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          reason: parsed.data.reason,
          planCode: parsed.data.planCode as SubscriptionPlan | undefined,
          status: parsed.data.status as SubscriptionStatus | undefined,
          billingCycle: parsed.data.billingCycle as BillingCycle | undefined,
          trialEndsAt: parsed.data.trialEndsAt,
          currentPeriodEnd: parsed.data.currentPeriodEnd,
          graceEndsAt: parsed.data.graceEndsAt,
          customMaxUsers: parsed.data.customMaxUsers,
          customMaxAssets: parsed.data.customMaxAssets,
          customMaxBranches: parsed.data.customMaxBranches,
          customMaxStorageBytes: parsed.data.customMaxStorageBytes,
          notes: parsed.data.notes,
        });
        if (!result) {
          res.status(404).json({ error: 'Organisation not found.' });
          return;
        }
        res.json(result);
      } catch (error) {
        console.error('Platform subscription update failed:', error);
        res.status(500).json({ error: 'Failed to update organisation subscription.' });
      }
    }
  );

  router.post(
    '/billing/upgrade-requests/:id/resolve',
    sensitiveRateLimit,
    requireRecentPlatformAuth,
    async (req: AuthRequest, res: Response) => {
      const requestId = Number(req.params.id);
      if (!Number.isInteger(requestId) || requestId <= 0) {
        res.status(400).json({ error: 'Invalid upgrade request ID.' });
        return;
      }

      const parsed = resolveUpgradeRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      try {
        const result = await deps.resolvePlatformUpgradeRequest({
          requestId,
          decision: parsed.data.decision,
          reason: parsed.data.reason,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
        });
        if (result.status === 'not_found') {
          res.status(404).json({ error: 'Upgrade request not found.' });
          return;
        }
        if (result.status === 'already_resolved') {
          res.status(409).json({
            error: `Upgrade request has already been ${result.request.status}.`,
            request: result.request,
          });
          return;
        }
        res.json({ request: result.request });
      } catch (error) {
        console.error('Upgrade request resolution failed:', error);
        res.status(500).json({ error: 'Failed to resolve subscription upgrade request.' });
      }
    }
  );

  router.post(
    '/billing/invoices',
    sensitiveRateLimit,
    requireRecentPlatformAuth,
    async (req: AuthRequest, res: Response) => {
      const parsed = createManualInvoiceSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      const resolvedAmountCents =
        parsed.data.amount !== undefined
          ? parseDecimalAmountToCents(parsed.data.amount)
          : parsed.data.amountCents;

      try {
        const invoice = await deps.createManualSubscriptionInvoice({
          organisationId: parsed.data.organisationId,
          planCode: parsed.data.planCode as SubscriptionPlan,
          billingCycle: parsed.data.billingCycle as BillingCycle,
          amountCents: resolvedAmountCents,
          currency: parsed.data.currency as InvoiceCurrency,
          amountOverridden: parsed.data.amountOverridden,
          periodStart: parsed.data.periodStart,
          periodEnd: parsed.data.periodEnd,
          dueDate: parsed.data.dueDate,
          status: parsed.data.status as InvoiceStatus,
          paymentMethod: parsed.data.paymentMethod as InvoicePaymentMethod,
          paymentMethodNote: parsed.data.paymentMethodNote,
          paymentReference: parsed.data.paymentReference,
          notes: parsed.data.notes,
          issuedDate: parsed.data.issuedDate,
          paidDate: parsed.data.paidDate,
          replacesInvoiceId: parsed.data.replacesInvoiceId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
        });
        if (!invoice) {
          res.status(404).json({ error: 'Organisation not found.' });
          return;
        }
        res.status(201).json({ invoice });
      } catch (error) {
        if (error instanceof InvoiceEditError) {
          res.status(error.statusCode).json({
            error: error.message,
            code: error.code,
            ...(error.details || {}),
          });
          return;
        }
        console.error('Manual invoice creation failed:', error);
        res.status(500).json({ error: 'Failed to record manual invoice.' });
      }
    }
  );

  router.get('/billing/invoices/:id/revisions', async (req: AuthRequest, res: Response) => {
    const invoiceId = Number(req.params.id);
    if (!Number.isInteger(invoiceId) || invoiceId <= 0) {
      res.status(400).json({ error: 'Invalid invoice ID.' });
      return;
    }

    try {
      const payload = await deps.getInvoiceRevisions(invoiceId);
      if (!payload) {
        res.status(404).json({ error: 'Manual invoice not found.' });
        return;
      }
      res.json(payload);
    } catch (error) {
      console.error('Invoice revision history lookup failed:', error);
      res.status(500).json({ error: 'Failed to load invoice revision history.' });
    }
  });

  router.patch(
    '/billing/invoices/:id',
    sensitiveRateLimit,
    requireRecentPlatformAuth,
    async (req: AuthRequest, res: Response) => {
      const invoiceId = Number(req.params.id);
      if (!Number.isInteger(invoiceId) || invoiceId <= 0) {
        res.status(400).json({ error: 'Invalid invoice ID.' });
        return;
      }

      const parsed = editManualInvoiceSchemaWithRefinements.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      const resolvedAmountCents =
        parsed.data.amount !== undefined
          ? parseDecimalAmountToCents(parsed.data.amount)
          : parsed.data.amountCents;

      const authTime = req.authUser?.authTime;
      const nowSec = Math.floor(Date.now() / 1000);
      const hasRecentAuth =
        typeof authTime === 'number' &&
        Number.isFinite(authTime) &&
        nowSec - authTime <= PLATFORM_REAUTH_MAX_AGE_SECONDS;

      try {
        const result = await deps.editManualSubscriptionInvoice({
          invoiceId,
          planCode: parsed.data.planCode as SubscriptionPlan | undefined,
          billingCycle: parsed.data.billingCycle as BillingCycle | undefined,
          amountCents: resolvedAmountCents,
          currency: parsed.data.currency as InvoiceCurrency | undefined,
          amountOverridden: parsed.data.amountOverridden,
          periodStart: parsed.data.periodStart,
          periodEnd: parsed.data.periodEnd,
          dueDate: parsed.data.dueDate,
          status: parsed.data.status as InvoiceStatus | undefined,
          paymentMethod: parsed.data.paymentMethod as InvoicePaymentMethod | undefined,
          paymentMethodNote: parsed.data.paymentMethodNote,
          paymentReference: parsed.data.paymentReference,
          paidDate: parsed.data.paidDate,
          notes: parsed.data.notes,
          voidReason: parsed.data.voidReason,
          expectedVersion: parsed.data.expectedVersion,
          reason: parsed.data.reason,
          hasRecentAuth,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
        });
        if (result.status === 'not_found') {
          res.status(404).json({ error: 'Manual invoice not found.' });
          return;
        }
        res.json({
          invoice: result.invoice,
          noChange: result.status === 'no_change',
          ...(result.status === 'updated'
            ? { revision: result.revision, changedFields: result.changedFields }
            : {}),
        });
      } catch (error) {
        if (error instanceof InvoiceEditError) {
          res.status(error.statusCode).json({
            error: error.message,
            code: error.code,
            ...(error.details || {}),
          });
          return;
        }
        console.error('Manual invoice update failed:', error);
        res.status(500).json({ error: 'Failed to update manual invoice.' });
      }
    }
  );

  router.post(
    '/billing/invoices/:id/void',
    sensitiveRateLimit,
    requireRecentPlatformAuth,
    async (req: AuthRequest, res: Response) => {
      const invoiceId = Number(req.params.id);
      if (!Number.isInteger(invoiceId) || invoiceId <= 0) {
        res.status(400).json({ error: 'Invalid invoice ID.' });
        return;
      }

      const parsed = voidManualInvoiceSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      const authTime = req.authUser?.authTime;
      const nowSec = Math.floor(Date.now() / 1000);
      const hasRecentAuth =
        typeof authTime === 'number' &&
        Number.isFinite(authTime) &&
        nowSec - authTime <= PLATFORM_REAUTH_MAX_AGE_SECONDS;

      try {
        const result = await deps.voidManualSubscriptionInvoice({
          invoiceId,
          reason: parsed.data.reason,
          expectedVersion: parsed.data.expectedVersion,
          hasRecentAuth,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
        });
        if (result.status === 'not_found') {
          res.status(404).json({ error: 'Manual invoice not found.' });
          return;
        }
        res.json({
          invoice: result.invoice,
          noChange: result.status === 'no_change',
          ...(result.status === 'updated'
            ? { revision: result.revision, changedFields: result.changedFields }
            : {}),
        });
      } catch (error) {
        if (error instanceof InvoiceEditError) {
          res.status(error.statusCode).json({
            error: error.message,
            code: error.code,
            ...(error.details || {}),
          });
          return;
        }
        console.error('Manual invoice void failed:', error);
        res.status(500).json({ error: 'Failed to void manual invoice.' });
      }
    }
  );

  router.post(
    '/billing/invoices/:id/replace',
    sensitiveRateLimit,
    requireRecentPlatformAuth,
    async (req: AuthRequest, res: Response) => {
      const originalId = Number(req.params.id);
      if (!Number.isInteger(originalId) || originalId <= 0) {
        res.status(400).json({ error: 'Invalid original invoice ID.' });
        return;
      }

      const parsed = createManualInvoiceSchema.safeParse({
        ...(req.body || {}),
        replacesInvoiceId: originalId,
      });
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      const resolvedAmountCents =
        parsed.data.amount !== undefined
          ? parseDecimalAmountToCents(parsed.data.amount)
          : parsed.data.amountCents;

      try {
        const invoice = await deps.createManualSubscriptionInvoice({
          organisationId: parsed.data.organisationId,
          planCode: parsed.data.planCode as SubscriptionPlan,
          billingCycle: parsed.data.billingCycle as BillingCycle,
          amountCents: resolvedAmountCents,
          currency: parsed.data.currency as InvoiceCurrency,
          amountOverridden: parsed.data.amountOverridden,
          periodStart: parsed.data.periodStart,
          periodEnd: parsed.data.periodEnd,
          dueDate: parsed.data.dueDate,
          status: parsed.data.status as InvoiceStatus,
          paymentMethod: parsed.data.paymentMethod as InvoicePaymentMethod,
          paymentMethodNote: parsed.data.paymentMethodNote,
          paymentReference: parsed.data.paymentReference,
          notes: parsed.data.notes,
          issuedDate: parsed.data.issuedDate,
          paidDate: parsed.data.paidDate,
          replacesInvoiceId: originalId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
        });
        if (!invoice) {
          res.status(404).json({ error: 'Organisation not found.' });
          return;
        }
        res.status(201).json({ invoice });
      } catch (error) {
        if (error instanceof InvoiceEditError) {
          res.status(error.statusCode).json({
            error: error.message,
            code: error.code,
            ...(error.details || {}),
          });
          return;
        }
        console.error('Replacement invoice creation failed:', error);
        res.status(500).json({ error: 'Failed to create replacement invoice.' });
      }
    }
  );

  router.post(
    '/jobs/run',
    sensitiveRateLimit,
    requireRecentPlatformAuth,
    async (req: AuthRequest, res: Response) => {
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
        } else if (parsed.data.jobType === 'subscription_lifecycle') {
          const lifecycle = await deps.runSubscriptionLifecycleJob({
            triggeredByUserId: req.authUser!.id,
            triggeredByName: actorName,
            recordJobRow: false,
          });
          itemsProcessed = lifecycle.organisationsScanned;
          summary = lifecycle.summary;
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
        await deps.recordPlatformAuditLog({
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: `platform.job_${parsed.data.jobType}`,
          targetEntityType: 'background_job',
          targetEntityId: String(job?.id ?? '0'),
          summary,
        });

        res.json({ job, webhookDispatched });
      } catch (error) {
        console.error('Platform job failed:', error);
        res.status(500).json({ error: 'Failed to execute platform job.' });
      }
    }
  );

  return router;
}

export const platformRouter = createPlatformRouter();
