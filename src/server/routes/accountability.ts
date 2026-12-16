import { Router } from 'express';
import type { NextFunction, Response } from 'express';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  assetAssignments,
  assetCategories,
  assetEvents,
  assetTransfers,
  assets,
  auditCampaignItemHistory,
  auditCampaignItems,
  auditCampaigns,
  auditFindingHistory,
  auditFindings,
  branches,
  buildings,
  departments,
  notifications,
  organisationMemberships,
  physicalVerifications,
} from '../../db/schema.ts';
import {
  TenantOwnershipError,
  assertAssetInOrg,
  assertBranchInOrg,
  assertBuildingInOrg,
  assertCategoryInOrg,
  assertDepartmentInOrg,
  assertMembershipInOrg,
  generateNextScopedCode,
  recordAuditLog,
} from '../../db/queries.ts';
import {
  requireAuth,
  requireOrgContext,
  requirePermission,
} from '../../middleware/auth.ts';
import type { AuthRequest } from '../../middleware/auth.ts';
import {
  ASSET_CONDITIONS,
  ASSIGNMENT_TYPES,
  AUDIT_CAMPAIGN_SCOPES,
  AUDIT_FINDING_TYPES,
  MAX_INLINE_PHOTO_DATA_URL_LENGTH,
  VERIFICATION_OUTCOMES,
  canTransitionAuditCampaignStatus,
  estimateAttachmentBytes,
  getTodayIsoDate,
  hasPermission,
  isAssignmentReturnOverdue,
  isSafeAssetPhotoValue,
} from '../../shared/asetra.ts';
import type { Permission } from '../../shared/asetra.ts';
import { enforceSubscriptionQuotaInTx } from '../billing/subscriptions.ts';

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

const isoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must use YYYY-MM-DD format');

const optionalIsoDateSchema = z
  .string()
  .trim()
  .refine((val) => val === '' || /^\d{4}-\d{2}-\d{2}$/.test(val), {
    message: 'Date must use YYYY-MM-DD format',
  });

const assignmentTypes = ASSIGNMENT_TYPES.map((t) => t.value) as [string, ...string[]];
const assetConditions = ASSET_CONDITIONS.map((c) => c.value) as [string, ...string[]];
const verificationOutcomes = VERIFICATION_OUTCOMES.map((v) => v.value) as [string, ...string[]];
const campaignScopes = AUDIT_CAMPAIGN_SCOPES.map((s) => s.value) as [string, ...string[]];
const findingTypes = AUDIT_FINDING_TYPES.map((f) => f.value) as [string, ...string[]];

const createAssignmentSchema = z
  .object({
    assetId: z.number().int().positive(),
    assignmentType: z.enum(assignmentTypes).default('issue'),
    custodianType: z.enum(['staff', 'department']).default('staff'),
    custodianMembershipId: z.number().int().positive().nullable().optional(),
    custodianDepartmentId: z.number().int().positive().nullable().optional(),
    custodianName: z.string().trim().max(120).optional().default(''),
    custodianEmail: z.string().trim().email('Invalid custodian email').or(z.literal('')).default(''),
    receivingOfficerName: z.string().trim().max(120).optional().default(''),
    assignedDate: isoDateSchema.optional(),
    expectedReturnDate: optionalIsoDateSchema.default(''),
    conditionOnIssue: z.enum(assetConditions).default('good'),
    handoverNotes: z.string().trim().max(1500).default(''),
    handoverPhotoUrl: safePhotoUrlSchema.default(''),
  })
  .strict();

const acknowledgeAssignmentSchema = z
  .object({
    acknowledgedSignature: z
      .string()
      .trim()
      .min(2, 'Electronic signature or full name confirmation is required')
      .max(160),
    handoverNotes: z.string().trim().max(1000).optional(),
  })
  .strict();

const returnAssignmentSchema = z
  .object({
    returnedDate: isoDateSchema.optional(),
    conditionOnReturn: z.enum(assetConditions),
    returnNotes: z.string().trim().max(1500).default(''),
    returnPhotoUrl: safePhotoUrlSchema.default(''),
    assetStatusAfterReturn: z
      .enum(['active', 'in_maintenance', 'retired'])
      .default('active'),
  })
  .strict();

const createTransferSchema = z
  .object({
    assetId: z.number().int().positive(),
    toBranchId: z.number().int().positive().nullable().optional(),
    toBuildingId: z.number().int().positive().nullable().optional(),
    toDepartmentId: z.number().int().positive().nullable().optional(),
    toFloor: z.string().trim().max(40).default(''),
    toRoom: z.string().trim().max(80).default(''),
    reason: z.string().trim().min(3, 'Transfer reason is required').max(1000),
    notes: z.string().trim().max(1000).default(''),
  })
  .strict();

const approveTransferSchema = z
  .object({
    decision: z.enum(['approved', 'rejected']),
    rejectionReason: z.string().trim().max(1000).default(''),
    notes: z.string().trim().max(1000).optional(),
  })
  .strict();

const completeTransferStepSchema = z
  .object({
    notes: z.string().trim().max(1000).default(''),
    assetStatusOnReceipt: z.enum(['active', 'in_use']).optional(),
  })
  .strict();

const cancelTransferSchema = z
  .object({
    reason: z.string().trim().max(1000).optional().default(''),
    notes: z.string().trim().max(1000).optional().default(''),
  })
  .strict();

const createVerificationSchema = z
  .object({
    assetId: z.number().int().positive().nullable().optional(),
    qrOrAssetCode: z.string().trim().max(240).optional(),
    auditCampaignId: z.number().int().positive().nullable().optional(),
    verificationMethod: z.enum(['qr_scan', 'manual']).default('qr_scan'),
    verificationOutcome: z.enum(verificationOutcomes).default('verified'),
    observedBranchId: z.number().int().positive().nullable().optional(),
    observedBuildingId: z.number().int().positive().nullable().optional(),
    observedDepartmentId: z.number().int().positive().nullable().optional(),
    observedRoom: z.string().trim().max(80).default(''),
    observedCustodianName: z.string().trim().max(120).default(''),
    observedCondition: z.enum(assetConditions).or(z.literal('')).default(''),
    unregisteredAssetLabel: z.string().trim().max(200).default(''),
    findingsNotes: z.string().trim().max(1500).default(''),
    photoUrl: safePhotoUrlSchema.default(''),
    verifiedDate: isoDateSchema.optional(),
    createFindingOnIssue: z.boolean().default(true),
  })
  .strict();

const createCampaignSchema = z
  .object({
    title: z.string().trim().min(3, 'Campaign title is required').max(160),
    description: z.string().trim().max(1500).default(''),
    scopeType: z.enum(campaignScopes).default('organisation'),
    branchId: z.number().int().positive().nullable().optional(),
    departmentId: z.number().int().positive().nullable().optional(),
    categoryId: z.number().int().positive().nullable().optional(),
    customAssetIds: z.array(z.number().int().positive()).max(500).optional(),
    assignedAuditorMembershipId: z.number().int().positive().nullable().optional(),
    startDate: isoDateSchema,
    dueDate: isoDateSchema,
  })
  .strict();

const updateCampaignSchema = z
  .object({
    title: z.string().trim().min(3).max(160).optional(),
    description: z.string().trim().max(1500).optional(),
    assignedAuditorMembershipId: z.number().int().positive().nullable().optional(),
    dueDate: isoDateSchema.optional(),
  })
  .strict();

const approveCampaignSchema = z
  .object({
    decision: z.enum(['approved', 'closed']).default('approved'),
    approvalNotes: z.string().trim().max(1500).default(''),
  })
  .strict();

const createFindingSchema = z
  .object({
    auditCampaignId: z.number().int().positive().nullable().optional(),
    verificationId: z.number().int().positive().nullable().optional(),
    assetId: z.number().int().positive().nullable().optional(),
    findingType: z.enum(findingTypes),
    severity: z.enum(['low', 'medium', 'high', 'critical']).default('medium'),
    title: z.string().trim().min(3, 'Finding title is required').max(160),
    description: z.string().trim().min(3, 'Finding description is required').max(2000),
    evidenceUrl: safeHttpUrlSchema.default(''),
    photoUrl: safePhotoUrlSchema.default(''),
    correctiveAction: z.string().trim().max(1500).default(''),
    assignedToMembershipId: z.number().int().positive().nullable().optional(),
    dueDate: optionalIsoDateSchema.default(''),
  })
  .strict();

const updateFindingSchema = z
  .object({
    severity: z.enum(['low', 'medium', 'high', 'critical']).optional(),
    evidenceUrl: safeHttpUrlSchema.optional(),
    photoUrl: safePhotoUrlSchema.optional(),
    correctiveAction: z.string().trim().max(1500).optional(),
    assignedToMembershipId: z.number().int().positive().nullable().optional(),
    dueDate: optionalIsoDateSchema.optional(),
    status: z.enum(['open', 'in_progress', 'resolved', 'approved_closed']).optional(),
    resolutionNotes: z.string().trim().max(2000).optional(),
  })
  .strict();

function requireAnyPermission(permissions: Permission[]) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.orgContext) {
      res.status(403).json({ error: 'Organisation context missing.' });
      return;
    }
    const allowed = permissions.some((p) => hasPermission(req.orgContext!.role, p));
    if (!allowed) {
      res.status(403).json({
        error: `Permission denied: your role (${req.orgContext.role}) cannot perform this accountability action.`,
      });
      return;
    }
    next();
  };
}

function sendZodError(res: Response, parsedError: z.ZodError) {
  const first = parsedError.issues[0];
  res.status(400).json({
    error: first ? `${first.path.join('.') || 'Input'}: ${first.message}` : 'Invalid request payload.',
    issues: parsedError.issues,
  });
}

function handleDomainError(res: Response, error: unknown, fallbackMessage: string) {
  if (error instanceof TenantOwnershipError) {
    res.status(error.statusCode).json({ error: error.message });
    return;
  }
  if ((error as any)?.code === '23505') {
    res.status(409).json({ error: 'A record with this unique code already exists.' });
    return;
  }
  console.error(fallbackMessage, error);
  res.status(500).json({ error: fallbackMessage });
}

function mapOutcomeToFindingType(outcome: string): string {
  switch (outcome) {
    case 'missing':
      return 'missing_asset';
    case 'location_mismatch':
      return 'incorrect_location';
    case 'damaged':
      return 'condition_change';
    case 'custodian_mismatch':
      return 'custodian_discrepancy';
    case 'unregistered':
      return 'unregistered_asset';
    case 'duplicate':
      return 'duplicate_asset';
    default:
      return 'condition_change';
  }
}

function mapOutcomeToSeverity(outcome: string): string {
  switch (outcome) {
    case 'missing':
      return 'high';
    case 'unregistered':
    case 'duplicate':
    case 'damaged':
      return 'medium';
    default:
      return 'medium';
  }
}

async function resolveLocationNames(
  organisationId: number,
  ids: {
    branchId?: number | null;
    buildingId?: number | null;
    departmentId?: number | null;
    floor?: string;
    room?: string;
  }
): Promise<string> {
  const [br, bld, dept] = await Promise.all([
    ids.branchId
      ? db
          .select({ name: branches.name })
          .from(branches)
          .where(and(eq(branches.id, ids.branchId), eq(branches.organisationId, organisationId)))
          .limit(1)
      : Promise.resolve([]),
    ids.buildingId
      ? db
          .select({ name: buildings.name })
          .from(buildings)
          .where(and(eq(buildings.id, ids.buildingId), eq(buildings.organisationId, organisationId)))
          .limit(1)
      : Promise.resolve([]),
    ids.departmentId
      ? db
          .select({ name: departments.name })
          .from(departments)
          .where(and(eq(departments.id, ids.departmentId), eq(departments.organisationId, organisationId)))
          .limit(1)
      : Promise.resolve([]),
  ]);

  return (
    [
      br[0]?.name,
      bld[0]?.name,
      dept[0]?.name,
      ids.floor && `Floor ${ids.floor}`,
      ids.room && `Room ${ids.room}`,
    ]
      .filter(Boolean)
      .join(' / ') || 'Unassigned location'
  );
}

export interface AccountabilityRouterDeps {
  requireAuthMiddleware: typeof requireAuth;
  requireOrgContextMiddleware: typeof requireOrgContext;
  assertAssetInOrg: typeof assertAssetInOrg;
  assertBranchInOrg: typeof assertBranchInOrg;
  assertBuildingInOrg: typeof assertBuildingInOrg;
  assertDepartmentInOrg: typeof assertDepartmentInOrg;
  assertCategoryInOrg: typeof assertCategoryInOrg;
  assertMembershipInOrg: typeof assertMembershipInOrg;
  recordAuditLog: typeof recordAuditLog;
  resolveLocationNames: typeof resolveLocationNames;

  listAssignments: (organisationId: number) => Promise<
    Array<{
      assignment: typeof assetAssignments.$inferSelect;
      assetCode: string | null;
      assetName: string | null;
      assetStatus: string | null;
      departmentName: string | null;
    }>
  >;
  getAssignmentDetail: (
    organisationId: number,
    assignmentId: number
  ) => Promise<{
    assignment: typeof assetAssignments.$inferSelect;
    assetCode: string | null;
    assetName: string | null;
    departmentName: string | null;
    custodyHistory: Array<typeof assetAssignments.$inferSelect>;
  } | null>;
  createAssignment: (input: {
    organisationId: number;
    assetId: number;
    assignmentType: string;
    custodianType: 'staff' | 'department';
    custodianMembershipId: number | null;
    custodianDepartmentId: number | null;
    custodianUserId: number | null;
    custodianName: string;
    custodianEmail: string;
    receivingOfficerName: string;
    assignedDate: string;
    expectedReturnDate: string;
    conditionOnIssue: string;
    handoverNotes: string;
    handoverPhotoUrl: string;
    issuingOfficerUserId: number;
    issuingOfficerName: string;
    onAuditInTx?: (tx: any, result: typeof assetAssignments.$inferSelect) => Promise<void>;
  }) => Promise<typeof assetAssignments.$inferSelect>;
  acknowledgeAssignment: (input: {
    organisationId: number;
    assignmentId: number;
    userId: number;
    userEmail: string;
    userName: string;
    membershipId: number | null;
    canManageAll: boolean;
    acknowledgedSignature: string;
    handoverNotes?: string;
    onAuditInTx?: (tx: any, result: typeof assetAssignments.$inferSelect) => Promise<void>;
  }) => Promise<typeof assetAssignments.$inferSelect>;
  returnAssignment: (input: {
    organisationId: number;
    assignmentId: number;
    returnedDate: string;
    conditionOnReturn: string;
    returnNotes: string;
    returnPhotoUrl: string;
    assetStatusAfterReturn: string;
    actorUserId: number;
    actorName: string;
    actorMembershipId?: number | null;
    actorEmail?: string;
    onAuditInTx?: (tx: any, result: typeof assetAssignments.$inferSelect) => Promise<void>;
  }) => Promise<typeof assetAssignments.$inferSelect>;

  listTransfers: (organisationId: number) => Promise<
    Array<{
      transfer: typeof assetTransfers.$inferSelect;
      assetCode: string | null;
      assetName: string | null;
      assetStatus: string | null;
    }>
  >;
  createTransfer: (input: {
    organisationId: number;
    assetId: number;
    fromLocationSummary: string;
    toBranchId: number | null;
    toBuildingId: number | null;
    toDepartmentId: number | null;
    toFloor: string;
    toRoom: string;
    toLocationSummary: string;
    reason: string;
    notes: string;
    actorUserId: number;
    actorName: string;
    onAuditInTx?: (tx: any, result: typeof assetTransfers.$inferSelect) => Promise<void>;
  }) => Promise<typeof assetTransfers.$inferSelect>;
  approveOrRejectTransfer: (input: {
    organisationId: number;
    transferId: number;
    decision: 'approved' | 'rejected';
    rejectionReason: string;
    notes?: string;
    actorUserId: number;
    actorName: string;
    onAuditInTx?: (tx: any, result: typeof assetTransfers.$inferSelect) => Promise<void>;
  }) => Promise<typeof assetTransfers.$inferSelect>;
  dispatchTransfer: (input: {
    organisationId: number;
    transferId: number;
    notes: string;
    actorUserId: number;
    actorName: string;
    onAuditInTx?: (tx: any, result: typeof assetTransfers.$inferSelect) => Promise<void>;
  }) => Promise<typeof assetTransfers.$inferSelect>;
  receiveTransfer: (input: {
    organisationId: number;
    transferId: number;
    notes: string;
    assetStatusOnReceipt?: 'active' | 'in_use';
    actorUserId: number;
    actorName: string;
    onAuditInTx?: (
      tx: any,
      result: {
        transfer: typeof assetTransfers.$inferSelect;
        asset: typeof assets.$inferSelect;
      }
    ) => Promise<void>;
  }) => Promise<{
    transfer: typeof assetTransfers.$inferSelect;
    asset: typeof assets.$inferSelect;
  }>;
  cancelTransfer: (input: {
    organisationId: number;
    transferId: number;
    reason?: string;
    actorUserId: number;
    actorName: string;
    canManageTransfers: boolean;
    onAuditInTx?: (tx: any, result: typeof assetTransfers.$inferSelect) => Promise<void>;
  }) => Promise<typeof assetTransfers.$inferSelect>;

