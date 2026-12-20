import type { NextFunction, RequestHandler, Response } from 'express';
import { and, count, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  assetAssignments,
  assets,
  auditFindings,
  auditLogs,
  branches,
  faultReports,
  notifications,
  organisationMemberships,
  organisationSubscriptions,
  organisations,
  physicalVerifications,
  platformAuditLogs,
  platformSettings,
  subscriptionHistory,
  subscriptionInvoices,
  subscriptionPlans,
  subscriptionUpgradeRequests,
} from '../../db/schema.ts';
import {
  TenantOwnershipError,
  getPlatformSettings,
  recordAuditLog,
  recordBackgroundJob,
  recordPlatformAuditLog,
} from '../../db/queries.ts';
import type { AuthRequest } from '../../middleware/auth.ts';
import {
  PLAN_FEATURE_LABELS,
  SUBSCRIPTION_PLAN_CATALOG,
  estimateAttachmentBytes,
  formatStorageBytes,
  getSubscriptionPlanDefinition,
  mergeSubscriptionPlanFeatures,
} from '../../shared/asetra.ts';
import type {
  BillingCycle,
  InvoiceStatus,
  PlanFeatureKey,
  SubscriptionPlan,
  SubscriptionPlanFeatures,
  SubscriptionStatus,
} from '../../shared/asetra.ts';

export type SubscriptionErrorCode =
  | 'SUBSCRIPTION_LIMIT_REACHED'
  | 'SUBSCRIPTION_WRITE_LOCKED'
  | 'STORAGE_LIMIT_REACHED'
  | 'PLAN_FEATURE_NOT_INCLUDED';

export class SubscriptionQuotaError extends TenantOwnershipError {
  code: SubscriptionErrorCode;

  constructor(
    code: SubscriptionErrorCode,
    message: string,
    details?: Record<string, unknown>
  ) {
    super(403, message, { ...(details || {}), code });
    this.name = 'SubscriptionQuotaError';
    this.code = code;
  }
}

export class SubscriptionFeatureError extends SubscriptionQuotaError {
  feature: PlanFeatureKey;
  planCode: SubscriptionPlan;

  constructor(
    feature: PlanFeatureKey,
    planCode: SubscriptionPlan,
    planName: string
  ) {
    const label = PLAN_FEATURE_LABELS[feature];
    super(
      'PLAN_FEATURE_NOT_INCLUDED',
      `Not included in your plan: ${label} is not available on the ${planName} plan. Upgrade your subscription to access this feature.`,
      { feature, planCode, planName }
    );
    this.name = 'SubscriptionFeatureError';
    this.feature = feature;
    this.planCode = planCode;
  }
}

export function isValidSubscriptionPlanCode(
  value?: string | null
): value is SubscriptionPlan {
  return value === 'starter' || value === 'professional' || value === 'enterprise';
}

export function getDefaultExistingOrgPlanCode(): SubscriptionPlan {
  const configured = (process.env.DEFAULT_EXISTING_ORG_PLAN || '').trim().toLowerCase();
  if (isValidSubscriptionPlanCode(configured)) return configured;
  return 'professional';
}

export function getDefaultExistingOrgSubscriptionStatus(): 'trial' | 'active' {
  const configured = (process.env.DEFAULT_EXISTING_ORG_SUBSCRIPTION_STATUS || '')
    .trim()
    .toLowerCase();
  if (configured === 'trial' || configured === 'active') return configured;
  return 'active';
}

export interface EffectiveSubscriptionLimits {
  maxUsers: number | null;
  maxAssets: number | null;
  maxBranches: number | null;
  maxStorageBytes: number | null;
}

export interface OrganisationUsageSnapshot {
  usersCount: number;
  activeUsersCount: number;
  invitedUsersCount: number;
  assetsCount: number;
  branchesCount: number;
  storageBytes: number;
}

export interface EvaluatedSubscriptionStatus {
  planCode: SubscriptionPlan;
  planName: string;
  status: SubscriptionStatus;
  billingCycle: BillingCycle;
  trialEndsAt: string | null;
  currentPeriodStart: string;
  currentPeriodEnd: string | null;
  graceEndsAt: string | null;
  daysUntilTrialEnds: number | null;
  daysUntilGraceEnds: number | null;
  isTrialExpired: boolean;
  isGraceExpired: boolean;
  isWriteLocked: boolean;
  writeLockReason: string | null;
  overLimitResources: Array<'users' | 'assets' | 'branches' | 'storage'>;
  nearLimitResources: Array<'users' | 'assets' | 'branches' | 'storage'>;
  limits: EffectiveSubscriptionLimits;
  customOverrides: {
    maxUsers: number | null;
    maxAssets: number | null;
    maxBranches: number | null;
    maxStorageBytes: number | null;
  };
  usage: OrganisationUsageSnapshot;
  percentages: {
    users: number | null;
    assets: number | null;
    branches: number | null;
    storage: number | null;
  };
  onlinePaymentsConnected: false;
  paymentStatusLabel: string;
}

type DbExecutor = Pick<
  typeof db,
  'select' | 'insert' | 'update' | 'delete' | 'execute'
>;

let seededPlansOnce = false;

export async function ensureSubscriptionPlansSeeded(
  executor: DbExecutor = db
): Promise<Array<typeof subscriptionPlans.$inferSelect>> {
  const existing = await executor
    .select()
    .from(subscriptionPlans)
    .orderBy(subscriptionPlans.id);

  if (existing.length >= 3) {
    seededPlansOnce = true;
    return existing;
  }

  const catalogList = Object.values(SUBSCRIPTION_PLAN_CATALOG);
  for (const plan of catalogList) {
    await executor
      .insert(subscriptionPlans)
      .values({
        code: plan.code,
        name: plan.label,
        description: plan.description,
        monthlyPriceCents: plan.monthlyPriceCents,
        annualPriceCents: plan.annualPriceCents,
        currency: plan.currency,
        maxUsers: plan.maxUsers,
        maxAssets: plan.maxAssets,
        maxBranches: plan.maxBranches,
        maxStorageBytes: plan.maxStorageBytes,
        featuresJson: JSON.stringify(plan.features),
        isActive: true,
      })
      .onConflictDoNothing({ target: subscriptionPlans.code });
  }

  seededPlansOnce = true;
  return await executor
    .select()
    .from(subscriptionPlans)
    .orderBy(subscriptionPlans.id);
}

export async function ensureOrganisationSubscription(
  organisationId: number,
  options: {
    initialStatus?: SubscriptionStatus;
    trialDays?: number;
    planCode?: string;
    billingCycle?: BillingCycle;
    executor?: DbExecutor;
    forUpdate?: boolean;
  } = {}
): Promise<typeof organisationSubscriptions.$inferSelect> {
  const executor = options.executor ?? db;
  if (!seededPlansOnce) {
    await ensureSubscriptionPlansSeeded(executor);
  }

  const baseSelect = executor
    .select()
    .from(organisationSubscriptions)
    .where(eq(organisationSubscriptions.organisationId, organisationId));

  const [existing] = options.forUpdate
    ? await (baseSelect as any).for('update').limit(1)
    : await baseSelect.limit(1);

  if (existing) return existing;

  const [org] = await executor
    .select()
    .from(organisations)
    .where(eq(organisations.id, organisationId))
    .limit(1);

  const requestedPlan = options.planCode;
  const planCode = isValidSubscriptionPlanCode(requestedPlan)
    ? requestedPlan
    : isValidSubscriptionPlanCode(org?.subscriptionPlan)
      ? org.subscriptionPlan
      : getDefaultExistingOrgPlanCode();
  const planDef = getSubscriptionPlanDefinition(planCode);
  const now = new Date();
  const isSuspendedOrg = org?.status === 'suspended';
  const status: SubscriptionStatus = isSuspendedOrg
    ? 'suspended'
    : options.initialStatus ?? getDefaultExistingOrgSubscriptionStatus();

  const trialDays = options.trialDays ?? planDef.trialDays;
  const trialEndsAt =
    status === 'trial'
      ? new Date(now.getTime() + trialDays * 24 * 60 * 60 * 1000)
      : null;
  const currentPeriodEnd =
    status === 'trial' && trialEndsAt
      ? trialEndsAt
      : new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

  const [inserted] = await executor
    .insert(organisationSubscriptions)
    .values({
      organisationId,
      planCode,
      status,
      billingCycle: options.billingCycle ?? 'monthly',
      trialEndsAt,
      currentPeriodStart: now,
      currentPeriodEnd,
      customMaxUsers: org?.maxUsersLimit ?? null,
      customMaxAssets: org?.maxAssetsLimit ?? null,
    })
    .onConflictDoNothing({ target: organisationSubscriptions.organisationId })
    .returning();

  if (inserted) return inserted;

  const [fallback] = await executor
    .select()
    .from(organisationSubscriptions)
    .where(eq(organisationSubscriptions.organisationId, organisationId))
    .limit(1);
  return fallback;
}

export interface BackfillMissingSubscriptionsResult {
  checkedCount: number;
  createdCount: number;
  skippedCount: number;
  defaultPlanCode: SubscriptionPlan;
  defaultStatus: 'trial' | 'active';
  createdOrganisationIds: number[];
}

