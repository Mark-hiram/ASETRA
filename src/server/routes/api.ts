import crypto from 'node:crypto';
import { Router } from 'express';
import type { NextFunction, Response } from 'express';
import { count, and, desc, eq, inArray, or } from 'drizzle-orm';
import QRCode from 'qrcode';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  assetAssignments,
  assetCategories,
  assetEvents,
  assets,
  auditCampaigns,
  auditLogs,
  branches,
  buildings,
  departments,
  organisationMemberships,
  organisations,
  users,
} from '../../db/schema.ts';
import {
  TenantOwnershipError,
  assertAssetInOrg,
  assertBranchInOrg,
  assertBuildingInOrg,
  assertCategoryInOrg,
  assertDepartmentInOrg,
  assertMembershipInOrg,
  createOrganisationWithAdmin,
  generateNextAssetCode,
  getAssetDetails,
  getPlatformSettings,
  getUserOrganisations,
  queryAssets,
  recordAuditLog,
  recoverPlatformOwnership,
} from '../../db/queries.ts';
import {
  requireAuth,
  requireOrgContext,
  requirePermission,
  requirePlatformSuperAdmin,
} from '../../middleware/auth.ts';
import type { AuthRequest } from '../../middleware/auth.ts';
import {
  ASSET_CONDITIONS,
  ASSET_STATUSES,
  BILLING_CYCLES,
  MAX_INLINE_PHOTO_DATA_URL_LENGTH,
  ORGANISATION_TYPES,
  SUBSCRIPTION_PLANS,
  USER_ROLES,
  estimateAttachmentBytes,
  getDisallowedAssetFieldsForRole,
  hasPermission,
  isSafeAssetPhotoValue,
} from '../../shared/asetra.ts';
import type { BillingCycle, SubscriptionPlan } from '../../shared/asetra.ts';
import {
  SubscriptionQuotaError,
  assertOrgWriteUnlocked,
  checkAndNotifyOrganisationQuotas,
  enforceSubscriptionQuotaInTx,
  getOrganisationBillingSummary,
  submitOrganisationUpgradeRequest,
} from '../billing/subscriptions.ts';
import { createMaintenanceRouter } from './maintenance.ts';
import { createAccountabilityRouter } from './accountability.ts';
import { createFinanceRouter } from './finance.ts';
import { createOfflineRouter } from './offline.ts';
import { createPlatformRouter } from './platform.ts';
import { createNativeAuthRouter } from './nativeAuth.ts';

const safeHttpUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine(
    (val) => {
      if (!val) return true;
      try {
        const parsed = new URL(val);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        return false;
      }
    },
    { message: 'URL must start with http:// or https://' }
  );

const safePhotoUrlSchema = z
  .string()
  .trim()
  .max(MAX_INLINE_PHOTO_DATA_URL_LENGTH)
  .refine(isSafeAssetPhotoValue, {
    message: 'Photo must be an http(s) URL or a compressed JPEG/PNG/WebP image capture.',
  });

const orgTypes = ORGANISATION_TYPES.map((t) => t.value) as [string, ...string[]];
const planTypes = SUBSCRIPTION_PLANS.map((p) => p.value) as [string, ...string[]];
const roleValues = USER_ROLES.map((r) => r.value) as [string, ...string[]];
const assetStatusValues = ASSET_STATUSES.map((s) => s.value) as [string, ...string[]];
const assetConditionValues = ASSET_CONDITIONS.map((c) => c.value) as [string, ...string[]];

const createOrgSchema = z.object({
  name: z.string().trim().min(2, 'Organisation name must be at least 2 characters').max(120),
  type: z.enum(orgTypes),
  registrationNumber: z.string().trim().max(80).default(''),
  email: z.string().trim().email('Invalid email address').or(z.literal('')).default(''),
  phone: z.string().trim().max(40).default(''),
  address: z.string().trim().max(240).default(''),
  country: z.string().trim().max(80).default(''),
  currency: z.string().trim().min(3).max(6).default('USD'),
  assetIdPrefix: z
    .string()
    .trim()
    .min(2)
    .max(6)
    .regex(/^[A-Za-z0-9]+$/, 'Asset ID prefix must be alphanumeric')
    .default('AST'),
  subscriptionPlan: z.enum(planTypes).default('starter'),
  seedStarterStructure: z.boolean().default(true),
});

const updateOrgSchema = createOrgSchema.partial().omit({ seedStarterStructure: true });

const branchSchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().min(1).max(16).regex(/^[A-Za-z0-9-]+$/),
  city: z.string().trim().max(80).default(''),
  address: z.string().trim().max(240).default(''),
  phone: z.string().trim().max(40).default(''),
  isHeadquarters: z.boolean().default(false),
});

const buildingSchema = z.object({
  branchId: z.number().int().positive(),
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().min(1).max(20).regex(/^[A-Za-z0-9-]+$/),
  floorsCount: z.number().int().min(1).max(200).default(1),
  description: z.string().trim().max(300).default(''),
});

const departmentSchema = z.object({
  branchId: z.number().int().positive().nullable().optional(),
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().min(1).max(20).regex(/^[A-Za-z0-9-]+$/),
  costCenter: z.string().trim().max(40).default(''),
  headName: z.string().trim().max(120).default(''),
});

const categorySchema = z.object({
  name: z.string().trim().min(2).max(100),
  code: z.string().trim().min(1).max(16).regex(/^[A-Za-z0-9-]+$/),
  description: z.string().trim().max(300).default(''),
  defaultUsefulLifeYears: z.number().int().min(1).max(100).default(5),
  depreciationMethod: z.enum(['straight_line', 'reducing_balance']).default('straight_line'),
  requiresSerialNumber: z.boolean().default(true),
});

const assetSchema = z
  .object({
    assetCode: z
      .string()
      .trim()
      .max(32)
      .regex(/^[A-Za-z0-9-]*$/, 'Asset ID may only contain letters, numbers, and hyphens')
      .optional()
      .default(''),
    name: z.string().trim().min(2, 'Asset name is required').max(160),
    categoryId: z.number().int().positive(),
    description: z.string().trim().max(1000).default(''),
    serialNumber: z.string().trim().max(120).default(''),
    manufacturer: z.string().trim().max(120).default(''),
    model: z.string().trim().max(120).default(''),
    purchaseDate: z.string().trim().max(20).default(''),
    purchaseCost: z
      .union([z.number(), z.string()])
      .transform((v) => {
        const n = Number(v);
        return Number.isFinite(n) && n >= 0 ? n.toFixed(2) : '0.00';
      })
      .default('0.00'),
    supplierName: z.string().trim().max(160).default(''),
    warrantyExpiryDate: z.string().trim().max(20).default(''),
    branchId: z.number().int().positive().nullable().optional(),
    buildingId: z.number().int().positive().nullable().optional(),
    departmentId: z.number().int().positive().nullable().optional(),
    floor: z.string().trim().max(40).default(''),
    room: z.string().trim().max(80).default(''),
    custodianName: z.string().trim().max(120).default(''),
    custodianEmail: z.string().trim().email('Invalid custodian email').or(z.literal('')).default(''),
    condition: z.enum(assetConditionValues).default('good'),
    status: z.enum(assetStatusValues).default('active'),
    photoUrl: safePhotoUrlSchema.default(''),
    documentUrl: safeHttpUrlSchema.default(''),
  })
  .strict();

const updateAssetSchema = z
  .object({
    assetCode: z
      .string()
      .trim()
      .max(32)
      .regex(/^[A-Za-z0-9-]*$/, 'Asset ID may only contain letters, numbers, and hyphens')
      .optional(),
    name: z.string().trim().min(2, 'Asset name is required').max(160).optional(),
    categoryId: z.number().int().positive().optional(),
    description: z.string().trim().max(1000).optional(),
    serialNumber: z.string().trim().max(120).optional(),
    manufacturer: z.string().trim().max(120).optional(),
    model: z.string().trim().max(120).optional(),
    purchaseDate: z.string().trim().max(20).optional(),
    purchaseCost: z
      .union([z.number(), z.string()])
      .transform((v) => {
        const n = Number(v);
        return Number.isFinite(n) && n >= 0 ? n.toFixed(2) : '0.00';
      })
      .optional(),
    supplierName: z.string().trim().max(160).optional(),
    warrantyExpiryDate: z.string().trim().max(20).optional(),
    branchId: z.number().int().positive().nullable().optional(),
    buildingId: z.number().int().positive().nullable().optional(),
    departmentId: z.number().int().positive().nullable().optional(),
    floor: z.string().trim().max(40).optional(),
    room: z.string().trim().max(80).optional(),
    custodianName: z.string().trim().max(120).optional(),
    custodianEmail: z.string().trim().email('Invalid custodian email').or(z.literal('')).optional(),
    condition: z.enum(assetConditionValues).optional(),
    status: z.enum(assetStatusValues).optional(),
    photoUrl: safePhotoUrlSchema.optional(),
    documentUrl: safeHttpUrlSchema.optional(),
  })
  .strict();

const memberInviteSchema = z
  .object({
    email: z.string().trim().email('Valid email address is required'),
    fullName: z.string().trim().max(120).default(''),
    role: z.enum(roleValues),
    branchId: z.number().int().positive().nullable().optional(),
    departmentId: z.number().int().positive().nullable().optional(),
  })
  .strict();

const memberUpdateSchema = z
  .object({
    role: z.enum(roleValues).optional(),
    branchId: z.number().int().positive().nullable().optional(),
    departmentId: z.number().int().positive().nullable().optional(),
    status: z.enum(['active', 'invited', 'suspended']).optional(),
  })
  .strict();

function buildAppUrl(req: AuthRequest): string {
  if (process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL') {
    return process.env.APP_URL.replace(/\/+$/, '');
  }
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
  const host = (req.headers['x-forwarded-host'] as string) || req.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
}

function sendZodError(res: Response, parsedError: z.ZodError) {
  const first = parsedError.issues[0];
  res.status(400).json({
    error: first ? `${first.path.join('.') || 'Input'}: ${first.message}` : 'Invalid request payload.',
    issues: parsedError.issues,
  });
}

function handleOwnershipError(res: Response, error: unknown, fallbackMessage: string) {
  if (error instanceof SubscriptionQuotaError) {
    res.status(error.statusCode).json({
      error: error.message,
      code: error.code,
      ...(error.details ? { details: error.details } : {}),
    });
    return;
  }
  if (error instanceof TenantOwnershipError) {
    res.status(error.statusCode).json({
      error: error.message,
      ...(error.details ? { details: error.details } : {}),
    });
    return;
  }
  if ((error as any)?.code === '23505') {
    res.status(409).json({ error: 'Record already exists with the same unique identifier.' });
    return;
  }
  console.error(fallbackMessage, error);
  res.status(500).json({ error: fallbackMessage });
}