  findAssetByCodeOrTokenInOrg: (
    organisationId: number,
    codeOrToken: string
  ) => Promise<typeof assets.$inferSelect | null>;
  listVerifications: (organisationId: number) => Promise<
    Array<{
      verification: typeof physicalVerifications.$inferSelect;
      assetCode: string | null;
      assetName: string | null;
      campaignCode: string | null;
      campaignTitle: string | null;
    }>
  >;
  recordVerification: (input: {
    organisationId: number;
    assetId: number | null;
    auditCampaignId: number | null;
    verificationMethod: string;
    verificationOutcome: string;
    observedBranchId: number | null;
    observedBuildingId: number | null;
    observedDepartmentId: number | null;
    observedRoom: string;
    observedLocationSummary: string;
    observedCustodianName: string;
    observedCondition: string;
    unregisteredAssetLabel: string;
    findingsNotes: string;
    photoUrl: string;
    verifiedDate: string;
    createFindingOnIssue: boolean;
    actorUserId: number;
    actorName: string;
    actorRole?: string;
    actorMembershipId?: number | null;
    onAuditInTx?: (
      tx: any,
      result: {
        verification: typeof physicalVerifications.$inferSelect;
        finding: typeof auditFindings.$inferSelect | null;
      }
    ) => Promise<void>;
  }) => Promise<{
    verification: typeof physicalVerifications.$inferSelect;
    finding: typeof auditFindings.$inferSelect | null;
  }>;

  listCampaigns: (organisationId: number) => Promise<
    Array<{
      campaign: typeof auditCampaigns.$inferSelect;
      branchName: string | null;
      departmentName: string | null;
      categoryName: string | null;
    }>
  >;
  getCampaignDetail: (
    organisationId: number,
    campaignId: number
  ) => Promise<{
    campaign: typeof auditCampaigns.$inferSelect;
    items: Array<{
      item: typeof auditCampaignItems.$inferSelect;
      assetCode: string;
      assetName: string;
      assetStatus: string;
      assetCondition: string;
      custodianName: string;
      branchName: string | null;
      departmentName: string | null;
      room: string;
    }>;
    verifications: Array<typeof physicalVerifications.$inferSelect>;
    findings: Array<typeof auditFindings.$inferSelect>;
  } | null>;
  createCampaign: (input: {
    organisationId: number;
    title: string;
    description: string;
    scopeType: string;
    branchId: number | null;
    departmentId: number | null;
    categoryId: number | null;
    customAssetIds?: number[];
    assignedAuditorMembershipId: number | null;
    assignedAuditorName: string;
    assignedAuditorUserId: number | null;
    startDate: string;
    dueDate: string;
    actorUserId: number;
    actorName: string;
    onAuditInTx?: (tx: any, result: typeof auditCampaigns.$inferSelect) => Promise<void>;
  }) => Promise<typeof auditCampaigns.$inferSelect>;
  getCampaignInOrg: (
    organisationId: number,
    campaignId: number
  ) => Promise<typeof auditCampaigns.$inferSelect | null>;
  updateCampaign: (
    organisationId: number,
    campaignId: number,
    updates: Record<string, unknown>,
    onAuditInTx?: (tx: any, result: typeof auditCampaigns.$inferSelect) => Promise<void>
  ) => Promise<typeof auditCampaigns.$inferSelect | null>;
  approveCampaign: (input: {
    organisationId: number;
    campaignId: number;
    decision: 'approved' | 'closed';
    approvalNotes: string;
    actorUserId: number;
    actorName: string;
    onAuditInTx?: (tx: any, result: typeof auditCampaigns.$inferSelect) => Promise<void>;
  }) => Promise<typeof auditCampaigns.$inferSelect>;

  getVerificationInOrg: (
    organisationId: number,
    verificationId: number
  ) => Promise<typeof physicalVerifications.$inferSelect | null>;
  listFindings: (organisationId: number) => Promise<
    Array<{
      finding: typeof auditFindings.$inferSelect;
      assetCode: string | null;
      assetName: string | null;
      campaignCode: string | null;
      campaignTitle: string | null;
    }>
  >;
  getFindingInOrg: (
    organisationId: number,
    findingId: number
  ) => Promise<typeof auditFindings.$inferSelect | null>;
  createFinding: (input: {
    organisationId: number;
    auditCampaignId: number | null;
    verificationId: number | null;
    assetId: number | null;
    findingType: string;
    severity: string;
    title: string;
    description: string;
    evidenceUrl: string;
    photoUrl: string;
    correctiveAction: string;
    assignedToMembershipId: number | null;
    assignedToName: string;
    assignedToUserId: number | null;
    dueDate: string;
    actorUserId: number;
    actorName: string;
    onAuditInTx?: (tx: any, result: typeof auditFindings.$inferSelect) => Promise<void>;
  }) => Promise<typeof auditFindings.$inferSelect>;
  updateFinding: (input: {
    organisationId: number;
    findingId: number;
    updates: Record<string, unknown>;
    actorUserId?: number;
    actorName?: string;
    onAuditInTx?: (tx: any, result: typeof auditFindings.$inferSelect) => Promise<void>;
  }) => Promise<typeof auditFindings.$inferSelect | null>;

  getAssetAccountabilityHistory: (
    organisationId: number,
    assetId: number
  ) => Promise<{
    assignments: Array<typeof assetAssignments.$inferSelect>;
    transfers: Array<typeof assetTransfers.$inferSelect>;
    verifications: Array<typeof physicalVerifications.$inferSelect>;
    findings: Array<typeof auditFindings.$inferSelect>;
  }>;

  getAccountabilityDashboardData: (organisationId: number) => Promise<{
    assetsList: Array<typeof assets.$inferSelect>;
    assignmentsList: Array<typeof assetAssignments.$inferSelect>;
    transfersList: Array<typeof assetTransfers.$inferSelect>;
    campaignsList: Array<typeof auditCampaigns.$inferSelect>;
    findingsList: Array<typeof auditFindings.$inferSelect>;
    verificationsList: Array<typeof physicalVerifications.$inferSelect>;
  }>;
}