export async function backfillMissingOrganisationSubscriptions(
  options: {
    defaultPlanCode?: SubscriptionPlan;
    defaultStatus?: 'trial' | 'active';
    overrideOrgPlan?: boolean;
    executor?: DbExecutor;
  } = {}
): Promise<BackfillMissingSubscriptionsResult> {
  const executor = options.executor ?? db;
  const defaultPlanCode =
    options.defaultPlanCode && isValidSubscriptionPlanCode(options.defaultPlanCode)
      ? options.defaultPlanCode
      : getDefaultExistingOrgPlanCode();
  const defaultStatus =
    options.defaultStatus === 'trial' || options.defaultStatus === 'active'
      ? options.defaultStatus
      : getDefaultExistingOrgSubscriptionStatus();

  await ensureSubscriptionPlansSeeded(executor);

  const allOrgs = await executor
    .select({
      id: organisations.id,
      name: organisations.name,
      status: organisations.status,
      subscriptionPlan: organisations.subscriptionPlan,
      maxUsersLimit: organisations.maxUsersLimit,
      maxAssetsLimit: organisations.maxAssetsLimit,
      existingSubId: organisationSubscriptions.id,
    })
    .from(organisations)
    .leftJoin(
      organisationSubscriptions,
      eq(organisationSubscriptions.organisationId, organisations.id)
    )
    .orderBy(organisations.id);

  const missingOrgs = allOrgs.filter((row) => row.existingSubId === null);
  const createdOrganisationIds: number[] = [];

  for (const org of missingOrgs) {
    const planCode: SubscriptionPlan =
      !options.overrideOrgPlan && isValidSubscriptionPlanCode(org.subscriptionPlan)
        ? org.subscriptionPlan
        : defaultPlanCode;
    const planDef = getSubscriptionPlanDefinition(planCode);
    const now = new Date();
    const initialStatus: SubscriptionStatus =
      org.status === 'suspended' ? 'suspended' : defaultStatus;
    const trialEndsAt =
      initialStatus === 'trial'
        ? new Date(now.getTime() + planDef.trialDays * 24 * 60 * 60 * 1000)
        : null;
    const currentPeriodEnd =
      initialStatus === 'trial' && trialEndsAt
        ? trialEndsAt
        : new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

    // Strictly insert-only: never alters existing organisation_subscriptions or organisations rows.
    const [inserted] = await executor
      .insert(organisationSubscriptions)
      .values({
        organisationId: org.id,
        planCode,
        status: initialStatus,
        billingCycle: 'monthly',
        trialEndsAt,
        currentPeriodStart: now,
        currentPeriodEnd,
        customMaxUsers: org.maxUsersLimit ?? null,
        customMaxAssets: org.maxAssetsLimit ?? null,
      })
      .onConflictDoNothing({ target: organisationSubscriptions.organisationId })
      .returning();

    if (inserted) {
      createdOrganisationIds.push(org.id);
      await recordSubscriptionHistoryEntry(
        {
          organisationId: org.id,
          eventType: 'subscription_backfilled',
          newPlanCode: inserted.planCode,
          newStatus: inserted.status,
          reason: `Default subscription (${inserted.planCode}/${inserted.status}) provisioned for organisation without a subscription record.`,
          actorEmail: 'system@asetra.local',
          metadata: { defaultPlanCode, defaultStatus },
        },
        executor
      );
    }
  }

  return {
    checkedCount: allOrgs.length,
    createdCount: createdOrganisationIds.length,
    skippedCount: allOrgs.length - createdOrganisationIds.length,
    defaultPlanCode,
    defaultStatus,
    createdOrganisationIds,
  };
}

export interface ResolvedOrganisationPlanFeatures {
  planCode: SubscriptionPlan;
  planName: string;
  features: SubscriptionPlanFeatures;
}

export type PlanFeatureResolver = (
  organisationId: number,
  fallbackPlanCode?: string | null
) => Promise<ResolvedOrganisationPlanFeatures>;

export async function resolveOrganisationPlanFeatures(
  organisationId: number,
  fallbackPlanCode?: string | null,
  executor: DbExecutor = db
): Promise<ResolvedOrganisationPlanFeatures> {
  const [sub] = await executor
    .select({
      planCode: organisationSubscriptions.planCode,
    })
    .from(organisationSubscriptions)
    .where(eq(organisationSubscriptions.organisationId, organisationId))
    .limit(1);

  let effectivePlanCode = sub?.planCode ?? null;
  if (!effectivePlanCode && isValidSubscriptionPlanCode(fallbackPlanCode)) {
    effectivePlanCode = fallbackPlanCode;
  }
  if (!effectivePlanCode) {
    const [org] = await executor
      .select({ subscriptionPlan: organisations.subscriptionPlan })
      .from(organisations)
      .where(eq(organisations.id, organisationId))
      .limit(1);
    effectivePlanCode = isValidSubscriptionPlanCode(org?.subscriptionPlan)
      ? org.subscriptionPlan
      : getDefaultExistingOrgPlanCode();
  }

  const [planRow] = await executor
    .select({
      code: subscriptionPlans.code,
      name: subscriptionPlans.name,
      featuresJson: subscriptionPlans.featuresJson,
    })
    .from(subscriptionPlans)
    .where(eq(subscriptionPlans.code, effectivePlanCode))
    .limit(1);

  const def = getSubscriptionPlanDefinition(effectivePlanCode);
  return {
    planCode: def.code,
    planName: planRow?.name || def.label,
    features: mergeSubscriptionPlanFeatures(def.code, planRow?.featuresJson),
  };
}

export function createRequirePlanFeature(
  resolver: PlanFeatureResolver = (orgId, fallbackPlanCode) =>
    resolveOrganisationPlanFeatures(orgId, fallbackPlanCode)
): (feature: PlanFeatureKey) => RequestHandler {
  return (feature: PlanFeatureKey): RequestHandler => {
    return async (req: AuthRequest, res: Response, next: NextFunction) => {
      const org = req.orgContext?.organisation;
      if (!org) {
        res.status(403).json({ error: 'Organisation context is required.' });
        return;
      }

      try {
        const resolved = await resolver(org.id, org.subscriptionPlan);
        if (!resolved.features[feature]) {
          const err = new SubscriptionFeatureError(
            feature,
            resolved.planCode,
            resolved.planName
          );
          res.status(403).json({
            error: err.message,
            code: err.code,
            feature: err.feature,
            planCode: err.planCode,
            planName: resolved.planName,
          });
          return;
        }
        next();
      } catch (error) {
        console.error(`Failed to verify plan feature (${feature}):`, error);
        res.status(500).json({ error: 'Failed to verify organisation plan entitlements.' });
      }
    };
  };
}

export const requirePlanFeature = createRequirePlanFeature();

export async function calculateOrganisationStorageBytes(
  organisationId: number,
  executor: DbExecutor = db
): Promise<number> {
  const [[assetRow], [faultRow], [assignRow], [verifRow], [findingRow]] =
    await Promise.all([
      executor
        .select({
          total: sql<number>`COALESCE(SUM(OCTET_LENGTH(${assets.photoUrl}) + OCTET_LENGTH(${assets.documentUrl})), 0)::bigint`,
        })
        .from(assets)
        .where(eq(assets.organisationId, organisationId)),
      executor
        .select({
          total: sql<number>`COALESCE(SUM(OCTET_LENGTH(${faultReports.photoUrl})), 0)::bigint`,
        })
        .from(faultReports)
        .where(eq(faultReports.organisationId, organisationId)),
      executor
        .select({
          total: sql<number>`COALESCE(SUM(OCTET_LENGTH(${assetAssignments.handoverPhotoUrl}) + OCTET_LENGTH(${assetAssignments.returnPhotoUrl})), 0)::bigint`,
        })
        .from(assetAssignments)
        .where(eq(assetAssignments.organisationId, organisationId)),
      executor
        .select({
          total: sql<number>`COALESCE(SUM(OCTET_LENGTH(${physicalVerifications.photoUrl})), 0)::bigint`,
        })
        .from(physicalVerifications)
        .where(eq(physicalVerifications.organisationId, organisationId)),
      executor
        .select({
          total: sql<number>`COALESCE(SUM(OCTET_LENGTH(${auditFindings.photoUrl}) + OCTET_LENGTH(${auditFindings.evidenceUrl})), 0)::bigint`,
        })
        .from(auditFindings)
        .where(eq(auditFindings.organisationId, organisationId)),
    ]);

  return (
    Number(assetRow?.total ?? 0) +
    Number(faultRow?.total ?? 0) +
    Number(assignRow?.total ?? 0) +
    Number(verifRow?.total ?? 0) +
    Number(findingRow?.total ?? 0)
  );
}

export async function getOrganisationUsageSnapshot(
  organisationId: number,
  executor: DbExecutor = db
): Promise<OrganisationUsageSnapshot> {
  const [memberRows, [assetCountRow], [branchCountRow], storageBytes] =
    await Promise.all([
      executor
        .select({
          activeUsersCount: sql<number>`COUNT(*) FILTER (WHERE ${organisationMemberships.status} = 'active')::int`,
          invitedUsersCount: sql<number>`COUNT(*) FILTER (WHERE ${organisationMemberships.status} = 'invited')::int`,
        })
        .from(organisationMemberships)
        .where(eq(organisationMemberships.organisationId, organisationId)),
      executor
        .select({ total: count() })
        .from(assets)
        .where(eq(assets.organisationId, organisationId)),
      executor
        .select({ total: count() })
        .from(branches)
        .where(eq(branches.organisationId, organisationId)),
      calculateOrganisationStorageBytes(organisationId, executor),
    ]);

  const activeUsersCount = Number(memberRows[0]?.activeUsersCount ?? 0);
  const invitedUsersCount = Number(memberRows[0]?.invitedUsersCount ?? 0);

  return {
    usersCount: activeUsersCount + invitedUsersCount,
    activeUsersCount,
    invitedUsersCount,
    assetsCount: Number(assetCountRow?.total ?? 0),
    branchesCount: Number(branchCountRow?.total ?? 0),
    storageBytes,
  };
}