export interface ApiRouterDeps {
  requireAuthMiddleware: typeof requireAuth;
  requireOrgContextMiddleware: typeof requireOrgContext;
  getUserOrganisations: typeof getUserOrganisations;
  createOrganisationWithAdmin: typeof createOrganisationWithAdmin;
  generateNextAssetCode: typeof generateNextAssetCode;
  queryAssets: typeof queryAssets;
  getAssetDetails: typeof getAssetDetails;
  recordAuditLog: typeof recordAuditLog;
  recoverPlatformOwnership: typeof recoverPlatformOwnership;
  assertAssetInOrg: typeof assertAssetInOrg;
  assertCategoryInOrg: typeof assertCategoryInOrg;
  assertBranchInOrg: typeof assertBranchInOrg;
  assertBuildingInOrg: typeof assertBuildingInOrg;
  assertDepartmentInOrg: typeof assertDepartmentInOrg;
  assertMembershipInOrg: typeof assertMembershipInOrg;
  createAssetInOrg: (input: {
    organisationId: number;
    assetCode?: string;
    assetIdPrefix?: string;
    branchCode?: string;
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
    registeredByUserId: number;
    actorName: string;
    onAuditInTx?: (tx: any, createdAsset: typeof assets.$inferSelect) => Promise<void>;
  }) => Promise<typeof assets.$inferSelect>;
  updateAssetInOrg: (
    organisationId: number,
    assetId: number,
    existing: typeof assets.$inferSelect,
    updates: Record<string, unknown>,
    changes: string[],
    actorUserId: number,
    actorName: string,
    onAuditInTx?: (tx: any, updatedAsset: typeof assets.$inferSelect) => Promise<void>
  ) => Promise<typeof assets.$inferSelect>;
  insertMemberInOrg: (
    values: {
      organisationId: number;
      invitedEmail: string;
      fullName: string;
      role: string;
      branchId: number | null;
      departmentId: number | null;
      status: string;
    },
    onAuditInTx?: (tx: any, createdMember: typeof organisationMemberships.$inferSelect) => Promise<void>
  ) => Promise<typeof organisationMemberships.$inferSelect>;
  updateMemberInOrg: (
    organisationId: number,
    membershipId: number,
    updates: Record<string, unknown>,
    onAuditInTx?: (tx: any, updatedMember: typeof organisationMemberships.$inferSelect) => Promise<void>
  ) => Promise<typeof organisationMemberships.$inferSelect | null>;
  getOrganisationProfile: (organisationId: number) => Promise<typeof organisations.$inferSelect | null>;
  updateOrganisationProfile: (
    organisationId: number,
    updatePayload: Record<string, unknown>,
    onAuditInTx?: (tx: any, updatedOrg: typeof organisations.$inferSelect) => Promise<void>
  ) => Promise<typeof organisations.$inferSelect>;
  getDashboardSnapshot: (organisationId: number) => Promise<{
    allAssets: Array<typeof assets.$inferSelect>;
    allCategories: Array<typeof assetCategories.$inferSelect>;
    allBranches: Array<typeof branches.$inferSelect>;
    allDepartments: Array<typeof departments.$inferSelect>;
    recentEvents: Array<{
      id: number;
      assetId: number;
      eventType: string;
      summary: string;
      actorName: string;
      createdAt: Date;
      assetCode: string;
      assetName: string;
    }>;
  }>;
  getOrgStructure: (organisationId: number) => Promise<{
    branches: Array<typeof branches.$inferSelect>;
    buildings: Array<typeof buildings.$inferSelect>;
    departments: Array<typeof departments.$inferSelect>;
  }>;
  createBranchInOrg: (
    organisationId: number,
    data: z.infer<typeof branchSchema>,
    onAuditInTx?: (tx: any, createdBranch: typeof branches.$inferSelect) => Promise<void>
  ) => Promise<typeof branches.$inferSelect>;
  deleteBranchInOrg: (
    organisationId: number,
    branchId: number,
    onAuditInTx?: (tx: any, deletedBranch: typeof branches.$inferSelect) => Promise<void>
  ) => Promise<typeof branches.$inferSelect | null>;
  createBuildingInOrg: (
    organisationId: number,
    data: z.infer<typeof buildingSchema>,
    onAuditInTx?: (tx: any, createdBuilding: typeof buildings.$inferSelect) => Promise<void>
  ) => Promise<typeof buildings.$inferSelect>;
  deleteBuildingInOrg: (
    organisationId: number,
    buildingId: number,
    onAuditInTx?: (tx: any, deletedBuilding: typeof buildings.$inferSelect) => Promise<void>
  ) => Promise<typeof buildings.$inferSelect | null>;
  createDepartmentInOrg: (
    organisationId: number,
    data: z.infer<typeof departmentSchema>,
    onAuditInTx?: (tx: any, createdDept: typeof departments.$inferSelect) => Promise<void>
  ) => Promise<typeof departments.$inferSelect>;
  deleteDepartmentInOrg: (
    organisationId: number,
    deptId: number,
    onAuditInTx?: (tx: any, deletedDept: typeof departments.$inferSelect) => Promise<void>
  ) => Promise<typeof departments.$inferSelect | null>;
  listCategoriesInOrg: (organisationId: number) => Promise<Array<typeof assetCategories.$inferSelect>>;
  createCategoryInOrg: (
    organisationId: number,
    data: z.infer<typeof categorySchema>,
    onAuditInTx?: (tx: any, createdCat: typeof assetCategories.$inferSelect) => Promise<void>
  ) => Promise<typeof assetCategories.$inferSelect>;
  deleteCategoryInOrg: (
    organisationId: number,
    categoryId: number,
    onAuditInTx?: (tx: any) => Promise<void>
  ) => Promise<'deleted' | 'in_use' | 'not_found'>;
  findAssetForVerification: (
    allowedOrgIds: number[],
    codeOrToken: string
  ) => Promise<{
    asset: typeof assets.$inferSelect;
    organisationName: string;
    organisationCurrency: string;
    categoryName: string | null;
    branchName: string | null;
    buildingName: string | null;
    departmentName: string | null;
  } | null>;
  recordAssetVerificationEvent: (input: {
    organisationId: number;
    assetId: number;
    actorUserId: number;
    actorName: string;
  }) => Promise<void>;
  listMembersInOrg: (
    organisationId: number
  ) => Promise<Array<typeof organisationMemberships.$inferSelect>>;
  listAuditLogsInOrg: (organisationId: number) => Promise<Array<typeof auditLogs.$inferSelect>>;
  getPlatformPublicSettings: () => Promise<{
    maintenanceMode: boolean;
    allowPublicOrgRegistration: boolean;
    platformNotice: string;
    supportEmail: string;
  }>;
  countAssetsInOrg: (organisationId: number) => Promise<number>;
  countMembersInOrg: (organisationId: number) => Promise<number>;
  enforceOrgWriteUnlocked?: (organisationId: number) => Promise<void>;
  getBillingSummary?: (organisationId: number) => Promise<Awaited<ReturnType<typeof getOrganisationBillingSummary>>>;
  submitUpgradeRequest?: (input: {
    organisationId: number;
    requestedByUserId: number;
    requestedByEmail: string;
    requestedPlanCode: SubscriptionPlan;
    billingCycle: BillingCycle;
    notes: string;
  }) => Promise<unknown>;
}