export const defaultAccountabilityDeps: AccountabilityRouterDeps = {
  requireAuthMiddleware: requireAuth,
  requireOrgContextMiddleware: requireOrgContext,
  assertAssetInOrg,
  assertBranchInOrg,
  assertBuildingInOrg,
  assertDepartmentInOrg,
  assertCategoryInOrg,
  assertMembershipInOrg,
  recordAuditLog,
  resolveLocationNames,

  async listAssignments(organisationId) {
    return db
      .select({
        assignment: assetAssignments,
        assetCode: assets.assetCode,
        assetName: assets.name,
        assetStatus: assets.status,
        departmentName: departments.name,
      })
      .from(assetAssignments)
      .leftJoin(
        assets,
        and(eq(assetAssignments.assetId, assets.id), eq(assets.organisationId, organisationId))
      )
      .leftJoin(
        departments,
        and(
          eq(assetAssignments.custodianDepartmentId, departments.id),
          eq(departments.organisationId, organisationId)
        )
      )
      .where(eq(assetAssignments.organisationId, organisationId))
      .orderBy(desc(assetAssignments.createdAt));
  },

  async getAssignmentDetail(organisationId, assignmentId) {
    const [row] = await db
      .select({
        assignment: assetAssignments,
        assetCode: assets.assetCode,
        assetName: assets.name,
        departmentName: departments.name,
      })
      .from(assetAssignments)
      .leftJoin(
        assets,
        and(eq(assetAssignments.assetId, assets.id), eq(assets.organisationId, organisationId))
      )
      .leftJoin(
        departments,
        and(
          eq(assetAssignments.custodianDepartmentId, departments.id),
          eq(departments.organisationId, organisationId)
        )
      )
      .where(
        and(
          eq(assetAssignments.id, assignmentId),
          eq(assetAssignments.organisationId, organisationId)
        )
      )
      .limit(1);

    if (!row) return null;

    const custodyHistory = await db
      .select()
      .from(assetAssignments)
      .where(
        and(
          eq(assetAssignments.organisationId, organisationId),
          eq(assetAssignments.assetId, row.assignment.assetId)
        )
      )
      .orderBy(desc(assetAssignments.createdAt));

    return { ...row, custodyHistory };
  },

  async createAssignment(input) {
    return db.transaction(async (tx) => {
      const [asset] = await tx
        .select()
        .from(assets)
        .where(and(eq(assets.id, input.assetId), eq(assets.organisationId, input.organisationId)))
        .for('update')
        .limit(1);

      if (!asset) {
        throw new TenantOwnershipError(404, 'Asset not found.');
      }
      if (
        ['disposed', 'retired', 'missing', 'stolen', 'in_maintenance', 'in_transit'].includes(
          asset.status
        )
      ) {
        throw new TenantOwnershipError(
          409,
          `Assets with status "${asset.status}" cannot be assigned to a custodian.`
        );
      }
      if (input.expectedReturnDate && input.expectedReturnDate < input.assignedDate) {
        throw new TenantOwnershipError(
          400,
          'Expected return date cannot be earlier than the assigned date.'
        );
      }

      const activePriorAssignments = await tx
        .select()
        .from(assetAssignments)
        .where(
          and(
            eq(assetAssignments.organisationId, input.organisationId),
            eq(assetAssignments.assetId, input.assetId),
            eq(assetAssignments.status, 'active')
          )
        )
        .for('update');

      const previousCustodianName =
        activePriorAssignments[0]?.custodianName || asset.custodianName || '';

      if (activePriorAssignments.length > 0) {
        await tx
          .update(assetAssignments)
          .set({ status: 'reassigned', updatedAt: new Date() })
          .where(
            and(
              eq(assetAssignments.organisationId, input.organisationId),
              eq(assetAssignments.assetId, input.assetId),
              eq(assetAssignments.status, 'active')
            )
          );
      }

      const addedBytes = estimateAttachmentBytes(input.handoverPhotoUrl);
      if (addedBytes > 0) {
        await enforceSubscriptionQuotaInTx(tx, {
          organisationId: input.organisationId,
          addedStorageBytes: addedBytes,
        });
      }

      const year = new Date().getFullYear();
      const assignmentCode = await generateNextScopedCode(tx, {
        organisationId: input.organisationId,
        counterKey: `assignment:${year}`,
        prefix: 'ASG',
        includeYear: true,
        padLength: 4,
      });

      const effectiveType =
        activePriorAssignments.length > 0 && input.assignmentType === 'issue'
          ? 'reassignment'
          : input.assignmentType;

      const [created] = await tx
        .insert(assetAssignments)
        .values({
          organisationId: input.organisationId,
          assignmentCode,
          assetId: input.assetId,
          assignmentType: effectiveType,
          custodianType: input.custodianType,
          custodianMembershipId: input.custodianMembershipId,
          custodianDepartmentId: input.custodianDepartmentId,
          custodianName: input.custodianName,
          custodianEmail: input.custodianEmail,
          previousCustodianName,
          issuingOfficerUserId: input.issuingOfficerUserId,
          issuingOfficerName: input.issuingOfficerName,
          receivingOfficerName: input.receivingOfficerName || input.custodianName,
          assignedDate: input.assignedDate,
          expectedReturnDate: input.expectedReturnDate,
          conditionOnIssue: input.conditionOnIssue,
          handoverNotes: input.handoverNotes,
          handoverPhotoUrl: input.handoverPhotoUrl,
          acknowledgementStatus: 'pending',
          status: 'active',
        })
        .returning();

      const assetUpdate: Record<string, unknown> = {
        custodianName: input.custodianName,
        custodianEmail: input.custodianEmail,
        condition: input.conditionOnIssue,
        status:
          asset.status === 'in_maintenance' || asset.status === 'in_transit'
            ? asset.status
            : 'in_use',
        updatedAt: new Date(),
      };
      if (input.custodianDepartmentId) {
        assetUpdate.departmentId = input.custodianDepartmentId;
      }

      await tx
        .update(assets)
        .set(assetUpdate)
        .where(and(eq(assets.id, input.assetId), eq(assets.organisationId, input.organisationId)));

      await tx.insert(assetEvents).values({
        organisationId: input.organisationId,
        assetId: input.assetId,
        eventType: 'assigned',
        summary: `Assigned ${asset.assetCode} to ${input.custodianName} (${assignmentCode}, ${effectiveType})${previousCustodianName ? `; prior custodian: ${previousCustodianName}` : ''}.`,
        actorUserId: input.issuingOfficerUserId,
        actorName: input.issuingOfficerName,
      });

      await tx.insert(notifications).values({
        organisationId: input.organisationId,
        recipientUserId: input.custodianUserId,
        recipientRole: input.custodianUserId ? null : 'staff_member',
        category: 'assignment_created',
        title: `Custody Handover Pending: ${created.assignmentCode}`,
        message: `${asset.assetCode} (${asset.name}) was assigned to ${created.custodianName}. Please acknowledge receipt.`,
        entityType: 'assignment',
        entityId: String(created.id),
      });

      if (input.onAuditInTx) {
        await input.onAuditInTx(tx, created);
      }

      return created;
    });
  },

  async acknowledgeAssignment(input) {
    return db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(assetAssignments)
        .where(
          and(
            eq(assetAssignments.id, input.assignmentId),
            eq(assetAssignments.organisationId, input.organisationId)
          )
        )
        .for('update')
        .limit(1);

      if (!existing) {
        throw new TenantOwnershipError(404, 'Assignment record not found.');
      }
      if (existing.status !== 'active') {
        throw new TenantOwnershipError(
          409,
          `Cannot acknowledge an assignment with status "${existing.status}".`
        );
      }
      if (
        existing.acknowledgementStatus === 'acknowledged' ||
        existing.acknowledgementStatus === 'recorded_by_officer'
      ) {
        throw new TenantOwnershipError(409, 'This assignment handover has already been acknowledged.');
      }

      const matchesMembership =
        existing.custodianMembershipId !== null &&
        existing.custodianMembershipId === input.membershipId;
      const matchesEmail =
        Boolean(existing.custodianEmail) &&
        existing.custodianEmail.trim().toLowerCase() === input.userEmail.trim().toLowerCase();
      const isCustodian = matchesMembership || matchesEmail;

      if (existing.issuingOfficerUserId === input.userId && !isCustodian) {
        throw new TenantOwnershipError(
          403,
          'Separation of duties: issuing officer cannot acknowledge handover on behalf of the custodian.'
        );
      }

      if (!input.canManageAll && !isCustodian) {
        throw new TenantOwnershipError(
          403,
          'Permission denied: only the assigned custodian or an authorised custody officer can acknowledge this handover.'
        );
      }

      const nextAckStatus = isCustodian ? 'acknowledged' : 'recorded_by_officer';

      const nextNotes = input.handoverNotes
        ? existing.handoverNotes
          ? `${existing.handoverNotes}\n[Acknowledgement note]: ${input.handoverNotes}`
          : input.handoverNotes
        : existing.handoverNotes;

      const [updated] = await tx
        .update(assetAssignments)
        .set({
          acknowledgementStatus: nextAckStatus,
          acknowledgedByUserId: input.userId,
          acknowledgedByName: input.userName,
          acknowledgedSignature: input.acknowledgedSignature,
          acknowledgedAt: new Date(),
          handoverNotes: nextNotes,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(assetAssignments.id, existing.id),
            eq(assetAssignments.organisationId, input.organisationId)
          )
        )
        .returning();

      await tx.insert(assetEvents).values({
        organisationId: input.organisationId,
        assetId: existing.assetId,
        eventType: 'handover_acknowledged',
        summary: isCustodian
          ? `Custody handover ${existing.assignmentCode} acknowledged by custodian ${input.userName} (Signature: "${input.acknowledgedSignature}").`
          : `Custody handover ${existing.assignmentCode} recorded by officer ${input.userName} on behalf of ${existing.custodianName} (Confirmation: "${input.acknowledgedSignature}").`,
        actorUserId: input.userId,
        actorName: input.userName,
      });

      await tx.insert(notifications).values({
        organisationId: input.organisationId,
        recipientRole: 'asset_manager',
        category: 'assignment_acknowledged',
        title: isCustodian
          ? `Handover Acknowledged: ${existing.assignmentCode}`
          : `Handover Recorded by Officer: ${existing.assignmentCode}`,
        message: `${input.userName} confirmed receipt of ${existing.custodianName}'s assigned asset.`,
        entityType: 'assignment',
        entityId: String(existing.id),
      });

      if (input.onAuditInTx) {
        await input.onAuditInTx(tx, updated);
      }

      return updated;
    });
  },

  async returnAssignment(input) {
    return db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(assetAssignments)
        .where(
          and(
            eq(assetAssignments.id, input.assignmentId),
            eq(assetAssignments.organisationId, input.organisationId)
          )
        )
        .for('update')
        .limit(1);

      if (!existing) {
        throw new TenantOwnershipError(404, 'Assignment record not found.');
      }
      if (existing.status !== 'active') {
        throw new TenantOwnershipError(
          409,
          `Cannot return an assignment with status "${existing.status}".`
        );
      }
      if (input.returnedDate < existing.assignedDate) {
        throw new TenantOwnershipError(
          400,
          'Return date cannot be earlier than the assignment issue date.'
        );
      }
      const isCustodian =
        (existing.custodianMembershipId !== null &&
          input.actorMembershipId !== undefined &&
          input.actorMembershipId !== null &&
          existing.custodianMembershipId === input.actorMembershipId) ||
        (Boolean(existing.custodianEmail) &&
          Boolean(input.actorEmail) &&
          existing.custodianEmail.trim().toLowerCase() === input.actorEmail!.trim().toLowerCase());
      if (isCustodian) {
        throw new TenantOwnershipError(
          403,
          'Separation of duties: custodian cannot self-receive their own asset return.'
        );
      }

      const addedBytes = estimateAttachmentBytes(input.returnPhotoUrl);
      if (addedBytes > 0) {
        await enforceSubscriptionQuotaInTx(tx, {
          organisationId: input.organisationId,
          addedStorageBytes: addedBytes,
        });
      }

      const [updated] = await tx
        .update(assetAssignments)
        .set({
          status: 'returned',
          acknowledgementStatus: 'returned',
          returnedDate: input.returnedDate,
          conditionOnReturn: input.conditionOnReturn,
          returnNotes: input.returnNotes,
          returnPhotoUrl: input.returnPhotoUrl,
          returnReceivedByUserId: input.actorUserId,
          returnReceivedByName: input.actorName,
          returnedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(assetAssignments.id, existing.id),
            eq(assetAssignments.organisationId, input.organisationId)
          )
        )
        .returning();

      await tx
        .update(assets)
        .set({
          custodianName: '',
          custodianEmail: '',
          condition: input.conditionOnReturn,
          status: input.assetStatusAfterReturn,
          updatedAt: new Date(),
        })
        .where(
          and(eq(assets.id, existing.assetId), eq(assets.organisationId, input.organisationId))
        );

      await tx.insert(assetEvents).values({
        organisationId: input.organisationId,
        assetId: existing.assetId,
        eventType: 'returned',
        summary: `Asset returned from ${existing.custodianName} (${existing.assignmentCode}) in "${input.conditionOnReturn}" condition; received by ${input.actorName}.`,
        actorUserId: input.actorUserId,
        actorName: input.actorName,
      });

      if (input.onAuditInTx) {
        await input.onAuditInTx(tx, updated);
      }

      return updated;
    });
  },

  async listTransfers(organisationId) {
    return db
      .select({
        transfer: assetTransfers,
        assetCode: assets.assetCode,
        assetName: assets.name,
        assetStatus: assets.status,
      })
      .from(assetTransfers)
      .leftJoin(
        assets,
        and(eq(assetTransfers.assetId, assets.id), eq(assets.organisationId, organisationId))
      )
      .where(eq(assetTransfers.organisationId, organisationId))
      .orderBy(desc(assetTransfers.createdAt));
  },

  async createTransfer(input) {
    return db.transaction(async (tx) => {
      const [asset] = await tx
        .select()
        .from(assets)
        .where(and(eq(assets.id, input.assetId), eq(assets.organisationId, input.organisationId)))
        .for('update')
        .limit(1);

      if (!asset) {
        throw new TenantOwnershipError(404, 'Asset not found.');
      }
      if (['disposed', 'retired', 'missing', 'stolen', 'in_transit'].includes(asset.status)) {
        throw new TenantOwnershipError(
          409,
          `Assets with status "${asset.status}" cannot be transferred.`
        );
      }
      if (
        (asset.branchId ?? null) === input.toBranchId &&
        (asset.buildingId ?? null) === input.toBuildingId &&
        (asset.departmentId ?? null) === input.toDepartmentId &&
        (asset.floor || '') === input.toFloor &&
        (asset.room || '') === input.toRoom
      ) {
        throw new TenantOwnershipError(
          400,
          'Transfer destination matches the asset’s current location. Select a different location.'
        );
      }

      const [activeTransfer] = await tx
        .select({ id: assetTransfers.id, transferCode: assetTransfers.transferCode })
        .from(assetTransfers)
        .where(
          and(
            eq(assetTransfers.organisationId, input.organisationId),
            eq(assetTransfers.assetId, input.assetId),
            inArray(assetTransfers.status, ['pending', 'approved', 'dispatched'])
          )
        )
        .limit(1);

      if (activeTransfer) {
        throw new TenantOwnershipError(
          409,
          `An active transfer request (${activeTransfer.transferCode}) already exists for this asset.`
        );
      }

      const year = new Date().getFullYear();
      const transferCode = await generateNextScopedCode(tx, {
        organisationId: input.organisationId,
        counterKey: `transfer:${year}`,
        prefix: 'TRF',
        includeYear: true,
        padLength: 4,
      });

      const [created] = await tx
        .insert(assetTransfers)
        .values({
          organisationId: input.organisationId,
          transferCode,
          assetId: input.assetId,
          fromBranchId: asset.branchId,
          fromBuildingId: asset.buildingId,
          fromDepartmentId: asset.departmentId,
          fromLocationSummary: input.fromLocationSummary,
          toBranchId: input.toBranchId,
          toBuildingId: input.toBuildingId,
          toDepartmentId: input.toDepartmentId,
          toFloor: input.toFloor,
          toRoom: input.toRoom,
          toLocationSummary: input.toLocationSummary,
          reason: input.reason,
          status: 'pending',
          requestedByUserId: input.actorUserId,
          requestedByName: input.actorName,
          requestNotes: input.notes,
          notes: input.notes,
        })
        .returning();

      await tx.insert(assetEvents).values({
        organisationId: input.organisationId,
        assetId: input.assetId,
        eventType: 'transfer_requested',
        summary: `Transfer ${transferCode} requested from "${input.fromLocationSummary}" to "${input.toLocationSummary}" pending approval.`,
        actorUserId: input.actorUserId,
        actorName: input.actorName,
      });

      await tx.insert(notifications).values({
        organisationId: input.organisationId,
        recipientRole: 'asset_manager',
        category: 'transfer_pending',
        title: `Transfer Approval Required: ${created.transferCode}`,
        message: `${asset.assetCode} (${asset.name}) requested transfer to ${input.toLocationSummary}.`,
        entityType: 'transfer',
        entityId: String(created.id),
      });

      if (input.onAuditInTx) {
        await input.onAuditInTx(tx, created);
      }

      return created;
    });
  },

  async approveOrRejectTransfer(input) {
    return db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(assetTransfers)
        .where(
          and(
            eq(assetTransfers.id, input.transferId),
            eq(assetTransfers.organisationId, input.organisationId)
          )
        )
        .for('update')
        .limit(1);

      if (!existing) {
        throw new TenantOwnershipError(404, 'Asset transfer record not found.');
      }
      if (existing.status !== 'pending') {
        throw new TenantOwnershipError(
          409,
          `Transfer ${existing.transferCode} is already "${existing.status}" and cannot be approved or rejected.`
        );
      }
      if (existing.requestedByUserId !== null && existing.requestedByUserId === input.actorUserId) {
        throw new TenantOwnershipError(
          403,
          'Separation of duties: the requester of a transfer cannot approve or reject their own request.'
        );
      }

      const stageApprovalNote =
        input.notes ?? (input.decision === 'rejected' ? input.rejectionReason : existing.approvalNotes);

      const [updated] = await tx
        .update(assetTransfers)
        .set({
          status: input.decision,
          approvedByUserId: input.actorUserId,
          approvedByName: input.actorName,
          approvedAt: new Date(),
          rejectionReason: input.decision === 'rejected' ? input.rejectionReason : '',
          approvalNotes: stageApprovalNote ?? '',
          notes: input.notes ?? existing.notes,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(assetTransfers.id, existing.id),
            eq(assetTransfers.organisationId, input.organisationId)
          )
        )
        .returning();

      await tx.insert(assetEvents).values({
        organisationId: input.organisationId,
        assetId: existing.assetId,
        eventType: input.decision === 'approved' ? 'transfer_approved' : 'transfer_rejected',
        summary:
          input.decision === 'approved'
            ? `Transfer ${existing.transferCode} approved by ${input.actorName}. Asset location remains unchanged until receipt.`
            : `Transfer ${existing.transferCode} rejected by ${input.actorName}${input.rejectionReason ? `: ${input.rejectionReason}` : ''}.`,
        actorUserId: input.actorUserId,
        actorName: input.actorName,
      });

      if (existing.requestedByUserId) {
        await tx.insert(notifications).values({
          organisationId: input.organisationId,
          recipientUserId: existing.requestedByUserId,
          category: 'transfer_decision',
          title: `Transfer ${input.decision === 'approved' ? 'Approved' : 'Rejected'}: ${existing.transferCode}`,
          message:
            input.decision === 'approved'
              ? `Approved for dispatch to ${existing.toLocationSummary}.`
              : `Rejected${input.rejectionReason ? `: ${input.rejectionReason}` : '.'}`,
          entityType: 'transfer',
          entityId: String(existing.id),
        });
      }

      if (input.onAuditInTx) {
        await input.onAuditInTx(tx, updated);
      }

      return updated;
    });
  },

  async dispatchTransfer(input) {
    return db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(assetTransfers)
        .where(
          and(
            eq(assetTransfers.id, input.transferId),
            eq(assetTransfers.organisationId, input.organisationId)
          )
        )
        .for('update')
        .limit(1);

      if (!existing) {
        throw new TenantOwnershipError(404, 'Asset transfer record not found.');
      }
      if (existing.status !== 'approved') {
        throw new TenantOwnershipError(
          409,
          `Transfer ${existing.transferCode} must be approved before dispatch (current status: "${existing.status}").`
        );
      }

      const [updated] = await tx
        .update(assetTransfers)
        .set({
          status: 'dispatched',
          dispatchedByUserId: input.actorUserId,
          dispatchedByName: input.actorName,
          dispatchedAt: new Date(),
          dispatchNotes: input.notes || existing.dispatchNotes,
          notes: input.notes || existing.notes,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(assetTransfers.id, existing.id),
            eq(assetTransfers.organisationId, input.organisationId)
          )
        )
        .returning();

      // Update status to in_transit, WITHOUT overwriting authoritative location until physical receipt
      await tx
        .update(assets)
        .set({ status: 'in_transit', updatedAt: new Date() })
        .where(
          and(eq(assets.id, existing.assetId), eq(assets.organisationId, input.organisationId))
        );

      await tx.insert(assetEvents).values({
        organisationId: input.organisationId,
        assetId: existing.assetId,
        eventType: 'transfer_dispatched',
        summary: `Transfer ${existing.transferCode} dispatched by ${input.actorName}; asset now In Transit to "${existing.toLocationSummary}".`,
        actorUserId: input.actorUserId,
        actorName: input.actorName,
      });

      if (input.onAuditInTx) {
        await input.onAuditInTx(tx, updated);
      }

      return updated;
    });
  },

  async receiveTransfer(input) {
    return db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(assetTransfers)
        .where(
          and(
            eq(assetTransfers.id, input.transferId),
            eq(assetTransfers.organisationId, input.organisationId)
          )
        )
        .for('update')
        .limit(1);

      if (!existing) {
        throw new TenantOwnershipError(404, 'Asset transfer record not found.');
      }
      if (existing.status !== 'approved' && existing.status !== 'dispatched') {
        throw new TenantOwnershipError(
          409,
          `Transfer ${existing.transferCode} cannot be received from status "${existing.status}". Approve or dispatch it first.`
        );
      }

      const [asset] = await tx
        .select()
        .from(assets)
        .where(
          and(eq(assets.id, existing.assetId), eq(assets.organisationId, input.organisationId))
        )
        .for('update')
        .limit(1);

      if (!asset) {
        throw new TenantOwnershipError(404, 'Target asset not found.');
      }

      const [updatedTransfer] = await tx
        .update(assetTransfers)
        .set({
          status: 'received',
          receivedByUserId: input.actorUserId,
          receivedByName: input.actorName,
          receivedAt: new Date(),
          receiptNotes: input.notes || existing.receiptNotes,
          notes: input.notes || existing.notes,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(assetTransfers.id, existing.id),
            eq(assetTransfers.organisationId, input.organisationId)
          )
        )
        .returning();

      const nextStatus =
        input.assetStatusOnReceipt || (asset.custodianName ? 'in_use' : 'active');

      // Preserve existing asset location fields unless explicitly specified by the transfer
      const [updatedAsset] = await tx
        .update(assets)
        .set({
          branchId: existing.toBranchId ?? asset.branchId,
          buildingId: existing.toBuildingId ?? asset.buildingId,
          departmentId: existing.toDepartmentId ?? asset.departmentId,
          floor: existing.toFloor ? existing.toFloor : asset.floor,
          room: existing.toRoom ? existing.toRoom : asset.room,
          status: nextStatus,
          updatedAt: new Date(),
        })
        .where(
          and(eq(assets.id, asset.id), eq(assets.organisationId, input.organisationId))
        )
        .returning();

      await tx.insert(assetEvents).values({
        organisationId: input.organisationId,
        assetId: asset.id,
        eventType: 'transfer_received',
        summary: `Transfer ${existing.transferCode} received by ${input.actorName}. Location updated to "${existing.toLocationSummary}".`,
        actorUserId: input.actorUserId,
        actorName: input.actorName,
      });

      if (existing.requestedByUserId) {
        await tx.insert(notifications).values({
          organisationId: input.organisationId,
          recipientUserId: existing.requestedByUserId,
          category: 'transfer_received',
          title: `Transfer Completed: ${existing.transferCode}`,
          message: `${asset.assetCode} was received at ${existing.toLocationSummary}.`,
          entityType: 'transfer',
          entityId: String(existing.id),
        });
      }

      const result = { transfer: updatedTransfer, asset: updatedAsset };
      if (input.onAuditInTx) {
        await input.onAuditInTx(tx, result);
      }

      return result;
    });
  },

  async cancelTransfer(input) {
    return db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(assetTransfers)
        .where(
          and(
            eq(assetTransfers.id, input.transferId),
            eq(assetTransfers.organisationId, input.organisationId)
          )
        )
        .for('update')
        .limit(1);

      if (!existing) {
        throw new TenantOwnershipError(404, 'Asset transfer record not found.');
      }

      const isRequester =
        existing.requestedByUserId !== null && existing.requestedByUserId === input.actorUserId;
      if (!isRequester && !input.canManageTransfers) {
        throw new TenantOwnershipError(
          403,
          'Permission denied: only the transfer requester or an authorised manager can cancel this transfer.'
        );
      }

      if (existing.status !== 'pending' && existing.status !== 'approved') {
        throw new TenantOwnershipError(
          409,
          `Transfer ${existing.transferCode} cannot be cancelled from status "${existing.status}".`
        );
      }

      const cancelReason = (input.reason || '').trim();
      const [updated] = await tx
        .update(assetTransfers)
        .set({
          status: 'cancelled',
          rejectionReason: cancelReason || existing.rejectionReason,
          notes: cancelReason
            ? existing.notes
              ? `${existing.notes}\n[Cancelled]: ${cancelReason}`
              : cancelReason
            : existing.notes,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(assetTransfers.id, existing.id),
            eq(assetTransfers.organisationId, input.organisationId)
          )
        )
        .returning();

      await tx.insert(assetEvents).values({
        organisationId: input.organisationId,
        assetId: existing.assetId,
        eventType: 'transfer_cancelled',
        summary: `Transfer ${existing.transferCode} cancelled by ${input.actorName}${cancelReason ? `: ${cancelReason}` : '.'}`,
        actorUserId: input.actorUserId,
        actorName: input.actorName,
      });

      if (input.onAuditInTx) {
        await input.onAuditInTx(tx, updated);
      }

      return updated;
    });
  },

  async findAssetByCodeOrTokenInOrg(organisationId, codeOrToken) {
    const cleaned = codeOrToken.trim();
    const upper = cleaned.toUpperCase();
    const [asset] = await db
      .select()
      .from(assets)
      .where(and(eq(assets.organisationId, organisationId), orMatchAsset(cleaned, upper)))
      .limit(1);
    return asset ?? null;
  },

  async getVerificationInOrg(organisationId, verificationId) {
    const [row] = await db
      .select()
      .from(physicalVerifications)
      .where(
        and(
          eq(physicalVerifications.id, verificationId),
          eq(physicalVerifications.organisationId, organisationId)
        )
      )
      .limit(1);
    return row ?? null;
  },

  async listVerifications(organisationId) {
    return db
      .select({
        verification: physicalVerifications,
        assetCode: assets.assetCode,
        assetName: assets.name,
        campaignCode: auditCampaigns.campaignCode,
        campaignTitle: auditCampaigns.title,
      })
      .from(physicalVerifications)
      .leftJoin(
        assets,
        and(
          eq(physicalVerifications.assetId, assets.id),
          eq(assets.organisationId, organisationId)
        )
      )
      .leftJoin(
        auditCampaigns,
        and(
          eq(physicalVerifications.auditCampaignId, auditCampaigns.id),
          eq(auditCampaigns.organisationId, organisationId)
        )
      )
      .where(eq(physicalVerifications.organisationId, organisationId))
      .orderBy(desc(physicalVerifications.createdAt));
  },

  async recordVerification(input) {
    return db.transaction(async (tx) => {
      const addedBytes = estimateAttachmentBytes(input.photoUrl);
      if (addedBytes > 0) {
        await enforceSubscriptionQuotaInTx(tx, {
          organisationId: input.organisationId,
          addedStorageBytes: addedBytes,
        });
      }
      let asset: typeof assets.$inferSelect | null = null;
      let expectedLocationSummary = '';
      if (input.assetId) {
        const [foundAsset] = await tx
          .select()
          .from(assets)
          .where(and(eq(assets.id, input.assetId), eq(assets.organisationId, input.organisationId)))
          .for('update')
          .limit(1);
        if (!foundAsset) {
          throw new TenantOwnershipError(404, 'Asset not found.');
        }
        asset = foundAsset;
        expectedLocationSummary = await resolveLocationNames(input.organisationId, {
          branchId: asset.branchId,
          buildingId: asset.buildingId,
          departmentId: asset.departmentId,
          floor: asset.floor,
          room: asset.room,
        });
      }

      let existingCampaignItem: typeof auditCampaignItems.$inferSelect | null = null;
      let campCheck: typeof auditCampaigns.$inferSelect | null = null;
      if (input.auditCampaignId) {
        const [foundCamp] = await tx
          .select()
          .from(auditCampaigns)
          .where(
            and(
              eq(auditCampaigns.id, input.auditCampaignId),
              eq(auditCampaigns.organisationId, input.organisationId)
            )
          )
          .for('update')
          .limit(1);
        if (!foundCamp) {
          throw new TenantOwnershipError(404, 'Selected audit campaign not found.');
        }
        campCheck = foundCamp;

        if (campCheck.status === 'approved' || campCheck.status === 'closed') {
          throw new TenantOwnershipError(
            409,
            `Cannot record verifications against an audit campaign that is already ${campCheck.status}.`
          );
        }

        const isAuditManager = input.actorRole
          ? hasPermission(input.actorRole, 'audits:manage')
          : true;
        const isAssignedAuditor =
          campCheck.assignedAuditorMembershipId !== null &&
          input.actorMembershipId !== undefined &&
          input.actorMembershipId !== null &&
          campCheck.assignedAuditorMembershipId === input.actorMembershipId;

        if (!isAuditManager && !isAssignedAuditor) {
          throw new TenantOwnershipError(
            403,
            'Permission denied: only the assigned auditor or an audit manager can record verifications in this campaign.'
          );
        }

        if (asset) {
          const [foundItem] = await tx
            .select()
            .from(auditCampaignItems)
            .where(
              and(
                eq(auditCampaignItems.organisationId, input.organisationId),
                eq(auditCampaignItems.campaignId, input.auditCampaignId),
                eq(auditCampaignItems.assetId, asset.id)
              )
            )
            .for('update')
            .limit(1);
          if (!foundItem) {
            throw new TenantOwnershipError(
              409,
              `Asset ${asset.assetCode} is outside the scope of audit campaign ${campCheck.campaignCode}.`
            );
          }
          existingCampaignItem = foundItem;
        }
      }

      const year = new Date().getFullYear();
      const verificationCode = await generateNextScopedCode(tx, {
        organisationId: input.organisationId,
        counterKey: `verification:${year}`,
        prefix: 'VER',
        includeYear: true,
        padLength: 4,
      });

      const [verification] = await tx
        .insert(physicalVerifications)
        .values({
          organisationId: input.organisationId,
          verificationCode,
          assetId: asset?.id ?? null,
          auditCampaignId: input.auditCampaignId,
          verificationMethod: input.verificationMethod,
          verificationOutcome: input.verificationOutcome,
          expectedLocationSummary,
          observedBranchId: input.observedBranchId,
          observedBuildingId: input.observedBuildingId,
          observedDepartmentId: input.observedDepartmentId,
          observedRoom: input.observedRoom,
          observedLocationSummary: input.observedLocationSummary,
          expectedCustodianName: asset?.custodianName || '',
          observedCustodianName: input.observedCustodianName,
          expectedCondition: asset?.condition || '',
          observedCondition: input.observedCondition || asset?.condition || '',
          unregisteredAssetLabel: input.unregisteredAssetLabel,
          findingsNotes: input.findingsNotes,
          photoUrl: input.photoUrl,
          verifiedByUserId: input.actorUserId,
          verifiedByName: input.actorName,
          verifiedDate: input.verifiedDate,
        })
        .returning();

      const isLimitedVerifier =
        input.actorRole === 'staff_member' || input.actorRole === 'technician';

      if (asset) {
        const assetPatches: Record<string, unknown> = {};
        if (input.verificationOutcome === 'missing' && !isLimitedVerifier) {
          assetPatches.status = 'missing';
        } else if (
          input.verificationOutcome === 'damaged' &&
          input.observedCondition
        ) {
          assetPatches.condition = input.observedCondition;
        }
        if (Object.keys(assetPatches).length > 0) {
          assetPatches.updatedAt = new Date();
          await tx
            .update(assets)
            .set(assetPatches)
            .where(and(eq(assets.id, asset.id), eq(assets.organisationId, input.organisationId)));
        }

        await tx.insert(assetEvents).values({
          organisationId: input.organisationId,
          assetId: asset.id,
          eventType: 'physical_verified',
          summary: `Physical audit verification ${verificationCode} recorded (${input.verificationOutcome.replace(/_/g, ' ')}) by ${input.actorName}.`,
          actorUserId: input.actorUserId,
          actorName: input.actorName,
        });
      }

      if (input.auditCampaignId) {
        if (asset && existingCampaignItem) {
          const itemStatus =
            input.verificationOutcome === 'verified'
              ? 'verified'
              : input.verificationOutcome === 'missing'
                ? 'missing'
                : 'discrepancy';

          await tx
            .update(auditCampaignItems)
            .set({
              verificationStatus: itemStatus,
              lastVerificationId: verification.id,
              verifiedByName: input.actorName,
              verifiedAt: new Date(),
              notes: input.findingsNotes,
            })
            .where(eq(auditCampaignItems.id, existingCampaignItem.id));

          await tx.insert(auditCampaignItemHistory).values({
            organisationId: input.organisationId,
            campaignId: input.auditCampaignId,
            campaignItemId: existingCampaignItem.id,
            assetId: asset.id,
            previousStatus: existingCampaignItem.verificationStatus,
            newStatus: itemStatus,
            previousNotes: existingCampaignItem.notes,
            newNotes: input.findingsNotes,
            verificationId: verification.id,
            changedByUserId: input.actorUserId,
            changedByName: input.actorName,
          });
        }

        const allItems = await tx
          .select()
          .from(auditCampaignItems)
          .where(
            and(
              eq(auditCampaignItems.organisationId, input.organisationId),
              eq(auditCampaignItems.campaignId, input.auditCampaignId)
            )
          );

        const totalTargetAssets = allItems.length;
        const verifiedAssetsCount = allItems.filter(
          (i) => i.verificationStatus !== 'pending'
        ).length;
        const discrepancyCount = allItems.filter((i) =>
          ['discrepancy', 'missing'].includes(i.verificationStatus)
        ).length;

        if (campCheck) {
          const nextCampStatus =
            campCheck.status === 'planned' ? 'in_progress' : campCheck.status;
          await tx
            .update(auditCampaigns)
            .set({
              totalTargetAssets,
              verifiedAssetsCount,
              discrepancyCount,
              status: nextCampStatus,
              updatedAt: new Date(),
            })
            .where(eq(auditCampaigns.id, campCheck.id));
        }
      }

      let createdFinding: typeof auditFindings.$inferSelect | null = null;
      const shouldCreateFinding =
        input.verificationOutcome !== 'verified' &&
        (input.createFindingOnIssue ||
          (input.verificationOutcome === 'missing' && isLimitedVerifier));

      if (shouldCreateFinding) {
        const findingCode = await generateNextScopedCode(tx, {
          organisationId: input.organisationId,
          counterKey: `finding:${year}`,
          prefix: 'FND',
          includeYear: true,
          padLength: 4,
        });

        const findingType = mapOutcomeToFindingType(input.verificationOutcome);
        const severity = mapOutcomeToSeverity(input.verificationOutcome);
        const label = asset
          ? `${asset.assetCode} (${asset.name})`
          : input.unregisteredAssetLabel || 'Unregistered Asset';
        const title = `${input.verificationOutcome.replace(/_/g, ' ').toUpperCase()}: ${label}`;
        const description =
          input.findingsNotes ||
          `Detected ${input.verificationOutcome.replace(/_/g, ' ')} during physical verification ${verificationCode}. Expected location: "${expectedLocationSummary || 'N/A'}"; Observed location: "${input.observedLocationSummary}".`;

        const [finding] = await tx
          .insert(auditFindings)
          .values({
            organisationId: input.organisationId,
            findingCode,
            auditCampaignId: input.auditCampaignId,
            verificationId: verification.id,
            assetId: asset?.id ?? null,
            findingType,
            severity,
            title,
            description,
            photoUrl: input.photoUrl,
            status: 'open',
            reportedByUserId: input.actorUserId,
            reportedByName: input.actorName,
          })
          .returning();

        createdFinding = finding;

        await tx.insert(auditFindingHistory).values({
          organisationId: input.organisationId,
          findingId: finding.id,
          changeType: 'created',
          previousStatus: '',
          newStatus: 'open',
          newPhotoUrl: input.photoUrl,
          note: description,
          changedByUserId: input.actorUserId,
          changedByName: input.actorName,
        });

        await tx.insert(notifications).values({
          organisationId: input.organisationId,
          recipientRole: 'asset_manager',
          category: 'audit_finding_open',
          title: `Audit Discrepancy: ${finding.findingCode}`,
          message: finding.title,
          entityType: 'audit_finding',
          entityId: String(finding.id),
        });
      }

      const result = { verification, finding: createdFinding };
      if (input.onAuditInTx) {
        await input.onAuditInTx(tx, result);
      }

      return result;
    });
  },

  async listCampaigns(organisationId) {
    return db
      .select({
        campaign: auditCampaigns,
        branchName: branches.name,
        departmentName: departments.name,
        categoryName: assetCategories.name,
      })
      .from(auditCampaigns)
      .leftJoin(
        branches,
        and(eq(auditCampaigns.branchId, branches.id), eq(branches.organisationId, organisationId))
      )
      .leftJoin(
        departments,
        and(
          eq(auditCampaigns.departmentId, departments.id),
          eq(departments.organisationId, organisationId)
        )
      )
      .leftJoin(
        assetCategories,
        and(
          eq(auditCampaigns.categoryId, assetCategories.id),
          eq(assetCategories.organisationId, organisationId)
        )
      )
      .where(eq(auditCampaigns.organisationId, organisationId))
      .orderBy(desc(auditCampaigns.createdAt));
  },

  async getCampaignDetail(organisationId, campaignId) {
    const [campaign] = await db
      .select()
      .from(auditCampaigns)
      .where(
        and(eq(auditCampaigns.id, campaignId), eq(auditCampaigns.organisationId, organisationId))
      )
      .limit(1);
    if (!campaign) return null;

    const [items, verifs, finds] = await Promise.all([
      db
        .select({
          item: auditCampaignItems,
          assetCode: assets.assetCode,
          assetName: assets.name,
          assetStatus: assets.status,
          assetCondition: assets.condition,
          custodianName: assets.custodianName,
          branchName: branches.name,
          departmentName: departments.name,
          room: assets.room,
        })
        .from(auditCampaignItems)
        .innerJoin(
          assets,
          and(eq(auditCampaignItems.assetId, assets.id), eq(assets.organisationId, organisationId))
        )
        .leftJoin(
          branches,
          and(eq(assets.branchId, branches.id), eq(branches.organisationId, organisationId))
        )
        .leftJoin(
          departments,
          and(eq(assets.departmentId, departments.id), eq(departments.organisationId, organisationId))
        )
        .where(
          and(
            eq(auditCampaignItems.organisationId, organisationId),
            eq(auditCampaignItems.campaignId, campaignId)
          )
        )
        .orderBy(assets.assetCode),
      db
        .select()
        .from(physicalVerifications)
        .where(
          and(
            eq(physicalVerifications.organisationId, organisationId),
            eq(physicalVerifications.auditCampaignId, campaignId)
          )
        )
        .orderBy(desc(physicalVerifications.createdAt)),
      db
        .select()
        .from(auditFindings)
        .where(
          and(
            eq(auditFindings.organisationId, organisationId),
            eq(auditFindings.auditCampaignId, campaignId)
          )
        )
        .orderBy(desc(auditFindings.createdAt)),
    ]);

    return { campaign, items, verifications: verifs, findings: finds };
  },

  async createCampaign(input) {
    return db.transaction(async (tx) => {
      const conditions = [eq(assets.organisationId, input.organisationId)];
      if (input.scopeType === 'branch' && input.branchId) {
        conditions.push(eq(assets.branchId, input.branchId));
      } else if (input.scopeType === 'department' && input.departmentId) {
        conditions.push(eq(assets.departmentId, input.departmentId));
      } else if (input.scopeType === 'category' && input.categoryId) {
        conditions.push(eq(assets.categoryId, input.categoryId));
      } else if (input.scopeType === 'custom' && input.customAssetIds?.length) {
        conditions.push(inArray(assets.id, input.customAssetIds));
      }

      const targetAssets = await tx
        .select({ id: assets.id })
        .from(assets)
        .where(and(...conditions));

      if (targetAssets.length === 0) {
        throw new TenantOwnershipError(
          400,
          'No registered assets matched the selected audit campaign scope.'
        );
      }

      const year = new Date().getFullYear();
      const campaignCode = await generateNextScopedCode(tx, {
        organisationId: input.organisationId,
        counterKey: `campaign:${year}`,
        prefix: 'AUD',
        includeYear: true,
        padLength: 4,
      });

      const normalizedBranchId = input.scopeType === 'branch' ? input.branchId : null;
      const normalizedDepartmentId = input.scopeType === 'department' ? input.departmentId : null;
      const normalizedCategoryId = input.scopeType === 'category' ? input.categoryId : null;

      const [created] = await tx
        .insert(auditCampaigns)
        .values({
          organisationId: input.organisationId,
          campaignCode,
          title: input.title,
          description: input.description,
          scopeType: input.scopeType,
          branchId: normalizedBranchId,
          departmentId: normalizedDepartmentId,
          categoryId: normalizedCategoryId,
          assignedAuditorMembershipId: input.assignedAuditorMembershipId,
          assignedAuditorName: input.assignedAuditorName,
          startDate: input.startDate,
          dueDate: input.dueDate,
          status: 'planned',
          totalTargetAssets: targetAssets.length,
          verifiedAssetsCount: 0,
          discrepancyCount: 0,
          createdByUserId: input.actorUserId,
          createdByName: input.actorName,
        })
        .returning();

      await tx.insert(auditCampaignItems).values(
        targetAssets.map((a) => ({
          organisationId: input.organisationId,
          campaignId: created.id,
          assetId: a.id,
          verificationStatus: 'pending',
        }))
      );

      if (input.assignedAuditorMembershipId) {
        await tx.insert(notifications).values({
          organisationId: input.organisationId,
          recipientUserId: input.assignedAuditorUserId,
          recipientRole: input.assignedAuditorUserId ? null : 'auditor',
          category: 'audit_assigned',
          title: `Audit Campaign Assigned: ${created.campaignCode}`,
          message: `"${created.title}" (${targetAssets.length} assets, due ${created.dueDate}) assigned to ${created.assignedAuditorName}.`,
          entityType: 'audit_campaign',
          entityId: String(created.id),
        });
      }

      if (input.onAuditInTx) {
        await input.onAuditInTx(tx, created);
      }

      return created;
    });
  },

  async getCampaignInOrg(organisationId, campaignId) {
    const [row] = await db
      .select()
      .from(auditCampaigns)
      .where(
        and(eq(auditCampaigns.id, campaignId), eq(auditCampaigns.organisationId, organisationId))
      )
      .limit(1);
    return row ?? null;
  },

  async updateCampaign(organisationId, campaignId, updates, onAuditInTx) {
    return db.transaction(async (tx) => {
      const [updated] = await tx
        .update(auditCampaigns)
        .set({ ...updates, updatedAt: new Date() })
        .where(
          and(
            eq(auditCampaigns.id, campaignId),
            eq(auditCampaigns.organisationId, organisationId)
          )
        )
        .returning();
      if (!updated) return null;
      if (onAuditInTx) {
        await onAuditInTx(tx, updated);
      }
      return updated;
    });
  },

  async approveCampaign(input) {
    return db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(auditCampaigns)
        .where(
          and(
            eq(auditCampaigns.id, input.campaignId),
            eq(auditCampaigns.organisationId, input.organisationId)
          )
        )
        .for('update')
        .limit(1);

      if (!existing) {
        throw new TenantOwnershipError(404, 'Audit campaign not found.');
      }
      if (existing.status === 'closed') {
        throw new TenantOwnershipError(
          409,
          `Audit campaign ${existing.campaignCode} is already closed.`
        );
      }
      if (!canTransitionAuditCampaignStatus(existing.status, input.decision)) {
        throw new TenantOwnershipError(
          409,
          `Cannot transition audit campaign ${existing.campaignCode} from "${existing.status}" to "${input.decision}". Submit the campaign for approval first.`
        );
      }
      if (existing.verifiedAssetsCount === 0) {
        throw new TenantOwnershipError(
          409,
          'Cannot approve an audit campaign with zero completed verifications.'
        );
      }
      if (existing.createdByUserId !== null && existing.createdByUserId === input.actorUserId) {
        throw new TenantOwnershipError(
          403,
          'Separation of duties: campaign creator cannot approve their own audit campaign.'
        );
      }
      if (existing.assignedAuditorMembershipId !== null) {
        const [auditorMember] = await tx
          .select()
          .from(organisationMemberships)
          .where(
            and(
              eq(organisationMemberships.id, existing.assignedAuditorMembershipId),
              eq(organisationMemberships.organisationId, input.organisationId)
            )
          )
          .limit(1);
        if (auditorMember && auditorMember.userId === input.actorUserId) {
          throw new TenantOwnershipError(
            403,
            'Separation of duties: assigned auditor cannot approve their own audit campaign.'
          );
        }
      }

      const [updated] = await tx
        .update(auditCampaigns)
        .set({
          status: input.decision,
          approvedByUserId: input.actorUserId,
          approvedByName: input.actorName,
          approvalNotes: input.approvalNotes || existing.approvalNotes,
          approvedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(auditCampaigns.id, existing.id),
            eq(auditCampaigns.organisationId, input.organisationId)
          )
        )
        .returning();

      if (input.onAuditInTx) {
        await input.onAuditInTx(tx, updated);
      }

      return updated;
    });
  },

  async listFindings(organisationId) {
    return db
      .select({
        finding: auditFindings,
        assetCode: assets.assetCode,
        assetName: assets.name,
        campaignCode: auditCampaigns.campaignCode,
        campaignTitle: auditCampaigns.title,
      })
      .from(auditFindings)
      .leftJoin(
        assets,
        and(eq(auditFindings.assetId, assets.id), eq(assets.organisationId, organisationId))
      )
      .leftJoin(
        auditCampaigns,
        and(
          eq(auditFindings.auditCampaignId, auditCampaigns.id),
          eq(auditCampaigns.organisationId, organisationId)
        )
      )
      .where(eq(auditFindings.organisationId, organisationId))
      .orderBy(desc(auditFindings.createdAt));
  },

  async getFindingInOrg(organisationId, findingId) {
    const [row] = await db
      .select()
      .from(auditFindings)
      .where(and(eq(auditFindings.id, findingId), eq(auditFindings.organisationId, organisationId)))
      .limit(1);
    return row ?? null;
  },

  async createFinding(input) {
    return db.transaction(async (tx) => {
      const addedBytes =
        estimateAttachmentBytes(input.photoUrl) + estimateAttachmentBytes(input.evidenceUrl);
      if (addedBytes > 0) {
        await enforceSubscriptionQuotaInTx(tx, {
          organisationId: input.organisationId,
          addedStorageBytes: addedBytes,
        });
      }
      const year = new Date().getFullYear();
      const findingCode = await generateNextScopedCode(tx, {
        organisationId: input.organisationId,
        counterKey: `finding:${year}`,
        prefix: 'FND',
        includeYear: true,
        padLength: 4,
      });

      const [created] = await tx
        .insert(auditFindings)
        .values({
          organisationId: input.organisationId,
          findingCode,
          auditCampaignId: input.auditCampaignId,
          verificationId: input.verificationId,
          assetId: input.assetId,
          findingType: input.findingType,
          severity: input.severity,
          title: input.title,
          description: input.description,
          evidenceUrl: input.evidenceUrl,
          photoUrl: input.photoUrl,
          correctiveAction: input.correctiveAction,
          assignedToMembershipId: input.assignedToMembershipId,
          assignedToName: input.assignedToName,
          dueDate: input.dueDate,
          status: 'open',
          reportedByUserId: input.actorUserId,
          reportedByName: input.actorName,
        })
        .returning();

      await tx.insert(auditFindingHistory).values({
        organisationId: input.organisationId,
        findingId: created.id,
        changeType: 'created',
        previousStatus: '',
        newStatus: 'open',
        newEvidenceUrl: input.evidenceUrl,
        newPhotoUrl: input.photoUrl,
        note: input.description,
        changedByUserId: input.actorUserId,
        changedByName: input.actorName,
      });

      await tx.insert(notifications).values({
        organisationId: input.organisationId,
        recipientUserId: input.assignedToUserId,
        recipientRole: input.assignedToUserId ? null : 'asset_manager',
        category: 'audit_finding_open',
        title: `Audit Finding Logged: ${created.findingCode}`,
        message: `[${created.severity.toUpperCase()}] ${created.title}`,
        entityType: 'audit_finding',
        entityId: String(created.id),
      });

      if (input.onAuditInTx) {
        await input.onAuditInTx(tx, created);
      }

      return created;
    });
  },

  async updateFinding(input) {
    return db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(auditFindings)
        .where(
          and(
            eq(auditFindings.id, input.findingId),
            eq(auditFindings.organisationId, input.organisationId)
          )
        )
        .for('update')
        .limit(1);

      if (!existing) return null;

      const nextPhoto =
        typeof input.updates.photoUrl === 'string' ? input.updates.photoUrl : existing.photoUrl;
      const nextEv =
        typeof input.updates.evidenceUrl === 'string'
          ? input.updates.evidenceUrl
          : existing.evidenceUrl;
      const addedBytes = Math.max(
        0,
        estimateAttachmentBytes(nextPhoto) +
          estimateAttachmentBytes(nextEv) -
          (estimateAttachmentBytes(existing.photoUrl) +
            estimateAttachmentBytes(existing.evidenceUrl))
      );
      if (addedBytes > 0) {
        await enforceSubscriptionQuotaInTx(tx, {
          organisationId: input.organisationId,
          addedStorageBytes: addedBytes,
        });
      }

      const [updated] = await tx
        .update(auditFindings)
        .set({ ...input.updates, updatedAt: new Date() })
        .where(
          and(
            eq(auditFindings.id, input.findingId),
            eq(auditFindings.organisationId, input.organisationId)
          )
        )
        .returning();

      if (!updated) return null;

      await tx.insert(auditFindingHistory).values({
        organisationId: input.organisationId,
        findingId: updated.id,
        changeType:
          updated.status !== existing.status
            ? `status:${updated.status}`
            : updated.evidenceUrl !== existing.evidenceUrl || updated.photoUrl !== existing.photoUrl
              ? 'evidence_updated'
              : 'updated',
        previousStatus: existing.status,
        newStatus: updated.status,
        previousEvidenceUrl: existing.evidenceUrl,
        newEvidenceUrl: updated.evidenceUrl,
        previousPhotoUrl: existing.photoUrl,
        newPhotoUrl: updated.photoUrl,
        note:
          typeof input.updates.resolutionNotes === 'string'
            ? input.updates.resolutionNotes
            : typeof input.updates.correctiveAction === 'string'
              ? input.updates.correctiveAction
              : '',
        changedByUserId: input.actorUserId ?? null,
        changedByName: input.actorName ?? '',
      });

      if (input.onAuditInTx) {
        await input.onAuditInTx(tx, updated);
      }

      return updated;
    });
  },

  async getAssetAccountabilityHistory(organisationId, assetId) {
    const [assignments, transfers, verifications, findings] = await Promise.all([
      db
        .select()
        .from(assetAssignments)
        .where(
          and(
            eq(assetAssignments.organisationId, organisationId),
            eq(assetAssignments.assetId, assetId)
          )
        )
        .orderBy(desc(assetAssignments.createdAt)),
      db
        .select()
        .from(assetTransfers)
        .where(
          and(
            eq(assetTransfers.organisationId, organisationId),
            eq(assetTransfers.assetId, assetId)
          )
        )
        .orderBy(desc(assetTransfers.createdAt)),
      db
        .select()
        .from(physicalVerifications)
        .where(
          and(
            eq(physicalVerifications.organisationId, organisationId),
            eq(physicalVerifications.assetId, assetId)
          )
        )
        .orderBy(desc(physicalVerifications.createdAt)),
      db
        .select()
        .from(auditFindings)
        .where(
          and(
            eq(auditFindings.organisationId, organisationId),
            eq(auditFindings.assetId, assetId)
          )
        )
        .orderBy(desc(auditFindings.createdAt)),
    ]);

    return { assignments, transfers, verifications, findings };
  },

  async getAccountabilityDashboardData(organisationId) {
    const [
      assetsList,
      assignmentsList,
      transfersList,
      campaignsList,
      findingsList,
      verificationsList,
    ] = await Promise.all([
      db.select().from(assets).where(eq(assets.organisationId, organisationId)),
      db
        .select()
        .from(assetAssignments)
        .where(eq(assetAssignments.organisationId, organisationId))
        .orderBy(desc(assetAssignments.createdAt)),
      db
        .select()
        .from(assetTransfers)
        .where(eq(assetTransfers.organisationId, organisationId))
        .orderBy(desc(assetTransfers.createdAt)),
      db
        .select()
        .from(auditCampaigns)
        .where(eq(auditCampaigns.organisationId, organisationId))
        .orderBy(desc(auditCampaigns.createdAt)),
      db
        .select()
        .from(auditFindings)
        .where(eq(auditFindings.organisationId, organisationId))
        .orderBy(desc(auditFindings.createdAt)),
      db
        .select()
        .from(physicalVerifications)
        .where(eq(physicalVerifications.organisationId, organisationId))
        .orderBy(desc(physicalVerifications.createdAt)),
    ]);

    return {
      assetsList,
      assignmentsList,
      transfersList,
      campaignsList,
      findingsList,
      verificationsList,
    };
  },
};