export function resolveEffectiveLimits(input: {
  planCode: string;
  planRow?: typeof subscriptionPlans.$inferSelect | null;
  sub?: typeof organisationSubscriptions.$inferSelect | null;
  org?: {
    maxUsersLimit?: number | null;
    maxAssetsLimit?: number | null;
  } | null;
}): EffectiveSubscriptionLimits {
  const planDef = getSubscriptionPlanDefinition(input.planCode);
  return {
    maxUsers:
      input.sub?.customMaxUsers ??
      input.org?.maxUsersLimit ??
      input.planRow?.maxUsers ??
      planDef.maxUsers,
    maxAssets:
      input.sub?.customMaxAssets ??
      input.org?.maxAssetsLimit ??
      input.planRow?.maxAssets ??
      planDef.maxAssets,
    maxBranches:
      input.sub?.customMaxBranches ??
      input.planRow?.maxBranches ??
      planDef.maxBranches,
    maxStorageBytes:
      input.sub?.customMaxStorageBytes ??
      (input.planRow?.maxStorageBytes !== undefined
        ? input.planRow.maxStorageBytes
        : planDef.maxStorageBytes),
  };
}

function pctOfLimit(used: number, limit: number | null): number | null {
  if (limit === null || limit <= 0) return null;
  return Number(Math.min(999, (used / limit) * 100).toFixed(1));
}

function daysBetween(future: Date | null, now: Date): number | null {
  if (!future || Number.isNaN(future.getTime())) return null;
  return Math.ceil((future.getTime() - now.getTime()) / (24 * 60 * 60 * 1000));
}

export function evaluateSubscriptionState(input: {
  org: {
    subscriptionPlan: string;
    status?: string;
    suspensionReason?: string;
    maxUsersLimit?: number | null;
    maxAssetsLimit?: number | null;
  };
  sub: typeof organisationSubscriptions.$inferSelect | null;
  planRow?: typeof subscriptionPlans.$inferSelect | null;
  usage: OrganisationUsageSnapshot;
  now?: Date;
}): EvaluatedSubscriptionStatus {
  const now = input.now ?? new Date();
  const planDef = getSubscriptionPlanDefinition(
    input.sub?.planCode || input.org.subscriptionPlan
  );
  const limits = resolveEffectiveLimits({
    planCode: planDef.code,
    planRow: input.planRow,
    sub: input.sub,
    org: input.org,
  });

  const rawStatus = (input.sub?.status || 'active') as SubscriptionStatus;
  const trialEndsAt = input.sub?.trialEndsAt
    ? new Date(input.sub.trialEndsAt)
    : null;
  const graceEndsAt = input.sub?.graceEndsAt
    ? new Date(input.sub.graceEndsAt)
    : null;
  const currentPeriodStart = input.sub?.currentPeriodStart
    ? new Date(input.sub.currentPeriodStart)
    : now;
  const currentPeriodEnd = input.sub?.currentPeriodEnd
    ? new Date(input.sub.currentPeriodEnd)
    : null;

  const isTrialExpired =
    rawStatus === 'trial' &&
    trialEndsAt !== null &&
    trialEndsAt.getTime() <= now.getTime();
  const isGraceExpired =
    rawStatus === 'grace' &&
    graceEndsAt !== null &&
    graceEndsAt.getTime() <= now.getTime();

  const overLimitResources: Array<'users' | 'assets' | 'branches' | 'storage'> =
    [];
  const nearLimitResources: Array<'users' | 'assets' | 'branches' | 'storage'> =
    [];

  const pairs: Array<
    ['users' | 'assets' | 'branches' | 'storage', number, number | null]
  > = [
    ['users', input.usage.usersCount, limits.maxUsers],
    ['assets', input.usage.assetsCount, limits.maxAssets],
    ['branches', input.usage.branchesCount, limits.maxBranches],
    ['storage', input.usage.storageBytes, limits.maxStorageBytes],
  ];

  for (const [key, used, limit] of pairs) {
    if (limit !== null && limit >= 0) {
      if (used > limit) {
        overLimitResources.push(key);
      }
      if (limit > 0 && used / limit >= 0.8) {
        nearLimitResources.push(key);
      }
    }
  }

  let isWriteLocked = false;
  let writeLockReason: string | null = null;

  if (input.org.status === 'suspended') {
    isWriteLocked = true;
    writeLockReason = input.org.suspensionReason
      ? `Organisation is suspended: ${input.org.suspensionReason}`
      : 'Organisation access is suspended.';
  } else if (rawStatus === 'suspended') {
    isWriteLocked = true;
    writeLockReason =
      'Subscription is currently suspended or expired. Existing records remain readable and exportable; contact platform support or request an upgrade in Subscription & Billing.';
  } else if (isGraceExpired) {
    isWriteLocked = true;
    writeLockReason =
      'Subscription grace period has ended. Workspace is in read-only mode until an upgrade or manual renewal is recorded.';
  } else if (isTrialExpired && (!graceEndsAt || graceEndsAt.getTime() <= now.getTime())) {
    isWriteLocked = true;
    writeLockReason =
      'Free trial has ended. Workspace is in read-only mode until your plan is activated or upgraded.';
  }

  return {
    planCode: planDef.code,
    planName: input.planRow?.name || planDef.label,
    status: rawStatus,
    billingCycle: (input.sub?.billingCycle === 'annual'
      ? 'annual'
      : 'monthly') as BillingCycle,
    trialEndsAt: trialEndsAt ? trialEndsAt.toISOString() : null,
    currentPeriodStart: currentPeriodStart.toISOString(),
    currentPeriodEnd: currentPeriodEnd ? currentPeriodEnd.toISOString() : null,
    graceEndsAt: graceEndsAt ? graceEndsAt.toISOString() : null,
    daysUntilTrialEnds: daysBetween(trialEndsAt, now),
    daysUntilGraceEnds: daysBetween(graceEndsAt, now),
    isTrialExpired,
    isGraceExpired,
    isWriteLocked,
    writeLockReason,
    overLimitResources,
    nearLimitResources,
    limits,
    customOverrides: {
      maxUsers: input.sub?.customMaxUsers ?? input.org.maxUsersLimit ?? null,
      maxAssets: input.sub?.customMaxAssets ?? input.org.maxAssetsLimit ?? null,
      maxBranches: input.sub?.customMaxBranches ?? null,
      maxStorageBytes: input.sub?.customMaxStorageBytes ?? null,
    },
    usage: input.usage,
    percentages: {
      users: pctOfLimit(input.usage.usersCount, limits.maxUsers),
      assets: pctOfLimit(input.usage.assetsCount, limits.maxAssets),
      branches: pctOfLimit(input.usage.branchesCount, limits.maxBranches),
      storage: pctOfLimit(input.usage.storageBytes, limits.maxStorageBytes),
    },
    onlinePaymentsConnected: false,
    paymentStatusLabel: 'No online payment connected — manual billing only',
  };
}

export async function getOrganisationSubscriptionState(
  organisationId: number,
  executor: DbExecutor = db
): Promise<EvaluatedSubscriptionStatus | null> {
  const [org] = await executor
    .select()
    .from(organisations)
    .where(eq(organisations.id, organisationId))
    .limit(1);
  if (!org) return null;

  const plans = await ensureSubscriptionPlansSeeded(executor);
  const sub = await ensureOrganisationSubscription(organisationId, {
    executor,
  });
  const usage = await getOrganisationUsageSnapshot(organisationId, executor);
  const planRow =
    plans.find((p) => p.code === sub.planCode) ??
    plans.find((p) => p.code === org.subscriptionPlan) ??
    null;

  return evaluateSubscriptionState({
    org,
    sub,
    planRow,
    usage,
  });
}

export interface QuotaCheckRequest {
  organisationId: number;
  resource?: 'asset' | 'user' | 'branch' | 'storage';
  deltaCount?: number;
  addedStorageBytes?: number;
}