export const defaultApiDeps: ApiRouterDeps = {
  requireAuthMiddleware: requireAuth,
  requireOrgContextMiddleware: requireOrgContext,
  getUserOrganisations,
  createOrganisationWithAdmin,
  generateNextAssetCode,
  queryAssets,
  getAssetDetails,
  recordAuditLog,
  recoverPlatformOwnership,
  assertAssetInOrg,
  assertCategoryInOrg,
  assertBranchInOrg,
  assertBuildingInOrg,
  assertDepartmentInOrg,
  assertMembershipInOrg,
  async createAssetInOrg(input) {
    return db.transaction(async (tx) => {
      const addedBytes =
        estimateAttachmentBytes(input.photoUrl) + estimateAttachmentBytes(input.documentUrl);
      await enforceSubscriptionQuotaInTx(tx, {
        organisationId: input.organisationId,
        resource: 'asset',
        deltaCount: 1,
        addedStorageBytes: addedBytes,
      });

      const resolvedAssetCode =
        input.assetCode && input.assetCode.trim()
          ? input.assetCode.trim().toUpperCase()
          : await generateNextAssetCode(
              input.organisationId,
              input.assetIdPrefix || 'AST',
              input.branchCode || 'HQ',
              tx
            );

      const [asset] = await tx
        .insert(assets)
        .values({
          organisationId: input.organisationId,
          assetCode: resolvedAssetCode,
          qrToken: input.qrToken,
          name: input.name,
          categoryId: input.categoryId,
          description: input.description,
          serialNumber: input.serialNumber,
          manufacturer: input.manufacturer,
          model: input.model,
          purchaseDate: input.purchaseDate,
          purchaseCost: input.purchaseCost,
          supplierName: input.supplierName,
          warrantyExpiryDate: input.warrantyExpiryDate,
          branchId: input.branchId,
          buildingId: input.buildingId,
          departmentId: input.departmentId,
          floor: input.floor,
          room: input.room,
          custodianName: input.custodianName,
          custodianEmail: input.custodianEmail,
          condition: input.condition,
          status: input.status,
          photoUrl: input.photoUrl,
          documentUrl: input.documentUrl,
          registeredByUserId: input.registeredByUserId,
        })
        .returning();

      await tx.insert(assetEvents).values({
        organisationId: input.organisationId,
        assetId: asset.id,
        eventType: 'registered',
        summary: `Asset registered with ID ${asset.assetCode}${asset.custodianName ? ` and assigned to ${asset.custodianName}` : ''}.`,
        actorUserId: input.registeredByUserId,
        actorName: input.actorName,
      });

      if (input.onAuditInTx) {
        await input.onAuditInTx(tx, asset);
      }

      return asset;
    });
  },
  async updateAssetInOrg(
    organisationId,
    assetId,
    existing,
    updates,
    changes,
    actorUserId,
    actorName,
    onAuditInTx
  ) {
    return db.transaction(async (tx) => {
      const nextPhoto = typeof updates.photoUrl === 'string' ? updates.photoUrl : existing.photoUrl;
      const nextDoc =
        typeof updates.documentUrl === 'string' ? updates.documentUrl : existing.documentUrl;
      const addedBytes = Math.max(
        0,
        estimateAttachmentBytes(nextPhoto) +
          estimateAttachmentBytes(nextDoc) -
          (estimateAttachmentBytes(existing.photoUrl) +
            estimateAttachmentBytes(existing.documentUrl))
      );
      await enforceSubscriptionQuotaInTx(tx, {
        organisationId,
        addedStorageBytes: addedBytes,
      });

      const [row] = await tx
        .update(assets)
        .set(updates)
        .where(and(eq(assets.id, assetId), eq(assets.organisationId, organisationId)))
        .returning();

      await tx.insert(assetEvents).values({
        organisationId,
        assetId,
        eventType:
          updates.status && updates.status !== existing.status ? 'status_changed' : 'updated',
        summary:
          changes.length > 0
            ? `Updated ${row.assetCode}: ${changes.join('; ')}.`
            : `Updated asset record ${row.assetCode}.`,
        actorUserId,
        actorName,
      });

      if (onAuditInTx) {
        await onAuditInTx(tx, row);
      }

      return row;
    });
  },
  async insertMemberInOrg(values, onAuditInTx) {
    return db.transaction(async (tx) => {
      await enforceSubscriptionQuotaInTx(tx, {
        organisationId: values.organisationId,
        resource: 'user',
        deltaCount: 1,
      });
      const [member] = await tx.insert(organisationMemberships).values(values).returning();
      if (onAuditInTx) {
        await onAuditInTx(tx, member);
      }
      return member;
    });
  },
  async updateMemberInOrg(organisationId, membershipId, updates, onAuditInTx) {
    return db.transaction(async (tx) => {
      // Serialize concurrent administrator modifications per organisation
      await tx
        .select({ id: organisations.id })
        .from(organisations)
        .where(eq(organisations.id, organisationId))
        .for('update');

      const [existing] = await tx
        .select()
        .from(organisationMemberships)
        .where(
          and(
            eq(organisationMemberships.id, membershipId),
            eq(organisationMemberships.organisationId, organisationId)
          )
        )
        .for('update')
        .limit(1);

      if (!existing) return null;

      if (updates.role === 'platform_super_admin') {
        throw new TenantOwnershipError(
          403,
          'Platform Super Administrator privileges cannot be assigned through organisation memberships.'
        );
      }

      if (existing.userId !== null && (updates.status === 'suspended' || updates.role !== undefined)) {
        const [memberUser] = await tx
          .select({ isPlatformSuperAdmin: users.isPlatformSuperAdmin })
          .from(users)
          .where(eq(users.id, existing.userId))
          .limit(1);
        if (memberUser?.isPlatformSuperAdmin) {
          throw new TenantOwnershipError(
            403,
            'The sole Platform Super Administrator cannot be suspended, demoted, or modified by organisation-level controls.'
          );
        }
      }

      const nextRole = typeof updates.role === 'string' ? updates.role : existing.role;
      const nextStatus = typeof updates.status === 'string' ? updates.status : existing.status;

      if (existing.status === 'suspended' && nextStatus !== 'suspended') {
        await enforceSubscriptionQuotaInTx(tx, {
          organisationId,
          resource: 'user',
          deltaCount: 1,
        });
      }

      const wasActiveAdmin =
        existing.role === 'organisation_admin' && existing.status === 'active';
      const staysActiveAdmin =
        nextRole === 'organisation_admin' && nextStatus === 'active';

      if (wasActiveAdmin && !staysActiveAdmin) {
        const activeAdmins = await tx
          .select({ id: organisationMemberships.id })
          .from(organisationMemberships)
          .where(
            and(
              eq(organisationMemberships.organisationId, organisationId),
              eq(organisationMemberships.role, 'organisation_admin'),
              eq(organisationMemberships.status, 'active')
            )
          )
          .for('update');

        if (activeAdmins.length <= 1) {
          throw new TenantOwnershipError(
            409,
            'Cannot demote or suspend the last active Organisation Administrator. Appoint another active Organisation Administrator first.'
          );
        }
      }

      const [updated] = await tx
        .update(organisationMemberships)
        .set(updates)
        .where(
          and(
            eq(organisationMemberships.id, membershipId),
            eq(organisationMemberships.organisationId, organisationId)
          )
        )
        .returning();
      if (updated && onAuditInTx) {
        await onAuditInTx(tx, updated);
      }
      return updated ?? null;
    });
  },
  async getOrganisationProfile(organisationId) {
    const [org] = await db
      .select()
      .from(organisations)
      .where(eq(organisations.id, organisationId))
      .limit(1);
    return org ?? null;
  },
  async updateOrganisationProfile(organisationId, updatePayload, onAuditInTx) {
    return db.transaction(async (tx) => {
      const [updated] = await tx
        .update(organisations)
        .set(updatePayload)
        .where(eq(organisations.id, organisationId))
        .returning();
      if (updated && onAuditInTx) {
        await onAuditInTx(tx, updated);
      }
      return updated;
    });
  },
  async getDashboardSnapshot(organisationId) {
    const [allAssets, allCategories, allBranches, allDepartments, recentEvents] = await Promise.all([
      db.select().from(assets).where(eq(assets.organisationId, organisationId)),
      db.select().from(assetCategories).where(eq(assetCategories.organisationId, organisationId)),
      db.select().from(branches).where(eq(branches.organisationId, organisationId)),
      db.select().from(departments).where(eq(departments.organisationId, organisationId)),
      db
        .select({
          id: assetEvents.id,
          assetId: assetEvents.assetId,
          eventType: assetEvents.eventType,
          summary: assetEvents.summary,
          actorName: assetEvents.actorName,
          createdAt: assetEvents.createdAt,
          assetCode: assets.assetCode,
          assetName: assets.name,
        })
        .from(assetEvents)
        .innerJoin(assets, and(eq(assetEvents.assetId, assets.id), eq(assets.organisationId, organisationId)))
        .where(eq(assetEvents.organisationId, organisationId))
        .orderBy(desc(assetEvents.createdAt))
        .limit(10),
    ]);
    return { allAssets, allCategories, allBranches, allDepartments, recentEvents };
  },
  async getOrgStructure(organisationId) {
    const [branchRows, buildingRows, departmentRows] = await Promise.all([
      db.select().from(branches).where(eq(branches.organisationId, organisationId)).orderBy(branches.name),
      db.select().from(buildings).where(eq(buildings.organisationId, organisationId)).orderBy(buildings.name),
      db.select().from(departments).where(eq(departments.organisationId, organisationId)).orderBy(departments.name),
    ]);
    return { branches: branchRows, buildings: buildingRows, departments: departmentRows };
  },
  async createBranchInOrg(organisationId, data, onAuditInTx) {
    return db.transaction(async (tx) => {
      await enforceSubscriptionQuotaInTx(tx, {
        organisationId,
        resource: 'branch',
        deltaCount: 1,
      });
      const [created] = await tx
        .insert(branches)
        .values({
          ...data,
          code: data.code.toUpperCase(),
          organisationId,
        })
        .returning();
      if (onAuditInTx) {
        await onAuditInTx(tx, created);
      }
      return created;
    });
  },
  async deleteBranchInOrg(organisationId, branchId, onAuditInTx) {
    return db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(branches)
        .where(and(eq(branches.id, branchId), eq(branches.organisationId, organisationId)))
        .for('update')
        .limit(1);
      if (!existing) return null;

      const [[bldRow], [deptRow], [assetRow], [campRow]] = await Promise.all([
        tx
          .select({ total: count() })
          .from(buildings)
          .where(and(eq(buildings.organisationId, organisationId), eq(buildings.branchId, branchId))),
        tx
          .select({ total: count() })
          .from(departments)
          .where(and(eq(departments.organisationId, organisationId), eq(departments.branchId, branchId))),
        tx
          .select({ total: count() })
          .from(assets)
          .where(and(eq(assets.organisationId, organisationId), eq(assets.branchId, branchId))),
        tx
          .select({ total: count() })
          .from(auditCampaigns)
          .where(and(eq(auditCampaigns.organisationId, organisationId), eq(auditCampaigns.branchId, branchId))),
      ]);

      const buildingsCount = Number(bldRow?.total ?? 0);
      const departmentsCount = Number(deptRow?.total ?? 0);
      const assetsCount = Number(assetRow?.total ?? 0);
      const campaignsCount = Number(campRow?.total ?? 0);

      if (buildingsCount > 0 || departmentsCount > 0 || assetsCount > 0 || campaignsCount > 0) {
        throw new TenantOwnershipError(
          409,
          `Cannot delete branch while ${buildingsCount} building(s), ${departmentsCount} department(s), ${assetsCount} asset(s), and ${campaignsCount} audit campaign(s) reference it.`,
          { buildingsCount, departmentsCount, assetsCount, campaignsCount }
        );
      }

      const [deleted] = await tx
        .delete(branches)
        .where(and(eq(branches.id, branchId), eq(branches.organisationId, organisationId)))
        .returning();
      if (deleted && onAuditInTx) {
        await onAuditInTx(tx, deleted);
      }
      return deleted ?? null;
    });
  },
  async createBuildingInOrg(organisationId, data, onAuditInTx) {
    return db.transaction(async (tx) => {
      const [created] = await tx
        .insert(buildings)
        .values({
          ...data,
          code: data.code.toUpperCase(),
          organisationId,
        })
        .returning();
      if (onAuditInTx) {
        await onAuditInTx(tx, created);
      }
      return created;
    });
  },
  async deleteBuildingInOrg(organisationId, buildingId, onAuditInTx) {
    return db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(buildings)
        .where(and(eq(buildings.id, buildingId), eq(buildings.organisationId, organisationId)))
        .for('update')
        .limit(1);
      if (!existing) return null;

      const [assetRow] = await tx
        .select({ total: count() })
        .from(assets)
        .where(and(eq(assets.organisationId, organisationId), eq(assets.buildingId, buildingId)));
      const assetsCount = Number(assetRow?.total ?? 0);
      if (assetsCount > 0) {
        throw new TenantOwnershipError(
          409,
          `Cannot delete building while ${assetsCount} asset(s) are located in it.`,
          { assetsCount }
        );
      }

      const [deleted] = await tx
        .delete(buildings)
        .where(and(eq(buildings.id, buildingId), eq(buildings.organisationId, organisationId)))
        .returning();
      if (deleted && onAuditInTx) {
        await onAuditInTx(tx, deleted);
      }
      return deleted ?? null;
    });
  },
  async createDepartmentInOrg(organisationId, data, onAuditInTx) {
    return db.transaction(async (tx) => {
      const [created] = await tx
        .insert(departments)
        .values({
          ...data,
          branchId: data.branchId ?? null,
          code: data.code.toUpperCase(),
          organisationId,
        })
        .returning();
      if (onAuditInTx) {
        await onAuditInTx(tx, created);
      }
      return created;
    });
  },
  async deleteDepartmentInOrg(organisationId, deptId, onAuditInTx) {
    return db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(departments)
        .where(and(eq(departments.id, deptId), eq(departments.organisationId, organisationId)))
        .for('update')
        .limit(1);
      if (!existing) return null;

      const [[assetRow], [assignRow], [memberRow], [campRow]] = await Promise.all([
        tx
          .select({ total: count() })
          .from(assets)
          .where(and(eq(assets.organisationId, organisationId), eq(assets.departmentId, deptId))),
        tx
          .select({ total: count() })
          .from(assetAssignments)
          .where(
            and(
              eq(assetAssignments.organisationId, organisationId),
              eq(assetAssignments.custodianDepartmentId, deptId)
            )
          ),
        tx
          .select({ total: count() })
          .from(organisationMemberships)
          .where(
            and(
              eq(organisationMemberships.organisationId, organisationId),
              eq(organisationMemberships.departmentId, deptId)
            )
          ),
        tx
          .select({ total: count() })
          .from(auditCampaigns)
          .where(
            and(
              eq(auditCampaigns.organisationId, organisationId),
              eq(auditCampaigns.departmentId, deptId)
            )
          ),
      ]);

      const assetsCount = Number(assetRow?.total ?? 0);
      const assignmentsCount = Number(assignRow?.total ?? 0);
      const membersCount = Number(memberRow?.total ?? 0);
      const campaignsCount = Number(campRow?.total ?? 0);

      if (assetsCount > 0 || assignmentsCount > 0 || membersCount > 0 || campaignsCount > 0) {
        throw new TenantOwnershipError(
          409,
          `Cannot delete department while ${assetsCount} asset(s), ${assignmentsCount} assignment(s), ${membersCount} member(s), and ${campaignsCount} audit campaign(s) reference it.`,
          { assetsCount, assignmentsCount, membersCount, campaignsCount }
        );
      }

      const [deleted] = await tx
        .delete(departments)
        .where(and(eq(departments.id, deptId), eq(departments.organisationId, organisationId)))
        .returning();
      if (deleted && onAuditInTx) {
        await onAuditInTx(tx, deleted);
      }
      return deleted ?? null;
    });
  },
  async listCategoriesInOrg(organisationId) {
    return db
      .select()
      .from(assetCategories)
      .where(eq(assetCategories.organisationId, organisationId))
      .orderBy(assetCategories.name);
  },
  async createCategoryInOrg(organisationId, data, onAuditInTx) {
    return db.transaction(async (tx) => {
      const [created] = await tx
        .insert(assetCategories)
        .values({
          ...data,
          code: data.code.toUpperCase(),
          organisationId,
        })
        .returning();
      if (onAuditInTx) {
        await onAuditInTx(tx, created);
      }
      return created;
    });
  },
  async deleteCategoryInOrg(organisationId, categoryId, onAuditInTx) {
    return db.transaction(async (tx) => {
      const [inUse] = await tx
        .select({ id: assets.id })
        .from(assets)
        .where(and(eq(assets.organisationId, organisationId), eq(assets.categoryId, categoryId)))
        .limit(1);
      if (inUse) return 'in_use';

      const [deleted] = await tx
        .delete(assetCategories)
        .where(and(eq(assetCategories.id, categoryId), eq(assetCategories.organisationId, organisationId)))
        .returning();
      if (!deleted) return 'not_found';
      if (onAuditInTx) {
        await onAuditInTx(tx);
      }
      return 'deleted';
    });
  },
  async findAssetForVerification(allowedOrgIds, codeOrToken) {
    const matches = await db
      .select({
        asset: assets,
        organisationName: organisations.name,
        organisationCurrency: organisations.currency,
        categoryName: assetCategories.name,
        branchName: branches.name,
        buildingName: buildings.name,
        departmentName: departments.name,
      })
      .from(assets)
      .innerJoin(organisations, eq(assets.organisationId, organisations.id))
      .leftJoin(
        assetCategories,
        and(eq(assets.categoryId, assetCategories.id), eq(assetCategories.organisationId, assets.organisationId))
      )
      .leftJoin(
        branches,
        and(eq(assets.branchId, branches.id), eq(branches.organisationId, assets.organisationId))
      )
      .leftJoin(
        buildings,
        and(eq(assets.buildingId, buildings.id), eq(buildings.organisationId, assets.organisationId))
      )
      .leftJoin(
        departments,
        and(eq(assets.departmentId, departments.id), eq(departments.organisationId, assets.organisationId))
      )
      .where(
        and(
          inArray(assets.organisationId, allowedOrgIds),
          or(eq(assets.qrToken, codeOrToken), eq(assets.assetCode, codeOrToken.toUpperCase()))!
        )
      )
      .limit(1);
    return matches[0] ?? null;
  },
  async recordAssetVerificationEvent(input) {
    await db.insert(assetEvents).values({
      organisationId: input.organisationId,
      assetId: input.assetId,
      eventType: 'qr_verified',
      summary: `QR / Asset ID verified by ${input.actorName}.`,
      actorUserId: input.actorUserId,
      actorName: input.actorName,
    });
  },
  async listMembersInOrg(organisationId) {
    return db
      .select()
      .from(organisationMemberships)
      .where(eq(organisationMemberships.organisationId, organisationId))
      .orderBy(organisationMemberships.createdAt);
  },
  async listAuditLogsInOrg(organisationId) {
    return db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.organisationId, organisationId))
      .orderBy(desc(auditLogs.createdAt))
      .limit(50);
  },
  async getPlatformPublicSettings() {
    if (!process.env.SQL_HOST && !process.env.SQL_DB_NAME) {
      return {
        maintenanceMode: false,
        allowPublicOrgRegistration: true,
        platformNotice: '',
        supportEmail: 'support@asetra.app',
      };
    }
    const row = await getPlatformSettings();
    return {
      maintenanceMode: Boolean(row?.maintenanceMode),
      allowPublicOrgRegistration: row ? Boolean(row.allowPublicOrgRegistration) : true,
      platformNotice: row?.platformNotice || '',
      supportEmail: row?.supportEmail || 'support@asetra.app',
    };
  },
  async countAssetsInOrg(organisationId) {
    const [{ total }] = await db
      .select({ total: count() })
      .from(assets)
      .where(eq(assets.organisationId, organisationId));
    return Number(total);
  },
  async countMembersInOrg(organisationId) {
    const [{ total }] = await db
      .select({ total: count() })
      .from(organisationMemberships)
      .where(eq(organisationMemberships.organisationId, organisationId));
    return Number(total);
  },
  async enforceOrgWriteUnlocked(organisationId) {
    await assertOrgWriteUnlocked(organisationId);
  },
  async getBillingSummary(organisationId) {
    return getOrganisationBillingSummary(organisationId);
  },
  async submitUpgradeRequest(input) {
    return submitOrganisationUpgradeRequest(input);
  },
};