function orMatchAsset(cleaned: string, upper: string) {
  return sql`(${assets.qrToken} = ${cleaned} OR ${assets.assetCode} = ${upper})`;
}

export function createAccountabilityRouter(
  overrides: Partial<AccountabilityRouterDeps> = {}
) {
  const deps: AccountabilityRouterDeps = { ...defaultAccountabilityDeps, ...overrides };
  const authGuard = deps.requireAuthMiddleware;
  const orgGuard = deps.requireOrgContextMiddleware;
  const router = Router();

  // ========================
  // 1. Asset Assignments, Handovers & Returns
  // ========================
  router.get(
    '/assignments',
    authGuard,
    orgGuard,
    requirePermission('assignments:read'),
    async (req: AuthRequest, res: Response) => {
      try {
        const orgId = req.orgContext!.organisation.id;
        const rows = await deps.listAssignments(orgId);
        const today = getTodayIsoDate();
        const statusFilter = typeof req.query.status === 'string' ? req.query.status : '';
        const ackFilter =
          typeof req.query.acknowledgementStatus === 'string'
            ? req.query.acknowledgementStatus
            : '';
        const assetIdFilter = req.query.assetId ? Number(req.query.assetId) : null;
        const overdueOnly = req.query.overdueOnly === 'true';
        const search =
          typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

        const enriched = rows
          .map((r) => ({
            ...r,
            isOverdueReturn: isAssignmentReturnOverdue(
              r.assignment.expectedReturnDate,
              r.assignment.status,
              today
            ),
          }))
          .filter((r) => {
            if (statusFilter && r.assignment.status !== statusFilter) return false;
            if (ackFilter && r.assignment.acknowledgementStatus !== ackFilter) return false;
            if (assetIdFilter && r.assignment.assetId !== assetIdFilter) return false;
            if (overdueOnly && !r.isOverdueReturn) return false;
            if (search) {
              const hay = `${r.assignment.assignmentCode} ${r.assetCode || ''} ${r.assetName || ''} ${r.assignment.custodianName} ${r.assignment.custodianEmail} ${r.departmentName || ''}`.toLowerCase();
              if (!hay.includes(search)) return false;
            }
            return true;
          });

        res.json({ assignments: enriched });
      } catch (error) {
        handleDomainError(res, error, 'Failed to load asset assignments.');
      }
    }
  );

  router.get(
    '/assignments/:id',
    authGuard,
    orgGuard,
    requirePermission('assignments:read'),
    async (req: AuthRequest, res: Response) => {
      const assignmentId = Number(req.params.id);
      if (!Number.isInteger(assignmentId) || assignmentId <= 0) {
        res.status(400).json({ error: 'Invalid assignment ID.' });
        return;
      }
      try {
        const orgId = req.orgContext!.organisation.id;
        const detail = await deps.getAssignmentDetail(orgId, assignmentId);
        if (!detail) {
          res.status(404).json({ error: 'Assignment record not found.' });
          return;
        }
        res.json(detail);
      } catch (error) {
        handleDomainError(res, error, 'Failed to load assignment details.');
      }
    }
  );

  router.post(
    '/assignments',
    authGuard,
    orgGuard,
    requirePermission('assignments:manage'),
    async (req: AuthRequest, res: Response) => {
      const parsed = createAssignmentSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      try {
        const orgId = req.orgContext!.organisation.id;
        const asset = await deps.assertAssetInOrg(orgId, parsed.data.assetId);
        if (!asset) {
          res.status(400).json({ error: 'Selected asset does not exist.' });
          return;
        }

        if (
          ['disposed', 'retired', 'missing', 'stolen', 'in_maintenance', 'in_transit'].includes(
            asset.status
          )
        ) {
          res.status(409).json({
            error: `Assets with status "${asset.status}" cannot be assigned to a custodian.`,
          });
          return;
        }

        const effectiveAssignedDate = parsed.data.assignedDate || getTodayIsoDate();
        if (
          parsed.data.expectedReturnDate &&
          parsed.data.expectedReturnDate < effectiveAssignedDate
        ) {
          res.status(400).json({
            error: 'Expected return date cannot be earlier than the assigned date.',
          });
          return;
        }

        let custodianName = parsed.data.custodianName.trim();
        let custodianEmail = parsed.data.custodianEmail.trim().toLowerCase();
        let custodianUserId: number | null = null;

        if (parsed.data.custodianMembershipId) {
          const member = await deps.assertMembershipInOrg(orgId, parsed.data.custodianMembershipId);
          if (!member || member.status !== 'active') {
            res.status(400).json({
              error: 'Selected custodian must be an active member of this organisation.',
            });
            return;
          }
          custodianName = custodianName || member.fullName || member.invitedEmail;
          custodianEmail = custodianEmail || member.invitedEmail;
          custodianUserId = member.userId ?? null;
        }

        if (parsed.data.custodianDepartmentId) {
          const dept = await deps.assertDepartmentInOrg(orgId, parsed.data.custodianDepartmentId);
          if (parsed.data.custodianType === 'department' && !custodianName) {
            custodianName = dept.name;
          }
        }

        if (!custodianName) {
          res.status(400).json({
            error: 'Custodian name, staff member, or department is required.',
          });
          return;
        }

        let auditedInTx = false;
        const created = await deps.createAssignment({
          organisationId: orgId,
          assetId: asset.id,
          assignmentType: parsed.data.assignmentType,
          custodianType: parsed.data.custodianType,
          custodianMembershipId: parsed.data.custodianMembershipId ?? null,
          custodianDepartmentId: parsed.data.custodianDepartmentId ?? null,
          custodianUserId,
          custodianName,
          custodianEmail,
          receivingOfficerName: parsed.data.receivingOfficerName || custodianName,
          assignedDate: effectiveAssignedDate,
          expectedReturnDate: parsed.data.expectedReturnDate,
          conditionOnIssue: parsed.data.conditionOnIssue,
          handoverNotes: parsed.data.handoverNotes,
          handoverPhotoUrl: parsed.data.handoverPhotoUrl,
          issuingOfficerUserId: req.authUser!.id,
          issuingOfficerName: req.authUser!.fullName || req.authUser!.email,
          onAuditInTx: async (tx, createdAsn) => {
            auditedInTx = true;
            await deps.recordAuditLog(
              {
                organisationId: orgId,
                actorUserId: req.authUser!.id,
                actorEmail: req.authUser!.email,
                action: 'assignment.created',
                entityType: 'asset_assignment',
                entityId: String(createdAsn.id),
                summary: `Assigned asset ${asset.assetCode} to ${createdAsn.custodianName} (${createdAsn.assignmentCode})`,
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
            action: 'assignment.created',
            entityType: 'asset_assignment',
            entityId: String(created.id),
            summary: `Assigned asset ${asset.assetCode} to ${created.custodianName} (${created.assignmentCode})`,
          });
        }

        res.status(201).json({ assignment: created });
      } catch (error) {
        handleDomainError(res, error, 'Failed to create asset assignment.');
      }
    }
  );

  router.post(
    '/assignments/:id/acknowledge',
    authGuard,
    orgGuard,
    requirePermission('assignments:acknowledge'),
    async (req: AuthRequest, res: Response) => {
      const assignmentId = Number(req.params.id);
      if (!Number.isInteger(assignmentId) || assignmentId <= 0) {
        res.status(400).json({ error: 'Invalid assignment ID.' });
        return;
      }

      const parsed = acknowledgeAssignmentSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      try {
        const orgId = req.orgContext!.organisation.id;
        const canManageAll = hasPermission(req.orgContext!.role, 'assignments:manage');
        const detail = await deps.getAssignmentDetail(orgId, assignmentId);
        if (!detail) {
          res.status(404).json({ error: 'Assignment record not found.' });
          return;
        }
        const existing = detail.assignment;
        if (existing.status !== 'active') {
          res.status(409).json({
            error: `Cannot acknowledge an assignment with status "${existing.status}".`,
          });
          return;
        }
        if (
          existing.acknowledgementStatus === 'acknowledged' ||
          existing.acknowledgementStatus === 'recorded_by_officer'
        ) {
          res.status(409).json({
            error: 'This assignment handover has already been acknowledged.',
          });
          return;
        }
        const matchesMembership =
          existing.custodianMembershipId !== null &&
          existing.custodianMembershipId === req.orgContext!.membershipId;
        const matchesEmail =
          Boolean(existing.custodianEmail) &&
          existing.custodianEmail.trim().toLowerCase() === req.authUser!.email.trim().toLowerCase();

        if (
          existing.issuingOfficerUserId === req.authUser!.id &&
          !matchesMembership &&
          !matchesEmail
        ) {
          res.status(403).json({
            error: 'Separation of duties: issuing officer cannot acknowledge handover on behalf of the custodian.',
          });
          return;
        }

        if (!canManageAll && !matchesMembership && !matchesEmail) {
          res.status(403).json({
            error: 'Permission denied: only the assigned custodian or an authorised custody officer can acknowledge this handover.',
          });
          return;
        }

        let auditedInTx = false;
        const updated = await deps.acknowledgeAssignment({
          organisationId: orgId,
          assignmentId,
          userId: req.authUser!.id,
          userEmail: req.authUser!.email,
          userName: req.authUser!.fullName || req.authUser!.email,
          membershipId: req.orgContext!.membershipId,
          canManageAll,
          acknowledgedSignature: parsed.data.acknowledgedSignature,
          handoverNotes: parsed.data.handoverNotes,
          onAuditInTx: async (tx, updatedAsn) => {
            auditedInTx = true;
            await deps.recordAuditLog(
              {
                organisationId: orgId,
                actorUserId: req.authUser!.id,
                actorEmail: req.authUser!.email,
                action: 'assignment.acknowledged',
                entityType: 'asset_assignment',
                entityId: String(assignmentId),
                summary: `Custody handover ${updatedAsn.assignmentCode} (${updatedAsn.acknowledgementStatus}) recorded by ${updatedAsn.acknowledgedByName}`,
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
            action: 'assignment.acknowledged',
            entityType: 'asset_assignment',
            entityId: String(assignmentId),
            summary: `Custody handover ${updated.assignmentCode} (${updated.acknowledgementStatus}) recorded by ${updated.acknowledgedByName}`,
          });
        }

        res.json({ assignment: updated });
      } catch (error) {
        handleDomainError(res, error, 'Failed to acknowledge custody handover.');
      }
    }
  );

  router.post(
    '/assignments/:id/return',
    authGuard,
    orgGuard,
    requirePermission('assignments:manage'),
    async (req: AuthRequest, res: Response) => {
      const assignmentId = Number(req.params.id);
      if (!Number.isInteger(assignmentId) || assignmentId <= 0) {
        res.status(400).json({ error: 'Invalid assignment ID.' });
        return;
      }

      const parsed = returnAssignmentSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      try {
        const orgId = req.orgContext!.organisation.id;
        const detail = await deps.getAssignmentDetail(orgId, assignmentId);
        if (!detail) {
          res.status(404).json({ error: 'Assignment record not found.' });
          return;
        }
        const existing = detail.assignment;
        if (existing.status !== 'active') {
          res.status(409).json({
            error: `Cannot return an assignment with status "${existing.status}".`,
          });
          return;
        }
        const effectiveReturnedDate = parsed.data.returnedDate || getTodayIsoDate();
        if (effectiveReturnedDate < existing.assignedDate) {
          res.status(400).json({
            error: 'Return date cannot be earlier than the assignment issue date.',
          });
          return;
        }
        const isCustodian =
          (existing.custodianMembershipId !== null &&
            existing.custodianMembershipId === req.orgContext!.membershipId) ||
          (Boolean(existing.custodianEmail) &&
            existing.custodianEmail.trim().toLowerCase() ===
              req.authUser!.email.trim().toLowerCase());
        if (isCustodian) {
          res.status(403).json({
            error: 'Separation of duties: custodian cannot self-receive their own asset return.',
          });
          return;
        }

        let auditedInTx = false;
        const updated = await deps.returnAssignment({
          organisationId: orgId,
          assignmentId,
          returnedDate: effectiveReturnedDate,
          conditionOnReturn: parsed.data.conditionOnReturn,
          returnNotes: parsed.data.returnNotes,
          returnPhotoUrl: parsed.data.returnPhotoUrl,
          assetStatusAfterReturn: parsed.data.assetStatusAfterReturn,
          actorUserId: req.authUser!.id,
          actorName: req.authUser!.fullName || req.authUser!.email,
          actorMembershipId: req.orgContext!.membershipId,
          actorEmail: req.authUser!.email,
          onAuditInTx: async (tx, updatedAsn) => {
            auditedInTx = true;
            await deps.recordAuditLog(
              {
                organisationId: orgId,
                actorUserId: req.authUser!.id,
                actorEmail: req.authUser!.email,
                action: 'assignment.returned',
                entityType: 'asset_assignment',
                entityId: String(assignmentId),
                summary: `Recorded asset return for ${updatedAsn.assignmentCode} (${updatedAsn.conditionOnReturn})`,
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
            action: 'assignment.returned',
            entityType: 'asset_assignment',
            entityId: String(assignmentId),
            summary: `Recorded asset return for ${updated.assignmentCode} (${updated.conditionOnReturn})`,
          });
        }

        res.json({ assignment: updated });
      } catch (error) {
        handleDomainError(res, error, 'Failed to record asset return.');
      }
    }
  );

  // ========================
  // 2. Asset Transfers & Location Movement
  // ========================
  router.get(
    '/transfers',
    authGuard,
    orgGuard,
    requirePermission('transfers:read'),
    async (req: AuthRequest, res: Response) => {
      try {
        const orgId = req.orgContext!.organisation.id;
        const rows = await deps.listTransfers(orgId);
        const statusFilter = typeof req.query.status === 'string' ? req.query.status : '';
        const search =
          typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

        const filtered = rows.filter((r) => {
          if (statusFilter && r.transfer.status !== statusFilter) return false;
          if (search) {
            const hay = `${r.transfer.transferCode} ${r.assetCode || ''} ${r.assetName || ''} ${r.transfer.fromLocationSummary} ${r.transfer.toLocationSummary} ${r.transfer.reason}`.toLowerCase();
            if (!hay.includes(search)) return false;
          }
          return true;
        });

        res.json({ transfers: filtered });
      } catch (error) {
        handleDomainError(res, error, 'Failed to load asset transfers.');
      }
    }
  );

  router.post(
    '/transfers',
    authGuard,
    orgGuard,
    requirePermission('transfers:request'),
    async (req: AuthRequest, res: Response) => {
      const parsed = createTransferSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      if (
        !parsed.data.toBranchId &&
        !parsed.data.toBuildingId &&
        !parsed.data.toDepartmentId &&
        !parsed.data.toFloor &&
        !parsed.data.toRoom
      ) {
        res.status(400).json({ error: 'Specify a destination branch, building, department, or room.' });
        return;
      }

      try {
        const orgId = req.orgContext!.organisation.id;
        const asset = await deps.assertAssetInOrg(orgId, parsed.data.assetId);
        if (!asset) {
          res.status(400).json({ error: 'Selected asset does not exist.' });
          return;
        }
        if (['disposed', 'retired', 'missing', 'stolen', 'in_transit'].includes(asset.status)) {
          res.status(409).json({
            error: `Assets with status "${asset.status}" cannot be transferred.`,
          });
          return;
        }

        const toBranchId = parsed.data.toBranchId ?? null;
        const toBuildingId = parsed.data.toBuildingId ?? null;
        const toDepartmentId = parsed.data.toDepartmentId ?? null;

        if (
          (asset.branchId ?? null) === toBranchId &&
          (asset.buildingId ?? null) === toBuildingId &&
          (asset.departmentId ?? null) === toDepartmentId &&
          (asset.floor || '') === parsed.data.toFloor &&
          (asset.room || '') === parsed.data.toRoom
        ) {
          res.status(400).json({
            error: 'Transfer destination matches the asset’s current location. Select a different location.',
          });
          return;
        }

        if (toBranchId !== null) {
          await deps.assertBranchInOrg(orgId, toBranchId);
        }
        if (toBuildingId !== null) {
          await deps.assertBuildingInOrg(orgId, toBuildingId, toBranchId);
        }
        if (toDepartmentId !== null) {
          await deps.assertDepartmentInOrg(orgId, toDepartmentId, toBranchId);
        }

        const [fromLocationSummary, toLocationSummary] = await Promise.all([
          deps.resolveLocationNames(orgId, {
            branchId: asset.branchId,
            buildingId: asset.buildingId,
            departmentId: asset.departmentId,
            floor: asset.floor,
            room: asset.room,
          }),
          deps.resolveLocationNames(orgId, {
            branchId: toBranchId,
            buildingId: toBuildingId,
            departmentId: toDepartmentId,
            floor: parsed.data.toFloor,
            room: parsed.data.toRoom,
          }),
        ]);

        let auditedInTx = false;
        const created = await deps.createTransfer({
          organisationId: orgId,
          assetId: asset.id,
          fromLocationSummary,
          toBranchId,
          toBuildingId,
          toDepartmentId,
          toFloor: parsed.data.toFloor,
          toRoom: parsed.data.toRoom,
          toLocationSummary,
          reason: parsed.data.reason,
          notes: parsed.data.notes,
          actorUserId: req.authUser!.id,
          actorName: req.authUser!.fullName || req.authUser!.email,
          onAuditInTx: async (tx, createdTrf) => {
            auditedInTx = true;
            await deps.recordAuditLog(
              {
                organisationId: orgId,
                actorUserId: req.authUser!.id,
                actorEmail: req.authUser!.email,
                action: 'transfer.requested',
                entityType: 'asset_transfer',
                entityId: String(createdTrf.id),
                summary: `Requested transfer ${createdTrf.transferCode} for ${asset.assetCode} -> ${toLocationSummary}`,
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
            action: 'transfer.requested',
            entityType: 'asset_transfer',
            entityId: String(created.id),
            summary: `Requested transfer ${created.transferCode} for ${asset.assetCode} -> ${toLocationSummary}`,
          });
        }

        res.status(201).json({ transfer: created });
      } catch (error) {
        handleDomainError(res, error, 'Failed to submit transfer request.');
      }
    }
  );

  router.post(
    '/transfers/:id/approve',
    authGuard,
    orgGuard,
    requirePermission('transfers:approve'),
    async (req: AuthRequest, res: Response) => {
      const transferId = Number(req.params.id);
      if (!Number.isInteger(transferId) || transferId <= 0) {
        res.status(400).json({ error: 'Invalid transfer ID.' });
        return;
      }

      const parsed = approveTransferSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      if (parsed.data.decision === 'rejected' && parsed.data.rejectionReason.trim().length < 3) {
        res.status(400).json({ error: 'Provide a clear reason when rejecting a transfer request.' });
        return;
      }

      try {
        const orgId = req.orgContext!.organisation.id;
        const existingTransfers = await deps.listTransfers(orgId);
        const matchedTransfer = existingTransfers.find((r) => r.transfer.id === transferId)?.transfer;
        if (matchedTransfer) {
          if (matchedTransfer.status !== 'pending') {
            res.status(409).json({
              error: `Transfer ${matchedTransfer.transferCode} is already "${matchedTransfer.status}" and cannot be approved or rejected.`,
            });
            return;
          }
          if (
            matchedTransfer.requestedByUserId !== null &&
            matchedTransfer.requestedByUserId === req.authUser!.id
          ) {
            res.status(403).json({
              error: 'Separation of duties: the requester of a transfer cannot approve or reject their own request.',
            });
            return;
          }
        }

        let auditedInTx = false;
        const updated = await deps.approveOrRejectTransfer({
          organisationId: orgId,
          transferId,
          decision: parsed.data.decision,
          rejectionReason: parsed.data.rejectionReason,
          notes: parsed.data.notes,
          actorUserId: req.authUser!.id,
          actorName: req.authUser!.fullName || req.authUser!.email,
          onAuditInTx: async (tx, updatedTrf) => {
            auditedInTx = true;
            await deps.recordAuditLog(
              {
                organisationId: orgId,
                actorUserId: req.authUser!.id,
                actorEmail: req.authUser!.email,
                action: `transfer.${parsed.data.decision}`,
                entityType: 'asset_transfer',
                entityId: String(transferId),
                summary: `Transfer ${updatedTrf.transferCode} ${parsed.data.decision} by ${req.authUser!.email}`,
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
            action: `transfer.${parsed.data.decision}`,
            entityType: 'asset_transfer',
            entityId: String(transferId),
            summary: `Transfer ${updated.transferCode} ${parsed.data.decision} by ${req.authUser!.email}`,
          });
        }

        res.json({ transfer: updated });
      } catch (error) {
        handleDomainError(res, error, 'Failed to process transfer approval.');
      }
    }
  );

  router.post(
    '/transfers/:id/dispatch',
    authGuard,
    orgGuard,
    requirePermission('transfers:complete'),
    async (req: AuthRequest, res: Response) => {
      const transferId = Number(req.params.id);
      if (!Number.isInteger(transferId) || transferId <= 0) {
        res.status(400).json({ error: 'Invalid transfer ID.' });
        return;
      }

      const parsed = completeTransferStepSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      try {
        const orgId = req.orgContext!.organisation.id;
        let auditedInTx = false;
        const updated = await deps.dispatchTransfer({
          organisationId: orgId,
          transferId,
          notes: parsed.data.notes,
          actorUserId: req.authUser!.id,
          actorName: req.authUser!.fullName || req.authUser!.email,
          onAuditInTx: async (tx, updatedTrf) => {
            auditedInTx = true;
            await deps.recordAuditLog(
              {
                organisationId: orgId,
                actorUserId: req.authUser!.id,
                actorEmail: req.authUser!.email,
                action: 'transfer.dispatched',
                entityType: 'asset_transfer',
                entityId: String(transferId),
                summary: `Dispatched transfer ${updatedTrf.transferCode}`,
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
            action: 'transfer.dispatched',
            entityType: 'asset_transfer',
            entityId: String(transferId),
            summary: `Dispatched transfer ${updated.transferCode}`,
          });
        }

        res.json({ transfer: updated });
      } catch (error) {
        handleDomainError(res, error, 'Failed to dispatch asset transfer.');
      }
    }
  );

  router.post(
    '/transfers/:id/receive',
    authGuard,
    orgGuard,
    requirePermission('transfers:complete'),
    async (req: AuthRequest, res: Response) => {
      const transferId = Number(req.params.id);
      if (!Number.isInteger(transferId) || transferId <= 0) {
        res.status(400).json({ error: 'Invalid transfer ID.' });
        return;
      }

      const parsed = completeTransferStepSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      try {
        const orgId = req.orgContext!.organisation.id;
        let auditedInTx = false;
        const result = await deps.receiveTransfer({
          organisationId: orgId,
          transferId,
          notes: parsed.data.notes,
          assetStatusOnReceipt: parsed.data.assetStatusOnReceipt,
          actorUserId: req.authUser!.id,
          actorName: req.authUser!.fullName || req.authUser!.email,
          onAuditInTx: async (tx, receivedRes) => {
            auditedInTx = true;
            await deps.recordAuditLog(
              {
                organisationId: orgId,
                actorUserId: req.authUser!.id,
                actorEmail: req.authUser!.email,
                action: 'transfer.received',
                entityType: 'asset_transfer',
                entityId: String(transferId),
                summary: `Completed transfer ${receivedRes.transfer.transferCode}; authoritative asset location updated.`,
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
            action: 'transfer.received',
            entityType: 'asset_transfer',
            entityId: String(transferId),
            summary: `Completed transfer ${result.transfer.transferCode}; authoritative asset location updated.`,
          });
        }

        res.json(result);
      } catch (error) {
        handleDomainError(res, error, 'Failed to confirm transfer receipt.');
      }
    }
  );

  router.post(
    '/transfers/:id/cancel',
    authGuard,
    orgGuard,
    requireAnyPermission(['transfers:request', 'transfers:approve']),
    async (req: AuthRequest, res: Response) => {
      const transferId = Number(req.params.id);
      if (!Number.isInteger(transferId) || transferId <= 0) {
        res.status(400).json({ error: 'Invalid transfer ID.' });
        return;
      }

      const parsed = cancelTransferSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      try {
        const orgId = req.orgContext!.organisation.id;
        const canManageTransfers = hasPermission(req.orgContext!.role, 'transfers:approve');
        const reason = (parsed.data.reason || parsed.data.notes || '').trim();
        let auditedInTx = false;

        const updated = await deps.cancelTransfer({
          organisationId: orgId,
          transferId,
          reason,
          actorUserId: req.authUser!.id,
          actorName: req.authUser!.fullName || req.authUser!.email,
          canManageTransfers,
          onAuditInTx: async (tx, cancelledTrf) => {
            auditedInTx = true;
            await deps.recordAuditLog(
              {
                organisationId: orgId,
                actorUserId: req.authUser!.id,
                actorEmail: req.authUser!.email,
                action: 'transfer.cancelled',
                entityType: 'asset_transfer',
                entityId: String(transferId),
                summary: `Cancelled transfer ${cancelledTrf.transferCode}${reason ? `: ${reason}` : ''}`,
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
            action: 'transfer.cancelled',
            entityType: 'asset_transfer',
            entityId: String(transferId),
            summary: `Cancelled transfer ${updated.transferCode}${reason ? `: ${reason}` : ''}`,
          });
        }

        res.json({ transfer: updated });
      } catch (error) {
        handleDomainError(res, error, 'Failed to cancel asset transfer.');
      }
    }
  );

  // ========================
  // 3. Physical Verification
  // ========================
  router.get(
    '/verifications',
    authGuard,
    orgGuard,
    requirePermission('audits:read'),
    async (req: AuthRequest, res: Response) => {
      try {
        const orgId = req.orgContext!.organisation.id;
        const rows = await deps.listVerifications(orgId);
        const outcomeFilter = typeof req.query.outcome === 'string' ? req.query.outcome : '';
        const campaignFilter = req.query.auditCampaignId ? Number(req.query.auditCampaignId) : null;
        const assetIdFilter = req.query.assetId ? Number(req.query.assetId) : null;

        const filtered = rows.filter((r) => {
          if (outcomeFilter && r.verification.verificationOutcome !== outcomeFilter) return false;
          if (campaignFilter && r.verification.auditCampaignId !== campaignFilter) return false;
          if (assetIdFilter && r.verification.assetId !== assetIdFilter) return false;
          return true;
        });

        res.json({ verifications: filtered });
      } catch (error) {
        handleDomainError(res, error, 'Failed to load physical verifications.');
      }
    }
  );

  router.post(
    '/verifications',
    authGuard,
    orgGuard,
    requirePermission('audits:verify'),
    async (req: AuthRequest, res: Response) => {
      const parsed = createVerificationSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      try {
        const orgId = req.orgContext!.organisation.id;
        let resolvedAssetId: number | null = parsed.data.assetId ?? null;

        if (!resolvedAssetId && parsed.data.qrOrAssetCode) {
          let code = parsed.data.qrOrAssetCode.trim();
          try {
            if (code.startsWith('http://') || code.startsWith('https://')) {
              const u = new URL(code);
              const v = u.searchParams.get('verify');
              if (v) code = v;
            }
          } catch {
            // use literal string
          }
          const matched = await deps.findAssetByCodeOrTokenInOrg(orgId, code);
          if (!matched && parsed.data.verificationOutcome !== 'unregistered') {
            res.status(404).json({
              error: 'No authorised asset in this organisation matches the scanned QR or Asset ID.',
            });
            return;
          }
          resolvedAssetId = matched?.id ?? null;
        }

        if (parsed.data.verificationOutcome === 'unregistered') {
          if (!parsed.data.unregisteredAssetLabel.trim()) {
            res.status(400).json({
              error: 'Describe the unregistered asset found during inspection.',
            });
            return;
          }
        } else {
          if (!resolvedAssetId) {
            res.status(400).json({
              error: 'Select an asset or enter a valid Asset ID / QR code for verification.',
            });
            return;
          }
          const checkAsset = await deps.assertAssetInOrg(orgId, resolvedAssetId);
          if (!checkAsset) {
            res.status(404).json({ error: 'Asset not found.' });
            return;
          }
        }

        if (parsed.data.auditCampaignId) {
          const camp = await deps.getCampaignInOrg(orgId, parsed.data.auditCampaignId);
          if (!camp) {
            res.status(404).json({ error: 'Selected audit campaign not found.' });
            return;
          }
          if (camp.status === 'approved' || camp.status === 'closed') {
            res.status(409).json({
              error: `Cannot record verifications against an audit campaign that is already ${camp.status}.`,
            });
            return;
          }
          const isAuditManager = hasPermission(req.orgContext!.role, 'audits:manage');
          const isAssignedAuditor =
            camp.assignedAuditorMembershipId !== null &&
            req.orgContext!.membershipId !== null &&
            camp.assignedAuditorMembershipId === req.orgContext!.membershipId;
          if (!isAuditManager && !isAssignedAuditor) {
            res.status(403).json({
              error:
                'Permission denied: only the assigned auditor or an audit manager can record verifications in this campaign.',
            });
            return;
          }
        }

        const obsBranchId = parsed.data.observedBranchId ?? null;
        const obsBuildingId = parsed.data.observedBuildingId ?? null;
        const obsDeptId = parsed.data.observedDepartmentId ?? null;

        if (obsBranchId !== null) await deps.assertBranchInOrg(orgId, obsBranchId);
        if (obsBuildingId !== null) await deps.assertBuildingInOrg(orgId, obsBuildingId, obsBranchId);
        if (obsDeptId !== null) await deps.assertDepartmentInOrg(orgId, obsDeptId, obsBranchId);

        const observedLocationSummary = await deps.resolveLocationNames(orgId, {
          branchId: obsBranchId,
          buildingId: obsBuildingId,
          departmentId: obsDeptId,
          room: parsed.data.observedRoom,
        });

        let auditedInTx = false;
        const result = await deps.recordVerification({
          organisationId: orgId,
          assetId: resolvedAssetId,
          auditCampaignId: parsed.data.auditCampaignId ?? null,
          verificationMethod: parsed.data.verificationMethod,
          verificationOutcome: parsed.data.verificationOutcome,
          observedBranchId: obsBranchId,
          observedBuildingId: obsBuildingId,
          observedDepartmentId: obsDeptId,
          observedRoom: parsed.data.observedRoom,
          observedLocationSummary,
          observedCustodianName: parsed.data.observedCustodianName,
          observedCondition: parsed.data.observedCondition,
          unregisteredAssetLabel: parsed.data.unregisteredAssetLabel,
          findingsNotes: parsed.data.findingsNotes,
          photoUrl: parsed.data.photoUrl,
          verifiedDate: parsed.data.verifiedDate || getTodayIsoDate(),
          createFindingOnIssue: parsed.data.createFindingOnIssue,
          actorUserId: req.authUser!.id,
          actorName: req.authUser!.fullName || req.authUser!.email,
          actorRole: req.orgContext!.role,
          actorMembershipId: req.orgContext!.membershipId,
          onAuditInTx: async (tx, verRes) => {
            auditedInTx = true;
            await deps.recordAuditLog(
              {
                organisationId: orgId,
                actorUserId: req.authUser!.id,
                actorEmail: req.authUser!.email,
                action: 'verification.recorded',
                entityType: 'physical_verification',
                entityId: String(verRes.verification.id),
                summary: `Recorded ${verRes.verification.verificationOutcome} verification (${verRes.verification.verificationCode})`,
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
            action: 'verification.recorded',
            entityType: 'physical_verification',
            entityId: String(result.verification.id),
            summary: `Recorded ${result.verification.verificationOutcome} verification (${result.verification.verificationCode})`,
          });
        }

        res.status(201).json(result);
      } catch (error) {
        handleDomainError(res, error, 'Failed to record physical verification.');
      }
    }
  );

  // ========================
  // 4. Audit Campaigns & Approvals
  // ========================
  router.get(
    '/campaigns',
    authGuard,
    orgGuard,
    requirePermission('audits:read'),
    async (req: AuthRequest, res: Response) => {
      try {
        const orgId = req.orgContext!.organisation.id;
        const rows = await deps.listCampaigns(orgId);
        res.json({ campaigns: rows });
      } catch (error) {
        handleDomainError(res, error, 'Failed to load audit campaigns.');
      }
    }
  );

  router.get(
    '/campaigns/:id',
    authGuard,
    orgGuard,
    requirePermission('audits:read'),
    async (req: AuthRequest, res: Response) => {
      const campaignId = Number(req.params.id);
      if (!Number.isInteger(campaignId) || campaignId <= 0) {
        res.status(400).json({ error: 'Invalid audit campaign ID.' });
        return;
      }

      try {
        const orgId = req.orgContext!.organisation.id;
        const detail = await deps.getCampaignDetail(orgId, campaignId);
        if (!detail) {
          res.status(404).json({ error: 'Audit campaign not found.' });
          return;
        }
        res.json(detail);
      } catch (error) {
        handleDomainError(res, error, 'Failed to load audit campaign details.');
      }
    }
  );

  router.post(
    '/campaigns',
    authGuard,
    orgGuard,
    requirePermission('audits:manage'),
    async (req: AuthRequest, res: Response) => {
      const parsed = createCampaignSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      if (parsed.data.dueDate < parsed.data.startDate) {
        res.status(400).json({ error: 'Campaign due date cannot be earlier than start date.' });
        return;
      }

      try {
        const orgId = req.orgContext!.organisation.id;
        if (parsed.data.scopeType === 'branch') {
          if (!parsed.data.branchId) {
            res.status(400).json({ error: 'Select a branch for a branch-scoped audit.' });
            return;
          }
          await deps.assertBranchInOrg(orgId, parsed.data.branchId);
        } else if (parsed.data.scopeType === 'department') {
          if (!parsed.data.departmentId) {
            res.status(400).json({ error: 'Select a department for a department-scoped audit.' });
            return;
          }
          await deps.assertDepartmentInOrg(orgId, parsed.data.departmentId);
        } else if (parsed.data.scopeType === 'category') {
          if (!parsed.data.categoryId) {
            res.status(400).json({ error: 'Select a category for a category-scoped audit.' });
            return;
          }
          await deps.assertCategoryInOrg(orgId, parsed.data.categoryId);
        } else if (parsed.data.scopeType === 'custom') {
          if (!parsed.data.customAssetIds || parsed.data.customAssetIds.length === 0) {
            res.status(400).json({ error: 'Select at least one asset for a custom audit scope.' });
            return;
          }
          for (const assetId of parsed.data.customAssetIds) {
            const a = await deps.assertAssetInOrg(orgId, assetId);
            if (!a) {
              res.status(400).json({ error: `Asset ID ${assetId} does not exist.` });
              return;
            }
          }
        }

        let auditorName = '';
        let auditorUserId: number | null = null;
        if (parsed.data.assignedAuditorMembershipId) {
          const member = await deps.assertMembershipInOrg(
            orgId,
            parsed.data.assignedAuditorMembershipId
          );
          if (!member || member.status !== 'active') {
            res.status(400).json({ error: 'Assigned auditor must be an active member of this organisation.' });
            return;
          }
          auditorName = member.fullName || member.invitedEmail;
          auditorUserId = member.userId ?? null;
        }

        let auditedInTx = false;
        const created = await deps.createCampaign({
          organisationId: orgId,
          title: parsed.data.title,
          description: parsed.data.description,
          scopeType: parsed.data.scopeType,
          branchId: parsed.data.scopeType === 'branch' ? parsed.data.branchId ?? null : null,
          departmentId: parsed.data.scopeType === 'department' ? parsed.data.departmentId ?? null : null,
          categoryId: parsed.data.scopeType === 'category' ? parsed.data.categoryId ?? null : null,
          customAssetIds: parsed.data.scopeType === 'custom' ? parsed.data.customAssetIds : undefined,
          assignedAuditorMembershipId: parsed.data.assignedAuditorMembershipId ?? null,
          assignedAuditorName: auditorName,
          assignedAuditorUserId: auditorUserId,
          startDate: parsed.data.startDate,
          dueDate: parsed.data.dueDate,
          actorUserId: req.authUser!.id,
          actorName: req.authUser!.fullName || req.authUser!.email,
          onAuditInTx: async (tx, createdCamp) => {
            auditedInTx = true;
            await deps.recordAuditLog(
              {
                organisationId: orgId,
                actorUserId: req.authUser!.id,
                actorEmail: req.authUser!.email,
                action: 'audit_campaign.created',
                entityType: 'audit_campaign',
                entityId: String(createdCamp.id),
                summary: `Created audit campaign ${createdCamp.campaignCode} ("${createdCamp.title}") covering ${createdCamp.totalTargetAssets} assets`,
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
            action: 'audit_campaign.created',
            entityType: 'audit_campaign',
            entityId: String(created.id),
            summary: `Created audit campaign ${created.campaignCode} ("${created.title}") covering ${created.totalTargetAssets} assets`,
          });
        }

        res.status(201).json({ campaign: created });
      } catch (error) {
        handleDomainError(res, error, 'Failed to create audit campaign.');
      }
    }
  );

  router.patch(
    '/campaigns/:id',
    authGuard,
    orgGuard,
    requirePermission('audits:manage'),
    async (req: AuthRequest, res: Response) => {
      const campaignId = Number(req.params.id);
      if (!Number.isInteger(campaignId) || campaignId <= 0) {
        res.status(400).json({ error: 'Invalid audit campaign ID.' });
        return;
      }

      const parsed = updateCampaignSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      try {
        const orgId = req.orgContext!.organisation.id;
        const existing = await deps.getCampaignInOrg(orgId, campaignId);
        if (!existing) {
          res.status(404).json({ error: 'Audit campaign not found.' });
          return;
        }
        if (existing.status === 'approved' || existing.status === 'closed') {
          res.status(409).json({
            error: `Audit campaign ${existing.campaignCode} is already ${existing.status} and cannot be modified.`,
          });
          return;
        }
        if (parsed.data.dueDate !== undefined && parsed.data.dueDate < existing.startDate) {
          res.status(400).json({ error: 'Campaign due date cannot be earlier than start date.' });
          return;
        }

        const updates: Record<string, unknown> = { ...parsed.data };
        if (parsed.data.assignedAuditorMembershipId !== undefined) {
          if (parsed.data.assignedAuditorMembershipId === null) {
            updates.assignedAuditorName = '';
          } else {
            const member = await deps.assertMembershipInOrg(
              orgId,
              parsed.data.assignedAuditorMembershipId
            );
            if (!member || member.status !== 'active') {
              res.status(400).json({ error: 'Assigned auditor must be an active member.' });
              return;
            }
            updates.assignedAuditorName = member.fullName || member.invitedEmail;
          }
        }

        let auditedInTx = false;
        const updated = await deps.updateCampaign(orgId, campaignId, updates, async (tx, camp) => {
          auditedInTx = true;
          await deps.recordAuditLog(
            {
              organisationId: orgId,
              actorUserId: req.authUser!.id,
              actorEmail: req.authUser!.email,
              action: 'audit_campaign.updated',
              entityType: 'audit_campaign',
              entityId: String(campaignId),
              summary: `Updated audit campaign ${existing.campaignCode} (${camp.status})`,
            },
            tx
          );
        });

        if (!auditedInTx) {
          await deps.recordAuditLog({
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'audit_campaign.updated',
            entityType: 'audit_campaign',
            entityId: String(campaignId),
            summary: `Updated audit campaign ${existing.campaignCode} (${updated?.status})`,
          });
        }

        res.json({ campaign: updated });
      } catch (error) {
        handleDomainError(res, error, 'Failed to update audit campaign.');
      }
    }
  );

  router.post(
    '/campaigns/:id/submit',
    authGuard,
    orgGuard,
    requireAnyPermission(['audits:verify', 'audits:manage']),
    async (req: AuthRequest, res: Response) => {
      const campaignId = Number(req.params.id);
      if (!Number.isInteger(campaignId) || campaignId <= 0) {
        res.status(400).json({ error: 'Invalid audit campaign ID.' });
        return;
      }

      try {
        const orgId = req.orgContext!.organisation.id;
        const existing = await deps.getCampaignInOrg(orgId, campaignId);
        if (!existing) {
          res.status(404).json({ error: 'Audit campaign not found.' });
          return;
        }
        if (!canTransitionAuditCampaignStatus(existing.status, 'pending_approval')) {
          res.status(409).json({
            error: `Cannot submit audit campaign ${existing.campaignCode} from status "${existing.status}" for approval.`,
          });
          return;
        }
        if (existing.verifiedAssetsCount === 0) {
          res.status(409).json({
            error: 'Cannot submit an audit campaign with zero recorded verifications.',
          });
          return;
        }

        let auditedInTx = false;
        const updated = await deps.updateCampaign(
          orgId,
          campaignId,
          { status: 'pending_approval' },
          async (tx, camp) => {
            auditedInTx = true;
            await deps.recordAuditLog(
              {
                organisationId: orgId,
                actorUserId: req.authUser!.id,
                actorEmail: req.authUser!.email,
                action: 'audit_campaign.submitted',
                entityType: 'audit_campaign',
                entityId: String(campaignId),
                summary: `Submitted audit campaign ${camp.campaignCode} for supervisor approval.`,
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
            action: 'audit_campaign.submitted',
            entityType: 'audit_campaign',
            entityId: String(campaignId),
            summary: `Submitted audit campaign ${existing.campaignCode} for supervisor approval.`,
          });
        }

        res.json({ campaign: updated });
      } catch (error) {
        handleDomainError(res, error, 'Failed to submit audit campaign for approval.');
      }
    }
  );

  router.post(
    '/campaigns/:id/approve',
    authGuard,
    orgGuard,
    requirePermission('audits:approve'),
    async (req: AuthRequest, res: Response) => {
      const campaignId = Number(req.params.id);
      if (!Number.isInteger(campaignId) || campaignId <= 0) {
        res.status(400).json({ error: 'Invalid audit campaign ID.' });
        return;
      }

      const parsed = approveCampaignSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      try {
        const orgId = req.orgContext!.organisation.id;
        const existing = await deps.getCampaignInOrg(orgId, campaignId);
        if (!existing) {
          res.status(404).json({ error: 'Audit campaign not found.' });
          return;
        }
        if (existing.status === 'closed') {
          res.status(409).json({
            error: `Audit campaign ${existing.campaignCode} is already closed.`,
          });
          return;
        }
        if (!canTransitionAuditCampaignStatus(existing.status, parsed.data.decision)) {
          res.status(409).json({
            error: `Cannot transition audit campaign ${existing.campaignCode} from "${existing.status}" to "${parsed.data.decision}". Submit the campaign for approval first.`,
          });
          return;
        }
        if (existing.verifiedAssetsCount === 0) {
          res.status(409).json({
            error: 'Cannot approve an audit campaign with zero completed verifications.',
          });
          return;
        }
        if (existing.createdByUserId !== null && existing.createdByUserId === req.authUser!.id) {
          res.status(403).json({
            error: 'Separation of duties: campaign creator cannot approve their own audit campaign.',
          });
          return;
        }
        if (existing.assignedAuditorMembershipId !== null) {
          if (existing.assignedAuditorMembershipId === req.orgContext!.membershipId) {
            res.status(403).json({
              error: 'Separation of duties: assigned auditor cannot approve their own audit campaign.',
            });
            return;
          }
          const auditorMember = await deps.assertMembershipInOrg(
            orgId,
            existing.assignedAuditorMembershipId
          );
          if (auditorMember && auditorMember.userId === req.authUser!.id) {
            res.status(403).json({
              error: 'Separation of duties: assigned auditor cannot approve their own audit campaign.',
            });
            return;
          }
        }

        let auditedInTx = false;
        const updated = await deps.approveCampaign({
          organisationId: orgId,
          campaignId,
          decision: parsed.data.decision,
          approvalNotes: parsed.data.approvalNotes,
          actorUserId: req.authUser!.id,
          actorName: req.authUser!.fullName || req.authUser!.email,
          onAuditInTx: async (tx, camp) => {
            auditedInTx = true;
            await deps.recordAuditLog(
              {
                organisationId: orgId,
                actorUserId: req.authUser!.id,
                actorEmail: req.authUser!.email,
                action: `audit_campaign.${parsed.data.decision}`,
                entityType: 'audit_campaign',
                entityId: String(campaignId),
                summary: `Supervisor ${parsed.data.decision} audit campaign ${camp.campaignCode}`,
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
            action: `audit_campaign.${parsed.data.decision}`,
            entityType: 'audit_campaign',
            entityId: String(campaignId),
            summary: `Supervisor ${parsed.data.decision} audit campaign ${updated.campaignCode}`,
          });
        }

        res.json({ campaign: updated });
      } catch (error) {
        handleDomainError(res, error, 'Failed to approve audit campaign.');
      }
    }
  );

  // ========================
  // 5. Audit Findings & Discrepancies
  // ========================
  router.get(
    '/findings',
    authGuard,
    orgGuard,
    requirePermission('audits:read'),
    async (req: AuthRequest, res: Response) => {
      try {
        const orgId = req.orgContext!.organisation.id;
        const rows = await deps.listFindings(orgId);
        const statusFilter = typeof req.query.status === 'string' ? req.query.status : '';
        const severityFilter = typeof req.query.severity === 'string' ? req.query.severity : '';
        const typeFilter = typeof req.query.findingType === 'string' ? req.query.findingType : '';
        const search =
          typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

        const filtered = rows.filter((r) => {
          if (statusFilter && r.finding.status !== statusFilter) return false;
          if (severityFilter && r.finding.severity !== severityFilter) return false;
          if (typeFilter && r.finding.findingType !== typeFilter) return false;
          if (search) {
            const hay = `${r.finding.findingCode} ${r.finding.title} ${r.assetCode || ''} ${r.assetName || ''} ${r.finding.assignedToName}`.toLowerCase();
            if (!hay.includes(search)) return false;
          }
          return true;
        });

        res.json({ findings: filtered });
      } catch (error) {
        handleDomainError(res, error, 'Failed to load audit findings.');
      }
    }
  );

  router.post(
    '/findings',
    authGuard,
    orgGuard,
    requireAnyPermission(['audits:verify', 'audits:manage']),
    async (req: AuthRequest, res: Response) => {
      const parsed = createFindingSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      try {
        const orgId = req.orgContext!.organisation.id;
        if (parsed.data.assetId) {
          const asset = await deps.assertAssetInOrg(orgId, parsed.data.assetId);
          if (!asset) {
            res.status(404).json({ error: 'Selected asset not found.' });
            return;
          }
        }
        if (parsed.data.auditCampaignId) {
          const camp = await deps.getCampaignInOrg(orgId, parsed.data.auditCampaignId);
          if (!camp) {
            res.status(404).json({ error: 'Selected audit campaign not found.' });
            return;
          }
        }
        if (parsed.data.verificationId) {
          const ver = await deps.getVerificationInOrg(orgId, parsed.data.verificationId);
          if (!ver) {
            res.status(404).json({ error: 'Selected physical verification record not found.' });
            return;
          }
        }

        let assigneeName = '';
        let assigneeUserId: number | null = null;
        if (parsed.data.assignedToMembershipId) {
          const member = await deps.assertMembershipInOrg(
            orgId,
            parsed.data.assignedToMembershipId
          );
          if (!member || member.status !== 'active') {
            res.status(400).json({ error: 'Assignee must be an active member of this organisation.' });
            return;
          }
          assigneeName = member.fullName || member.invitedEmail;
          assigneeUserId = member.userId ?? null;
        }

        let auditedInTx = false;
        const created = await deps.createFinding({
          organisationId: orgId,
          auditCampaignId: parsed.data.auditCampaignId ?? null,
          verificationId: parsed.data.verificationId ?? null,
          assetId: parsed.data.assetId ?? null,
          findingType: parsed.data.findingType,
          severity: parsed.data.severity,
          title: parsed.data.title,
          description: parsed.data.description,
          evidenceUrl: parsed.data.evidenceUrl,
          photoUrl: parsed.data.photoUrl,
          correctiveAction: parsed.data.correctiveAction,
          assignedToMembershipId: parsed.data.assignedToMembershipId ?? null,
          assignedToName: assigneeName,
          assignedToUserId: assigneeUserId,
          dueDate: parsed.data.dueDate,
          actorUserId: req.authUser!.id,
          actorName: req.authUser!.fullName || req.authUser!.email,
          onAuditInTx: async (tx, createdFnd) => {
            auditedInTx = true;
            await deps.recordAuditLog(
              {
                organisationId: orgId,
                actorUserId: req.authUser!.id,
                actorEmail: req.authUser!.email,
                action: 'audit_finding.created',
                entityType: 'audit_finding',
                entityId: String(createdFnd.id),
                summary: `Logged audit finding ${createdFnd.findingCode} (${createdFnd.findingType}): ${createdFnd.title}`,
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
            action: 'audit_finding.created',
            entityType: 'audit_finding',
            entityId: String(created.id),
            summary: `Logged audit finding ${created.findingCode} (${created.findingType}): ${created.title}`,
          });
        }

        res.status(201).json({ finding: created });
      } catch (error) {
        handleDomainError(res, error, 'Failed to record audit finding.');
      }
    }
  );

  router.patch(
    '/findings/:id',
    authGuard,
    orgGuard,
    requireAnyPermission(['audits:manage', 'audits:approve']),
    async (req: AuthRequest, res: Response) => {
      const findingId = Number(req.params.id);
      if (!Number.isInteger(findingId) || findingId <= 0) {
        res.status(400).json({ error: 'Invalid finding ID.' });
        return;
      }

      const parsed = updateFindingSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      if (
        parsed.data.status === 'approved_closed' &&
        !hasPermission(req.orgContext!.role, 'audits:approve')
      ) {
        res.status(403).json({
          error:
            'Permission denied: supervisor audit approval rights (audits:approve) are required to formally close an audit finding.',
        });
        return;
      }

      try {
        const orgId = req.orgContext!.organisation.id;
        const existing = await deps.getFindingInOrg(orgId, findingId);
        if (!existing) {
          res.status(404).json({ error: 'Audit finding not found.' });
          return;
        }
        if (existing.status === 'approved_closed') {
          res.status(409).json({
            error: `Finding ${existing.findingCode} is already approved & closed and cannot be altered.`,
          });
          return;
        }

        if (parsed.data.status !== undefined) {
          const allowedFindingTransitions: Record<string, string[]> = {
            open: ['open', 'in_progress', 'resolved'],
            in_progress: ['in_progress', 'resolved'],
            resolved: ['resolved', 'approved_closed', 'in_progress'],
          };
          const allowedNext = allowedFindingTransitions[existing.status] || [];
          if (!allowedNext.includes(parsed.data.status)) {
            res.status(409).json({
              error:
                parsed.data.status === 'approved_closed'
                  ? 'Finding must be marked resolved before formal approval and closure.'
                  : `Cannot transition audit finding from "${existing.status}" to "${parsed.data.status}".`,
            });
            return;
          }
          if (parsed.data.status === 'approved_closed') {
            if (
              (existing.reportedByUserId !== null &&
                existing.reportedByUserId === req.authUser!.id) ||
              (existing.resolvedByUserId !== null &&
                existing.resolvedByUserId === req.authUser!.id)
            ) {
              res.status(403).json({
                error:
                  'Separation of duties: the reporter or resolver of an audit finding cannot approve-close it.',
              });
              return;
            }
          }
        }

        const updates: Record<string, unknown> = { ...parsed.data };

        if (parsed.data.assignedToMembershipId !== undefined) {
          if (parsed.data.assignedToMembershipId === null) {
            updates.assignedToName = '';
          } else {
            const member = await deps.assertMembershipInOrg(
              orgId,
              parsed.data.assignedToMembershipId
            );
            if (!member || member.status !== 'active') {
              res.status(400).json({ error: 'Assignee must be an active member.' });
              return;
            }
            updates.assignedToName = member.fullName || member.invitedEmail;
          }
        }

        if (parsed.data.status === 'resolved' && !existing.resolvedAt) {
          updates.resolvedByUserId = req.authUser!.id;
          updates.resolvedByName = req.authUser!.fullName || req.authUser!.email;
          updates.resolvedAt = new Date();
        }
        if (parsed.data.status === 'approved_closed') {
          if (!existing.resolvedAt) {
            updates.resolvedByUserId = req.authUser!.id;
            updates.resolvedByName = req.authUser!.fullName || req.authUser!.email;
            updates.resolvedAt = new Date();
          }
          updates.approvedByUserId = req.authUser!.id;
          updates.approvedByName = req.authUser!.fullName || req.authUser!.email;
          updates.approvedAt = new Date();
        }

        let auditedInTx = false;
        const updated = await deps.updateFinding({
          organisationId: orgId,
          findingId,
          updates,
          actorUserId: req.authUser!.id,
          actorName: req.authUser!.fullName || req.authUser!.email,
          onAuditInTx: async (tx, updatedFnd) => {
            auditedInTx = true;
            await deps.recordAuditLog(
              {
                organisationId: orgId,
                actorUserId: req.authUser!.id,
                actorEmail: req.authUser!.email,
                action:
                  parsed.data.status === 'approved_closed'
                    ? 'audit_finding.approved_closed'
                    : 'audit_finding.updated',
                entityType: 'audit_finding',
                entityId: String(findingId),
                summary: `Updated audit finding ${existing.findingCode} (${updatedFnd.status})`,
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
            action:
              parsed.data.status === 'approved_closed'
                ? 'audit_finding.approved_closed'
                : 'audit_finding.updated',
            entityType: 'audit_finding',
            entityId: String(findingId),
            summary: `Updated audit finding ${existing.findingCode} (${updated?.status})`,
          });
        }

        res.json({ finding: updated });
      } catch (error) {
        handleDomainError(res, error, 'Failed to update audit finding.');
      }
    }
  );

  // ========================
  // 6. Asset Accountability History & Executive Dashboard
  // ========================
  router.get(
    '/assets/:assetId/history',
    authGuard,
    orgGuard,
    requirePermission('assets:read'),
    async (req: AuthRequest, res: Response) => {
      const assetId = Number(req.params.assetId);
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
        const history = await deps.getAssetAccountabilityHistory(orgId, assetId);
        res.json(history);
      } catch (error) {
        handleDomainError(res, error, 'Failed to load asset accountability history.');
      }
    }
  );

  router.get(
    '/dashboard',
    authGuard,
    orgGuard,
    requirePermission('reports:accountability'),
    async (req: AuthRequest, res: Response) => {
      try {
        const orgId = req.orgContext!.organisation.id;
        const {
          assetsList,
          assignmentsList,
          transfersList,
          campaignsList,
          findingsList,
          verificationsList,
        } = await deps.getAccountabilityDashboardData(orgId);

        const today = getTodayIsoDate();
        const assetMap = new Map(assetsList.map((a) => [a.id, a]));

        const activeAssignments = assignmentsList.filter((a) => a.status === 'active');
        const pendingHandovers = activeAssignments
          .filter((a) => a.acknowledgementStatus === 'pending')
          .map((a) => ({
            ...a,
            assetCode: assetMap.get(a.assetId)?.assetCode || '',
            assetName: assetMap.get(a.assetId)?.name || '',
          }));
        const overdueReturns = activeAssignments
          .filter((a) => isAssignmentReturnOverdue(a.expectedReturnDate, a.status, today))
          .map((a) => ({
            ...a,
            assetCode: assetMap.get(a.assetId)?.assetCode || '',
            assetName: assetMap.get(a.assetId)?.name || '',
          }));

        const custodianGroups = new Map<
          string,
          {
            custodianName: string;
            custodianEmail: string;
            assetCount: number;
            totalValue: number;
            overdueReturnsCount: number;
            unacknowledgedCount: number;
          }
        >();

        for (const a of assetsList) {
          const key = a.custodianName.trim() || 'Unassigned';
          const entry = custodianGroups.get(key) || {
            custodianName: key,
            custodianEmail: a.custodianEmail || '',
            assetCount: 0,
            totalValue: 0,
            overdueReturnsCount: 0,
            unacknowledgedCount: 0,
          };
          entry.assetCount += 1;
          entry.totalValue += Number(a.purchaseCost) || 0;
          custodianGroups.set(key, entry);
        }

        for (const a of activeAssignments) {
          const entry = custodianGroups.get(a.custodianName.trim() || 'Unassigned');
          if (entry) {
            if (a.acknowledgementStatus === 'pending') entry.unacknowledgedCount += 1;
            if (isAssignmentReturnOverdue(a.expectedReturnDate, a.status, today)) {
              entry.overdueReturnsCount += 1;
            }
          }
        }

        const assignedAssetsList = assetsList.filter((a) => a.custodianName.trim().length > 0);
        const unassignedAssets = assetsList.filter(
          (a) => a.custodianName.trim().length === 0 && a.status !== 'disposed' && a.status !== 'retired'
        );
        const missingAssets = assetsList.filter((a) => a.status === 'missing');

        const pendingTransfers = transfersList
          .filter((t) => ['pending', 'approved', 'dispatched'].includes(t.status))
          .map((t) => ({
            ...t,
            assetCode: assetMap.get(t.assetId)?.assetCode || '',
            assetName: assetMap.get(t.assetId)?.name || '',
          }));

        const inTransitTransfersCount = transfersList.filter((t) => t.status === 'dispatched').length;

        const openAuditCampaigns = campaignsList.filter(
          (c) => !['approved', 'closed'].includes(c.status)
        );

        const auditProgress = campaignsList.map((c) => ({
          id: c.id,
          campaignCode: c.campaignCode,
          title: c.title,
          status: c.status,
          dueDate: c.dueDate,
          assignedAuditorName: c.assignedAuditorName,
          totalTargetAssets: c.totalTargetAssets,
          verifiedAssetsCount: c.verifiedAssetsCount,
          discrepancyCount: c.discrepancyCount,
          completionPercent:
            c.totalTargetAssets > 0
              ? Math.round((c.verifiedAssetsCount / c.totalTargetAssets) * 100)
              : 0,
        }));

        const averageAuditCompletionPercent =
          auditProgress.length > 0
            ? Math.round(
                auditProgress.reduce((acc, c) => acc + c.completionPercent, 0) /
                  auditProgress.length
              )
            : 0;

        const outstandingFindings = findingsList
          .filter((f) => f.status !== 'approved_closed')
          .map((f) => ({
            ...f,
            assetCode: f.assetId ? assetMap.get(f.assetId)?.assetCode || '' : '',
            assetName: f.assetId ? assetMap.get(f.assetId)?.name || '' : '',
          }));

        const criticalFindingsCount = outstandingFindings.filter((f) =>
          ['high', 'critical'].includes(f.severity)
        ).length;

        res.json({
          summary: {
            totalAssets: assetsList.length,
            assignedAssetsCount: assignedAssetsList.length,
            unassignedAssetsCount: unassignedAssets.length,
            activeAssignmentsCount: activeAssignments.length,
            pendingHandoversCount: pendingHandovers.length,
            overdueReturnsCount: overdueReturns.length,
            pendingTransfersCount: pendingTransfers.length,
            inTransitTransfersCount,
            missingAssetsCount: missingAssets.length,
            openAuditCampaignsCount: openAuditCampaigns.length,
            averageAuditCompletionPercent,
            outstandingFindingsCount: outstandingFindings.length,
            criticalFindingsCount,
            verificationsRecordedCount: verificationsList.length,
          },
          assetsByCustodian: Array.from(custodianGroups.values()).sort(
            (a, b) => b.assetCount - a.assetCount
          ),
          unassignedAssets: unassignedAssets.slice(0, 20),
          pendingHandovers: pendingHandovers.slice(0, 20),
          overdueReturns: overdueReturns.slice(0, 20),
          pendingTransfers: pendingTransfers.slice(0, 20),
          missingAssets: missingAssets.slice(0, 20),
          auditProgress,
          outstandingFindings: outstandingFindings.slice(0, 25),
        });
      } catch (error) {
        handleDomainError(res, error, 'Failed to generate accountability dashboard.');
      }
    }
  );

  return router;
}

export const accountabilityRouter = createAccountabilityRouter();