export async function enforceSubscriptionQuotaInTx(
  tx: DbExecutor,
  check: QuotaCheckRequest
): Promise<EvaluatedSubscriptionStatus> {
  // Serialize concurrent quota checks on the same tenant
  const [org] = await (tx
    .select()
    .from(organisations)
    .where(eq(organisations.id, check.organisationId)) as any)
    .for('update')
    .limit(1);

  if (!org) {
    throw new TenantOwnershipError(404, 'Organisation not found.');
  }

  const plans = await ensureSubscriptionPlansSeeded(tx);
  const defaultPlanCode = isValidSubscriptionPlanCode(org.subscriptionPlan)
    ? org.subscriptionPlan
    : getDefaultExistingOrgPlanCode();
  const sub = await ensureOrganisationSubscription(check.organisationId, {
    planCode: defaultPlanCode,
    initialStatus: getDefaultExistingOrgSubscriptionStatus(),
    executor: tx,
    forUpdate: true,
  });
  const usage = await getOrganisationUsageSnapshot(check.organisationId, tx);
  const planRow = plans.find((p) => p.code === sub.planCode) ?? null;

  const state = evaluateSubscriptionState({ org, sub, planRow, usage });

  if (state.isWriteLocked) {
    throw new SubscriptionQuotaError(
      'SUBSCRIPTION_WRITE_LOCKED',
      state.writeLockReason ||
        'Workspace is currently read-only due to subscription status.',
      {
        status: state.status,
        planCode: state.planCode,
      }
    );
  }

  const delta = check.deltaCount ?? 1;

  if (check.resource === 'asset' && state.limits.maxAssets !== null) {
    if (usage.assetsCount + delta > state.limits.maxAssets) {
      throw new SubscriptionQuotaError(
        'SUBSCRIPTION_LIMIT_REACHED',
        `Organisation asset limit reached (${usage.assetsCount}/${state.limits.maxAssets} on ${state.planName} plan). Request an upgrade in Subscription & Billing to register more assets.`,
        {
          resource: 'assets',
          used: usage.assetsCount,
          limit: state.limits.maxAssets,
          planCode: state.planCode,
        }
      );
    }
  }

  if (check.resource === 'user' && state.limits.maxUsers !== null) {
    if (usage.usersCount + delta > state.limits.maxUsers) {
      throw new SubscriptionQuotaError(
        'SUBSCRIPTION_LIMIT_REACHED',
        `Organisation user quota reached (${usage.usersCount}/${state.limits.maxUsers} seats on ${state.planName} plan). Request an upgrade in Subscription & Billing to add more users.`,
        {
          resource: 'users',
          used: usage.usersCount,
          limit: state.limits.maxUsers,
          planCode: state.planCode,
        }
      );
    }
  }

  if (check.resource === 'branch' && state.limits.maxBranches !== null) {
    if (usage.branchesCount + delta > state.limits.maxBranches) {
      throw new SubscriptionQuotaError(
        'SUBSCRIPTION_LIMIT_REACHED',
        `Organisation branch limit reached (${usage.branchesCount}/${state.limits.maxBranches} on ${state.planName} plan). Request an upgrade in Subscription & Billing to add another branch.`,
        {
          resource: 'branches',
          used: usage.branchesCount,
          limit: state.limits.maxBranches,
          planCode: state.planCode,
        }
      );
    }
  }

  const addedBytes = Math.max(0, check.addedStorageBytes ?? 0);
  if (addedBytes > 0 && state.limits.maxStorageBytes !== null) {
    if (usage.storageBytes + addedBytes > state.limits.maxStorageBytes) {
      throw new SubscriptionQuotaError(
        'STORAGE_LIMIT_REACHED',
        `Attachment storage quota exceeded (${formatStorageBytes(
          usage.storageBytes
        )} used of ${formatStorageBytes(
          state.limits.maxStorageBytes
        )} on ${state.planName} plan). Reduce attachment size or request a plan upgrade.`,
        {
          resource: 'storage',
          usedBytes: usage.storageBytes,
          incomingBytes: addedBytes,
          limitBytes: state.limits.maxStorageBytes,
          planCode: state.planCode,
        }
      );
    }
  }

  return state;
}

export async function assertOrgWriteUnlocked(
  organisationId: number
): Promise<EvaluatedSubscriptionStatus | null> {
  const state = await getOrganisationSubscriptionState(organisationId, db);
  if (!state) return null;
  if (state.isWriteLocked) {
    throw new SubscriptionQuotaError(
      'SUBSCRIPTION_WRITE_LOCKED',
      state.writeLockReason ||
        'Workspace is in read-only mode due to subscription status.',
      { status: state.status, planCode: state.planCode }
    );
  }
  return state;
}

export async function assertStorageAdditionAllowed(
  organisationId: number,
  incomingValues: Array<string | null | undefined>
): Promise<void> {
  const addedBytes = incomingValues.reduce(
    (sum, val) => sum + estimateAttachmentBytes(val),
    0
  );
  await db.transaction(async (tx) => {
    await enforceSubscriptionQuotaInTx(tx, {
      organisationId,
      addedStorageBytes: addedBytes,
    });
  });
}

export async function recordSubscriptionHistoryEntry(
  entry: {
    organisationId: number;
    eventType: string;
    previousPlanCode?: string;
    newPlanCode?: string;
    previousStatus?: string;
    newStatus?: string;
    reason?: string;
    actorUserId?: number | null;
    actorEmail?: string;
    metadata?: Record<string, unknown>;
  },
  executor: Pick<typeof db, 'insert'> = db
) {
  const [row] = await executor
    .insert(subscriptionHistory)
    .values({
      organisationId: entry.organisationId,
      eventType: entry.eventType,
      previousPlanCode: entry.previousPlanCode ?? '',
      newPlanCode: entry.newPlanCode ?? '',
      previousStatus: entry.previousStatus ?? '',
      newStatus: entry.newStatus ?? '',
      reason: entry.reason ?? '',
      actorUserId: entry.actorUserId ?? null,
      actorEmail: entry.actorEmail ?? 'System',
      metadataJson: JSON.stringify(entry.metadata ?? {}),
    })
    .returning();
  return row;
}

export async function notifyOrgAdminsDeduplicated(
  input: {
    organisationId: number;
    category: string;
    title: string;
    message: string;
    entityType?: string;
    entityId: string;
  },
  executor: DbExecutor = db
): Promise<boolean> {
  const entityType = input.entityType ?? 'subscription';
  const [existing] = await executor
    .select({ id: notifications.id })
    .from(notifications)
    .where(
      and(
        eq(notifications.organisationId, input.organisationId),
        eq(notifications.category, input.category),
        eq(notifications.entityType, entityType),
        eq(notifications.entityId, input.entityId)
      )
    )
    .limit(1);

  if (existing) return false;

  await executor.insert(notifications).values({
    organisationId: input.organisationId,
    recipientRole: 'organisation_admin',
    category: input.category,
    title: input.title,
    message: input.message,
    entityType,
    entityId: input.entityId,
  });
  return true;
}

export async function checkAndNotifyOrganisationQuotas(
  organisationId: number,
  executor: DbExecutor = db
): Promise<number> {
  const state = await getOrganisationSubscriptionState(organisationId, executor);
  if (!state) return 0;

  let created = 0;
  const checks: Array<{
    key: 'users' | 'assets' | 'branches' | 'storage';
    label: string;
    pct: number | null;
    usedText: string;
    limitText: string;
  }> = [
    {
      key: 'users',
      label: 'User seats',
      pct: state.percentages.users,
      usedText: String(state.usage.usersCount),
      limitText:
        state.limits.maxUsers === null ? 'Unlimited' : String(state.limits.maxUsers),
    },
    {
      key: 'assets',
      label: 'Registered assets',
      pct: state.percentages.assets,
      usedText: String(state.usage.assetsCount),
      limitText:
        state.limits.maxAssets === null ? 'Unlimited' : String(state.limits.maxAssets),
    },
    {
      key: 'branches',
      label: 'Branches',
      pct: state.percentages.branches,
      usedText: String(state.usage.branchesCount),
      limitText:
        state.limits.maxBranches === null
          ? 'Unlimited'
          : String(state.limits.maxBranches),
    },
    {
      key: 'storage',
      label: 'Attachment storage',
      pct: state.percentages.storage,
      usedText: formatStorageBytes(state.usage.storageBytes),
      limitText: formatStorageBytes(state.limits.maxStorageBytes),
    },
  ];

  for (const item of checks) {
    if (item.pct === null) continue;
    if (item.pct >= 100) {
      const inserted = await notifyOrgAdminsDeduplicated(
        {
          organisationId,
          category: 'quota_reached_100',
          title: `${item.label} Limit Reached (${state.planName} Plan)`,
          message: `Your organisation has reached ${item.usedText} of ${item.limitText} ${item.label.toLowerCase()} on the ${state.planName} plan. Open Subscription & Billing to request an upgrade.`,
          entityType: 'subscription',
          entityId: `quota_100:${item.key}:${state.planCode}:${item.limitText}`,
        },
        executor
      );
      if (inserted) created += 1;
    } else if (item.pct >= 80) {
      const inserted = await notifyOrgAdminsDeduplicated(
        {
          organisationId,
          category: 'quota_warning_80',
          title: `${item.label} Approaching Limit (${Math.round(item.pct)}%)`,
          message: `Your organisation is using ${item.usedText} of ${item.limitText} ${item.label.toLowerCase()} on the ${state.planName} plan.`,
          entityType: 'subscription',
          entityId: `quota_80:${item.key}:${state.planCode}:${item.limitText}`,
        },
        executor
      );
      if (inserted) created += 1;
    }
  }

  return created;
}