export function createApiRouter(overrides: Partial<ApiRouterDeps> = {}) {
  const deps: ApiRouterDeps = { ...defaultApiDeps, ...overrides };
  const authGuard = deps.requireAuthMiddleware;
  const baseOrgGuard = deps.requireOrgContextMiddleware;
  const isMockOrgContext = Boolean(overrides.requireOrgContextMiddleware);

  const enforceWriteLock = async (req: AuthRequest, res: Response, next: NextFunction) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
      next();
      return;
    }
    if (!req.orgContext) {
      next();
      return;
    }
    if (req.path.startsWith('/billing')) {
      next();
      return;
    }
    try {
      if (overrides.enforceOrgWriteUnlocked) {
        await overrides.enforceOrgWriteUnlocked(req.orgContext.organisation.id);
      } else if (!isMockOrgContext) {
        await assertOrgWriteUnlocked(req.orgContext.organisation.id);
      }
      next();
    } catch (error) {
      handleOwnershipError(res, error, 'Workspace subscription is currently read-only.');
    }
  };

  const orgGuard = async (
    req: AuthRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    baseOrgGuard(req, res, (err?: unknown) => {
      if (err) {
        next(err as any);
        return;
      }
      if (!req.orgContext) {
        next();
        return;
      }
      void enforceWriteLock(req, res, next);
    });
  };

  const apiRouter = Router();

// Session bootstrap & user organisations
apiRouter.get('/me', authGuard, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.authUser!;
    const [memberships, platformStatus] = await Promise.all([
      deps.getUserOrganisations(user.id, user.isPlatformSuperAdmin),
      deps.getPlatformPublicSettings(),
    ]);
    res.json({ user, memberships, platformStatus });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load profile.' });
  }
});

// Audited single-owner recovery endpoint (requires verified identity matching server recovery configuration)
apiRouter.post('/platform-recovery', authGuard, async (req: AuthRequest, res: Response) => {
  const parsed = z
    .object({
      recoveryCode: z.string().trim().max(128).optional(),
      reason: z.string().trim().min(8, 'Recovery audit reason is required (min 8 chars)').max(300),
    })
    .strict()
    .safeParse(req.body ?? {});

  if (!parsed.success) {
    sendZodError(res, parsed.error);
    return;
  }

  if (req.authUser!.signInProvider !== undefined && req.authUser!.signInProvider !== 'google.com') {
    res.status(403).json({ error: 'Google Sign-In is required for platform owner recovery.' });
    return;
  }

  try {
    const result = await deps.recoverPlatformOwnership({
      actorUserId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      emailVerified: req.authUser!.emailVerified !== false,
      recoveryCode: parsed.data.recoveryCode,
      reason: parsed.data.reason,
    });

    if (result.status !== 'ok') {
      res.status(403).json({ error: result.message });
      return;
    }

    res.json({ recovered: true, owner: result.owner });
  } catch (error) {
    console.error('Platform recovery failed:', error);
    res.status(500).json({ error: 'Platform owner recovery could not be completed.' });
  }
});

// Register new organisation (creates isolated tenant + assigns creator as Organisation Administrator)
apiRouter.post('/organisations', authGuard, async (req: AuthRequest, res: Response) => {
  const parsed = createOrgSchema.safeParse(req.body);
  if (!parsed.success) {
    sendZodError(res, parsed.error);
    return;
  }

  try {
    const user = req.authUser!;
    if (!user.isPlatformSuperAdmin) {
      const platformStatus = await deps.getPlatformPublicSettings();
      if (!platformStatus.allowPublicOrgRegistration) {
        res.status(403).json({
          error: 'Self-service organisation registration is currently disabled by the Platform Administrator.',
        });
        return;
      }
    }
    const created = await deps.createOrganisationWithAdmin({
      ...parsed.data,
      creatorUserId: user.id,
      creatorEmail: user.email,
      creatorName: user.fullName || user.email,
    });
    res.status(201).json(created);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to register organisation.' });
  }
});

// Active organisation profile
apiRouter.get(
  '/organisation',
  authGuard,
  orgGuard,
  requirePermission('org:read'),
  async (req: AuthRequest, res: Response) => {
    try {
      const org = await deps.getOrganisationProfile(req.orgContext!.organisation.id);
      res.json({ organisation: org, role: req.orgContext!.role });
    } catch (error: any) {
      res.status(500).json({ error: 'Failed to load organisation details.' });
    }
  }
);

apiRouter.patch(
  '/organisation',
  authGuard,
  orgGuard,
  requirePermission('org:update'),
  async (req: AuthRequest, res: Response) => {
    const parsed = updateOrgSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }

    try {
      const orgId = req.orgContext!.organisation.id;
      const updatePayload: Record<string, unknown> = {
        ...parsed.data,
        updatedAt: new Date(),
      };
      if (parsed.data.assetIdPrefix) {
        updatePayload.assetIdPrefix = parsed.data.assetIdPrefix.toUpperCase();
      }
      let auditedInTx = false;
      const updated = await deps.updateOrganisationProfile(orgId, updatePayload, async (tx, row) => {
        auditedInTx = true;
        await deps.recordAuditLog(
          {
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'organisation.updated',
            entityType: 'organisation',
            entityId: String(orgId),
            summary: `Updated organisation profile for "${row.name}"`,
          },
          tx
        );
      });

      if (!auditedInTx) {
        await deps.recordAuditLog({
          organisationId: orgId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'organisation.updated',
          entityType: 'organisation',
          entityId: String(orgId),
          summary: `Updated organisation profile for "${updated.name}"`,
        });
      }

      res.json({ organisation: updated });
    } catch (error: any) {
      res.status(500).json({ error: 'Failed to update organisation profile.' });
    }
  }
);

// Dashboard metrics
apiRouter.get(
  '/dashboard',
  authGuard,
  orgGuard,
  requirePermission('assets:read'),
  async (req: AuthRequest, res: Response) => {
    try {
      const orgId = req.orgContext!.organisation.id;
      const { allAssets, allCategories, allBranches, allDepartments, recentEvents } =
        await deps.getDashboardSnapshot(orgId);

      let totalValue = 0;
      const statusCounts: Record<string, number> = {};
      const conditionCounts: Record<string, number> = {};
      const categoryMap = new Map<number, { id: number; name: string; code: string; count: number; value: number }>();

      for (const cat of allCategories) {
        categoryMap.set(cat.id, { id: cat.id, name: cat.name, code: cat.code, count: 0, value: 0 });
      }

      const today = new Date();
      const ninetyDaysLater = new Date(today.getTime() + 90 * 24 * 60 * 60 * 1000);
      const expiringWarranties: Array<{
        id: number;
        assetCode: string;
        name: string;
        warrantyExpiryDate: string;
        daysRemaining: number;
      }> = [];

      for (const item of allAssets) {
        const val = Number(item.purchaseCost) || 0;
        totalValue += val;
        statusCounts[item.status] = (statusCounts[item.status] || 0) + 1;
        conditionCounts[item.condition] = (conditionCounts[item.condition] || 0) + 1;

        const catEntry = categoryMap.get(item.categoryId);
        if (catEntry) {
          catEntry.count += 1;
          catEntry.value += val;
        }

        if (item.warrantyExpiryDate) {
          const expDate = new Date(item.warrantyExpiryDate);
          if (!Number.isNaN(expDate.getTime()) && expDate <= ninetyDaysLater) {
            const diffDays = Math.ceil((expDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
            expiringWarranties.push({
              id: item.id,
              assetCode: item.assetCode,
              name: item.name,
              warrantyExpiryDate: item.warrantyExpiryDate,
              daysRemaining: diffDays,
            });
          }
        }
      }

      expiringWarranties.sort((a, b) => a.daysRemaining - b.daysRemaining);

      res.json({
        summary: {
          totalAssets: allAssets.length,
          activeAssets: (statusCounts.active || 0) + (statusCounts.in_use || 0),
          maintenanceOrAttention:
            (statusCounts.in_maintenance || 0) +
            (statusCounts.missing || 0) +
            (conditionCounts.poor || 0) +
            (conditionCounts.damaged || 0),
          totalValue,
          branchesCount: allBranches.length,
          departmentsCount: allDepartments.length,
          categoriesCount: allCategories.length,
        },
        statusBreakdown: statusCounts,
        conditionBreakdown: conditionCounts,
        categoryBreakdown: Array.from(categoryMap.values()).sort((a, b) => b.count - a.count),
        expiringWarranties: expiringWarranties.slice(0, 6),
        recentEvents,
      });
    } catch (error) {
      console.error('Dashboard aggregation failed:', error);
      res.status(500).json({ error: 'Failed to load dashboard summary.' });
    }
  }
);

// Branches, Buildings, Departments
apiRouter.get(
  '/structure',
  authGuard,
  orgGuard,
  requirePermission('org:read'),
  async (req: AuthRequest, res: Response) => {
    try {
      const orgId = req.orgContext!.organisation.id;
      const structure = await deps.getOrgStructure(orgId);
      res.json(structure);
    } catch (error) {
      res.status(500).json({ error: 'Failed to load organisation structure.' });
    }
  }
);

apiRouter.post(
  '/branches',
  authGuard,
  orgGuard,
  requirePermission('structure:manage'),
  async (req: AuthRequest, res: Response) => {
    const parsed = branchSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }

    try {
      const orgId = req.orgContext!.organisation.id;
      let auditedInTx = false;
      const created = await deps.createBranchInOrg(orgId, parsed.data, async (tx, row) => {
        auditedInTx = true;
        await deps.recordAuditLog(
          {
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'branch.created',
            entityType: 'branch',
            entityId: String(row.id),
            summary: `Added branch "${row.name}" (${row.code})`,
          },
          tx
        );
      });

      if (!auditedInTx) {
        await deps.recordAuditLog({
          organisationId: orgId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'branch.created',
          entityType: 'branch',
          entityId: String(created.id),
          summary: `Added branch "${created.name}" (${created.code})`,
        });
      }

      res.status(201).json({ branch: created });
      if (!isMockOrgContext) {
        void checkAndNotifyOrganisationQuotas(orgId).catch(() => {});
      }
    } catch (error: any) {
      if (error?.code === '23505') {
        res.status(409).json({ error: 'A branch with this code already exists in this organisation.' });
        return;
      }
      handleOwnershipError(res, error, 'Failed to create branch.');
    }
  }
);

apiRouter.delete(
  '/branches/:id',
  authGuard,
  orgGuard,
  requirePermission('structure:manage'),
  async (req: AuthRequest, res: Response) => {
    const branchId = Number(req.params.id);
    if (!Number.isInteger(branchId) || branchId <= 0) {
      res.status(400).json({ error: 'Invalid branch ID.' });
      return;
    }

    try {
      const orgId = req.orgContext!.organisation.id;
      let auditedInTx = false;
      const deleted = await deps.deleteBranchInOrg(orgId, branchId, async (tx, row) => {
        auditedInTx = true;
        await deps.recordAuditLog(
          {
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'branch.deleted',
            entityType: 'branch',
            entityId: String(branchId),
            summary: `Removed branch "${row.name}"`,
          },
          tx
        );
      });

      if (!deleted) {
        res.status(404).json({ error: 'Branch not found.' });
        return;
      }

      if (!auditedInTx) {
        await deps.recordAuditLog({
          organisationId: orgId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'branch.deleted',
          entityType: 'branch',
          entityId: String(branchId),
          summary: `Removed branch "${deleted.name}"`,
        });
      }

      res.json({ deleted: true });
    } catch (error) {
      handleOwnershipError(res, error, 'Failed to delete branch.');
    }
  }
);

apiRouter.post(
  '/buildings',
  authGuard,
  orgGuard,
  requirePermission('structure:manage'),
  async (req: AuthRequest, res: Response) => {
    const parsed = buildingSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }

    try {
      const orgId = req.orgContext!.organisation.id;
      const branch = await deps.assertBranchInOrg(orgId, parsed.data.branchId);
      let auditedInTx = false;
      const created = await deps.createBuildingInOrg(orgId, parsed.data, async (tx, row) => {
        auditedInTx = true;
        await deps.recordAuditLog(
          {
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'building.created',
            entityType: 'building',
            entityId: String(row.id),
            summary: `Added building "${row.name}" (${row.code}) under ${branch.name}`,
          },
          tx
        );
      });

      if (!auditedInTx) {
        await deps.recordAuditLog({
          organisationId: orgId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'building.created',
          entityType: 'building',
          entityId: String(created.id),
          summary: `Added building "${created.name}" (${created.code}) under ${branch.name}`,
        });
      }

      res.status(201).json({ building: created });
    } catch (error: any) {
      if (error?.code === '23505') {
        res.status(409).json({ error: 'A building with this code already exists.' });
        return;
      }
      handleOwnershipError(res, error, 'Failed to add building.');
    }
  }
);

apiRouter.delete(
  '/buildings/:id',
  authGuard,
  orgGuard,
  requirePermission('structure:manage'),
  async (req: AuthRequest, res: Response) => {
    const buildingId = Number(req.params.id);
    if (!Number.isInteger(buildingId) || buildingId <= 0) {
      res.status(400).json({ error: 'Invalid building ID.' });
      return;
    }

    try {
      const orgId = req.orgContext!.organisation.id;
      let auditedInTx = false;
      const deleted = await deps.deleteBuildingInOrg(orgId, buildingId, async (tx, row) => {
        auditedInTx = true;
        await deps.recordAuditLog(
          {
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'building.deleted',
            entityType: 'building',
            entityId: String(buildingId),
            summary: `Removed building "${row.name}"`,
          },
          tx
        );
      });
      if (!deleted) {
        res.status(404).json({ error: 'Building not found.' });
        return;
      }
      if (!auditedInTx) {
        await deps.recordAuditLog({
          organisationId: orgId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'building.deleted',
          entityType: 'building',
          entityId: String(buildingId),
          summary: `Removed building "${deleted.name}"`,
        });
      }
      res.json({ deleted: true });
    } catch (error) {
      handleOwnershipError(res, error, 'Failed to delete building.');
    }
  }
);

apiRouter.post(
  '/departments',
  authGuard,
  orgGuard,
  requirePermission('structure:manage'),
  async (req: AuthRequest, res: Response) => {
    const parsed = departmentSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }

    try {
      const orgId = req.orgContext!.organisation.id;
      if (parsed.data.branchId) {
        await deps.assertBranchInOrg(orgId, parsed.data.branchId);
      }

      let auditedInTx = false;
      const created = await deps.createDepartmentInOrg(orgId, parsed.data, async (tx, row) => {
        auditedInTx = true;
        await deps.recordAuditLog(
          {
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'department.created',
            entityType: 'department',
            entityId: String(row.id),
            summary: `Created department "${row.name}" (${row.code})`,
          },
          tx
        );
      });

      if (!auditedInTx) {
        await deps.recordAuditLog({
          organisationId: orgId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'department.created',
          entityType: 'department',
          entityId: String(created.id),
          summary: `Created department "${created.name}" (${created.code})`,
        });
      }

      res.status(201).json({ department: created });
    } catch (error: any) {
      if (error?.code === '23505') {
        res.status(409).json({ error: 'A department with this code already exists.' });
        return;
      }
      handleOwnershipError(res, error, 'Failed to create department.');
    }
  }
);