export async function generateNextInvoiceNumber(
  tx: DbExecutor
): Promise<string> {
  // Serialize invoice sequence allocation across all organisations
  await getPlatformSettings();
  await (tx
    .select({ id: platformSettings.id })
    .from(platformSettings)
    .where(eq(platformSettings.settingKey, 'default')) as any)
    .for('update')
    .limit(1);

  const year = new Date().getUTCFullYear();
  const prefix = `INV-${year}-`;
  const existingRows = await tx
    .select({ invoiceNumber: subscriptionInvoices.invoiceNumber })
    .from(subscriptionInvoices)
    .where(sql`${subscriptionInvoices.invoiceNumber} LIKE ${`${prefix}%`}`);

  let maxSeq = 0;
  for (const row of existingRows) {
    const suffix = row.invoiceNumber.slice(prefix.length);
    const num = Number.parseInt(suffix, 10);
    if (Number.isFinite(num) && num > maxSeq) {
      maxSeq = num;
    }
  }

  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

export async function getOrganisationBillingSummary(organisationId: number) {
  const plans = await ensureSubscriptionPlansSeeded(db);
  const state = await getOrganisationSubscriptionState(organisationId, db);
  if (!state) return null;

  const [history, upgradeRequests, invoices] = await Promise.all([
    db
      .select()
      .from(subscriptionHistory)
      .where(eq(subscriptionHistory.organisationId, organisationId))
      .orderBy(desc(subscriptionHistory.createdAt), desc(subscriptionHistory.id))
      .limit(30),
    db
      .select()
      .from(subscriptionUpgradeRequests)
      .where(eq(subscriptionUpgradeRequests.organisationId, organisationId))
      .orderBy(desc(subscriptionUpgradeRequests.createdAt), desc(subscriptionUpgradeRequests.id))
      .limit(20),
    db
      .select()
      .from(subscriptionInvoices)
      .where(eq(subscriptionInvoices.organisationId, organisationId))
      .orderBy(desc(subscriptionInvoices.createdAt), desc(subscriptionInvoices.id))
      .limit(30),
  ]);

  return {
    subscription: state,
    plans: plans.map((p) => {
      const def = getSubscriptionPlanDefinition(p.code);
      const features = mergeSubscriptionPlanFeatures(p.code, p.featuresJson);
      return {
        id: p.id,
        code: p.code as SubscriptionPlan,
        name: p.name,
        audience: def.audience,
        description: p.description || def.description,
        monthlyPriceCents: p.monthlyPriceCents,
        annualPriceCents: p.annualPriceCents,
        currency: p.currency,
        maxUsers: p.maxUsers,
        maxAssets: p.maxAssets,
        maxBranches: p.maxBranches,
        maxStorageBytes: p.maxStorageBytes,
        features,
        isActive: p.isActive,
      };
    }),
    history,
    upgradeRequests,
    invoices,
  };
}

export async function submitOrganisationUpgradeRequest(input: {
  organisationId: number;
  requestedByUserId: number;
  requestedByEmail: string;
  requestedPlanCode: SubscriptionPlan;
  billingCycle: BillingCycle;
  notes: string;
}) {
  return await db.transaction(async (tx) => {
    const [org] = await (tx
      .select()
      .from(organisations)
      .where(eq(organisations.id, input.organisationId)) as any)
      .for('update')
      .limit(1);
    if (!org) {
      throw new TenantOwnershipError(404, 'Organisation not found.');
    }

    const sub = await ensureOrganisationSubscription(input.organisationId, {
      executor: tx,
      forUpdate: true,
    });

    const [created] = await tx
      .insert(subscriptionUpgradeRequests)
      .values({
        organisationId: input.organisationId,
        requestedByUserId: input.requestedByUserId,
        requestedByEmail: input.requestedByEmail,
        currentPlanCode: sub.planCode,
        requestedPlanCode: input.requestedPlanCode,
        billingCycle: input.billingCycle,
        notes: input.notes,
        status: 'pending',
      })
      .returning();

    await recordSubscriptionHistoryEntry(
      {
        organisationId: input.organisationId,
        eventType: 'upgrade_requested',
        previousPlanCode: sub.planCode,
        newPlanCode: input.requestedPlanCode,
        previousStatus: sub.status,
        newStatus: sub.status,
        reason: input.notes || `Requested plan change to ${input.requestedPlanCode} (${input.billingCycle})`,
        actorUserId: input.requestedByUserId,
        actorEmail: input.requestedByEmail,
        metadata: { requestId: created.id, billingCycle: input.billingCycle },
      },
      tx
    );

    await recordAuditLog(
      {
        organisationId: input.organisationId,
        actorUserId: input.requestedByUserId,
        actorEmail: input.requestedByEmail,
        action: 'billing.upgrade_requested',
        entityType: 'subscription',
        entityId: String(created.id),
        summary: `Submitted subscription upgrade request from ${sub.planCode} to ${input.requestedPlanCode} (${input.billingCycle}).`,
      },
      tx
    );

    return created;
  });
}

export async function updatePlatformOrganisationSubscription(input: {
  organisationId: number;
  actorUserId: number;
  actorEmail: string;
  reason: string;
  planCode?: SubscriptionPlan;
  status?: SubscriptionStatus;
  billingCycle?: BillingCycle;
  trialEndsAt?: string | null;
  currentPeriodEnd?: string | null;
  graceEndsAt?: string | null;
  customMaxUsers?: number | null;
  customMaxAssets?: number | null;
  customMaxBranches?: number | null;
  customMaxStorageBytes?: number | null;
  notes?: string;
}) {
  return await db.transaction(async (tx) => {
    const [org] = await (tx
      .select()
      .from(organisations)
      .where(eq(organisations.id, input.organisationId)) as any)
      .for('update')
      .limit(1);
    if (!org) return null;

    const plans = await ensureSubscriptionPlansSeeded(tx);
    const currentSub = await ensureOrganisationSubscription(input.organisationId, {
      executor: tx,
      forUpdate: true,
    });
    const usage = await getOrganisationUsageSnapshot(input.organisationId, tx);

    const nextPlanCode = input.planCode ?? (currentSub.planCode as SubscriptionPlan);
    const planDef = getSubscriptionPlanDefinition(nextPlanCode);
    const planRow = plans.find((p) => p.code === nextPlanCode) ?? null;

    const nextCustomMaxUsers =
      input.customMaxUsers !== undefined
        ? input.customMaxUsers
        : currentSub.customMaxUsers;
    const nextCustomMaxAssets =
      input.customMaxAssets !== undefined
        ? input.customMaxAssets
        : currentSub.customMaxAssets;
    const nextCustomMaxBranches =
      input.customMaxBranches !== undefined
        ? input.customMaxBranches
        : currentSub.customMaxBranches;
    const nextCustomMaxStorageBytes =
      input.customMaxStorageBytes !== undefined
        ? input.customMaxStorageBytes
        : currentSub.customMaxStorageBytes;

    const nextLimits = resolveEffectiveLimits({
      planCode: nextPlanCode,
      planRow,
      sub: {
        ...currentSub,
        customMaxUsers: nextCustomMaxUsers,
        customMaxAssets: nextCustomMaxAssets,
        customMaxBranches: nextCustomMaxBranches,
        customMaxStorageBytes: nextCustomMaxStorageBytes,
      },
      org: {
        maxUsersLimit: nextCustomMaxUsers,
        maxAssetsLimit: nextCustomMaxAssets,
      },
    });

    // Non-destructive downgrade handling: if new limits are lower than current usage,
    // NEVER delete data — place into a 7-day grace period if no explicit grace/suspension was requested
    const exceedsNewPlan =
      (nextLimits.maxUsers !== null && usage.usersCount > nextLimits.maxUsers) ||
      (nextLimits.maxAssets !== null && usage.assetsCount > nextLimits.maxAssets) ||
      (nextLimits.maxBranches !== null &&
        usage.branchesCount > nextLimits.maxBranches) ||
      (nextLimits.maxStorageBytes !== null &&
        usage.storageBytes > nextLimits.maxStorageBytes);

    let nextStatus = (input.status ?? currentSub.status) as SubscriptionStatus;
    let nextGraceEndsAt =
      input.graceEndsAt !== undefined
        ? input.graceEndsAt
          ? new Date(input.graceEndsAt)
          : null
        : currentSub.graceEndsAt;

    if (exceedsNewPlan && input.status === undefined && nextStatus !== 'suspended') {
      nextStatus = 'grace';
      if (!nextGraceEndsAt || nextGraceEndsAt.getTime() <= Date.now()) {
        nextGraceEndsAt = new Date(
          Date.now() + planDef.graceDays * 24 * 60 * 60 * 1000
        );
      }
    }

    const nextTrialEndsAt =
      input.trialEndsAt !== undefined
        ? input.trialEndsAt
          ? new Date(input.trialEndsAt)
          : null
        : currentSub.trialEndsAt;

    const nextPeriodEnd =
      input.currentPeriodEnd !== undefined
        ? input.currentPeriodEnd
          ? new Date(input.currentPeriodEnd)
          : null
        : currentSub.currentPeriodEnd;

    const [updatedSub] = await tx
      .update(organisationSubscriptions)
      .set({
        planCode: nextPlanCode,
        status: nextStatus,
        billingCycle: input.billingCycle ?? currentSub.billingCycle,
        trialEndsAt: nextTrialEndsAt,
        currentPeriodEnd: nextPeriodEnd,
        graceEndsAt: nextGraceEndsAt,
        customMaxUsers: nextCustomMaxUsers,
        customMaxAssets: nextCustomMaxAssets,
        customMaxBranches: nextCustomMaxBranches,
        customMaxStorageBytes: nextCustomMaxStorageBytes,
        notes: input.notes !== undefined ? input.notes : currentSub.notes,
        updatedByUserId: input.actorUserId,
        updatedAt: new Date(),
      })
      .where(eq(organisationSubscriptions.id, currentSub.id))
      .returning();

    const [updatedOrg] = await tx
      .update(organisations)
      .set({
        subscriptionPlan: nextPlanCode,
        maxUsersLimit: nextCustomMaxUsers,
        maxAssetsLimit: nextCustomMaxAssets,
        updatedAt: new Date(),
      })
      .where(eq(organisations.id, input.organisationId))
      .returning();

    const eventType =
      nextPlanCode !== currentSub.planCode
        ? 'plan_changed'
        : nextStatus !== currentSub.status
        ? 'status_changed'
        : 'limits_updated';

    await recordSubscriptionHistoryEntry(
      {
        organisationId: input.organisationId,
        eventType,
        previousPlanCode: currentSub.planCode,
        newPlanCode: nextPlanCode,
        previousStatus: currentSub.status,
        newStatus: nextStatus,
        reason: input.reason,
        actorUserId: input.actorUserId,
        actorEmail: input.actorEmail,
        metadata: {
          exceedsNewPlan,
          customMaxUsers: nextCustomMaxUsers,
          customMaxAssets: nextCustomMaxAssets,
          customMaxBranches: nextCustomMaxBranches,
          customMaxStorageBytes: nextCustomMaxStorageBytes,
        },
      },
      tx
    );

    const summary = `Platform admin updated subscription for "${org.name}": plan ${currentSub.planCode} -> ${nextPlanCode}, status ${currentSub.status} -> ${nextStatus}. Reason: ${input.reason}`;
    await recordAuditLog(
      {
        organisationId: input.organisationId,
        actorUserId: input.actorUserId,
        actorEmail: input.actorEmail,
        action: `platform.subscription_${eventType}`,
        entityType: 'subscription',
        entityId: String(updatedSub.id),
        summary,
      },
      tx
    );
    await recordPlatformAuditLog(
      {
        actorUserId: input.actorUserId,
        actorEmail: input.actorEmail,
        action: `platform.subscription_${eventType}`,
        targetOrganisationId: input.organisationId,
        targetEntityType: 'subscription',
        targetEntityId: String(updatedSub.id),
        reason: input.reason,
        summary,
      },
      tx
    );

    if (nextPlanCode !== currentSub.planCode) {
      await notifyOrgAdminsDeduplicated(
        {
          organisationId: input.organisationId,
          category: 'subscription_plan_changed',
          title: `Subscription Plan Updated to ${planDef.label}`,
          message: exceedsNewPlan
            ? `Your plan changed to ${planDef.label}. Existing data has been preserved, and a grace period is active until ${nextGraceEndsAt ? nextGraceEndsAt.toISOString().slice(0, 10) : 'resolved'} because current usage exceeds the new limits.`
            : `Your organisation's subscription plan is now ${planDef.label} (${nextStatus}).`,
          entityType: 'subscription',
          entityId: `plan_change:${updatedSub.id}:${updatedSub.updatedAt.getTime()}`,
        },
        tx
      );
    }

    if (nextStatus === 'suspended' && currentSub.status !== 'suspended') {
      await notifyOrgAdminsDeduplicated(
        {
          organisationId: input.organisationId,
          category: 'subscription_suspended',
          title: 'Subscription Suspended — Read-Only Mode',
          message: `Your workspace subscription is suspended (${input.reason}). Existing records remain viewable and exportable; visit Subscription & Billing to request reactivation.`,
          entityType: 'subscription',
          entityId: `sub_suspended:${updatedSub.id}:${updatedSub.updatedAt.getTime()}`,
        },
        tx
      );
    }

    const evaluated = evaluateSubscriptionState({
      org: updatedOrg,
      sub: updatedSub,
      planRow,
      usage,
    });

    return { organisation: updatedOrg, subscription: evaluated, rawSubscription: updatedSub };
  });
}

export async function resolvePlatformUpgradeRequest(input: {
  requestId: number;
  decision: 'approved' | 'declined';
  reason: string;
  actorUserId: number;
  actorEmail: string;
  activateAsPaid?: boolean;
}) {
  return await db.transaction(async (tx) => {
    const [requestRow] = await (tx
      .select()
      .from(subscriptionUpgradeRequests)
      .where(eq(subscriptionUpgradeRequests.id, input.requestId)) as any)
      .for('update')
      .limit(1);
    if (!requestRow) return { status: 'not_found' as const };
    if (requestRow.status !== 'pending') {
      return { status: 'already_resolved' as const, request: requestRow };
    }

    const [org] = await (tx
      .select()
      .from(organisations)
      .where(eq(organisations.id, requestRow.organisationId)) as any)
      .for('update')
      .limit(1);
    if (!org) return { status: 'not_found' as const };

    const currentSub = await ensureOrganisationSubscription(org.id, {
      executor: tx,
      forUpdate: true,
    });

    const [resolvedRequest] = await tx
      .update(subscriptionUpgradeRequests)
      .set({
        status: input.decision,
        resolutionReason: input.reason,
        resolvedByUserId: input.actorUserId,
        resolvedByEmail: input.actorEmail,
        resolvedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(subscriptionUpgradeRequests.id, requestRow.id))
      .returning();

    if (input.decision === 'approved') {
      const targetPlan = getSubscriptionPlanDefinition(requestRow.requestedPlanCode);
      const nextPeriodEnd = new Date();
      nextPeriodEnd.setUTCDate(
        nextPeriodEnd.getUTCDate() + (requestRow.billingCycle === 'annual' ? 365 : 30)
      );

      await tx
        .update(organisationSubscriptions)
        .set({
          planCode: targetPlan.code,
          status: 'active',
          billingCycle: requestRow.billingCycle,
          currentPeriodStart: new Date(),
          currentPeriodEnd: nextPeriodEnd,
          graceEndsAt: null,
          updatedByUserId: input.actorUserId,
          updatedAt: new Date(),
        })
        .where(eq(organisationSubscriptions.id, currentSub.id));

      await tx
        .update(organisations)
        .set({
          subscriptionPlan: targetPlan.code,
          updatedAt: new Date(),
        })
        .where(eq(organisations.id, org.id));

      await recordSubscriptionHistoryEntry(
        {
          organisationId: org.id,
          eventType: 'upgrade_approved',
          previousPlanCode: currentSub.planCode,
          newPlanCode: targetPlan.code,
          previousStatus: currentSub.status,
          newStatus: 'active',
          reason: input.reason,
          actorUserId: input.actorUserId,
          actorEmail: input.actorEmail,
          metadata: { requestId: requestRow.id, billingCycle: requestRow.billingCycle },
        },
        tx
      );

      await notifyOrgAdminsDeduplicated(
        {
          organisationId: org.id,
          category: 'subscription_plan_changed',
          title: `Upgrade Approved: ${targetPlan.label} Plan`,
          message: `Your upgrade request to ${targetPlan.label} (${requestRow.billingCycle}) has been approved. Note: ${input.reason}`,
          entityType: 'subscription',
          entityId: `upgrade_approved:${requestRow.id}`,
        },
        tx
      );
    } else {
      await recordSubscriptionHistoryEntry(
        {
          organisationId: org.id,
          eventType: 'upgrade_declined',
          previousPlanCode: currentSub.planCode,
          newPlanCode: currentSub.planCode,
          previousStatus: currentSub.status,
          newStatus: currentSub.status,
          reason: input.reason,
          actorUserId: input.actorUserId,
          actorEmail: input.actorEmail,
          metadata: {
            requestId: requestRow.id,
            requestedPlanCode: requestRow.requestedPlanCode,
          },
        },
        tx
      );

      await notifyOrgAdminsDeduplicated(
        {
          organisationId: org.id,
          category: 'subscription_plan_changed',
          title: 'Subscription Upgrade Request Declined',
          message: `Your request for ${requestRow.requestedPlanCode} was declined. Reason: ${input.reason}`,
          entityType: 'subscription',
          entityId: `upgrade_declined:${requestRow.id}`,
        },
        tx
      );
    }

    const summary = `${input.decision === 'approved' ? 'Approved' : 'Declined'} upgrade request #${requestRow.id} for "${org.name}" (${requestRow.currentPlanCode} -> ${requestRow.requestedPlanCode}). Reason: ${input.reason}`;
    await recordAuditLog(
      {
        organisationId: org.id,
        actorUserId: input.actorUserId,
        actorEmail: input.actorEmail,
        action: `platform.upgrade_request_${input.decision}`,
        entityType: 'subscription',
        entityId: String(requestRow.id),
        summary,
      },
      tx
    );
    await recordPlatformAuditLog(
      {
        actorUserId: input.actorUserId,
        actorEmail: input.actorEmail,
        action: `platform.upgrade_request_${input.decision}`,
        targetOrganisationId: org.id,
        targetEntityType: 'subscription',
        targetEntityId: String(requestRow.id),
        reason: input.reason,
        summary,
      },
      tx
    );

    return { status: 'ok' as const, request: resolvedRequest };
  });
}

export async function createManualSubscriptionInvoice(input: {
  organisationId: number;
  planCode: SubscriptionPlan;
  billingCycle: BillingCycle;
  amountCents?: number;
  periodStart: string;
  periodEnd: string;
  status: InvoiceStatus;
  paymentMethodNote?: string;
  notes?: string;
  issuedDate?: string;
  paidDate?: string;
  actorUserId: number;
  actorEmail: string;
}) {
  return await db.transaction(async (tx) => {
    const [org] = await tx
      .select()
      .from(organisations)
      .where(eq(organisations.id, input.organisationId))
      .limit(1);
    if (!org) return null;

    const planDef = getSubscriptionPlanDefinition(input.planCode);
    const resolvedAmountCents =
      input.amountCents !== undefined
        ? input.amountCents
        : input.billingCycle === 'annual'
        ? planDef.annualPriceCents
        : planDef.monthlyPriceCents;
    const invoiceNumber = await generateNextInvoiceNumber(tx);
    const today = new Date().toISOString().slice(0, 10);
    const issuedDate = input.issuedDate || today;
    const paidDate =
      input.status === 'recorded_paid' ? input.paidDate || today : input.paidDate || '';

    const [created] = await tx
      .insert(subscriptionInvoices)
      .values({
        organisationId: input.organisationId,
        invoiceNumber,
        planCode: planDef.code,
        billingCycle: input.billingCycle,
        amountCents: resolvedAmountCents,
        currency: planDef.currency,
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
        status: input.status,
        recordedManually: true,
        paymentMethodNote:
          input.paymentMethodNote?.trim() ||
          'Manual / Offline Record — No Online Payment Provider',
        notes: input.notes?.trim() || '',
        issuedDate,
        paidDate,
        recordedByUserId: input.actorUserId,
        recordedByEmail: input.actorEmail,
      })
      .returning();

    const sub = await ensureOrganisationSubscription(input.organisationId, {
      executor: tx,
      forUpdate: true,
    });

    await recordSubscriptionHistoryEntry(
      {
        organisationId: input.organisationId,
        eventType: 'invoice_recorded',
        previousPlanCode: sub.planCode,
        newPlanCode: sub.planCode,
        previousStatus: sub.status,
        newStatus: sub.status,
        reason: `Manual invoice ${created.invoiceNumber} (${created.status})`,
        actorUserId: input.actorUserId,
        actorEmail: input.actorEmail,
        metadata: {
          invoiceId: created.id,
          invoiceNumber: created.invoiceNumber,
          amountCents: created.amountCents,
        },
      },
      tx
    );

    const summary = `Recorded manual invoice ${created.invoiceNumber} for "${org.name}" (${created.status}, ${created.currency} ${(created.amountCents / 100).toFixed(2)}).`;
    await recordAuditLog(
      {
        organisationId: input.organisationId,
        actorUserId: input.actorUserId,
        actorEmail: input.actorEmail,
        action: 'platform.invoice_recorded',
        entityType: 'subscription',
        entityId: String(created.id),
        summary,
      },
      tx
    );
    await recordPlatformAuditLog(
      {
        actorUserId: input.actorUserId,
        actorEmail: input.actorEmail,
        action: 'platform.invoice_recorded',
        targetOrganisationId: input.organisationId,
        targetEntityType: 'subscription',
        targetEntityId: String(created.id),
        reason: input.notes || created.paymentMethodNote,
        summary,
      },
      tx
    );

    return created;
  });
}

export async function updateManualSubscriptionInvoiceStatus(input: {
  invoiceId: number;
  status: InvoiceStatus;
  paidDate?: string;
  notes?: string;
  reason: string;
  actorUserId: number;
  actorEmail: string;
}) {
  return await db.transaction(async (tx) => {
    const [existing] = await (tx
      .select()
      .from(subscriptionInvoices)
      .where(eq(subscriptionInvoices.id, input.invoiceId)) as any)
      .for('update')
      .limit(1);
    if (!existing) return null;

    const today = new Date().toISOString().slice(0, 10);
    const nextPaidDate =
      input.status === 'recorded_paid'
        ? input.paidDate || existing.paidDate || today
        : existing.paidDate;

    const [updated] = await tx
      .update(subscriptionInvoices)
      .set({
        status: input.status,
        paidDate: nextPaidDate,
        notes: input.notes !== undefined ? input.notes : existing.notes,
        updatedAt: new Date(),
      })
      .where(eq(subscriptionInvoices.id, existing.id))
      .returning();

    const summary = `Updated manual invoice ${updated.invoiceNumber} status ${existing.status} -> ${updated.status}. Reason: ${input.reason}`;
    await recordAuditLog(
      {
        organisationId: updated.organisationId,
        actorUserId: input.actorUserId,
        actorEmail: input.actorEmail,
        action: 'platform.invoice_updated',
        entityType: 'subscription',
        entityId: String(updated.id),
        summary,
      },
      tx
    );
    await recordPlatformAuditLog(
      {
        actorUserId: input.actorUserId,
        actorEmail: input.actorEmail,
        action: 'platform.invoice_updated',
        targetOrganisationId: updated.organisationId,
        targetEntityType: 'subscription',
        targetEntityId: String(updated.id),
        reason: input.reason,
        summary,
      },
      tx
    );

    return updated;
  });
}

export async function runSubscriptionLifecycleJob(options: {
  now?: Date;
  triggeredByUserId?: number | null;
  triggeredByName?: string;
  recordJobRow?: boolean;
} = {}) {
  const started = Date.now();
  const now = options.now ?? new Date();
  await ensureSubscriptionPlansSeeded(db);

  const allOrgs = await db.select().from(organisations);
  let transitionedToGrace = 0;
  let transitionedToSuspended = 0;
  let notificationsCreated = 0;

  for (const org of allOrgs) {
    const sub = await ensureOrganisationSubscription(org.id, { executor: db });

    // 1. Check trial expiry warnings (7d, 3d, 1d) and trial -> grace transition
    if (sub.status === 'trial' && sub.trialEndsAt) {
      const trialEnd = new Date(sub.trialEndsAt);
      const msLeft = trialEnd.getTime() - now.getTime();
      const daysLeft = Math.ceil(msLeft / (24 * 60 * 60 * 1000));

      if (msLeft <= 0) {
        const planDef = getSubscriptionPlanDefinition(sub.planCode);
        const graceEndsAt =
          sub.graceEndsAt && new Date(sub.graceEndsAt).getTime() > now.getTime()
            ? new Date(sub.graceEndsAt)
            : new Date(now.getTime() + planDef.graceDays * 24 * 60 * 60 * 1000);

        await db.transaction(async (tx) => {
          const [lockedSub] = await (tx
            .select()
            .from(organisationSubscriptions)
            .where(eq(organisationSubscriptions.id, sub.id)) as any)
            .for('update')
            .limit(1);
          if (!lockedSub || lockedSub.status !== 'trial') return;

          await tx
            .update(organisationSubscriptions)
            .set({
              status: 'grace',
              graceEndsAt,
              updatedAt: now,
            })
            .where(eq(organisationSubscriptions.id, sub.id));

          await recordSubscriptionHistoryEntry(
            {
              organisationId: org.id,
              eventType: 'lifecycle_transition',
              previousPlanCode: sub.planCode,
              newPlanCode: sub.planCode,
              previousStatus: 'trial',
              newStatus: 'grace',
              reason: 'Free trial expired; automatic 7-day grace period started',
              actorEmail: 'System',
            },
            tx
          );

          const sent = await notifyOrgAdminsDeduplicated(
            {
              organisationId: org.id,
              category: 'subscription_grace',
              title: 'Trial Ended — Grace Period Active',
              message: `Your free trial has ended. You have until ${graceEndsAt
                .toISOString()
                .slice(0, 10)} to request a plan upgrade before the workspace enters read-only mode.`,
              entityType: 'subscription',
              entityId: `grace_started:${sub.id}:${graceEndsAt.toISOString().slice(0, 10)}`,
            },
            tx
          );
          if (sent) notificationsCreated += 1;
          transitionedToGrace += 1;
        });
      } else if (daysLeft === 1 || daysLeft === 3 || daysLeft === 7) {
        const cat =
          daysLeft === 1
            ? 'trial_expiring_1d'
            : daysLeft === 3
            ? 'trial_expiring_3d'
            : 'trial_expiring_7d';
        const sent = await notifyOrgAdminsDeduplicated({
          organisationId: org.id,
          category: cat,
          title: `Free Trial Ends in ${daysLeft} Day${daysLeft === 1 ? '' : 's'}`,
          message: `Your ${getSubscriptionPlanDefinition(sub.planCode).label} trial ends on ${trialEnd
            .toISOString()
            .slice(0, 10)}. Visit Subscription & Billing to review plan limits and request an upgrade.`,
          entityType: 'subscription',
          entityId: `trial_warn:${daysLeft}d:${sub.id}:${trialEnd.toISOString().slice(0, 10)}`,
        });
        if (sent) notificationsCreated += 1;
      }
    }

    // 2. Check grace -> suspended transition
    const refreshedSub = await ensureOrganisationSubscription(org.id, {
      executor: db,
    });
    if (refreshedSub.status === 'grace' && refreshedSub.graceEndsAt) {
      const graceEnd = new Date(refreshedSub.graceEndsAt);
      if (graceEnd.getTime() <= now.getTime()) {
        await db.transaction(async (tx) => {
          const [lockedSub] = await (tx
            .select()
            .from(organisationSubscriptions)
            .where(eq(organisationSubscriptions.id, refreshedSub.id)) as any)
            .for('update')
            .limit(1);
          if (!lockedSub || lockedSub.status !== 'grace') return;

          await tx
            .update(organisationSubscriptions)
            .set({
              status: 'suspended',
              updatedAt: now,
            })
            .where(eq(organisationSubscriptions.id, refreshedSub.id));

          await recordSubscriptionHistoryEntry(
            {
              organisationId: org.id,
              eventType: 'lifecycle_transition',
              previousPlanCode: refreshedSub.planCode,
              newPlanCode: refreshedSub.planCode,
              previousStatus: 'grace',
              newStatus: 'suspended',
              reason: 'Subscription grace period expired; workspace placed in read-only mode',
              actorEmail: 'System',
            },
            tx
          );

          const sent = await notifyOrgAdminsDeduplicated(
            {
              organisationId: org.id,
              category: 'subscription_suspended',
              title: 'Subscription Grace Expired — Read-Only Mode',
              message:
                'Your grace period has expired. Existing records remain readable and exportable; submit an upgrade request in Subscription & Billing to restore writes.',
              entityType: 'subscription',
              entityId: `grace_expired:${refreshedSub.id}:${graceEnd
                .toISOString()
                .slice(0, 10)}`,
            },
            tx
          );
          if (sent) notificationsCreated += 1;
          transitionedToSuspended += 1;
        });
      }
    }

    // 3. Check 80% / 100% resource usage warnings
    notificationsCreated += await checkAndNotifyOrganisationQuotas(org.id, db);
  }

  const summary = `Subscription lifecycle check scanned ${allOrgs.length} organisation(s): ${transitionedToGrace} moved to grace, ${transitionedToSuspended} suspended (read-only), ${notificationsCreated} notification(s) issued.`;

  if (options.recordJobRow) {
    await recordBackgroundJob({
      organisationId: null,
      jobType: 'subscription_lifecycle',
      status: 'completed',
      itemsProcessed: allOrgs.length,
      summary,
      triggeredByUserId: options.triggeredByUserId ?? null,
      triggeredByName: options.triggeredByName ?? 'System Scheduler',
      durationMs: Date.now() - started,
    });
  }

  return {
    organisationsScanned: allOrgs.length,
    transitionedToGrace,
    transitionedToSuspended,
    notificationsCreated,
    summary,
  };
}

export async function getPlatformBillingOverview() {
  const plans = await ensureSubscriptionPlansSeeded(db);
  const [allOrgs, allSubs, allRequests, allInvoices, recentHistory] =
    await Promise.all([
      db.select().from(organisations).orderBy(organisations.name),
      db.select().from(organisationSubscriptions),
      db
        .select()
        .from(subscriptionUpgradeRequests)
        .orderBy(desc(subscriptionUpgradeRequests.createdAt))
        .limit(100),
      db
        .select()
        .from(subscriptionInvoices)
        .orderBy(desc(subscriptionInvoices.createdAt))
        .limit(100),
      db
        .select()
        .from(subscriptionHistory)
        .orderBy(desc(subscriptionHistory.createdAt))
        .limit(50),
    ]);

  const subMap = new Map<number, typeof organisationSubscriptions.$inferSelect>();
  for (const s of allSubs) subMap.set(s.organisationId, s);

  const planMap = new Map<string, typeof subscriptionPlans.$inferSelect>();
  for (const p of plans) planMap.set(p.code, p);

  const orgMap = new Map<number, typeof organisations.$inferSelect>();
  for (const o of allOrgs) orgMap.set(o.id, o);

  // Batch aggregate counts across all orgs
  const [userCounts, assetCounts, branchCounts, storageRows] = await Promise.all([
    db
      .select({
        organisationId: organisationMemberships.organisationId,
        activeAndInvited: sql<number>`COUNT(*) FILTER (WHERE ${organisationMemberships.status} IN ('active', 'invited'))::int`,
      })
      .from(organisationMemberships)
      .groupBy(organisationMemberships.organisationId),
    db
      .select({ organisationId: assets.organisationId, cnt: count() })
      .from(assets)
      .groupBy(assets.organisationId),
    db
      .select({ organisationId: branches.organisationId, cnt: count() })
      .from(branches)
      .groupBy(branches.organisationId),
    db
      .select({
        organisationId: assets.organisationId,
        bytes: sql<number>`COALESCE(SUM(OCTET_LENGTH(${assets.photoUrl}) + OCTET_LENGTH(${assets.documentUrl})), 0)::bigint`,
      })
      .from(assets)
      .groupBy(assets.organisationId),
  ]);

  const usersByOrg = new Map<number, number>(
    userCounts.map((r) => [r.organisationId, Number(r.activeAndInvited)])
  );
  const assetsByOrg = new Map<number, number>(
    assetCounts.map((r) => [r.organisationId, Number(r.cnt)])
  );
  const branchesByOrg = new Map<number, number>(
    branchCounts.map((r) => [r.organisationId, Number(r.cnt)])
  );
  const assetBytesByOrg = new Map<number, number>(
    storageRows.map((r) => [r.organisationId, Number(r.bytes)])
  );

  // Also add non-asset table bytes in bulk
  const [faultBytesRows, assignBytesRows, verifBytesRows, findingBytesRows] =
    await Promise.all([
      db
        .select({
          organisationId: faultReports.organisationId,
          bytes: sql<number>`COALESCE(SUM(OCTET_LENGTH(${faultReports.photoUrl})), 0)::bigint`,
        })
        .from(faultReports)
        .groupBy(faultReports.organisationId),
      db
        .select({
          organisationId: assetAssignments.organisationId,
          bytes: sql<number>`COALESCE(SUM(OCTET_LENGTH(${assetAssignments.handoverPhotoUrl}) + OCTET_LENGTH(${assetAssignments.returnPhotoUrl})), 0)::bigint`,
        })
        .from(assetAssignments)
        .groupBy(assetAssignments.organisationId),
      db
        .select({
          organisationId: physicalVerifications.organisationId,
          bytes: sql<number>`COALESCE(SUM(OCTET_LENGTH(${physicalVerifications.photoUrl})), 0)::bigint`,
        })
        .from(physicalVerifications)
        .groupBy(physicalVerifications.organisationId),
      db
        .select({
          organisationId: auditFindings.organisationId,
          bytes: sql<number>`COALESCE(SUM(OCTET_LENGTH(${auditFindings.photoUrl}) + OCTET_LENGTH(${auditFindings.evidenceUrl})), 0)::bigint`,
        })
        .from(auditFindings)
        .groupBy(auditFindings.organisationId),
    ]);

  const addBytes = (rows: Array<{ organisationId: number; bytes: number }>) => {
    for (const r of rows) {
      assetBytesByOrg.set(
        r.organisationId,
        (assetBytesByOrg.get(r.organisationId) ?? 0) + Number(r.bytes)
      );
    }
  };
  addBytes(faultBytesRows);
  addBytes(assignBytesRows);
  addBytes(verifBytesRows);
  addBytes(findingBytesRows);

  const now = new Date();
  let estimatedManualMrrCents = 0;
  let activePaidCount = 0;
  let trialCount = 0;
  let graceCount = 0;
  let suspendedSubCount = 0;
  let nearLimitCount = 0;
  let overLimitCount = 0;

  const tenantRows = [];
  for (const org of allOrgs) {
    let sub = subMap.get(org.id) ?? null;
    if (!sub) {
      sub = await ensureOrganisationSubscription(org.id, { executor: db });
    }
    const planRow = planMap.get(sub.planCode) ?? null;
    const usage: OrganisationUsageSnapshot = {
      usersCount: usersByOrg.get(org.id) ?? 0,
      activeUsersCount: usersByOrg.get(org.id) ?? 0,
      invitedUsersCount: 0,
      assetsCount: assetsByOrg.get(org.id) ?? 0,
      branchesCount: branchesByOrg.get(org.id) ?? 0,
      storageBytes: assetBytesByOrg.get(org.id) ?? 0,
    };

    const evaluated = evaluateSubscriptionState({ org, sub, planRow, usage, now });

    if (evaluated.status === 'active') {
      activePaidCount += 1;
      const def = getSubscriptionPlanDefinition(evaluated.planCode);
      const monthlyEquivalent =
        evaluated.billingCycle === 'annual'
          ? Math.round((planRow?.annualPriceCents ?? def.annualPriceCents) / 12)
          : planRow?.monthlyPriceCents ?? def.monthlyPriceCents;
      estimatedManualMrrCents += monthlyEquivalent;
    } else if (evaluated.status === 'trial') {
      trialCount += 1;
    } else if (evaluated.status === 'grace') {
      graceCount += 1;
    } else if (evaluated.status === 'suspended') {
      suspendedSubCount += 1;
    }

    if (evaluated.nearLimitResources.length > 0) nearLimitCount += 1;
    if (evaluated.overLimitResources.length > 0) overLimitCount += 1;

    tenantRows.push({
      organisationId: org.id,
      organisationName: org.name,
      organisationSlug: org.slug,
      organisationStatus: org.status,
      subscription: evaluated,
    });
  }

  const totalRecordedPaidInvoicesCents = allInvoices
    .filter((i) => i.status === 'recorded_paid')
    .reduce((sum, i) => sum + Number(i.amountCents || 0), 0);

  return {
    summary: {
      totalOrganisations: allOrgs.length,
      activeSubscriptions: activePaidCount,
      trialSubscriptions: trialCount,
      graceSubscriptions: graceCount,
      suspendedSubscriptions: suspendedSubCount,
      nearLimitOrganisations: nearLimitCount,
      overLimitOrganisations: overLimitCount,
      pendingUpgradeRequests: allRequests.filter((r) => r.status === 'pending').length,
      estimatedManualMrrCents,
      totalRecordedPaidInvoicesCents,
      onlinePaymentsConnected: false as const,
      billingModeLabel: 'Manual / Offline Billing Only (No Online Payment Provider Connected)',
    },
    plans: plans.map((p) => {
      const def = getSubscriptionPlanDefinition(p.code);
      return {
        id: p.id,
        code: p.code,
        name: p.name,
        description: p.description || def.description,
        monthlyPriceCents: p.monthlyPriceCents,
        annualPriceCents: p.annualPriceCents,
        currency: p.currency,
        maxUsers: p.maxUsers,
        maxAssets: p.maxAssets,
        maxBranches: p.maxBranches,
        maxStorageBytes: p.maxStorageBytes,
        features: mergeSubscriptionPlanFeatures(p.code, p.featuresJson),
      };
    }),
    tenants: tenantRows,
    upgradeRequests: allRequests.map((r) => ({
      ...r,
      organisationName: orgMap.get(r.organisationId)?.name || `Org #${r.organisationId}`,
    })),
    invoices: allInvoices.map((inv) => ({
      ...inv,
      organisationName: orgMap.get(inv.organisationId)?.name || `Org #${inv.organisationId}`,
    })),
    history: recentHistory.map((h) => ({
      ...h,
      organisationName: orgMap.get(h.organisationId)?.name || `Org #${h.organisationId}`,
    })),
  };
}