apiRouter.delete(
  '/departments/:id',
  authGuard,
  orgGuard,
  requirePermission('structure:manage'),
  async (req: AuthRequest, res: Response) => {
    const deptId = Number(req.params.id);
    if (!Number.isInteger(deptId) || deptId <= 0) {
      res.status(400).json({ error: 'Invalid department ID.' });
      return;
    }

    try {
      const orgId = req.orgContext!.organisation.id;
      let auditedInTx = false;
      const deleted = await deps.deleteDepartmentInOrg(orgId, deptId, async (tx, row) => {
        auditedInTx = true;
        await deps.recordAuditLog(
          {
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'department.deleted',
            entityType: 'department',
            entityId: String(deptId),
            summary: `Removed department "${row.name}"`,
          },
          tx
        );
      });
      if (!deleted) {
        res.status(404).json({ error: 'Department not found.' });
        return;
      }
      if (!auditedInTx) {
        await deps.recordAuditLog({
          organisationId: orgId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'department.deleted',
          entityType: 'department',
          entityId: String(deptId),
          summary: `Removed department "${deleted.name}"`,
        });
      }
      res.json({ deleted: true });
    } catch (error) {
      handleOwnershipError(res, error, 'Failed to delete department.');
    }
  }
);

// Asset Categories
apiRouter.get(
  '/categories',
  authGuard,
  orgGuard,
  requirePermission('categories:read'),
  async (req: AuthRequest, res: Response) => {
    try {
      const rows = await deps.listCategoriesInOrg(req.orgContext!.organisation.id);
      res.json({ categories: rows });
    } catch {
      res.status(500).json({ error: 'Failed to load asset categories.' });
    }
  }
);

apiRouter.post(
  '/categories',
  authGuard,
  orgGuard,
  requirePermission('categories:manage'),
  async (req: AuthRequest, res: Response) => {
    const parsed = categorySchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }

    try {
      const orgId = req.orgContext!.organisation.id;
      let auditedInTx = false;
      const created = await deps.createCategoryInOrg(orgId, parsed.data, async (tx, row) => {
        auditedInTx = true;
        await deps.recordAuditLog(
          {
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'category.created',
            entityType: 'asset_category',
            entityId: String(row.id),
            summary: `Added asset category "${row.name}" (${row.code})`,
          },
          tx
        );
      });

      if (!auditedInTx) {
        await deps.recordAuditLog({
          organisationId: orgId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'category.created',
          entityType: 'asset_category',
          entityId: String(created.id),
          summary: `Added asset category "${created.name}" (${created.code})`,
        });
      }

      res.status(201).json({ category: created });
    } catch (error: any) {
      if (error?.code === '23505') {
        res.status(409).json({ error: 'An asset category with this code already exists.' });
        return;
      }
      res.status(500).json({ error: 'Failed to create asset category.' });
    }
  }
);

apiRouter.delete(
  '/categories/:id',
  authGuard,
  orgGuard,
  requirePermission('categories:manage'),
  async (req: AuthRequest, res: Response) => {
    const categoryId = Number(req.params.id);
    if (!Number.isInteger(categoryId) || categoryId <= 0) {
      res.status(400).json({ error: 'Invalid category ID.' });
      return;
    }

    try {
      const orgId = req.orgContext!.organisation.id;
      let auditedInTx = false;
      const auditEntry = {
        organisationId: orgId,
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        action: 'category.deleted',
        entityType: 'asset_category',
        entityId: String(categoryId),
        summary: `Removed asset category #${categoryId}`,
      };
      const result = await deps.deleteCategoryInOrg(orgId, categoryId, async (tx) => {
        auditedInTx = true;
        await deps.recordAuditLog(auditEntry, tx);
      });
      if (result === 'in_use') {
        res.status(409).json({
          error: 'Cannot delete this category while assets are assigned to it.',
        });
        return;
      }
      if (result === 'not_found') {
        res.status(404).json({ error: 'Category not found.' });
        return;
      }
      if (!auditedInTx) {
        await deps.recordAuditLog(auditEntry);
      }
      res.json({ deleted: true });
    } catch (error) {
      handleOwnershipError(res, error, 'Failed to delete category.');
    }
  }
);

// Assets: list, create, detail, update, QR label, verify
apiRouter.get(
  '/assets',
  authGuard,
  orgGuard,
  requirePermission('assets:read'),
  async (req: AuthRequest, res: Response) => {
    try {
      const orgId = req.orgContext!.organisation.id;
      const rows = await deps.queryAssets(orgId, {
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        categoryId: req.query.categoryId ? Number(req.query.categoryId) : undefined,
        branchId: req.query.branchId ? Number(req.query.branchId) : undefined,
        departmentId: req.query.departmentId ? Number(req.query.departmentId) : undefined,
        status: typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined,
        condition:
          typeof req.query.condition === 'string' && req.query.condition ? req.query.condition : undefined,
      });

      res.json({ assets: rows });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to list assets.' });
    }
  }
);

apiRouter.post(
  '/assets',
  authGuard,
  orgGuard,
  requirePermission('assets:create'),
  async (req: AuthRequest, res: Response) => {
    const parsed = assetSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }

    try {
      const org = req.orgContext!.organisation;
      const orgId = org.id;

      if (typeof org.maxAssetsLimit === 'number' && org.maxAssetsLimit > 0) {
        const currentAssetCount = await deps.countAssetsInOrg(orgId);
        if (currentAssetCount >= org.maxAssetsLimit) {
          res.status(403).json({
            error: `Organisation asset limit reached (${org.maxAssetsLimit}). Contact your Platform Administrator to raise quota.`,
          });
          return;
        }
      }

      const category = await deps.assertCategoryInOrg(orgId, parsed.data.categoryId);

      if (category.requiresSerialNumber && !parsed.data.serialNumber.trim()) {
        res.status(400).json({
          error: `Serial number is required for category "${category.name}".`,
        });
        return;
      }

      let branchCode = 'HQ';
      const branchId = parsed.data.branchId ?? null;
      if (branchId !== null) {
        const branch = await deps.assertBranchInOrg(orgId, branchId);
        branchCode = branch.code;
      }

      if (parsed.data.buildingId) {
        await deps.assertBuildingInOrg(orgId, parsed.data.buildingId, branchId);
      }

      if (parsed.data.departmentId) {
        await deps.assertDepartmentInOrg(orgId, parsed.data.departmentId, branchId);
      }

      const assetCode = parsed.data.assetCode
        ? parsed.data.assetCode.toUpperCase()
        : overrides.generateNextAssetCode
          ? await deps.generateNextAssetCode(orgId, org.assetIdPrefix, branchCode)
          : '';
      const qrToken = crypto.randomUUID();

      let auditedInTx = false;
      const created = await deps.createAssetInOrg({
        organisationId: orgId,
        assetCode,
        assetIdPrefix: org.assetIdPrefix,
        branchCode,
        qrToken,
        name: parsed.data.name,
        categoryId: parsed.data.categoryId,
        description: parsed.data.description,
        serialNumber: parsed.data.serialNumber,
        manufacturer: parsed.data.manufacturer,
        model: parsed.data.model,
        purchaseDate: parsed.data.purchaseDate,
        purchaseCost: parsed.data.purchaseCost,
        supplierName: parsed.data.supplierName,
        warrantyExpiryDate: parsed.data.warrantyExpiryDate,
        branchId,
        buildingId: parsed.data.buildingId ?? null,
        departmentId: parsed.data.departmentId ?? null,
        floor: parsed.data.floor,
        room: parsed.data.room,
        custodianName: parsed.data.custodianName,
        custodianEmail: parsed.data.custodianEmail,
        condition: parsed.data.condition,
        status: parsed.data.status,
        photoUrl: parsed.data.photoUrl,
        documentUrl: parsed.data.documentUrl,
        registeredByUserId: req.authUser!.id,
        actorName: req.authUser!.fullName || req.authUser!.email,
        onAuditInTx: async (tx, row) => {
          auditedInTx = true;
          await deps.recordAuditLog(
            {
              organisationId: orgId,
              actorUserId: req.authUser!.id,
              actorEmail: req.authUser!.email,
              action: 'asset.registered',
              entityType: 'asset',
              entityId: String(row.id),
              summary: `Registered asset ${row.assetCode} ("${row.name}")`,
            },
            tx
          );
        },
      });

      if (!auditedInTx) {
        await deps.recordAuditLog({
          organisationId: orgId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'asset.registered',
          entityType: 'asset',
          entityId: String(created.id),
          summary: `Registered asset ${created.assetCode} ("${created.name}")`,
        });
      }

      res.status(201).json({ asset: created });
      if (!isMockOrgContext) {
        void checkAndNotifyOrganisationQuotas(orgId).catch(() => {});
      }
    } catch (error: any) {
      if (error?.code === '23505') {
        res.status(409).json({ error: 'An asset with this Asset ID already exists in this organisation.' });
        return;
      }
      handleOwnershipError(res, error, 'Failed to register asset.');
    }
  }
);

// Cross-authorised-org QR or Asset Code Verification lookup
apiRouter.get('/assets/verify/:codeOrToken', authGuard, async (req: AuthRequest, res: Response) => {
  const codeOrToken = String(req.params.codeOrToken || '').trim();
  if (!codeOrToken) {
    res.status(400).json({ error: 'Verification code or QR token is required.' });
    return;
  }

  try {
    const userOrgs = await deps.getUserOrganisations(req.authUser!.id, req.authUser!.isPlatformSuperAdmin);
    if (userOrgs.length === 0) {
      res.status(403).json({ error: 'You do not belong to any registered organisation.' });
      return;
    }

    const activeUserOrgs = req.authUser!.isPlatformSuperAdmin
      ? userOrgs
      : userOrgs.filter((o) => (o.organisation as { status?: string }).status !== 'suspended');

    if (activeUserOrgs.length === 0) {
      res.status(403).json({ error: 'Access denied: organisation access is currently suspended.' });
      return;
    }

    let allowedOrgIds = activeUserOrgs.map((o) => o.organisation.id);

    const rawOrgHeader = req.headers['x-organisation-id'];
    const orgHeaderStr = Array.isArray(rawOrgHeader) ? rawOrgHeader[0] : rawOrgHeader;
    if (orgHeaderStr) {
      const requestedOrgId = Number(orgHeaderStr);
      if (!Number.isInteger(requestedOrgId) || requestedOrgId <= 0) {
        res.status(400).json({ error: 'Valid X-Organisation-Id header is required.' });
        return;
      }
      if (!allowedOrgIds.includes(requestedOrgId)) {
        res.status(403).json({
          error: 'Access denied: you are not an active member of this organisation.',
        });
        return;
      }
      allowedOrgIds = [requestedOrgId];
    }

    const match = await deps.findAssetForVerification(allowedOrgIds, codeOrToken);

    if (!match) {
      res.status(404).json({
        error: 'No matching asset found within your authorised organisations.',
      });
      return;
    }

    const orgMembership = userOrgs.find((o) => o.organisation.id === match.asset.organisationId);
    const role = orgMembership?.role;

    if (!hasPermission(role, 'assets:verify')) {
      res.status(403).json({ error: 'Your role does not allow asset verification.' });
      return;
    }

    await deps.recordAssetVerificationEvent({
      organisationId: match.asset.organisationId,
      assetId: match.asset.id,
      actorUserId: req.authUser!.id,
      actorName: req.authUser!.fullName || req.authUser!.email,
    });

    res.json({
      verification: match,
      role,
    });
  } catch (error) {
    console.error('QR verification failed:', error);
    res.status(500).json({ error: 'Failed to verify asset.' });
  }
});

apiRouter.get(
  '/assets/:id',
  authGuard,
  orgGuard,
  requirePermission('assets:read'),
  async (req: AuthRequest, res: Response) => {
    const assetId = Number(req.params.id);
    if (!Number.isInteger(assetId) || assetId <= 0) {
      res.status(400).json({ error: 'Invalid asset ID.' });
      return;
    }

    try {
      const orgId = req.orgContext!.organisation.id;
      const owned = await deps.assertAssetInOrg(orgId, assetId);
      if (!owned) {
        res.status(404).json({ error: 'Asset not found.' });
        return;
      }

      const details = await deps.getAssetDetails(orgId, assetId);
      if (!details) {
        res.status(404).json({ error: 'Asset not found.' });
        return;
      }
      res.json(details);
    } catch (error: any) {
      handleOwnershipError(res, error, error.message || 'Failed to load asset.');
    }
  }
);

apiRouter.patch(
  '/assets/:id',
  authGuard,
  orgGuard,
  requirePermission('assets:update'),
  async (req: AuthRequest, res: Response) => {
    const assetId = Number(req.params.id);
    if (!Number.isInteger(assetId) || assetId <= 0) {
      res.status(400).json({ error: 'Invalid asset ID.' });
      return;
    }

    if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
      const disallowedSubmittedFields = getDisallowedAssetFieldsForRole(
        req.orgContext!.role,
        Object.keys(req.body)
      );
      if (disallowedSubmittedFields.length > 0) {
        res.status(403).json({
          error: `Permission denied: technicians cannot modify restricted asset field(s): ${disallowedSubmittedFields.join(', ')}.`,
        });
        return;
      }
    }

    const parsed = updateAssetSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }

    const disallowedParsedFields = getDisallowedAssetFieldsForRole(
      req.orgContext!.role,
      Object.keys(parsed.data)
    );
    if (disallowedParsedFields.length > 0) {
      res.status(403).json({
        error: `Permission denied: technicians cannot modify restricted asset field(s): ${disallowedParsedFields.join(', ')}.`,
      });
      return;
    }

    try {
      const orgId = req.orgContext!.organisation.id;
      const existing = await deps.assertAssetInOrg(orgId, assetId);
      if (!existing) {
        res.status(404).json({ error: 'Asset not found.' });
        return;
      }

      const data = parsed.data;
      const effectiveCategoryId = data.categoryId !== undefined ? data.categoryId : existing.categoryId;
      const effectiveSerial =
        data.serialNumber !== undefined ? data.serialNumber : existing.serialNumber;

      if (data.categoryId !== undefined || data.serialNumber !== undefined) {
        const category = await deps.assertCategoryInOrg(orgId, effectiveCategoryId);
        if (category.requiresSerialNumber && !effectiveSerial.trim()) {
          res.status(400).json({
            error: `Serial number is required for category "${category.name}".`,
          });
          return;
        }
      }

      const effectiveBranchId = data.branchId !== undefined ? data.branchId : existing.branchId;
      if (data.branchId !== undefined && data.branchId !== null) {
        await deps.assertBranchInOrg(orgId, data.branchId);
      }

      const effectiveBuildingId =
        data.buildingId !== undefined ? data.buildingId : existing.buildingId;
      if (data.branchId === null && effectiveBuildingId !== null) {
        res.status(400).json({
          error: 'Cannot clear branch while a building is assigned.',
        });
        return;
      }
      if (
        effectiveBuildingId !== null &&
        (data.buildingId !== undefined || data.branchId !== undefined)
      ) {
        await deps.assertBuildingInOrg(orgId, effectiveBuildingId, effectiveBranchId);
      }

      const effectiveDepartmentId =
        data.departmentId !== undefined ? data.departmentId : existing.departmentId;
      if (
        effectiveDepartmentId !== null &&
        (data.departmentId !== undefined || data.branchId !== undefined)
      ) {
        await deps.assertDepartmentInOrg(orgId, effectiveDepartmentId, effectiveBranchId);
      }

      const updates: Record<string, unknown> = {
        updatedAt: new Date(),
      };
      if (data.assetCode) updates.assetCode = data.assetCode.toUpperCase();
      if (data.name !== undefined) updates.name = data.name;
      if (data.categoryId !== undefined) updates.categoryId = data.categoryId;
      if (data.description !== undefined) updates.description = data.description;
      if (data.serialNumber !== undefined) updates.serialNumber = data.serialNumber;
      if (data.manufacturer !== undefined) updates.manufacturer = data.manufacturer;
      if (data.model !== undefined) updates.model = data.model;
      if (data.purchaseDate !== undefined) updates.purchaseDate = data.purchaseDate;
      if (data.purchaseCost !== undefined) updates.purchaseCost = data.purchaseCost;
      if (data.supplierName !== undefined) updates.supplierName = data.supplierName;
      if (data.warrantyExpiryDate !== undefined) updates.warrantyExpiryDate = data.warrantyExpiryDate;
      if (data.branchId !== undefined) updates.branchId = data.branchId;
      if (data.buildingId !== undefined) updates.buildingId = data.buildingId;
      if (data.departmentId !== undefined) updates.departmentId = data.departmentId;
      if (data.floor !== undefined) updates.floor = data.floor;
      if (data.room !== undefined) updates.room = data.room;
      if (data.custodianName !== undefined) updates.custodianName = data.custodianName;
      if (data.custodianEmail !== undefined) updates.custodianEmail = data.custodianEmail;
      if (data.condition !== undefined) updates.condition = data.condition;
      if (data.status !== undefined) updates.status = data.status;
      if (data.photoUrl !== undefined) updates.photoUrl = data.photoUrl;
      if (data.documentUrl !== undefined) updates.documentUrl = data.documentUrl;

      const changes: string[] = [];
      if (data.status && data.status !== existing.status) {
        changes.push(`status changed from "${existing.status}" to "${data.status}"`);
      }
      if (data.condition && data.condition !== existing.condition) {
        changes.push(`condition changed from "${existing.condition}" to "${data.condition}"`);
      }
      if (data.custodianName !== undefined && data.custodianName !== existing.custodianName) {
        changes.push(
          data.custodianName
            ? `custodian assigned to ${data.custodianName}`
            : 'custodian unassigned'
        );
      }

      let auditedInTx = false;
      const updated = await deps.updateAssetInOrg(
        orgId,
        assetId,
        existing,
        updates,
        changes,
        req.authUser!.id,
        req.authUser!.fullName || req.authUser!.email,
        async (tx, row) => {
          auditedInTx = true;
          await deps.recordAuditLog(
            {
              organisationId: orgId,
              actorUserId: req.authUser!.id,
              actorEmail: req.authUser!.email,
              action: 'asset.updated',
              entityType: 'asset',
              entityId: String(assetId),
              summary: `Updated asset ${row.assetCode} ("${row.name}")`,
            },
            tx
          );
        }
      );

      if (!auditedInTx) {
        await deps.recordAuditLog({
          organisationId: orgId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'asset.updated',
          entityType: 'asset',
          entityId: String(assetId),
          summary: `Updated asset ${updated.assetCode} ("${updated.name}")`,
        });
      }

      res.json({ asset: updated });
    } catch (error: any) {
      if (error?.code === '23505') {
        res.status(409).json({ error: 'Asset ID already exists in this organisation.' });
        return;
      }
      handleOwnershipError(res, error, 'Failed to update asset.');
    }
  }
);

apiRouter.get(
  '/assets/:id/qr',
  authGuard,
  orgGuard,
  requirePermission('assets:read'),
  async (req: AuthRequest, res: Response) => {
    const assetId = Number(req.params.id);
    if (!Number.isInteger(assetId) || assetId <= 0) {
      res.status(400).json({ error: 'Invalid asset ID.' });
      return;
    }

    try {
      const orgId = req.orgContext!.organisation.id;
      const asset = await deps.assertAssetInOrg(orgId, assetId);

      if (!asset) {
        res.status(404).json({ error: 'Asset not found.' });
        return;
      }

      const baseUrl = buildAppUrl(req);
      const verifyUrl = `${baseUrl}/?verify=${encodeURIComponent(asset.qrToken)}`;
      const [qrSvg, qrDataUrl] = await Promise.all([
        QRCode.toString(verifyUrl, {
          type: 'svg',
          margin: 1,
          color: { dark: '#0f1e36', light: '#ffffff' },
        }),
        QRCode.toDataURL(verifyUrl, {
          width: 480,
          margin: 2,
          color: { dark: '#0f1e36', light: '#ffffff' },
        }),
      ]);

      res.json({
        assetId: asset.id,
        assetCode: asset.assetCode,
        assetName: asset.name,
        qrToken: asset.qrToken,
        verifyUrl,
        qrSvg,
        qrDataUrl,
      });
    } catch (error) {
      handleOwnershipError(res, error, 'Failed to generate QR label.');
    }
  }
);

// Organisation members & role assignments
apiRouter.get(
  '/members',
  authGuard,
  orgGuard,
  requirePermission('users:read'),
  async (req: AuthRequest, res: Response) => {
    try {
      const orgId = req.orgContext!.organisation.id;
      const rows = await deps.listMembersInOrg(orgId);
      res.json({ members: rows });
    } catch {
      res.status(500).json({ error: 'Failed to load organisation members.' });
    }
  }
);

apiRouter.post(
  '/members',
  authGuard,
  orgGuard,
  requirePermission('users:manage'),
  async (req: AuthRequest, res: Response) => {
    const parsed = memberInviteSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }

    if (parsed.data.role === 'platform_super_admin') {
      await deps.recordAuditLog({
        organisationId: req.orgContext!.organisation.id,
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        action: 'security.privilege_escalation_blocked',
        entityType: 'membership',
        entityId: parsed.data.email.toLowerCase(),
        summary: `Blocked attempt by ${req.authUser!.email} to invite ${parsed.data.email.toLowerCase()} as platform_super_admin.`,
      });
      res.status(403).json({
        error: 'Platform Super Administrator privileges cannot be invited or granted through organisation memberships.',
      });
      return;
    }

    try {
      const org = req.orgContext!.organisation;
      const orgId = org.id;

      if (typeof org.maxUsersLimit === 'number' && org.maxUsersLimit > 0) {
        const currentMembers = await deps.countMembersInOrg(orgId);
        if (currentMembers >= org.maxUsersLimit) {
          res.status(403).json({
            error: `Organisation user quota reached (${org.maxUsersLimit}). Contact your Platform Administrator to raise quota.`,
          });
          return;
        }
      }

      const branchId = parsed.data.branchId ?? null;
      const departmentId = parsed.data.departmentId ?? null;

      if (branchId !== null) {
        await deps.assertBranchInOrg(orgId, branchId);
      }
      if (departmentId !== null) {
        await deps.assertDepartmentInOrg(orgId, departmentId, branchId);
      }

      const normalizedEmail = parsed.data.email.toLowerCase();

      let auditedInTx = false;
      const member = await deps.insertMemberInOrg(
        {
          organisationId: orgId,
          invitedEmail: normalizedEmail,
          fullName: parsed.data.fullName,
          role: parsed.data.role,
          branchId,
          departmentId,
          status: 'invited',
        },
        async (tx, row) => {
          auditedInTx = true;
          await deps.recordAuditLog(
            {
              organisationId: orgId,
              actorUserId: req.authUser!.id,
              actorEmail: req.authUser!.email,
              action: 'member.invited',
              entityType: 'membership',
              entityId: String(row.id),
              summary: `Provisioned access for ${normalizedEmail} with role "${parsed.data.role}"`,
            },
            tx
          );
        }
      );

      if (!auditedInTx) {
        await deps.recordAuditLog({
          organisationId: orgId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'member.invited',
          entityType: 'membership',
          entityId: String(member.id),
          summary: `Provisioned access for ${normalizedEmail} with role "${parsed.data.role}"`,
        });
      }

      res.status(201).json({ member });
      if (!isMockOrgContext) {
        void checkAndNotifyOrganisationQuotas(orgId).catch(() => {});
      }
    } catch (error: any) {
      if (error?.code === '23505') {
        res.status(409).json({ error: 'This email is already registered in this organisation.' });
        return;
      }
      handleOwnershipError(res, error, 'Failed to add member.');
    }
  }
);

apiRouter.patch(
  '/members/:id',
  authGuard,
  orgGuard,
  requirePermission('users:manage'),
  async (req: AuthRequest, res: Response) => {
    const membershipId = Number(req.params.id);
    if (!Number.isInteger(membershipId) || membershipId <= 0) {
      res.status(400).json({ error: 'Invalid membership ID.' });
      return;
    }

    const parsed = memberUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }

    if (parsed.data.role === 'platform_super_admin') {
      await deps.recordAuditLog({
        organisationId: req.orgContext!.organisation.id,
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        action: 'security.privilege_escalation_blocked',
        entityType: 'membership',
        entityId: String(membershipId),
        summary: `Blocked attempt by ${req.authUser!.email} to promote membership #${membershipId} to platform_super_admin.`,
      });
      res.status(403).json({
        error: 'Platform Super Administrator privileges cannot be assigned through organisation memberships.',
      });
      return;
    }

    try {
      const orgId = req.orgContext!.organisation.id;
      const existing = await deps.assertMembershipInOrg(orgId, membershipId);
      if (!existing) {
        res.status(404).json({ error: 'Member not found.' });
        return;
      }

      const data = parsed.data;
      const effectiveBranchId = data.branchId !== undefined ? data.branchId : existing.branchId;
      if (data.branchId !== undefined && data.branchId !== null) {
        await deps.assertBranchInOrg(orgId, data.branchId);
      }

      const effectiveDepartmentId =
        data.departmentId !== undefined ? data.departmentId : existing.departmentId;
      if (
        effectiveDepartmentId !== null &&
        (data.departmentId !== undefined || data.branchId !== undefined)
      ) {
        await deps.assertDepartmentInOrg(orgId, effectiveDepartmentId, effectiveBranchId);
      }

      const updates: Record<string, unknown> = {
        updatedAt: new Date(),
      };
      if (data.role !== undefined) updates.role = data.role;
      if (data.branchId !== undefined) updates.branchId = data.branchId;
      if (data.departmentId !== undefined) updates.departmentId = data.departmentId;
      if (data.status !== undefined) updates.status = data.status;

      let auditedInTx = false;
      const updated = await deps.updateMemberInOrg(orgId, membershipId, updates, async (tx, row) => {
        auditedInTx = true;
        await deps.recordAuditLog(
          {
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'member.updated',
            entityType: 'membership',
            entityId: String(membershipId),
            summary: `Updated role/status for ${row.invitedEmail} (${row.role}, ${row.status})`,
          },
          tx
        );
      });
      if (!updated) {
        res.status(404).json({ error: 'Member not found.' });
        return;
      }

      if (!auditedInTx) {
        await deps.recordAuditLog({
          organisationId: orgId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'member.updated',
          entityType: 'membership',
          entityId: String(membershipId),
          summary: `Updated role/status for ${updated.invitedEmail} (${updated.role}, ${updated.status})`,
        });
      }

      res.json({ member: updated });
    } catch (error) {
      handleOwnershipError(res, error, 'Failed to update member.');
    }
  }
);

// Audit logs
apiRouter.get(
  '/audit-logs',
  authGuard,
  orgGuard,
  requirePermission('audit_logs:read'),
  async (req: AuthRequest, res: Response) => {
    try {
      const orgId = req.orgContext!.organisation.id;
      const rows = await deps.listAuditLogsInOrg(orgId);
      res.json({ logs: rows });
    } catch {
      res.status(500).json({ error: 'Failed to load audit logs.' });
    }
  }
);

// Organisation Subscription & Manual Billing (read-only + upgrade requests; no online payments connected)
apiRouter.get(
  '/billing/summary',
  authGuard,
  orgGuard,
  requirePermission('org:read'),
  async (req: AuthRequest, res: Response) => {
    try {
      const orgId = req.orgContext!.organisation.id;
      const summary = await deps.getBillingSummary!(orgId);
      if (!summary) {
        res.status(404).json({ error: 'Organisation subscription record not found.' });
        return;
      }
      res.json(summary);
    } catch (error) {
      handleOwnershipError(res, error, 'Failed to load subscription billing summary.');
    }
  }
);

const billingCycleValues = BILLING_CYCLES.map((c) => c.value) as [string, ...string[]];
const upgradeRequestSchema = z
  .object({
    requestedPlanCode: z.enum(planTypes),
    billingCycle: z.enum(billingCycleValues).default('monthly'),
    notes: z.string().trim().max(500).default(''),
  })
  .strict();

apiRouter.post(
  '/billing/upgrade-requests',
  authGuard,
  orgGuard,
  requirePermission('org:update'),
  async (req: AuthRequest, res: Response) => {
    const parsed = upgradeRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }

    try {
      const orgId = req.orgContext!.organisation.id;
      const requestRow = await deps.submitUpgradeRequest!({
        organisationId: orgId,
        requestedByUserId: req.authUser!.id,
        requestedByEmail: req.authUser!.email,
        requestedPlanCode: parsed.data.requestedPlanCode as SubscriptionPlan,
        billingCycle: parsed.data.billingCycle as BillingCycle,
        notes: parsed.data.notes,
      });
      res.status(201).json({ upgradeRequest: requestRow });
    } catch (error) {
      handleOwnershipError(res, error, 'Failed to submit plan upgrade request.');
    }
  }
);

  apiRouter.use(
    '/maintenance',
    createMaintenanceRouter({
      requireAuthMiddleware: authGuard,
      requireOrgContextMiddleware: orgGuard,
      assertAssetInOrg: deps.assertAssetInOrg,
      assertCategoryInOrg: deps.assertCategoryInOrg,
      assertMembershipInOrg: deps.assertMembershipInOrg,
      recordAuditLog: deps.recordAuditLog,
    })
  );

  apiRouter.use(
    '/accountability',
    createAccountabilityRouter({
      requireAuthMiddleware: authGuard,
      requireOrgContextMiddleware: orgGuard,
      assertAssetInOrg: deps.assertAssetInOrg,
      assertBranchInOrg: deps.assertBranchInOrg,
      assertBuildingInOrg: deps.assertBuildingInOrg,
      assertDepartmentInOrg: deps.assertDepartmentInOrg,
      assertCategoryInOrg: deps.assertCategoryInOrg,
      assertMembershipInOrg: deps.assertMembershipInOrg,
      recordAuditLog: deps.recordAuditLog,
    })
  );

  apiRouter.use(
    '/finance',
    createFinanceRouter({
      requireAuthMiddleware: authGuard,
      requireOrgContextMiddleware: orgGuard,
      assertAssetInOrg: deps.assertAssetInOrg,
      assertBranchInOrg: deps.assertBranchInOrg,
      assertCategoryInOrg: deps.assertCategoryInOrg,
      assertDepartmentInOrg: deps.assertDepartmentInOrg,
      recordAuditLog: deps.recordAuditLog,
    })
  );

  apiRouter.use(
    '/offline',
    createOfflineRouter({
      requireAuthMiddleware: authGuard,
      requireOrgContextMiddleware: orgGuard,
      assertAssetInOrg: deps.assertAssetInOrg,
      assertBranchInOrg: deps.assertBranchInOrg,
      assertBuildingInOrg: deps.assertBuildingInOrg,
      assertDepartmentInOrg: deps.assertDepartmentInOrg,
      recordAuditLog: deps.recordAuditLog,
    })
  );

  apiRouter.use(
    '/auth/native',
    createNativeAuthRouter()
  );

  apiRouter.use(
    '/platform',
    createPlatformRouter({
      ...(overrides.requireAuthMiddleware
        ? { requireAuthMiddleware: overrides.requireAuthMiddleware }
        : {}),
      requirePlatformSuperAdminMiddleware: requirePlatformSuperAdmin,
      recordAuditLog: deps.recordAuditLog,
    })
  );

  return apiRouter;
}

export const apiRouter = createApiRouter();
