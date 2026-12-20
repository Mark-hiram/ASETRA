import { Router } from 'express';
import type { NextFunction, Response } from 'express';
import { and, desc, eq, inArray, or } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  assetAssignments,
  assetCategories,
  assetEvents,
  assetMaintenanceHistory,
  assetTransfers,
  assets,
  auditFindings,
  branches,
  buildings,
  departments,
  faultReports,
  maintenanceSchedules,
  notifications,
  organisationMemberships,
  sparePartTransactions,
  spareParts,
  workOrders,
} from '../../db/schema.ts';
import {
  TenantOwnershipError,
  assertAssetInOrg,
  assertCategoryInOrg,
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
import { requirePlanFeature } from '../billing/subscriptions.ts';
import {
  FAULT_SEVERITIES,
  FAULT_STATUSES,
  MAINTENANCE_FREQUENCIES,
  MAX_INLINE_PHOTO_DATA_URL_LENGTH,
  SCHEDULE_STATUSES,
  TECHNICIAN_ALLOWED_WORK_ORDER_STATUSES,
  WORK_ORDER_PRIORITIES,
  WORK_ORDER_STATUSES,
  canTransitionWorkOrderStatus,
  computeNextDueDate,
  estimateAttachmentBytes,
  getDisallowedWorkOrderFieldsForRole,
  getTodayIsoDate,
  hasPermission,
  isAssignmentReturnOverdue,
  isMaintenanceOverdue,
  isSafeAssetPhotoValue,
  isUpcomingMaintenance,
} from '../../shared/asetra.ts';
import type { Permission } from '../../shared/asetra.ts';
import { enforceSubscriptionQuotaInTx } from '../billing/subscriptions.ts';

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

const nonNegDecimalSchema = z
  .union([z.number(), z.string()])
  .refine(
    (v) => {
      const s = typeof v === 'string' ? v.trim() : v;
      if (s === '') return false;
      const n = Number(s);
      return Number.isFinite(n) && n >= 0;
    },
    { message: 'Must be a non-negative number' }
  )
  .transform((v) => Number(v).toFixed(2));

const frequencyValues = MAINTENANCE_FREQUENCIES.map((f) => f.value) as [string, ...string[]];
const scheduleStatusValues = SCHEDULE_STATUSES.map((s) => s.value) as [string, ...string[]];
const faultSeverityValues = FAULT_SEVERITIES.map((s) => s.value) as [string, ...string[]];
const faultStatusValues = FAULT_STATUSES.map((s) => s.value) as [string, ...string[]];
const workOrderPriorityValues = WORK_ORDER_PRIORITIES.map((p) => p.value) as [string, ...string[]];
const workOrderStatusValues = WORK_ORDER_STATUSES.map((s) => s.value) as [string, ...string[]];

const createScheduleSchema = z
  .object({
    title: z.string().trim().min(2).max(160),
    assetId: z.number().int().positive().nullable().optional(),
    categoryId: z.number().int().positive().nullable().optional(),
    frequency: z.enum(frequencyValues).default('monthly'),
    intervalDays: z.number().int().min(1).max(3650).optional(),
    nextDueDate: isoDateSchema,
    assignedTechnicianMembershipId: z.number().int().positive().nullable().optional(),
    estimatedHours: nonNegDecimalSchema.default('1.00'),
    instructions: z.string().trim().max(2000).default(''),
    status: z.enum(scheduleStatusValues).default('active'),
  })
  .strict();

const updateScheduleSchema = z
  .object({
    title: z.string().trim().min(2).max(160).optional(),
    assetId: z.number().int().positive().nullable().optional(),
    categoryId: z.number().int().positive().nullable().optional(),
    frequency: z.enum(frequencyValues).optional(),
    intervalDays: z.number().int().min(1).max(3650).optional(),
    nextDueDate: isoDateSchema.optional(),
    assignedTechnicianMembershipId: z.number().int().positive().nullable().optional(),
    estimatedHours: nonNegDecimalSchema.optional(),
    instructions: z.string().trim().max(2000).optional(),
    status: z.enum(scheduleStatusValues).optional(),
  })
  .strict();

const completeScheduleSchema = z
  .object({
    completedDate: isoDateSchema.optional(),
    notes: z.string().trim().max(1500).default(''),
    downtimeHours: nonNegDecimalSchema.default('0.00'),
    totalCost: nonNegDecimalSchema.default('0.00'),
  })
  .strict();

const createFaultSchema = z
  .object({
    assetId: z.number().int().positive(),
    title: z.string().trim().min(3, 'Fault title is required').max(160),
    description: z.string().trim().min(3, 'Fault description is required').max(2000),
    severity: z.enum(faultSeverityValues).default('medium'),
    reportedDate: isoDateSchema.optional(),
    locationSummary: z.string().trim().max(240).default(''),
    photoUrl: safePhotoUrlSchema.default(''),
  })
  .strict();

const updateFaultSchema = z
  .object({
    title: z.string().trim().min(3).max(160).optional(),
    description: z.string().trim().min(3).max(2000).optional(),
    severity: z.enum(faultSeverityValues).optional(),
    status: z.enum(faultStatusValues).optional(),
    assignedTechnicianMembershipId: z.number().int().positive().nullable().optional(),
    resolutionNotes: z.string().trim().max(2000).optional(),
  })
  .strict();

const convertFaultSchema = z
  .object({
    title: z.string().trim().min(2).max(160).optional(),
    repairInstructions: z.string().trim().max(2000).default(''),
    priority: z.enum(workOrderPriorityValues).optional(),
    dueDate: isoDateSchema.optional(),
    assignedTechnicianMembershipId: z.number().int().positive().nullable().optional(),
    maintenanceManagerMembershipId: z.number().int().positive().nullable().optional(),
    markAssetInMaintenance: z.boolean().default(true),
  })
  .strict();

const createWorkOrderSchema = z
  .object({
    assetId: z.number().int().positive(),
    faultReportId: z.number().int().positive().nullable().optional(),
    scheduleId: z.number().int().positive().nullable().optional(),
    maintenanceType: z.enum(['corrective', 'preventive']).default('corrective'),
    title: z.string().trim().min(2).max(160),
    diagnosis: z.string().trim().max(2000).default(''),
    repairInstructions: z.string().trim().max(2000).default(''),
    priority: z.enum(workOrderPriorityValues).default('medium'),
    dueDate: isoDateSchema,
    assignedTechnicianMembershipId: z.number().int().positive().nullable().optional(),
    maintenanceManagerMembershipId: z.number().int().positive().nullable().optional(),
    markAssetInMaintenance: z.boolean().default(true),
  })
  .strict();

const updateWorkOrderSchema = z
  .object({
    title: z.string().trim().min(2).max(160).optional(),
    diagnosis: z.string().trim().max(2000).optional(),
    repairInstructions: z.string().trim().max(2000).optional(),
    priority: z.enum(workOrderPriorityValues).optional(),
    dueDate: isoDateSchema.optional(),
    status: z.enum(workOrderStatusValues).optional(),
    assignedTechnicianMembershipId: z.number().int().positive().nullable().optional(),
    maintenanceManagerMembershipId: z.number().int().positive().nullable().optional(),
    labourHours: nonNegDecimalSchema.optional(),
    labourCost: nonNegDecimalSchema.optional(),
    downtimeHours: nonNegDecimalSchema.optional(),
    completionNotes: z.string().trim().max(2000).optional(),
  })
  .strict();

const consumeWorkOrderPartSchema = z
  .object({
    sparePartId: z.number().int().positive(),
    quantity: z.number().int().min(1).max(10000),
    note: z.string().trim().max(300).default(''),
  })
  .strict();

const verifyWorkOrderSchema = z
  .object({
    completionNotes: z.string().trim().max(2000).optional(),
    assetStatusAfterRepair: z
      .enum(['active', 'in_use', 'in_maintenance', 'retired', 'disposed'])
      .default('active'),
    assetConditionAfterRepair: z
      .enum(['excellent', 'good', 'fair', 'poor', 'damaged'])
      .optional(),
  })
  .strict();

const createSparePartSchema = z
  .object({
    partCode: z
      .string()
      .trim()
      .min(2)
      .max(32)
      .regex(/^[A-Za-z0-9-]+$/, 'Part code must be alphanumeric or hyphens')
      .optional(),
    name: z.string().trim().min(2).max(160),
    description: z.string().trim().max(600).default(''),
    category: z.string().trim().max(80).default('General'),
    supplierName: z.string().trim().max(160).default(''),
    unit: z.string().trim().min(1).max(24).default('pcs'),
    unitCost: nonNegDecimalSchema.default('0.00'),
    quantityOnHand: z.number().int().min(0).max(1000000).default(0),
    minimumStockLevel: z.number().int().min(0).max(100000).default(5),
    storageLocation: z.string().trim().max(160).default(''),
  })
  .strict();

const updateSparePartSchema = z
  .object({
    name: z.string().trim().min(2).max(160).optional(),
    description: z.string().trim().max(600).optional(),
    category: z.string().trim().max(80).optional(),
    supplierName: z.string().trim().max(160).optional(),
    unit: z.string().trim().min(1).max(24).optional(),
    unitCost: nonNegDecimalSchema.optional(),
    minimumStockLevel: z.number().int().min(0).max(100000).optional(),
    storageLocation: z.string().trim().max(160).optional(),
  })
  .strict();

const stockAdjustSchema = z
  .object({
    transactionType: z.enum(['received', 'issued', 'adjustment']),
    quantity: z.number().int().refine((v) => v !== 0, 'Quantity change cannot be zero'),
    referenceNote: z.string().trim().max(300).default(''),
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
        error: `Permission denied: your role (${req.orgContext.role}) cannot perform this maintenance action.`,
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

export interface MaintenanceRouterDeps {
  requireAuthMiddleware: typeof requireAuth;
  requireOrgContextMiddleware: typeof requireOrgContext;
  requirePlanFeatureMiddleware: typeof requirePlanFeature;
  assertAssetInOrg: typeof assertAssetInOrg;
  assertCategoryInOrg: typeof assertCategoryInOrg;
  assertMembershipInOrg: typeof assertMembershipInOrg;
  recordAuditLog: typeof recordAuditLog;

  listSchedules: (organisationId: number) => Promise<
    Array<{
      schedule: typeof maintenanceSchedules.$inferSelect;
      assetCode: string | null;
      assetName: string | null;
      categoryName: string | null;
    }>
  >;
  createSchedule: (input: {
    organisationId: number;
    title: string;
    assetId: number | null;
    categoryId: number | null;
    frequency: string;
    intervalDays: number;
    nextDueDate: string;
    assignedTechnicianMembershipId: number | null;
    assignedTechnicianName: string;
    assignedTechnicianUserId: number | null;
    estimatedHours: string;
    instructions: string;
    status: string;
    createdByUserId: number;
    onAuditInTx?: (tx: any, created: typeof maintenanceSchedules.$inferSelect) => Promise<void>;
  }) => Promise<typeof maintenanceSchedules.$inferSelect>;
  getScheduleInOrg: (
    organisationId: number,
    scheduleId: number
  ) => Promise<typeof maintenanceSchedules.$inferSelect | null>;
  updateSchedule: (
    organisationId: number,
    scheduleId: number,
    updates: Record<string, unknown>,
    onAuditInTx?: (tx: any, updated: typeof maintenanceSchedules.$inferSelect) => Promise<void>
  ) => Promise<typeof maintenanceSchedules.$inferSelect | null>;
  completeScheduleCycle: (input: {
    organisationId: number;
    scheduleId: number;
    completedDate: string;
    nextDueDate: string;
    notes: string;
    downtimeHours: string;
    totalCost: string;
    actorUserId: number;
    actorName: string;
    actorMembershipId?: number | null;
    canManageAll?: boolean;
    onAuditInTx?: (tx: any, updated: typeof maintenanceSchedules.$inferSelect) => Promise<void>;
  }) => Promise<typeof maintenanceSchedules.$inferSelect | null>;

  listFaults: (organisationId: number) => Promise<
    Array<{
      fault: typeof faultReports.$inferSelect;
      assetCode: string | null;
      assetName: string | null;
      assetStatus: string | null;
      branchName: string | null;
      buildingName: string | null;
      departmentName: string | null;
    }>
  >;
  getFaultInOrg: (
    organisationId: number,
    faultId: number
  ) => Promise<typeof faultReports.$inferSelect | null>;
  createFault: (input: {
    organisationId: number;
    assetId: number;
    assetCode: string;
    assetName: string;
    title: string;
    description: string;
    severity: string;
    reportedDate: string;
    locationSummary: string;
    photoUrl: string;
    reportedByUserId: number;
    reportedByName: string;
    onAuditInTx?: (tx: any, created: typeof faultReports.$inferSelect) => Promise<void>;
  }) => Promise<typeof faultReports.$inferSelect>;
  updateFault: (input: {
    organisationId: number;
    faultId: number;
    updates: Record<string, unknown>;
    notifyUserId: number | null;
    actorName: string;
    onAuditInTx?: (tx: any, updated: typeof faultReports.$inferSelect) => Promise<void>;
  }) => Promise<typeof faultReports.$inferSelect | null>;
  convertFaultToWorkOrder: (input: {
    organisationId: number;
    faultId: number;
    title: string;
    repairInstructions: string;
    priority: string;
    dueDate: string;
    assignedTechnicianMembershipId: number | null;
    assignedTechnicianName: string;
    assignedTechnicianUserId: number | null;
    maintenanceManagerMembershipId: number | null;
    maintenanceManagerName: string;
    markAssetInMaintenance: boolean;
    actorUserId: number;
    actorName: string;
    onAuditInTx?: (
      tx: any,
      result: { workOrder: typeof workOrders.$inferSelect; fault: typeof faultReports.$inferSelect }
    ) => Promise<void>;
  }) => Promise<{
    workOrder: typeof workOrders.$inferSelect;
    fault: typeof faultReports.$inferSelect;
  }>;

  listWorkOrders: (organisationId: number) => Promise<
    Array<{
      workOrder: typeof workOrders.$inferSelect;
      assetCode: string | null;
      assetName: string | null;
      faultCode: string | null;
      scheduleCode: string | null;
    }>
  >;
  getWorkOrderDetail: (
    organisationId: number,
    workOrderId: number
  ) => Promise<{
    workOrder: typeof workOrders.$inferSelect;
    assetCode: string | null;
    assetName: string | null;
    faultCode: string | null;
    partsUsed: Array<
      typeof sparePartTransactions.$inferSelect & {
        partCode: string;
        partName: string;
        unit: string;
      }
    >;
  } | null>;
  createWorkOrder: (input: {
    organisationId: number;
    assetId: number;
    faultReportId: number | null;
    scheduleId: number | null;
    maintenanceType: string;
    title: string;
    diagnosis: string;
    repairInstructions: string;
    priority: string;
    dueDate: string;
    assignedTechnicianMembershipId: number | null;
    assignedTechnicianName: string;
    assignedTechnicianUserId: number | null;
    maintenanceManagerMembershipId: number | null;
    maintenanceManagerName: string;
    markAssetInMaintenance: boolean;
    actorUserId: number;
    actorName: string;
    onAuditInTx?: (tx: any, created: typeof workOrders.$inferSelect) => Promise<void>;
  }) => Promise<typeof workOrders.$inferSelect>;
  updateWorkOrder: (input: {
    organisationId: number;
    workOrderId: number;
    updates: Record<string, unknown>;
    actorUserId: number;
    actorName: string;
    actorMembershipId?: number | null;
    canManageAll?: boolean;
    onAuditInTx?: (tx: any, updated: typeof workOrders.$inferSelect) => Promise<void>;
  }) => Promise<typeof workOrders.$inferSelect | null>;
  consumeSparePartOnWorkOrder: (input: {
    organisationId: number;
    workOrderId: number;
    sparePartId: number;
    quantity: number;
    note: string;
    actorUserId: number;
    actorName: string;
    actorMembershipId?: number | null;
    canManageAll?: boolean;
    onAuditInTx?: (
      tx: any,
      result: {
        workOrder: typeof workOrders.$inferSelect;
        sparePart: typeof spareParts.$inferSelect;
        transaction: typeof sparePartTransactions.$inferSelect;
      }
    ) => Promise<void>;
  }) => Promise<{
    workOrder: typeof workOrders.$inferSelect;
    sparePart: typeof spareParts.$inferSelect;
    transaction: typeof sparePartTransactions.$inferSelect;
  }>;
  verifyAndCloseWorkOrder: (input: {
    organisationId: number;
    workOrderId: number;
    completionNotes?: string;
    assetStatusAfterRepair: string;
    assetConditionAfterRepair?: string;
    actorUserId: number;
    actorName: string;
    onAuditInTx?: (tx: any, closedWo: typeof workOrders.$inferSelect) => Promise<void>;
  }) => Promise<typeof workOrders.$inferSelect>;

  listTechnicians: (organisationId: number) => Promise<
    Array<{
      membership: typeof organisationMemberships.$inferSelect;
      workOrders: Array<typeof workOrders.$inferSelect>;
      schedules: Array<typeof maintenanceSchedules.$inferSelect>;
    }>
  >;

  listSpareParts: (organisationId: number) => Promise<Array<typeof spareParts.$inferSelect>>;
  getSparePartInOrg: (
    organisationId: number,
    partId: number
  ) => Promise<typeof spareParts.$inferSelect | null>;
  createSparePart: (input: {
    organisationId: number;
    partCode?: string;
    name: string;
    description: string;
    category: string;
    supplierName: string;
    unit: string;
    unitCost: string;
    quantityOnHand: number;
    minimumStockLevel: number;
    storageLocation: string;
    actorUserId: number;
    actorName: string;
    onAuditInTx?: (tx: any, created: typeof spareParts.$inferSelect) => Promise<void>;
  }) => Promise<typeof spareParts.$inferSelect>;
  updateSparePart: (
    organisationId: number,
    partId: number,
    updates: Record<string, unknown>,
    onAuditInTx?: (tx: any, updated: typeof spareParts.$inferSelect) => Promise<void>
  ) => Promise<typeof spareParts.$inferSelect | null>;
  adjustSparePartStock: (input: {
    organisationId: number;
    partId: number;
    transactionType: 'received' | 'issued' | 'adjustment';
    quantityDelta: number;
    referenceNote: string;
    actorUserId: number;
    actorName: string;
    onAuditInTx?: (
      tx: any,
      result: {
        sparePart: typeof spareParts.$inferSelect;
        transaction: typeof sparePartTransactions.$inferSelect;
      }
    ) => Promise<void>;
  }) => Promise<{
    sparePart: typeof spareParts.$inferSelect;
    transaction: typeof sparePartTransactions.$inferSelect;
  }>;
  listSparePartTransactions: (
    organisationId: number,
    partId: number
  ) => Promise<Array<typeof sparePartTransactions.$inferSelect>>;

  getAssetMaintenanceHistory: (organisationId: number, assetId: number) => Promise<{
    history: Array<typeof assetMaintenanceHistory.$inferSelect>;
    faults: Array<typeof faultReports.$inferSelect>;
    workOrders: Array<typeof workOrders.$inferSelect>;
    schedules: Array<typeof maintenanceSchedules.$inferSelect>;
  }>;

  getMaintenanceReportsData: (organisationId: number) => Promise<{
    assetsList: Array<typeof assets.$inferSelect>;
    schedulesList: Array<typeof maintenanceSchedules.$inferSelect>;
    faultsList: Array<typeof faultReports.$inferSelect>;
    workOrdersList: Array<typeof workOrders.$inferSelect>;
    partsList: Array<typeof spareParts.$inferSelect>;
    membersList: Array<typeof organisationMemberships.$inferSelect>;
  }>;

  listNotifications: (
    organisationId: number,
    userId: number,
    role: string
  ) => Promise<{
    persisted: Array<typeof notifications.$inferSelect>;
    schedules: Array<typeof maintenanceSchedules.$inferSelect>;
    workOrders: Array<typeof workOrders.$inferSelect>;
    lowStockParts: Array<typeof spareParts.$inferSelect>;
    assignments?: Array<typeof assetAssignments.$inferSelect>;
    transfers?: Array<typeof assetTransfers.$inferSelect>;
    findings?: Array<typeof auditFindings.$inferSelect>;
  }>;
  markNotificationRead: (
    organisationId: number,
    notificationId: number,
    userId: number,
    role: string
  ) => Promise<typeof notifications.$inferSelect | null>;
  markAllNotificationsRead: (organisationId: number, userId: number, role: string) => Promise<void>;
}

async function resolveAssetLocationLabel(organisationId: number, asset: typeof assets.$inferSelect) {
  const [br, bld, dept] = await Promise.all([
    asset.branchId
      ? db
          .select({ name: branches.name })
          .from(branches)
          .where(and(eq(branches.id, asset.branchId), eq(branches.organisationId, organisationId)))
          .limit(1)
      : Promise.resolve([]),
    asset.buildingId
      ? db
          .select({ name: buildings.name })
          .from(buildings)
          .where(and(eq(buildings.id, asset.buildingId), eq(buildings.organisationId, organisationId)))
          .limit(1)
      : Promise.resolve([]),
    asset.departmentId
      ? db
          .select({ name: departments.name })
          .from(departments)
          .where(and(eq(departments.id, asset.departmentId), eq(departments.organisationId, organisationId)))
          .limit(1)
      : Promise.resolve([]),
  ]);
  return (
    [
      br[0]?.name,
      bld[0]?.name,
      dept[0]?.name,
      asset.floor && `Floor ${asset.floor}`,
      asset.room && `Room ${asset.room}`,
    ]
      .filter(Boolean)
      .join(' / ') || 'Unassigned location'
  );
}

export const defaultMaintenanceDeps: MaintenanceRouterDeps = {
  requireAuthMiddleware: requireAuth,
  requireOrgContextMiddleware: requireOrgContext,
  requirePlanFeatureMiddleware: requirePlanFeature,
  assertAssetInOrg,
  assertCategoryInOrg,
  assertMembershipInOrg,
  recordAuditLog,

  async listSchedules(organisationId) {
    return db
      .select({
        schedule: maintenanceSchedules,
        assetCode: assets.assetCode,
        assetName: assets.name,
        categoryName: assetCategories.name,
      })
      .from(maintenanceSchedules)
      .leftJoin(
        assets,
        and(eq(maintenanceSchedules.assetId, assets.id), eq(assets.organisationId, organisationId))
      )
      .leftJoin(
        assetCategories,
        and(
          eq(maintenanceSchedules.categoryId, assetCategories.id),
          eq(assetCategories.organisationId, organisationId)
        )
      )
      .where(eq(maintenanceSchedules.organisationId, organisationId))
      .orderBy(maintenanceSchedules.nextDueDate);
  },

  async createSchedule(input) {
    return db.transaction(async (tx) => {
      const year = new Date().getFullYear();
      const scheduleCode = await generateNextScopedCode(tx, {
        organisationId: input.organisationId,
        counterKey: `schedule:${year}`,
        prefix: 'SCH',
        includeYear: true,
        padLength: 4,
      });

      const [created] = await tx
        .insert(maintenanceSchedules)
        .values({
          organisationId: input.organisationId,
          scheduleCode,
          title: input.title,
          assetId: input.assetId,
          categoryId: input.categoryId,
          frequency: input.frequency,
          intervalDays: input.intervalDays,
          nextDueDate: input.nextDueDate,
          assignedTechnicianMembershipId: input.assignedTechnicianMembershipId,
          assignedTechnicianName: input.assignedTechnicianName,
          estimatedHours: input.estimatedHours,
          instructions: input.instructions,
          status: input.status,
          createdByUserId: input.createdByUserId,
        })
        .returning();

      if (input.assignedTechnicianMembershipId) {
        await tx.insert(notifications).values({
          organisationId: input.organisationId,
          recipientUserId: input.assignedTechnicianUserId,
          recipientRole: input.assignedTechnicianUserId ? null : 'technician',
          category: 'task_assigned',
          title: `Preventive Schedule Assigned: ${created.scheduleCode}`,
          message: `"${created.title}" is scheduled next for ${created.nextDueDate}.`,
          entityType: 'schedule',
          entityId: String(created.id),
        });
      }

      if (input.onAuditInTx) {
        await input.onAuditInTx(tx, created);
      }

      return created;
    });
  },

  async getScheduleInOrg(organisationId, scheduleId) {
    const [row] = await db
      .select()
      .from(maintenanceSchedules)
      .where(
        and(
          eq(maintenanceSchedules.id, scheduleId),
          eq(maintenanceSchedules.organisationId, organisationId)
        )
      )
      .limit(1);
    return row ?? null;
  },

  async updateSchedule(organisationId, scheduleId, updates, onAuditInTx) {
    return db.transaction(async (tx) => {
      const [updated] = await tx
        .update(maintenanceSchedules)
        .set({ ...updates, updatedAt: new Date() })
        .where(
          and(
            eq(maintenanceSchedules.id, scheduleId),
            eq(maintenanceSchedules.organisationId, organisationId)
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

  async completeScheduleCycle(input) {
    return db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(maintenanceSchedules)
        .where(
          and(
            eq(maintenanceSchedules.id, input.scheduleId),
            eq(maintenanceSchedules.organisationId, input.organisationId)
          )
        )
        .for('update')
        .limit(1);

      if (!existing) return null;
      if (
        input.canManageAll === false &&
        (!existing.assignedTechnicianMembershipId ||
          existing.assignedTechnicianMembershipId !== input.actorMembershipId)
      ) {
        throw new TenantOwnershipError(
          403,
          'Permission denied: you can only complete maintenance schedules assigned to you.'
        );
      }
      if (existing.status !== 'active') {
        throw new TenantOwnershipError(
          409,
          `Only active maintenance schedules can be completed (current status: "${existing.status}").`
        );
      }
      if (existing.lastCompletedCycleDueDate && existing.lastCompletedCycleDueDate === existing.nextDueDate) {
        throw new TenantOwnershipError(
          409,
          'This maintenance schedule cycle has already been completed.'
        );
      }

      const [updated] = await tx
        .update(maintenanceSchedules)
        .set({
          lastCompletedDate: input.completedDate,
          lastCompletedCycleDueDate: existing.nextDueDate,
          nextDueDate: input.nextDueDate,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(maintenanceSchedules.id, input.scheduleId),
            eq(maintenanceSchedules.organisationId, input.organisationId)
          )
        )
        .returning();

      if (existing.assetId) {
        await tx.insert(assetMaintenanceHistory).values({
          organisationId: input.organisationId,
          assetId: existing.assetId,
          scheduleId: existing.id,
          maintenanceType: 'preventive',
          summary: `Completed scheduled maintenance "${existing.title}" (${existing.scheduleCode})${input.notes ? `: ${input.notes}` : ''}`,
          reportedByName: 'Preventive Schedule',
          assignedByName: existing.assignedTechnicianName || input.actorName,
          performedByName: input.actorName,
          approvedByName: input.actorName,
          downtimeHours: input.downtimeHours,
          totalCost: input.totalCost,
          statusAtEvent: 'completed',
        });

        await tx.insert(assetEvents).values({
          organisationId: input.organisationId,
          assetId: existing.assetId,
          eventType: 'maintenance_completed',
          summary: `Preventive maintenance (${existing.scheduleCode}) completed; next due ${input.nextDueDate}.`,
          actorUserId: input.actorUserId,
          actorName: input.actorName,
        });
      }

      await tx.insert(notifications).values({
        organisationId: input.organisationId,
        recipientRole: 'maintenance_manager',
        category: 'repair_completed',
        title: `Scheduled Maintenance Completed: ${existing.scheduleCode}`,
        message: `"${existing.title}" completed by ${input.actorName}. Next due ${input.nextDueDate}.`,
        entityType: 'schedule',
        entityId: String(existing.id),
      });

      if (input.onAuditInTx) {
        await input.onAuditInTx(tx, updated);
      }

      return updated;
    });
  },

  async listFaults(organisationId) {
    return db
      .select({
        fault: faultReports,
        assetCode: assets.assetCode,
        assetName: assets.name,
        assetStatus: assets.status,
        branchName: branches.name,
        buildingName: buildings.name,
        departmentName: departments.name,
      })
      .from(faultReports)
      .leftJoin(
        assets,
        and(eq(faultReports.assetId, assets.id), eq(assets.organisationId, organisationId))
      )
      .leftJoin(
        branches,
        and(eq(assets.branchId, branches.id), eq(branches.organisationId, organisationId))
      )
      .leftJoin(
        buildings,
        and(eq(assets.buildingId, buildings.id), eq(buildings.organisationId, organisationId))
      )
      .leftJoin(
        departments,
        and(eq(assets.departmentId, departments.id), eq(departments.organisationId, organisationId))
      )
      .where(eq(faultReports.organisationId, organisationId))
      .orderBy(desc(faultReports.createdAt));
  },

  async getFaultInOrg(organisationId, faultId) {
    const [row] = await db
      .select()
      .from(faultReports)
      .where(and(eq(faultReports.id, faultId), eq(faultReports.organisationId, organisationId)))
      .limit(1);
    return row ?? null;
  },

  async createFault(input) {
    return db.transaction(async (tx) => {
      const addedBytes = estimateAttachmentBytes(input.photoUrl);
      if (addedBytes > 0) {
        await enforceSubscriptionQuotaInTx(tx, {
          organisationId: input.organisationId,
          addedStorageBytes: addedBytes,
        });
      }
      const year = new Date().getFullYear();
      const faultCode = await generateNextScopedCode(tx, {
        organisationId: input.organisationId,
        counterKey: `fault:${year}`,
        prefix: 'FLT',
        includeYear: true,
        padLength: 4,
      });

      const [created] = await tx
        .insert(faultReports)
        .values({
          organisationId: input.organisationId,
          faultCode,
          assetId: input.assetId,
          title: input.title,
          description: input.description,
          severity: input.severity,
          reportedDate: input.reportedDate,
          locationSummary: input.locationSummary,
          photoUrl: input.photoUrl,
          status: 'reported',
          reportedByUserId: input.reportedByUserId,
          reportedByName: input.reportedByName,
        })
        .returning();

      await tx.insert(assetMaintenanceHistory).values({
        organisationId: input.organisationId,
        assetId: input.assetId,
        faultReportId: created.id,
        maintenanceType: 'fault',
        summary: `Fault ${created.faultCode} (${created.severity}) reported: ${created.title}`,
        reportedByName: input.reportedByName,
        statusAtEvent: 'reported',
      });

      await tx.insert(assetEvents).values({
        organisationId: input.organisationId,
        assetId: input.assetId,
        eventType: 'fault_reported',
        summary: `Fault ${created.faultCode} reported (${created.severity}): ${created.title}`,
        actorUserId: input.reportedByUserId,
        actorName: input.reportedByName,
      });

      await tx.insert(notifications).values({
        organisationId: input.organisationId,
        recipientRole: 'maintenance_manager',
        category: 'fault_reported',
        title: `New ${created.severity.toUpperCase()} Fault: ${created.faultCode}`,
        message: `${input.assetCode} (${input.assetName}) — ${created.title}`,
        entityType: 'fault',
        entityId: String(created.id),
      });

      if (input.onAuditInTx) {
        await input.onAuditInTx(tx, created);
      }

      return created;
    });
  },

  async updateFault(input) {
    return db.transaction(async (tx) => {
      const [updated] = await tx
        .update(faultReports)
        .set({ ...input.updates, updatedAt: new Date() })
        .where(
          and(
            eq(faultReports.id, input.faultId),
            eq(faultReports.organisationId, input.organisationId)
          )
        )
        .returning();
      if (!updated) return null;

      if (input.updates.assignedTechnicianMembershipId) {
        await tx.insert(notifications).values({
          organisationId: input.organisationId,
          recipientUserId: input.notifyUserId,
          recipientRole: input.notifyUserId ? null : 'technician',
          category: 'task_assigned',
          title: `Fault Assigned: ${updated.faultCode}`,
          message: `"${updated.title}" was assigned to ${updated.assignedTechnicianName || 'Technician'} by ${input.actorName}.`,
          entityType: 'fault',
          entityId: String(updated.id),
        });
      }

      if (input.onAuditInTx) {
        await input.onAuditInTx(tx, updated);
      }

      return updated;
    });
  },

  async convertFaultToWorkOrder(input) {
    return db.transaction(async (tx) => {
      const [fault] = await tx
        .select()
        .from(faultReports)
        .where(
          and(
            eq(faultReports.id, input.faultId),
            eq(faultReports.organisationId, input.organisationId)
          )
        )
        .for('update')
        .limit(1);

      if (!fault) {
        throw new TenantOwnershipError(404, 'Fault report not found.');
      }
      if (fault.status === 'closed') {
        throw new TenantOwnershipError(409, 'Cannot convert a closed fault report into a work order.');
      }

      const [existingActiveWo] = await tx
        .select({ id: workOrders.id, workOrderCode: workOrders.workOrderCode })
        .from(workOrders)
        .where(
          and(
            eq(workOrders.organisationId, input.organisationId),
            eq(workOrders.faultReportId, fault.id),
            inArray(workOrders.status, ['open', 'assigned', 'in_progress', 'pending_verification'])
          )
        )
        .limit(1);

      if (existingActiveWo) {
        throw new TenantOwnershipError(
          409,
          `An active work order (${existingActiveWo.workOrderCode}) already exists for this fault.`
        );
      }

      const year = new Date().getFullYear();
      const workOrderCode = await generateNextScopedCode(tx, {
        organisationId: input.organisationId,
        counterKey: `work_order:${year}`,
        prefix: 'WO',
        includeYear: true,
        padLength: 4,
      });

      const initialStatus = input.assignedTechnicianMembershipId ? 'assigned' : 'open';
      const [createdWo] = await tx
        .insert(workOrders)
        .values({
          organisationId: input.organisationId,
          workOrderCode,
          assetId: fault.assetId,
          faultReportId: fault.id,
          maintenanceType: 'corrective',
          title: input.title || fault.title,
          diagnosis: fault.description,
          repairInstructions: input.repairInstructions,
          priority: input.priority || fault.severity,
          dueDate: input.dueDate,
          status: initialStatus,
          assignedTechnicianMembershipId: input.assignedTechnicianMembershipId,
          assignedTechnicianName: input.assignedTechnicianName,
          maintenanceManagerMembershipId: input.maintenanceManagerMembershipId,
          maintenanceManagerName: input.maintenanceManagerName || input.actorName,
          createdByUserId: input.actorUserId,
          createdByName: input.actorName,
        })
        .returning();

      const [updatedFault] = await tx
        .update(faultReports)
        .set({
          status: input.assignedTechnicianMembershipId ? 'assigned' : 'reviewed',
          reviewedByUserId: input.actorUserId,
          reviewedByName: input.actorName,
          assignedTechnicianMembershipId: input.assignedTechnicianMembershipId ?? fault.assignedTechnicianMembershipId,
          assignedTechnicianName: input.assignedTechnicianName || fault.assignedTechnicianName,
          updatedAt: new Date(),
        })
        .where(and(eq(faultReports.id, fault.id), eq(faultReports.organisationId, input.organisationId)))
        .returning();

      if (input.markAssetInMaintenance) {
        await tx
          .update(assets)
          .set({ status: 'in_maintenance', updatedAt: new Date() })
          .where(and(eq(assets.id, fault.assetId), eq(assets.organisationId, input.organisationId)));

        await tx.insert(assetEvents).values({
          organisationId: input.organisationId,
          assetId: fault.assetId,
          eventType: 'status_changed',
          summary: `Work order ${createdWo.workOrderCode} opened from ${fault.faultCode}; asset placed in maintenance.`,
          actorUserId: input.actorUserId,
          actorName: input.actorName,
        });
      }

      await tx.insert(assetMaintenanceHistory).values({
        organisationId: input.organisationId,
        assetId: fault.assetId,
        workOrderId: createdWo.id,
        faultReportId: fault.id,
        maintenanceType: 'corrective',
        summary: `Work order ${createdWo.workOrderCode} created from fault ${fault.faultCode}`,
        reportedByName: fault.reportedByName,
        assignedByName: input.actorName,
        performedByName: input.assignedTechnicianName,
        statusAtEvent: initialStatus,
      });

      if (input.assignedTechnicianMembershipId) {
        await tx.insert(notifications).values({
          organisationId: input.organisationId,
          recipientUserId: input.assignedTechnicianUserId,
          recipientRole: input.assignedTechnicianUserId ? null : 'technician',
          category: 'task_assigned',
          title: `Work Order Assigned: ${createdWo.workOrderCode}`,
          message: `"${createdWo.title}" (Due ${createdWo.dueDate}) assigned to ${input.assignedTechnicianName}.`,
          entityType: 'work_order',
          entityId: String(createdWo.id),
        });
      }

      const out = { workOrder: createdWo, fault: updatedFault };
      if (input.onAuditInTx) {
        await input.onAuditInTx(tx, out);
      }

      return out;
    });
  },

  async listWorkOrders(organisationId) {
    return db
      .select({
        workOrder: workOrders,
        assetCode: assets.assetCode,
        assetName: assets.name,
        faultCode: faultReports.faultCode,
        scheduleCode: maintenanceSchedules.scheduleCode,
      })
      .from(workOrders)
      .leftJoin(
        assets,
        and(eq(workOrders.assetId, assets.id), eq(assets.organisationId, organisationId))
      )
      .leftJoin(
        faultReports,
        and(eq(workOrders.faultReportId, faultReports.id), eq(faultReports.organisationId, organisationId))
      )
      .leftJoin(
        maintenanceSchedules,
        and(
          eq(workOrders.scheduleId, maintenanceSchedules.id),
          eq(maintenanceSchedules.organisationId, organisationId)
        )
      )
      .where(eq(workOrders.organisationId, organisationId))
      .orderBy(desc(workOrders.createdAt));
  },

  async getWorkOrderDetail(organisationId, workOrderId) {
    const [row] = await db
      .select({
        workOrder: workOrders,
        assetCode: assets.assetCode,
        assetName: assets.name,
        faultCode: faultReports.faultCode,
      })
      .from(workOrders)
      .leftJoin(
        assets,
        and(eq(workOrders.assetId, assets.id), eq(assets.organisationId, organisationId))
      )
      .leftJoin(
        faultReports,
        and(eq(workOrders.faultReportId, faultReports.id), eq(faultReports.organisationId, organisationId))
      )
      .where(and(eq(workOrders.organisationId, organisationId), eq(workOrders.id, workOrderId)))
      .limit(1);

    if (!row) return null;

    const txRows = await db
      .select({
        tx: sparePartTransactions,
        partCode: spareParts.partCode,
        partName: spareParts.name,
        unit: spareParts.unit,
      })
      .from(sparePartTransactions)
      .innerJoin(
        spareParts,
        and(
          eq(sparePartTransactions.sparePartId, spareParts.id),
          eq(spareParts.organisationId, organisationId)
        )
      )
      .where(
        and(
          eq(sparePartTransactions.organisationId, organisationId),
          eq(sparePartTransactions.workOrderId, workOrderId)
        )
      )
      .orderBy(desc(sparePartTransactions.createdAt));

    return {
      ...row,
      partsUsed: txRows.map((r) => ({
        ...r.tx,
        partCode: r.partCode,
        partName: r.partName,
        unit: r.unit,
      })),
    };
  },

  async createWorkOrder(input) {
    return db.transaction(async (tx) => {
      const year = new Date().getFullYear();
      const workOrderCode = await generateNextScopedCode(tx, {
        organisationId: input.organisationId,
        counterKey: `work_order:${year}`,
        prefix: 'WO',
        includeYear: true,
        padLength: 4,
      });

      const initialStatus = input.assignedTechnicianMembershipId ? 'assigned' : 'open';
      const [created] = await tx
        .insert(workOrders)
        .values({
          organisationId: input.organisationId,
          workOrderCode,
          assetId: input.assetId,
          faultReportId: input.faultReportId,
          scheduleId: input.scheduleId,
          maintenanceType: input.maintenanceType,
          title: input.title,
          diagnosis: input.diagnosis,
          repairInstructions: input.repairInstructions,
          priority: input.priority,
          dueDate: input.dueDate,
          status: initialStatus,
          assignedTechnicianMembershipId: input.assignedTechnicianMembershipId,
          assignedTechnicianName: input.assignedTechnicianName,
          maintenanceManagerMembershipId: input.maintenanceManagerMembershipId,
          maintenanceManagerName: input.maintenanceManagerName || input.actorName,
          createdByUserId: input.actorUserId,
          createdByName: input.actorName,
        })
        .returning();

      if (input.markAssetInMaintenance) {
        await tx
          .update(assets)
          .set({ status: 'in_maintenance', updatedAt: new Date() })
          .where(and(eq(assets.id, input.assetId), eq(assets.organisationId, input.organisationId)));

        await tx.insert(assetEvents).values({
          organisationId: input.organisationId,
          assetId: input.assetId,
          eventType: 'status_changed',
          summary: `Work order ${created.workOrderCode} created; asset placed in maintenance.`,
          actorUserId: input.actorUserId,
          actorName: input.actorName,
        });
      }

      await tx.insert(assetMaintenanceHistory).values({
        organisationId: input.organisationId,
        assetId: input.assetId,
        workOrderId: created.id,
        faultReportId: input.faultReportId,
        scheduleId: input.scheduleId,
        maintenanceType: input.maintenanceType,
        summary: `Work order ${created.workOrderCode} opened: ${created.title}`,
        reportedByName: input.actorName,
        assignedByName: input.maintenanceManagerName || input.actorName,
        performedByName: input.assignedTechnicianName,
        statusAtEvent: initialStatus,
      });

      if (input.assignedTechnicianMembershipId) {
        await tx.insert(notifications).values({
          organisationId: input.organisationId,
          recipientUserId: input.assignedTechnicianUserId,
          recipientRole: input.assignedTechnicianUserId ? null : 'technician',
          category: 'task_assigned',
          title: `Work Order Assigned: ${created.workOrderCode}`,
          message: `"${created.title}" (Due ${created.dueDate}) assigned to ${input.assignedTechnicianName}.`,
          entityType: 'work_order',
          entityId: String(created.id),
        });
      }

      if (input.onAuditInTx) {
        await input.onAuditInTx(tx, created);
      }

      return created;
    });
  },

  async updateWorkOrder(input) {
    return db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(workOrders)
        .where(
          and(
            eq(workOrders.id, input.workOrderId),
            eq(workOrders.organisationId, input.organisationId)
          )
        )
        .for('update')
        .limit(1);

      if (!existing) return null;

      if (
        input.canManageAll === false &&
        (!existing.assignedTechnicianMembershipId ||
          existing.assignedTechnicianMembershipId !== input.actorMembershipId)
      ) {
        throw new TenantOwnershipError(
          403,
          'Permission denied: technicians may only update work orders assigned to them.'
        );
      }

      if (existing.status === 'closed' || existing.status === 'cancelled') {
        throw new TenantOwnershipError(
          409,
          `Work order ${existing.workOrderCode} is ${existing.status} and cannot be modified.`
        );
      }

      if (input.updates.status === 'closed') {
        throw new TenantOwnershipError(
          403,
          'Work orders cannot be closed directly via PATCH. Use POST /work-orders/:id/verify for supervisor verification and closure.'
        );
      }

      const nextStatus = typeof input.updates.status === 'string' ? input.updates.status : existing.status;
      if (typeof input.updates.status === 'string') {
        if (!canTransitionWorkOrderStatus(existing.status, input.updates.status)) {
          throw new TenantOwnershipError(
            409,
            `Cannot transition work order from "${existing.status}" to "${input.updates.status}".`
          );
        }
      }

      const nextLabourCost =
        input.updates.labourCost !== undefined
          ? Number(input.updates.labourCost)
          : Number(existing.labourCost);
      const currentPartsCost = Number(existing.partsCost);
      const nextTotalCost = (nextLabourCost + currentPartsCost).toFixed(2);

      const finalUpdates: Record<string, unknown> = {
        ...input.updates,
        totalCost: nextTotalCost,
        updatedAt: new Date(),
      };
      if (
        (nextStatus === 'completed' || nextStatus === 'pending_verification') &&
        !existing.completedAt
      ) {
        finalUpdates.completedAt = new Date();
      }

      const [updated] = await tx
        .update(workOrders)
        .set(finalUpdates)
        .where(
          and(
            eq(workOrders.id, input.workOrderId),
            eq(workOrders.organisationId, input.organisationId)
          )
        )
        .returning();

      if (existing.faultReportId) {
        if (nextStatus === 'in_progress') {
          await tx
            .update(faultReports)
            .set({ status: 'in_progress', updatedAt: new Date() })
            .where(
              and(
                eq(faultReports.id, existing.faultReportId),
                eq(faultReports.organisationId, input.organisationId)
              )
            );
        } else if (nextStatus === 'completed' || nextStatus === 'pending_verification') {
          await tx
            .update(faultReports)
            .set({
              status: 'resolved',
              resolutionNotes: updated.completionNotes || 'Repair work completed pending verification.',
              resolvedAt: new Date(),
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(faultReports.id, existing.faultReportId),
                eq(faultReports.organisationId, input.organisationId)
              )
            );
        }
      }

      if (nextStatus === 'completed' || nextStatus === 'pending_verification') {
        await tx.insert(notifications).values({
          organisationId: input.organisationId,
          recipientRole: 'maintenance_manager',
          category: 'repair_completed',
          title: `Work Order Ready for Verification: ${updated.workOrderCode}`,
          message: `${input.actorName} marked "${updated.title}" as ${nextStatus.replace('_', ' ')}.`,
          entityType: 'work_order',
          entityId: String(updated.id),
        });
      }

      if (
        input.updates.assignedTechnicianMembershipId &&
        input.updates.assignedTechnicianMembershipId !== existing.assignedTechnicianMembershipId
      ) {
        const [techMember] = await tx
          .select({ userId: organisationMemberships.userId })
          .from(organisationMemberships)
          .where(
            and(
              eq(organisationMemberships.id, Number(input.updates.assignedTechnicianMembershipId)),
              eq(organisationMemberships.organisationId, input.organisationId)
            )
          )
          .limit(1);
        const techUserId = techMember?.userId ?? null;
        await tx.insert(notifications).values({
          organisationId: input.organisationId,
          recipientUserId: techUserId,
          recipientRole: techUserId ? null : 'technician',
          category: 'task_assigned',
          title: `Work Order Reassigned: ${updated.workOrderCode}`,
          message: `"${updated.title}" assigned to ${updated.assignedTechnicianName || 'Technician'}.`,
          entityType: 'work_order',
          entityId: String(updated.id),
        });
      }

      if (input.onAuditInTx) {
        await input.onAuditInTx(tx, updated);
      }

      return updated;
    });
  },

  async consumeSparePartOnWorkOrder(input) {
    return db.transaction(async (tx) => {
      const [wo] = await tx
        .select()
        .from(workOrders)
        .where(
          and(
            eq(workOrders.id, input.workOrderId),
            eq(workOrders.organisationId, input.organisationId)
          )
        )
        .for('update')
        .limit(1);

      if (!wo) {
        throw new TenantOwnershipError(404, 'Work order not found.');
      }
      if (
        input.canManageAll === false &&
        (!wo.assignedTechnicianMembershipId ||
          wo.assignedTechnicianMembershipId !== input.actorMembershipId)
      ) {
        throw new TenantOwnershipError(
          403,
          'Permission denied: technicians may only issue spare parts to their assigned work orders.'
        );
      }

      const [part] = await tx
        .select()
        .from(spareParts)
        .where(
          and(
            eq(spareParts.id, input.sparePartId),
            eq(spareParts.organisationId, input.organisationId)
          )
        )
        .for('update')
        .limit(1);

      if (!part) {
        throw new TenantOwnershipError(404, 'Spare part not found.');
      }
      if (['completed', 'closed', 'cancelled'].includes(wo.status)) {
        throw new TenantOwnershipError(
          409,
          `Cannot issue spare parts to a ${wo.status} work order.`
        );
      }

      if (part.quantityOnHand < input.quantity) {
        throw new TenantOwnershipError(
          409,
          `Insufficient stock for "${part.name}" (${part.partCode}). Available: ${part.quantityOnHand} ${part.unit}.`
        );
      }

      const quantityBefore = part.quantityOnHand;
      const quantityAfter = quantityBefore - input.quantity;
      const unitCostNum = Number(part.unitCost) || 0;
      const lineTotal = unitCostNum * input.quantity;

      const [updatedPart] = await tx
        .update(spareParts)
        .set({
          quantityOnHand: quantityAfter,
          updatedAt: new Date(),
        })
        .where(and(eq(spareParts.id, part.id), eq(spareParts.organisationId, input.organisationId)))
        .returning();

      const [partTx] = await tx
        .insert(sparePartTransactions)
        .values({
          organisationId: input.organisationId,
          sparePartId: part.id,
          workOrderId: wo.id,
          transactionType: 'consumed',
          quantityDelta: -input.quantity,
          quantityBefore,
          quantityAfter,
          unitCost: unitCostNum.toFixed(2),
          totalCost: lineTotal.toFixed(2),
          referenceNote: input.note || `Consumed on work order ${wo.workOrderCode}`,
          performedByUserId: input.actorUserId,
          performedByName: input.actorName,
        })
        .returning();

      const newPartsCost = Number(wo.partsCost) + lineTotal;
      const newTotalCost = Number(wo.labourCost) + newPartsCost;

      const [updatedWo] = await tx
        .update(workOrders)
        .set({
          partsCost: newPartsCost.toFixed(2),
          totalCost: newTotalCost.toFixed(2),
          updatedAt: new Date(),
        })
        .where(and(eq(workOrders.id, wo.id), eq(workOrders.organisationId, input.organisationId)))
        .returning();

      if (quantityAfter <= updatedPart.minimumStockLevel) {
        await tx.insert(notifications).values({
          organisationId: input.organisationId,
          recipientRole: 'maintenance_manager',
          category: 'low_stock',
          title: `Low Spare Part Stock: ${updatedPart.partCode}`,
          message: `"${updatedPart.name}" is at ${quantityAfter} ${updatedPart.unit} (minimum: ${updatedPart.minimumStockLevel}).`,
          entityType: 'spare_part',
          entityId: String(updatedPart.id),
        });
      }

      const out = { workOrder: updatedWo, sparePart: updatedPart, transaction: partTx };
      if (input.onAuditInTx) {
        await input.onAuditInTx(tx, out);
      }

      return out;
    });
  },

  async verifyAndCloseWorkOrder(input) {
    return db.transaction(async (tx) => {
      const [wo] = await tx
        .select()
        .from(workOrders)
        .where(
          and(
            eq(workOrders.id, input.workOrderId),
            eq(workOrders.organisationId, input.organisationId)
          )
        )
        .for('update')
        .limit(1);

      if (!wo) {
        throw new TenantOwnershipError(404, 'Work order not found.');
      }
      if (wo.status === 'cancelled' || wo.status === 'closed') {
        throw new TenantOwnershipError(
          409,
          `Work order ${wo.workOrderCode} is already ${wo.status}.`
        );
      }
      if (!canTransitionWorkOrderStatus(wo.status, 'closed')) {
        throw new TenantOwnershipError(
          409,
          `Work order ${wo.workOrderCode} must be completed or pending verification before supervisor sign-off (current status: "${wo.status}").`
        );
      }
      if (wo.assignedTechnicianMembershipId !== null) {
        const [techMember] = await tx
          .select({ userId: organisationMemberships.userId })
          .from(organisationMemberships)
          .where(
            and(
              eq(organisationMemberships.id, wo.assignedTechnicianMembershipId),
              eq(organisationMemberships.organisationId, input.organisationId)
            )
          )
          .limit(1);
        if (techMember && techMember.userId === input.actorUserId) {
          throw new TenantOwnershipError(
            403,
            'Separation of duties: the technician assigned to a work order cannot verify and close it.'
          );
        }
      }

      const now = new Date();
      const [closedWo] = await tx
        .update(workOrders)
        .set({
          status: 'closed',
          completionNotes: input.completionNotes ?? wo.completionNotes,
          verifiedByUserId: input.actorUserId,
          verifiedByName: input.actorName,
          verifiedAt: now,
          completedAt: wo.completedAt ?? now,
          updatedAt: now,
        })
        .where(and(eq(workOrders.id, wo.id), eq(workOrders.organisationId, input.organisationId)))
        .returning();

      let reporterName = wo.createdByName;
      if (wo.faultReportId) {
        const [closedFault] = await tx
          .update(faultReports)
          .set({
            status: 'closed',
            resolutionNotes: closedWo.completionNotes || 'Verified and closed via work order.',
            resolvedAt: now,
            closedAt: now,
            updatedAt: now,
          })
          .where(
            and(
              eq(faultReports.id, wo.faultReportId),
              eq(faultReports.organisationId, input.organisationId)
            )
          )
          .returning();
        if (closedFault?.reportedByName) {
          reporterName = closedFault.reportedByName;
        }
      }

      const assetUpdate: Record<string, unknown> = {
        status: input.assetStatusAfterRepair,
        updatedAt: now,
      };
      if (input.assetConditionAfterRepair) {
        assetUpdate.condition = input.assetConditionAfterRepair;
      }

      await tx
        .update(assets)
        .set(assetUpdate)
        .where(and(eq(assets.id, wo.assetId), eq(assets.organisationId, input.organisationId)));

      await tx.insert(assetEvents).values({
        organisationId: input.organisationId,
        assetId: wo.assetId,
        eventType: 'maintenance_verified',
        summary: `Repair work order ${wo.workOrderCode} verified and closed by ${input.actorName}. Asset status set to "${input.assetStatusAfterRepair}".`,
        actorUserId: input.actorUserId,
        actorName: input.actorName,
      });

      await tx.insert(assetMaintenanceHistory).values({
        organisationId: input.organisationId,
        assetId: wo.assetId,
        workOrderId: wo.id,
        faultReportId: wo.faultReportId,
        scheduleId: wo.scheduleId,
        maintenanceType: wo.maintenanceType,
        summary: `Completed & verified ${wo.workOrderCode}: ${wo.title}${closedWo.completionNotes ? ` — ${closedWo.completionNotes}` : ''}`,
        reportedByName: reporterName,
        assignedByName: wo.maintenanceManagerName || wo.createdByName,
        performedByName: wo.assignedTechnicianName || input.actorName,
        approvedByName: input.actorName,
        downtimeHours: wo.downtimeHours,
        totalCost: wo.totalCost,
        statusAtEvent: 'closed',
      });

      await tx.insert(notifications).values({
        organisationId: input.organisationId,
        recipientRole: 'asset_manager',
        category: 'repair_completed',
        title: `Repair Verified & Closed: ${wo.workOrderCode}`,
        message: `"${wo.title}" signed off by ${input.actorName}. Total cost: ${wo.totalCost}, Downtime: ${wo.downtimeHours}h.`,
        entityType: 'work_order',
        entityId: String(wo.id),
      });

      if (input.onAuditInTx) {
        await input.onAuditInTx(tx, closedWo);
      }

      return closedWo;
    });
  },

  async listTechnicians(organisationId) {
    const [members, wos, scheds] = await Promise.all([
      db
        .select()
        .from(organisationMemberships)
        .where(
          and(
            eq(organisationMemberships.organisationId, organisationId),
            inArray(organisationMemberships.role, ['technician', 'maintenance_manager', 'ict_manager'])
          )
        )
        .orderBy(organisationMemberships.fullName),
      db
        .select()
        .from(workOrders)
        .where(eq(workOrders.organisationId, organisationId))
        .orderBy(desc(workOrders.createdAt)),
      db
        .select()
        .from(maintenanceSchedules)
        .where(eq(maintenanceSchedules.organisationId, organisationId))
        .orderBy(maintenanceSchedules.nextDueDate),
    ]);

    return members.map((m) => ({
      membership: m,
      workOrders: wos.filter((w) => w.assignedTechnicianMembershipId === m.id),
      schedules: scheds.filter((s) => s.assignedTechnicianMembershipId === m.id),
    }));
  },

  async listSpareParts(organisationId) {
    return db
      .select()
      .from(spareParts)
      .where(eq(spareParts.organisationId, organisationId))
      .orderBy(spareParts.name);
  },

  async getSparePartInOrg(organisationId, partId) {
    const [part] = await db
      .select()
      .from(spareParts)
      .where(and(eq(spareParts.id, partId), eq(spareParts.organisationId, organisationId)))
      .limit(1);
    return part ?? null;
  },

  async createSparePart(input) {
    return db.transaction(async (tx) => {
      const partCode =
        input.partCode?.trim().toUpperCase() ||
        (await generateNextScopedCode(tx, {
          organisationId: input.organisationId,
          counterKey: 'spare_part',
          prefix: 'PRT',
          includeYear: false,
          padLength: 4,
        }));

      const [created] = await tx
        .insert(spareParts)
        .values({
          organisationId: input.organisationId,
          partCode,
          name: input.name,
          description: input.description,
          category: input.category,
          supplierName: input.supplierName,
          unit: input.unit,
          unitCost: input.unitCost,
          quantityOnHand: input.quantityOnHand,
          minimumStockLevel: input.minimumStockLevel,
          storageLocation: input.storageLocation,
        })
        .returning();

      if (input.quantityOnHand > 0) {
        const total = (Number(input.unitCost) * input.quantityOnHand).toFixed(2);
        await tx.insert(sparePartTransactions).values({
          organisationId: input.organisationId,
          sparePartId: created.id,
          transactionType: 'received',
          quantityDelta: input.quantityOnHand,
          quantityBefore: 0,
          quantityAfter: input.quantityOnHand,
          unitCost: input.unitCost,
          totalCost: total,
          referenceNote: 'Initial spare part opening stock',
          performedByUserId: input.actorUserId,
          performedByName: input.actorName,
        });
      }

      if (created.quantityOnHand <= created.minimumStockLevel) {
        await tx.insert(notifications).values({
          organisationId: input.organisationId,
          recipientRole: 'maintenance_manager',
          category: 'low_stock',
          title: `Low Spare Part Stock: ${created.partCode}`,
          message: `"${created.name}" opened at ${created.quantityOnHand} ${created.unit} (minimum: ${created.minimumStockLevel}).`,
          entityType: 'spare_part',
          entityId: String(created.id),
        });
      }

      if (input.onAuditInTx) {
        await input.onAuditInTx(tx, created);
      }

      return created;
    });
  },

  async updateSparePart(organisationId, partId, updates, onAuditInTx) {
    return db.transaction(async (tx) => {
      const [updated] = await tx
        .update(spareParts)
        .set({ ...updates, updatedAt: new Date() })
        .where(and(eq(spareParts.id, partId), eq(spareParts.organisationId, organisationId)))
        .returning();
      if (!updated) return null;
      if (onAuditInTx) {
        await onAuditInTx(tx, updated);
      }
      return updated;
    });
  },

  async adjustSparePartStock(input) {
    return db.transaction(async (tx) => {
      const [part] = await tx
        .select()
        .from(spareParts)
        .where(and(eq(spareParts.id, input.partId), eq(spareParts.organisationId, input.organisationId)))
        .for('update')
        .limit(1);

      if (!part) {
        throw new TenantOwnershipError(404, 'Spare part not found.');
      }

      const quantityBefore = part.quantityOnHand;
      const quantityAfter = quantityBefore + input.quantityDelta;
      if (quantityAfter < 0) {
        throw new TenantOwnershipError(
          409,
          `Stock cannot drop below zero. Current stock: ${quantityBefore} ${part.unit}.`
        );
      }

      const [updatedPart] = await tx
        .update(spareParts)
        .set({ quantityOnHand: quantityAfter, updatedAt: new Date() })
        .where(and(eq(spareParts.id, part.id), eq(spareParts.organisationId, input.organisationId)))
        .returning();

      const unitCostNum = Number(part.unitCost) || 0;
      const total = (unitCostNum * Math.abs(input.quantityDelta)).toFixed(2);

      const [partTx] = await tx
        .insert(sparePartTransactions)
        .values({
          organisationId: input.organisationId,
          sparePartId: part.id,
          transactionType: input.transactionType,
          quantityDelta: input.quantityDelta,
          quantityBefore,
          quantityAfter,
          unitCost: unitCostNum.toFixed(2),
          totalCost: total,
          referenceNote: input.referenceNote,
          performedByUserId: input.actorUserId,
          performedByName: input.actorName,
        })
        .returning();

      if (quantityAfter <= updatedPart.minimumStockLevel) {
        await tx.insert(notifications).values({
          organisationId: input.organisationId,
          recipientRole: 'maintenance_manager',
          category: 'low_stock',
          title: `Low Spare Part Stock: ${updatedPart.partCode}`,
          message: `"${updatedPart.name}" is at ${quantityAfter} ${updatedPart.unit} (minimum: ${updatedPart.minimumStockLevel}).`,
          entityType: 'spare_part',
          entityId: String(updatedPart.id),
        });
      }

      const out = { sparePart: updatedPart, transaction: partTx };
      if (input.onAuditInTx) {
        await input.onAuditInTx(tx, out);
      }

      return out;
    });
  },

  async listSparePartTransactions(organisationId, partId) {
    return db
      .select()
      .from(sparePartTransactions)
      .where(
        and(
          eq(sparePartTransactions.organisationId, organisationId),
          eq(sparePartTransactions.sparePartId, partId)
        )
      )
      .orderBy(desc(sparePartTransactions.createdAt))
      .limit(100);
  },

  async getAssetMaintenanceHistory(organisationId, assetId) {
    const [history, faults, wos, schedules] = await Promise.all([
      db
        .select()
        .from(assetMaintenanceHistory)
        .where(
          and(
            eq(assetMaintenanceHistory.organisationId, organisationId),
            eq(assetMaintenanceHistory.assetId, assetId)
          )
        )
        .orderBy(desc(assetMaintenanceHistory.occurredAt)),
      db
        .select()
        .from(faultReports)
        .where(and(eq(faultReports.organisationId, organisationId), eq(faultReports.assetId, assetId)))
        .orderBy(desc(faultReports.createdAt)),
      db
        .select()
        .from(workOrders)
        .where(and(eq(workOrders.organisationId, organisationId), eq(workOrders.assetId, assetId)))
        .orderBy(desc(workOrders.createdAt)),
      db
        .select()
        .from(maintenanceSchedules)
        .where(
          and(
            eq(maintenanceSchedules.organisationId, organisationId),
            eq(maintenanceSchedules.assetId, assetId)
          )
        )
        .orderBy(maintenanceSchedules.nextDueDate),
    ]);
    return { history, faults, workOrders: wos, schedules };
  },

  async getMaintenanceReportsData(organisationId) {
    const [assetsList, schedulesList, faultsList, workOrdersList, partsList, membersList] =
      await Promise.all([
        db.select().from(assets).where(eq(assets.organisationId, organisationId)),
        db
          .select()
          .from(maintenanceSchedules)
          .where(eq(maintenanceSchedules.organisationId, organisationId)),
        db.select().from(faultReports).where(eq(faultReports.organisationId, organisationId)),
        db.select().from(workOrders).where(eq(workOrders.organisationId, organisationId)),
        db.select().from(spareParts).where(eq(spareParts.organisationId, organisationId)),
        db
          .select()
          .from(organisationMemberships)
          .where(eq(organisationMemberships.organisationId, organisationId)),
      ]);

    return { assetsList, schedulesList, faultsList, workOrdersList, partsList, membersList };
  },

  async listNotifications(organisationId, userId, role) {
    const isManagerOrAdmin =
      hasPermission(role, 'maintenance:manage') ||
      hasPermission(role, 'assignments:manage') ||
      hasPermission(role, 'org:update');
    const [persisted, schedules, wos, allParts, assignments, transfers, findings] =
      await Promise.all([
        db
          .select()
          .from(notifications)
          .where(
            and(
              eq(notifications.organisationId, organisationId),
              isManagerOrAdmin
                ? undefined
                : or(
                    eq(notifications.recipientUserId, userId),
                    eq(notifications.recipientRole, role)
                  )
            )
          )
          .orderBy(desc(notifications.createdAt))
          .limit(40),
        db
          .select()
          .from(maintenanceSchedules)
          .where(eq(maintenanceSchedules.organisationId, organisationId)),
        db.select().from(workOrders).where(eq(workOrders.organisationId, organisationId)),
        db.select().from(spareParts).where(eq(spareParts.organisationId, organisationId)),
        db
          .select()
          .from(assetAssignments)
          .where(
            and(
              eq(assetAssignments.organisationId, organisationId),
              eq(assetAssignments.status, 'active')
            )
          ),
        db
          .select()
          .from(assetTransfers)
          .where(
            and(
              eq(assetTransfers.organisationId, organisationId),
              inArray(assetTransfers.status, ['pending', 'approved', 'dispatched'])
            )
          ),
        db
          .select()
          .from(auditFindings)
          .where(
            and(
              eq(auditFindings.organisationId, organisationId),
              inArray(auditFindings.status, ['open', 'in_progress', 'resolved'])
            )
          ),
      ]);

    return {
      persisted,
      schedules,
      workOrders: wos,
      lowStockParts: allParts.filter((p) => p.quantityOnHand <= p.minimumStockLevel),
      assignments,
      transfers,
      findings,
    };
  },

  async markNotificationRead(organisationId, notificationId, userId, role) {
    const isManagerOrAdmin =
      hasPermission(role, 'maintenance:manage') || hasPermission(role, 'org:update');
    const [updated] = await db
      .update(notifications)
      .set({ isRead: true })
      .where(
        and(
          eq(notifications.id, notificationId),
          eq(notifications.organisationId, organisationId),
          isManagerOrAdmin
            ? undefined
            : or(
                eq(notifications.recipientUserId, userId),
                eq(notifications.recipientRole, role)
              )
        )
      )
      .returning();
    return updated ?? null;
  },

  async markAllNotificationsRead(organisationId, userId, role) {
    const isManagerOrAdmin = hasPermission(role, 'maintenance:manage') || hasPermission(role, 'org:update');
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(
        and(
          eq(notifications.organisationId, organisationId),
          eq(notifications.isRead, false),
          isManagerOrAdmin
            ? undefined
            : or(
                eq(notifications.recipientUserId, userId),
                eq(notifications.recipientRole, role)
              )
        )
      );
  },
};

export function createMaintenanceRouter(overrides: Partial<MaintenanceRouterDeps> = {}) {
  const deps: MaintenanceRouterDeps = { ...defaultMaintenanceDeps, ...overrides };
  const authGuard = deps.requireAuthMiddleware;
  const orgGuard = deps.requireOrgContextMiddleware;
  const featureGuard = deps.requirePlanFeatureMiddleware;
  const router = Router();

  // ========================
  // 1. Preventive Maintenance Schedules
  // ========================
  router.get(
    '/schedules',
    authGuard,
    orgGuard,
    requirePermission('maintenance:read'),
    async (req: AuthRequest, res: Response) => {
      try {
        const orgId = req.orgContext!.organisation.id;
        const rows = await deps.listSchedules(orgId);
        const today = getTodayIsoDate();
        const statusFilter = typeof req.query.status === 'string' ? req.query.status : '';
        const freqFilter = typeof req.query.frequency === 'string' ? req.query.frequency : '';

        const enriched = rows
          .filter((r) => (!statusFilter || r.schedule.status === statusFilter) && (!freqFilter || r.schedule.frequency === freqFilter))
          .map((r) => ({
            ...r,
            isOverdue: isMaintenanceOverdue(r.schedule.nextDueDate, r.schedule.status, today),
            isUpcoming: isUpcomingMaintenance(r.schedule.nextDueDate, r.schedule.status, 14, today),
          }));

        res.json({ schedules: enriched });
      } catch (error) {
        handleDomainError(res, error, 'Failed to load maintenance schedules.');
      }
    }
  );

  router.post(
    '/schedules',
    authGuard,
    orgGuard,
    requirePermission('maintenance:manage'),
    async (req: AuthRequest, res: Response) => {
      const parsed = createScheduleSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      if (!parsed.data.assetId && !parsed.data.categoryId) {
        res.status(400).json({ error: 'Select either a specific asset or an asset category for the schedule.' });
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
        if (parsed.data.categoryId) {
          await deps.assertCategoryInOrg(orgId, parsed.data.categoryId);
        }

        let techName = '';
        let techUserId: number | null = null;
        if (parsed.data.assignedTechnicianMembershipId) {
          const member = await deps.assertMembershipInOrg(
            orgId,
            parsed.data.assignedTechnicianMembershipId
          );
          if (!member || member.status !== 'active') {
            res.status(400).json({ error: 'Selected technician must be an active member of this organisation.' });
            return;
          }
          techName = member.fullName || member.invitedEmail;
          techUserId = member.userId ?? null;
        }

        const defaultDays =
          MAINTENANCE_FREQUENCIES.find((f) => f.value === parsed.data.frequency)?.defaultDays ?? 30;
        const intervalDays = parsed.data.intervalDays ?? defaultDays;

        let auditedInTx = false;
        const created = await deps.createSchedule({
          organisationId: orgId,
          title: parsed.data.title,
          assetId: parsed.data.assetId ?? null,
          categoryId: parsed.data.categoryId ?? null,
          frequency: parsed.data.frequency,
          intervalDays,
          nextDueDate: parsed.data.nextDueDate,
          assignedTechnicianMembershipId: parsed.data.assignedTechnicianMembershipId ?? null,
          assignedTechnicianName: techName,
          assignedTechnicianUserId: techUserId,
          estimatedHours: parsed.data.estimatedHours,
          instructions: parsed.data.instructions,
          status: parsed.data.status,
          createdByUserId: req.authUser!.id,
          onAuditInTx: async (tx, row) => {
            await deps.recordAuditLog(
              {
                organisationId: orgId,
                actorUserId: req.authUser!.id,
                actorEmail: req.authUser!.email,
                action: 'maintenance.schedule_created',
                entityType: 'maintenance_schedule',
                entityId: String(row.id),
                summary: `Created ${row.frequency} preventive schedule ${row.scheduleCode} ("${row.title}")`,
              },
              tx
            );
            auditedInTx = true;
          },
        });

        if (!auditedInTx) {
          await deps.recordAuditLog({
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'maintenance.schedule_created',
            entityType: 'maintenance_schedule',
            entityId: String(created.id),
            summary: `Created ${created.frequency} preventive schedule ${created.scheduleCode} ("${created.title}")`,
          });
        }

        res.status(201).json({ schedule: created });
      } catch (error) {
        handleDomainError(res, error, 'Failed to create maintenance schedule.');
      }
    }
  );

  router.patch(
    '/schedules/:id',
    authGuard,
    orgGuard,
    requirePermission('maintenance:manage'),
    async (req: AuthRequest, res: Response) => {
      const scheduleId = Number(req.params.id);
      if (!Number.isInteger(scheduleId) || scheduleId <= 0) {
        res.status(400).json({ error: 'Invalid schedule ID.' });
        return;
      }

      const parsed = updateScheduleSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      try {
        const orgId = req.orgContext!.organisation.id;
        const existing = await deps.getScheduleInOrg(orgId, scheduleId);
        if (!existing) {
          res.status(404).json({ error: 'Maintenance schedule not found.' });
          return;
        }

        const updates: Record<string, unknown> = { ...parsed.data };

        if (parsed.data.assetId !== undefined && parsed.data.assetId !== null) {
          const asset = await deps.assertAssetInOrg(orgId, parsed.data.assetId);
          if (!asset) {
            res.status(404).json({ error: 'Selected asset not found.' });
            return;
          }
        }
        if (parsed.data.categoryId !== undefined && parsed.data.categoryId !== null) {
          await deps.assertCategoryInOrg(orgId, parsed.data.categoryId);
        }
        if (parsed.data.assignedTechnicianMembershipId !== undefined) {
          if (parsed.data.assignedTechnicianMembershipId === null) {
            updates.assignedTechnicianName = '';
          } else {
            const member = await deps.assertMembershipInOrg(
              orgId,
              parsed.data.assignedTechnicianMembershipId
            );
            if (!member || member.status !== 'active') {
              res.status(400).json({ error: 'Selected technician must be an active member of this organisation.' });
              return;
            }
            updates.assignedTechnicianName = member.fullName || member.invitedEmail;
          }
        }

        let auditedInTx = false;
        const updated = await deps.updateSchedule(orgId, scheduleId, updates, async (tx) => {
          await deps.recordAuditLog(
            {
              organisationId: orgId,
              actorUserId: req.authUser!.id,
              actorEmail: req.authUser!.email,
              action: 'maintenance.schedule_updated',
              entityType: 'maintenance_schedule',
              entityId: String(scheduleId),
              summary: `Updated preventive schedule ${existing.scheduleCode}`,
            },
            tx
          );
          auditedInTx = true;
        });

        if (!auditedInTx) {
          await deps.recordAuditLog({
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'maintenance.schedule_updated',
            entityType: 'maintenance_schedule',
            entityId: String(scheduleId),
            summary: `Updated preventive schedule ${existing.scheduleCode}`,
          });
        }

        res.json({ schedule: updated });
      } catch (error) {
        handleDomainError(res, error, 'Failed to update maintenance schedule.');
      }
    }
  );

  router.post(
    '/schedules/:id/complete',
    authGuard,
    orgGuard,
    requireAnyPermission(['maintenance:execute', 'maintenance:manage']),
    async (req: AuthRequest, res: Response) => {
      const scheduleId = Number(req.params.id);
      if (!Number.isInteger(scheduleId) || scheduleId <= 0) {
        res.status(400).json({ error: 'Invalid schedule ID.' });
        return;
      }

      const parsed = completeScheduleSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      try {
        const orgId = req.orgContext!.organisation.id;
        const existing = await deps.getScheduleInOrg(orgId, scheduleId);
        if (!existing) {
          res.status(404).json({ error: 'Maintenance schedule not found.' });
          return;
        }
        const canManageAll = hasPermission(req.orgContext!.role, 'maintenance:manage');
        if (
          !canManageAll &&
          (!existing.assignedTechnicianMembershipId ||
            existing.assignedTechnicianMembershipId !== req.orgContext!.membershipId)
        ) {
          res.status(403).json({
            error: 'Permission denied: you can only complete maintenance schedules assigned to you.',
          });
          return;
        }
        if (existing.status !== 'active') {
          res.status(409).json({
            error: `Only active maintenance schedules can be completed (current status: "${existing.status}").`,
          });
          return;
        }
        if (existing.lastCompletedCycleDueDate && existing.lastCompletedCycleDueDate === existing.nextDueDate) {
          res.status(409).json({
            error: 'This maintenance schedule cycle has already been completed.',
          });
          return;
        }

        const completedDate = parsed.data.completedDate || getTodayIsoDate();
        const nextDueDate = computeNextDueDate(
          completedDate,
          existing.frequency,
          existing.intervalDays
        );

        let auditedInTx = false;
        const updated = await deps.completeScheduleCycle({
          organisationId: orgId,
          scheduleId,
          completedDate,
          nextDueDate,
          notes: parsed.data.notes,
          downtimeHours: parsed.data.downtimeHours,
          totalCost: parsed.data.totalCost,
          actorUserId: req.authUser!.id,
          actorName: req.authUser!.fullName || req.authUser!.email,
          actorMembershipId: req.orgContext!.membershipId,
          canManageAll,
          onAuditInTx: async (tx) => {
            await deps.recordAuditLog(
              {
                organisationId: orgId,
                actorUserId: req.authUser!.id,
                actorEmail: req.authUser!.email,
                action: 'maintenance.schedule_completed',
                entityType: 'maintenance_schedule',
                entityId: String(scheduleId),
                summary: `Completed cycle for ${existing.scheduleCode}; next due ${nextDueDate}`,
              },
              tx
            );
            auditedInTx = true;
          },
        });

        if (!auditedInTx) {
          await deps.recordAuditLog({
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'maintenance.schedule_completed',
            entityType: 'maintenance_schedule',
            entityId: String(scheduleId),
            summary: `Completed cycle for ${existing.scheduleCode}; next due ${nextDueDate}`,
          });
        }

        res.json({ schedule: updated });
      } catch (error) {
        handleDomainError(res, error, 'Failed to record maintenance completion.');
      }
    }
  );

  // ========================
  // 2. Fault Reporting
  // ========================
  router.get(
    '/faults',
    authGuard,
    orgGuard,
    requirePermission('faults:read'),
    async (req: AuthRequest, res: Response) => {
      try {
        const orgId = req.orgContext!.organisation.id;
        const rows = await deps.listFaults(orgId);
        const statusFilter = typeof req.query.status === 'string' ? req.query.status : '';
        const severityFilter = typeof req.query.severity === 'string' ? req.query.severity : '';
        const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

        const filtered = rows.filter((r) => {
          if (statusFilter && r.fault.status !== statusFilter) return false;
          if (severityFilter && r.fault.severity !== severityFilter) return false;
          if (search) {
            const hay = `${r.fault.faultCode} ${r.fault.title} ${r.assetCode || ''} ${r.assetName || ''}`.toLowerCase();
            if (!hay.includes(search)) return false;
          }
          return true;
        });

        res.json({ faults: filtered });
      } catch (error) {
        handleDomainError(res, error, 'Failed to load fault reports.');
      }
    }
  );

  router.post(
    '/faults',
    authGuard,
    orgGuard,
    requirePermission('faults:create'),
    async (req: AuthRequest, res: Response) => {
      const parsed = createFaultSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      try {
        const orgId = req.orgContext!.organisation.id;
        const asset = await deps.assertAssetInOrg(orgId, parsed.data.assetId);
        if (!asset) {
          res.status(404).json({ error: 'Selected asset not found.' });
          return;
        }

        const locationSummary =
          parsed.data.locationSummary.trim() ||
          (await resolveAssetLocationLabel(orgId, asset));

        let auditedInTx = false;
        const created = await deps.createFault({
          organisationId: orgId,
          assetId: asset.id,
          assetCode: asset.assetCode,
          assetName: asset.name,
          title: parsed.data.title,
          description: parsed.data.description,
          severity: parsed.data.severity,
          reportedDate: parsed.data.reportedDate || getTodayIsoDate(),
          locationSummary,
          photoUrl: parsed.data.photoUrl,
          reportedByUserId: req.authUser!.id,
          reportedByName: req.authUser!.fullName || req.authUser!.email,
          onAuditInTx: async (tx, row) => {
            await deps.recordAuditLog(
              {
                organisationId: orgId,
                actorUserId: req.authUser!.id,
                actorEmail: req.authUser!.email,
                action: 'fault.reported',
                entityType: 'fault_report',
                entityId: String(row.id),
                summary: `Reported ${row.severity} fault ${row.faultCode} on ${asset.assetCode}: ${row.title}`,
              },
              tx
            );
            auditedInTx = true;
          },
        });

        if (!auditedInTx) {
          await deps.recordAuditLog({
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'fault.reported',
            entityType: 'fault_report',
            entityId: String(created.id),
            summary: `Reported ${created.severity} fault ${created.faultCode} on ${asset.assetCode}: ${created.title}`,
          });
        }

        res.status(201).json({ fault: created });
      } catch (error) {
        handleDomainError(res, error, 'Failed to submit fault report.');
      }
    }
  );

  router.patch(
    '/faults/:id',
    authGuard,
    orgGuard,
    requirePermission('faults:manage'),
    async (req: AuthRequest, res: Response) => {
      const faultId = Number(req.params.id);
      if (!Number.isInteger(faultId) || faultId <= 0) {
        res.status(400).json({ error: 'Invalid fault report ID.' });
        return;
      }

      const parsed = updateFaultSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      try {
        const orgId = req.orgContext!.organisation.id;
        const existing = await deps.getFaultInOrg(orgId, faultId);
        if (!existing) {
          res.status(404).json({ error: 'Fault report not found.' });
          return;
        }
        if (existing.status === 'closed') {
          res.status(409).json({
            error: `Fault ${existing.faultCode} is already closed and cannot be altered.`,
          });
          return;
        }
        if (parsed.data.status !== undefined) {
          const allowedFaultTransitions: Record<string, string[]> = {
            reported: ['reported', 'reviewed', 'assigned', 'in_progress', 'resolved'],
            reviewed: ['reviewed', 'assigned', 'in_progress', 'resolved'],
            assigned: ['assigned', 'in_progress', 'resolved'],
            in_progress: ['in_progress', 'resolved'],
            resolved: ['resolved', 'closed', 'in_progress'],
          };
          const allowedNext = allowedFaultTransitions[existing.status] || [];
          if (!allowedNext.includes(parsed.data.status)) {
            res.status(409).json({
              error:
                parsed.data.status === 'closed'
                  ? 'Fault report must be resolved before it can be closed.'
                  : `Cannot transition fault report from "${existing.status}" to "${parsed.data.status}".`,
            });
            return;
          }
          if (
            parsed.data.status === 'closed' &&
            existing.reportedByUserId !== null &&
            existing.reportedByUserId === req.authUser!.id
          ) {
            res.status(403).json({
              error: 'Separation of duties: fault reporter cannot self-close their own fault report.',
            });
            return;
          }
        }

        const updates: Record<string, unknown> = { ...parsed.data };
        let notifyUserId: number | null = null;

        if (parsed.data.assignedTechnicianMembershipId !== undefined) {
          if (parsed.data.assignedTechnicianMembershipId === null) {
            updates.assignedTechnicianName = '';
          } else {
            const member = await deps.assertMembershipInOrg(
              orgId,
              parsed.data.assignedTechnicianMembershipId
            );
            if (!member || member.status !== 'active') {
              res.status(400).json({ error: 'Selected technician must be an active member of this organisation.' });
              return;
            }
            updates.assignedTechnicianName = member.fullName || member.invitedEmail;
            notifyUserId = member.userId ?? null;
            if (!parsed.data.status && existing.status === 'reported') {
              updates.status = 'assigned';
            }
          }
        }

        if (parsed.data.status === 'reviewed' && !existing.reviewedByUserId) {
          updates.reviewedByUserId = req.authUser!.id;
          updates.reviewedByName = req.authUser!.fullName || req.authUser!.email;
        }
        if (parsed.data.status === 'resolved' && !existing.resolvedAt) {
          updates.resolvedAt = new Date();
        }
        if (parsed.data.status === 'closed' && !existing.closedAt) {
          updates.closedAt = new Date();
        }

        let auditedInTx = false;
        const updated = await deps.updateFault({
          organisationId: orgId,
          faultId,
          updates,
          notifyUserId,
          actorName: req.authUser!.fullName || req.authUser!.email,
          onAuditInTx: async (tx, row) => {
            await deps.recordAuditLog(
              {
                organisationId: orgId,
                actorUserId: req.authUser!.id,
                actorEmail: req.authUser!.email,
                action: 'fault.updated',
                entityType: 'fault_report',
                entityId: String(faultId),
                summary: `Updated fault ${existing.faultCode} (${row.status})`,
              },
              tx
            );
            auditedInTx = true;
          },
        });

        if (!auditedInTx) {
          await deps.recordAuditLog({
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'fault.updated',
            entityType: 'fault_report',
            entityId: String(faultId),
            summary: `Updated fault ${existing.faultCode} (${updated?.status})`,
          });
        }

        res.json({ fault: updated });
      } catch (error) {
        handleDomainError(res, error, 'Failed to update fault report.');
      }
    }
  );

  router.post(
    '/faults/:id/convert-to-work-order',
    authGuard,
    orgGuard,
    requirePermission('maintenance:manage'),
    async (req: AuthRequest, res: Response) => {
      const faultId = Number(req.params.id);
      if (!Number.isInteger(faultId) || faultId <= 0) {
        res.status(400).json({ error: 'Invalid fault report ID.' });
        return;
      }

      const parsed = convertFaultSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      try {
        const orgId = req.orgContext!.organisation.id;
        const fault = await deps.getFaultInOrg(orgId, faultId);
        if (!fault) {
          res.status(404).json({ error: 'Fault report not found.' });
          return;
        }

        let techName = fault.assignedTechnicianName || '';
        let techUserId: number | null = null;
        const techMembershipId =
          parsed.data.assignedTechnicianMembershipId !== undefined
            ? parsed.data.assignedTechnicianMembershipId
            : fault.assignedTechnicianMembershipId;

        if (techMembershipId) {
          const member = await deps.assertMembershipInOrg(orgId, techMembershipId);
          if (!member || member.status !== 'active') {
            res.status(400).json({ error: 'Selected technician must be an active member of this organisation.' });
            return;
          }
          techName = member.fullName || member.invitedEmail;
          techUserId = member.userId ?? null;
        }

        let managerName = '';
        if (parsed.data.maintenanceManagerMembershipId) {
          const mgr = await deps.assertMembershipInOrg(
            orgId,
            parsed.data.maintenanceManagerMembershipId
          );
          if (!mgr || mgr.status !== 'active') {
            res.status(400).json({ error: 'Selected maintenance manager must be an active member.' });
            return;
          }
          managerName = mgr.fullName || mgr.invitedEmail;
        }

        const dueDate =
          parsed.data.dueDate || computeNextDueDate(getTodayIsoDate(), 'weekly', 7);

        let auditedInTx = false;
        const result = await deps.convertFaultToWorkOrder({
          organisationId: orgId,
          faultId,
          title: parsed.data.title || fault.title,
          repairInstructions: parsed.data.repairInstructions,
          priority: parsed.data.priority || fault.severity,
          dueDate,
          assignedTechnicianMembershipId: techMembershipId ?? null,
          assignedTechnicianName: techName,
          assignedTechnicianUserId: techUserId,
          maintenanceManagerMembershipId: parsed.data.maintenanceManagerMembershipId ?? null,
          maintenanceManagerName: managerName,
          markAssetInMaintenance: parsed.data.markAssetInMaintenance,
          actorUserId: req.authUser!.id,
          actorName: req.authUser!.fullName || req.authUser!.email,
          onAuditInTx: async (tx, conv) => {
            await deps.recordAuditLog(
              {
                organisationId: orgId,
                actorUserId: req.authUser!.id,
                actorEmail: req.authUser!.email,
                action: 'work_order.converted_from_fault',
                entityType: 'work_order',
                entityId: String(conv.workOrder.id),
                summary: `Converted fault ${fault.faultCode} into work order ${conv.workOrder.workOrderCode}`,
              },
              tx
            );
            auditedInTx = true;
          },
        });

        if (!auditedInTx) {
          await deps.recordAuditLog({
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'work_order.converted_from_fault',
            entityType: 'work_order',
            entityId: String(result.workOrder.id),
            summary: `Converted fault ${fault.faultCode} into work order ${result.workOrder.workOrderCode}`,
          });
        }

        res.status(201).json(result);
      } catch (error) {
        handleDomainError(res, error, 'Failed to convert fault into work order.');
      }
    }
  );

  // ========================
  // 3. Work Orders & Repairs
  // ========================
  router.get(
    '/work-orders',
    authGuard,
    orgGuard,
    requirePermission('maintenance:read'),
    async (req: AuthRequest, res: Response) => {
      try {
        const orgId = req.orgContext!.organisation.id;
        const rows = await deps.listWorkOrders(orgId);
        const today = getTodayIsoDate();
        const statusFilter = typeof req.query.status === 'string' ? req.query.status : '';
        const priorityFilter = typeof req.query.priority === 'string' ? req.query.priority : '';
        const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

        const enriched = rows
          .filter((r) => {
            if (statusFilter && r.workOrder.status !== statusFilter) return false;
            if (priorityFilter && r.workOrder.priority !== priorityFilter) return false;
            if (search) {
              const hay = `${r.workOrder.workOrderCode} ${r.workOrder.title} ${r.assetCode || ''} ${r.assetName || ''} ${r.workOrder.assignedTechnicianName}`.toLowerCase();
              if (!hay.includes(search)) return false;
            }
            return true;
          })
          .map((r) => ({
            ...r,
            isOverdue: isMaintenanceOverdue(r.workOrder.dueDate, r.workOrder.status, today),
          }));

        res.json({ workOrders: enriched });
      } catch (error) {
        handleDomainError(res, error, 'Failed to load work orders.');
      }
    }
  );

  router.get(
    '/work-orders/:id',
    authGuard,
    orgGuard,
    requirePermission('maintenance:read'),
    async (req: AuthRequest, res: Response) => {
      const workOrderId = Number(req.params.id);
      if (!Number.isInteger(workOrderId) || workOrderId <= 0) {
        res.status(400).json({ error: 'Invalid work order ID.' });
        return;
      }

      try {
        const orgId = req.orgContext!.organisation.id;
        const detail = await deps.getWorkOrderDetail(orgId, workOrderId);
        if (!detail) {
          res.status(404).json({ error: 'Work order not found.' });
          return;
        }
        res.json(detail);
      } catch (error) {
        handleDomainError(res, error, 'Failed to load work order details.');
      }
    }
  );

  router.post(
    '/work-orders',
    authGuard,
    orgGuard,
    requirePermission('maintenance:manage'),
    async (req: AuthRequest, res: Response) => {
      const parsed = createWorkOrderSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      try {
        const orgId = req.orgContext!.organisation.id;
        const asset = await deps.assertAssetInOrg(orgId, parsed.data.assetId);
        if (!asset) {
          res.status(404).json({ error: 'Selected asset not found.' });
          return;
        }

        if (parsed.data.faultReportId) {
          const fault = await deps.getFaultInOrg(orgId, parsed.data.faultReportId);
          if (!fault) {
            res.status(404).json({ error: 'Referenced fault report not found.' });
            return;
          }
        }

        if (parsed.data.scheduleId) {
          const sched = await deps.getScheduleInOrg(orgId, parsed.data.scheduleId);
          if (!sched) {
            res.status(404).json({ error: 'Referenced maintenance schedule not found.' });
            return;
          }
        }

        let techName = '';
        let techUserId: number | null = null;
        if (parsed.data.assignedTechnicianMembershipId) {
          const member = await deps.assertMembershipInOrg(
            orgId,
            parsed.data.assignedTechnicianMembershipId
          );
          if (!member || member.status !== 'active') {
            res.status(400).json({ error: 'Selected technician must be an active member of this organisation.' });
            return;
          }
          techName = member.fullName || member.invitedEmail;
          techUserId = member.userId ?? null;
        }

        let mgrName = '';
        if (parsed.data.maintenanceManagerMembershipId) {
          const mgr = await deps.assertMembershipInOrg(
            orgId,
            parsed.data.maintenanceManagerMembershipId
          );
          if (!mgr || mgr.status !== 'active') {
            res.status(400).json({ error: 'Selected maintenance manager must be an active member.' });
            return;
          }
          mgrName = mgr.fullName || mgr.invitedEmail;
        }

        let auditedInTx = false;
        const created = await deps.createWorkOrder({
          organisationId: orgId,
          assetId: asset.id,
          faultReportId: parsed.data.faultReportId ?? null,
          scheduleId: parsed.data.scheduleId ?? null,
          maintenanceType: parsed.data.maintenanceType,
          title: parsed.data.title,
          diagnosis: parsed.data.diagnosis,
          repairInstructions: parsed.data.repairInstructions,
          priority: parsed.data.priority,
          dueDate: parsed.data.dueDate,
          assignedTechnicianMembershipId: parsed.data.assignedTechnicianMembershipId ?? null,
          assignedTechnicianName: techName,
          assignedTechnicianUserId: techUserId,
          maintenanceManagerMembershipId: parsed.data.maintenanceManagerMembershipId ?? null,
          maintenanceManagerName: mgrName,
          markAssetInMaintenance: parsed.data.markAssetInMaintenance,
          actorUserId: req.authUser!.id,
          actorName: req.authUser!.fullName || req.authUser!.email,
          onAuditInTx: async (tx, row) => {
            await deps.recordAuditLog(
              {
                organisationId: orgId,
                actorUserId: req.authUser!.id,
                actorEmail: req.authUser!.email,
                action: 'work_order.created',
                entityType: 'work_order',
                entityId: String(row.id),
                summary: `Created work order ${row.workOrderCode} on ${asset.assetCode}`,
              },
              tx
            );
            auditedInTx = true;
          },
        });

        if (!auditedInTx) {
          await deps.recordAuditLog({
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'work_order.created',
            entityType: 'work_order',
            entityId: String(created.id),
            summary: `Created work order ${created.workOrderCode} on ${asset.assetCode}`,
          });
        }

        res.status(201).json({ workOrder: created });
      } catch (error) {
        handleDomainError(res, error, 'Failed to create work order.');
      }
    }
  );

  router.patch(
    '/work-orders/:id',
    authGuard,
    orgGuard,
    requireAnyPermission(['maintenance:execute', 'maintenance:manage']),
    async (req: AuthRequest, res: Response) => {
      const workOrderId = Number(req.params.id);
      if (!Number.isInteger(workOrderId) || workOrderId <= 0) {
        res.status(400).json({ error: 'Invalid work order ID.' });
        return;
      }

      if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
        const disallowedRaw = getDisallowedWorkOrderFieldsForRole(
          req.orgContext!.role,
          Object.keys(req.body)
        );
        if (disallowedRaw.length > 0) {
          res.status(403).json({
            error: `Permission denied: your role cannot modify restricted work order field(s): ${disallowedRaw.join(', ')}.`,
          });
          return;
        }
      }

      const parsed = updateWorkOrderSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      const disallowedParsed = getDisallowedWorkOrderFieldsForRole(
        req.orgContext!.role,
        Object.keys(parsed.data)
      );
      if (disallowedParsed.length > 0) {
        res.status(403).json({
          error: `Permission denied: your role cannot modify restricted work order field(s): ${disallowedParsed.join(', ')}.`,
        });
        return;
      }

      if (parsed.data.status === 'closed') {
        res.status(403).json({
          error:
            'Work orders cannot be closed directly via PATCH. Use POST /work-orders/:id/verify for supervisor verification and closure.',
        });
        return;
      }

      if (
        !hasPermission(req.orgContext!.role, 'maintenance:manage') &&
        parsed.data.status !== undefined &&
        !(TECHNICIAN_ALLOWED_WORK_ORDER_STATUSES as readonly string[]).includes(parsed.data.status)
      ) {
        res.status(403).json({
          error: `Permission denied: technicians may only transition work orders to ${TECHNICIAN_ALLOWED_WORK_ORDER_STATUSES.join(', ')}.`,
        });
        return;
      }

      try {
        const orgId = req.orgContext!.organisation.id;
        const detail = await deps.getWorkOrderDetail(orgId, workOrderId);
        if (!detail) {
          res.status(404).json({ error: 'Work order not found.' });
          return;
        }
        const existingWo = detail.workOrder;
        if (existingWo.status === 'closed' || existingWo.status === 'cancelled') {
          res.status(409).json({
            error: `Work order ${existingWo.workOrderCode} is ${existingWo.status} and cannot be modified.`,
          });
          return;
        }
        const canManageAll = hasPermission(req.orgContext!.role, 'maintenance:manage');
        if (
          !canManageAll &&
          (!existingWo.assignedTechnicianMembershipId ||
            existingWo.assignedTechnicianMembershipId !== req.orgContext!.membershipId)
        ) {
          res.status(403).json({
            error: 'Permission denied: technicians may only update work orders assigned to them.',
          });
          return;
        }
        if (parsed.data.status !== undefined) {
          if (!canTransitionWorkOrderStatus(existingWo.status, parsed.data.status)) {
            res.status(409).json({
              error: `Cannot transition work order from "${existingWo.status}" to "${parsed.data.status}".`,
            });
            return;
          }
        }

        const updates: Record<string, unknown> = { ...parsed.data };

        if (parsed.data.assignedTechnicianMembershipId !== undefined) {
          if (parsed.data.assignedTechnicianMembershipId === null) {
            updates.assignedTechnicianName = '';
          } else {
            const member = await deps.assertMembershipInOrg(
              orgId,
              parsed.data.assignedTechnicianMembershipId
            );
            if (!member || member.status !== 'active') {
              res.status(400).json({ error: 'Selected technician must be an active member.' });
              return;
            }
            updates.assignedTechnicianName = member.fullName || member.invitedEmail;
          }
        }

        if (parsed.data.maintenanceManagerMembershipId !== undefined) {
          if (parsed.data.maintenanceManagerMembershipId === null) {
            updates.maintenanceManagerName = '';
          } else {
            const mgr = await deps.assertMembershipInOrg(
              orgId,
              parsed.data.maintenanceManagerMembershipId
            );
            if (!mgr || mgr.status !== 'active') {
              res.status(400).json({ error: 'Selected maintenance manager must be an active member.' });
              return;
            }
            updates.maintenanceManagerName = mgr.fullName || mgr.invitedEmail;
          }
        }

        let auditedInTx = false;
        const updated = await deps.updateWorkOrder({
          organisationId: orgId,
          workOrderId,
          updates,
          actorUserId: req.authUser!.id,
          actorName: req.authUser!.fullName || req.authUser!.email,
          actorMembershipId: req.orgContext!.membershipId,
          canManageAll,
          onAuditInTx: async (tx, row) => {
            await deps.recordAuditLog(
              {
                organisationId: orgId,
                actorUserId: req.authUser!.id,
                actorEmail: req.authUser!.email,
                action: 'work_order.updated',
                entityType: 'work_order',
                entityId: String(workOrderId),
                summary: `Updated work order ${row.workOrderCode} (${row.status})`,
              },
              tx
            );
            auditedInTx = true;
          },
        });

        if (!updated) {
          res.status(404).json({ error: 'Work order not found.' });
          return;
        }

        if (!auditedInTx) {
          await deps.recordAuditLog({
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'work_order.updated',
            entityType: 'work_order',
            entityId: String(workOrderId),
            summary: `Updated work order ${updated.workOrderCode} (${updated.status})`,
          });
        }

        res.json({ workOrder: updated });
      } catch (error) {
        handleDomainError(res, error, 'Failed to update work order.');
      }
    }
  );

  router.post(
    '/work-orders/:id/parts',
    authGuard,
    orgGuard,
    requireAnyPermission(['parts:consume', 'parts:manage']),
    async (req: AuthRequest, res: Response) => {
      const workOrderId = Number(req.params.id);
      if (!Number.isInteger(workOrderId) || workOrderId <= 0) {
        res.status(400).json({ error: 'Invalid work order ID.' });
        return;
      }

      const parsed = consumeWorkOrderPartSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      try {
        const orgId = req.orgContext!.organisation.id;
        const detail = await deps.getWorkOrderDetail(orgId, workOrderId);
        if (!detail) {
          res.status(404).json({ error: 'Work order not found.' });
          return;
        }
        const canManageAll =
          hasPermission(req.orgContext!.role, 'parts:manage') ||
          hasPermission(req.orgContext!.role, 'maintenance:manage');
        if (
          !canManageAll &&
          (!detail.workOrder.assignedTechnicianMembershipId ||
            detail.workOrder.assignedTechnicianMembershipId !== req.orgContext!.membershipId)
        ) {
          res.status(403).json({
            error: 'Permission denied: technicians may only issue spare parts to their assigned work orders.',
          });
          return;
        }
        if (['completed', 'closed', 'cancelled'].includes(detail.workOrder.status)) {
          res.status(409).json({
            error: `Cannot issue spare parts to a ${detail.workOrder.status} work order.`,
          });
          return;
        }
        const part = await deps.getSparePartInOrg(orgId, parsed.data.sparePartId);
        if (!part) {
          res.status(404).json({ error: 'Spare part not found.' });
          return;
        }

        let auditedInTx = false;
        const result = await deps.consumeSparePartOnWorkOrder({
          organisationId: orgId,
          workOrderId,
          sparePartId: parsed.data.sparePartId,
          quantity: parsed.data.quantity,
          note: parsed.data.note,
          actorUserId: req.authUser!.id,
          actorName: req.authUser!.fullName || req.authUser!.email,
          actorMembershipId: req.orgContext!.membershipId,
          canManageAll,
          onAuditInTx: async (tx, out) => {
            await deps.recordAuditLog(
              {
                organisationId: orgId,
                actorUserId: req.authUser!.id,
                actorEmail: req.authUser!.email,
                action: 'work_order.part_consumed',
                entityType: 'work_order',
                entityId: String(workOrderId),
                summary: `Issued ${parsed.data.quantity} ${out.sparePart.unit} of ${out.sparePart.partCode} to ${out.workOrder.workOrderCode}`,
              },
              tx
            );
            auditedInTx = true;
          },
        });

        if (!auditedInTx) {
          await deps.recordAuditLog({
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'work_order.part_consumed',
            entityType: 'work_order',
            entityId: String(workOrderId),
            summary: `Issued ${parsed.data.quantity} ${result.sparePart.unit} of ${result.sparePart.partCode} to ${result.workOrder.workOrderCode}`,
          });
        }

        res.status(201).json(result);
      } catch (error) {
        handleDomainError(res, error, 'Failed to issue spare part to work order.');
      }
    }
  );

  router.post(
    '/work-orders/:id/verify',
    authGuard,
    orgGuard,
    requirePermission('maintenance:manage'),
    async (req: AuthRequest, res: Response) => {
      const workOrderId = Number(req.params.id);
      if (!Number.isInteger(workOrderId) || workOrderId <= 0) {
        res.status(400).json({ error: 'Invalid work order ID.' });
        return;
      }

      const parsed = verifyWorkOrderSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      try {
        const orgId = req.orgContext!.organisation.id;
        const detail = await deps.getWorkOrderDetail(orgId, workOrderId);
        if (!detail) {
          res.status(404).json({ error: 'Work order not found.' });
          return;
        }
        const wo = detail.workOrder;
        if (wo.status === 'cancelled' || wo.status === 'closed') {
          res.status(409).json({
            error: `Work order ${wo.workOrderCode} is already ${wo.status}.`,
          });
          return;
        }
        if (!canTransitionWorkOrderStatus(wo.status, 'closed')) {
          res.status(409).json({
            error: `Work order ${wo.workOrderCode} must be completed or pending verification before supervisor sign-off (current status: "${wo.status}").`,
          });
          return;
        }
        if (wo.assignedTechnicianMembershipId !== null) {
          if (wo.assignedTechnicianMembershipId === req.orgContext!.membershipId) {
            res.status(403).json({
              error: 'Separation of duties: the technician assigned to a work order cannot verify and close it.',
            });
            return;
          }
          const techMember = await deps.assertMembershipInOrg(
            orgId,
            wo.assignedTechnicianMembershipId
          );
          if (techMember && techMember.userId === req.authUser!.id) {
            res.status(403).json({
              error: 'Separation of duties: the technician assigned to a work order cannot verify and close it.',
            });
            return;
          }
        }

        let auditedInTx = false;
        const closed = await deps.verifyAndCloseWorkOrder({
          organisationId: orgId,
          workOrderId,
          completionNotes: parsed.data.completionNotes,
          assetStatusAfterRepair: parsed.data.assetStatusAfterRepair,
          assetConditionAfterRepair: parsed.data.assetConditionAfterRepair,
          actorUserId: req.authUser!.id,
          actorName: req.authUser!.fullName || req.authUser!.email,
          onAuditInTx: async (tx, row) => {
            await deps.recordAuditLog(
              {
                organisationId: orgId,
                actorUserId: req.authUser!.id,
                actorEmail: req.authUser!.email,
                action: 'work_order.verified_closed',
                entityType: 'work_order',
                entityId: String(workOrderId),
                summary: `Verified & closed work order ${row.workOrderCode}`,
              },
              tx
            );
            auditedInTx = true;
          },
        });

        if (!auditedInTx) {
          await deps.recordAuditLog({
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'work_order.verified_closed',
            entityType: 'work_order',
            entityId: String(workOrderId),
            summary: `Verified & closed work order ${closed.workOrderCode}`,
          });
        }

        res.json({ workOrder: closed });
      } catch (error) {
        handleDomainError(res, error, 'Failed to verify and close work order.');
      }
    }
  );

  // ========================
  // 4. Technician Workload Management
  // ========================
  router.get(
    '/technicians',
    authGuard,
    orgGuard,
    requireAnyPermission(['maintenance:read', 'faults:manage']),
    async (req: AuthRequest, res: Response) => {
      try {
        const orgId = req.orgContext!.organisation.id;
        const rows = await deps.listTechnicians(orgId);
        const today = getTodayIsoDate();

        const technicians = rows.map(({ membership, workOrders: wos, schedules }) => {
          const pendingTasks = wos.filter((w) =>
            ['open', 'assigned', 'in_progress'].includes(w.status)
          );
          const overdueTasks = wos.filter((w) =>
            isMaintenanceOverdue(w.dueDate, w.status, today)
          );
          const completedTasks = wos.filter((w) =>
            ['pending_verification', 'completed', 'closed'].includes(w.status)
          );
          const totalLabourHours = wos.reduce((acc, w) => acc + (Number(w.labourHours) || 0), 0);

          return {
            membership,
            metrics: {
              assignedCount: wos.length,
              pendingCount: pendingTasks.length,
              overdueCount: overdueTasks.length,
              completedCount: completedTasks.length,
              activeSchedulesCount: schedules.filter((s) => s.status === 'active').length,
              totalLabourHours,
            },
            workOrders: wos.slice(0, 10),
            schedules: schedules.slice(0, 10),
          };
        });

        res.json({ technicians });
      } catch (error) {
        handleDomainError(res, error, 'Failed to load technician workload.');
      }
    }
  );

  // ========================
  // 5. Spare Parts Inventory & Ledger
  // ========================
  router.get(
    '/parts',
    authGuard,
    orgGuard,
    requirePermission('parts:read'),
    async (req: AuthRequest, res: Response) => {
      try {
        const orgId = req.orgContext!.organisation.id;
        const rows = await deps.listSpareParts(orgId);
        const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
        const lowStockOnly = req.query.lowStockOnly === 'true';

        const parts = rows
          .map((p) => ({
            ...p,
            isLowStock: p.quantityOnHand <= p.minimumStockLevel,
          }))
          .filter((p) => {
            if (lowStockOnly && !p.isLowStock) return false;
            if (search) {
              const hay = `${p.partCode} ${p.name} ${p.category} ${p.supplierName}`.toLowerCase();
              if (!hay.includes(search)) return false;
            }
            return true;
          });

        res.json({ parts });
      } catch (error) {
        handleDomainError(res, error, 'Failed to load spare parts catalog.');
      }
    }
  );

  router.post(
    '/parts',
    authGuard,
    orgGuard,
    requirePermission('parts:manage'),
    async (req: AuthRequest, res: Response) => {
      const parsed = createSparePartSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      try {
        const orgId = req.orgContext!.organisation.id;
        let auditedInTx = false;
        const created = await deps.createSparePart({
          organisationId: orgId,
          partCode: parsed.data.partCode?.toUpperCase(),
          name: parsed.data.name,
          description: parsed.data.description,
          category: parsed.data.category,
          supplierName: parsed.data.supplierName,
          unit: parsed.data.unit,
          unitCost: parsed.data.unitCost,
          quantityOnHand: parsed.data.quantityOnHand,
          minimumStockLevel: parsed.data.minimumStockLevel,
          storageLocation: parsed.data.storageLocation,
          actorUserId: req.authUser!.id,
          actorName: req.authUser!.fullName || req.authUser!.email,
          onAuditInTx: async (tx, row) => {
            await deps.recordAuditLog(
              {
                organisationId: orgId,
                actorUserId: req.authUser!.id,
                actorEmail: req.authUser!.email,
                action: 'spare_part.created',
                entityType: 'spare_part',
                entityId: String(row.id),
                summary: `Added spare part ${row.partCode} ("${row.name}", stock: ${row.quantityOnHand})`,
              },
              tx
            );
            auditedInTx = true;
          },
        });

        if (!auditedInTx) {
          await deps.recordAuditLog({
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'spare_part.created',
            entityType: 'spare_part',
            entityId: String(created.id),
            summary: `Added spare part ${created.partCode} ("${created.name}", stock: ${created.quantityOnHand})`,
          });
        }

        res.status(201).json({ part: created });
      } catch (error) {
        handleDomainError(res, error, 'Failed to create spare part.');
      }
    }
  );

  router.patch(
    '/parts/:id',
    authGuard,
    orgGuard,
    requirePermission('parts:manage'),
    async (req: AuthRequest, res: Response) => {
      const partId = Number(req.params.id);
      if (!Number.isInteger(partId) || partId <= 0) {
        res.status(400).json({ error: 'Invalid spare part ID.' });
        return;
      }

      const parsed = updateSparePartSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      try {
        const orgId = req.orgContext!.organisation.id;
        const existing = await deps.getSparePartInOrg(orgId, partId);
        if (!existing) {
          res.status(404).json({ error: 'Spare part not found.' });
          return;
        }

        let auditedInTx = false;
        const updated = await deps.updateSparePart(orgId, partId, parsed.data, async (tx) => {
          await deps.recordAuditLog(
            {
              organisationId: orgId,
              actorUserId: req.authUser!.id,
              actorEmail: req.authUser!.email,
              action: 'spare_part.updated',
              entityType: 'spare_part',
              entityId: String(partId),
              summary: `Updated spare part metadata for ${existing.partCode}`,
            },
            tx
          );
          auditedInTx = true;
        });

        if (!auditedInTx) {
          await deps.recordAuditLog({
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'spare_part.updated',
            entityType: 'spare_part',
            entityId: String(partId),
            summary: `Updated spare part metadata for ${existing.partCode}`,
          });
        }

        res.json({ part: updated });
      } catch (error) {
        handleDomainError(res, error, 'Failed to update spare part.');
      }
    }
  );

  router.post(
    '/parts/:id/stock',
    authGuard,
    orgGuard,
    requirePermission('parts:manage'),
    async (req: AuthRequest, res: Response) => {
      const partId = Number(req.params.id);
      if (!Number.isInteger(partId) || partId <= 0) {
        res.status(400).json({ error: 'Invalid spare part ID.' });
        return;
      }

      const parsed = stockAdjustSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      let delta = parsed.data.quantity;
      if (parsed.data.transactionType === 'received') {
        delta = Math.abs(parsed.data.quantity);
      } else if (parsed.data.transactionType === 'issued') {
        delta = -Math.abs(parsed.data.quantity);
      }

      try {
        const orgId = req.orgContext!.organisation.id;
        let auditedInTx = false;
        const result = await deps.adjustSparePartStock({
          organisationId: orgId,
          partId,
          transactionType: parsed.data.transactionType,
          quantityDelta: delta,
          referenceNote: parsed.data.referenceNote,
          actorUserId: req.authUser!.id,
          actorName: req.authUser!.fullName || req.authUser!.email,
          onAuditInTx: async (tx, out) => {
            await deps.recordAuditLog(
              {
                organisationId: orgId,
                actorUserId: req.authUser!.id,
                actorEmail: req.authUser!.email,
                action: `spare_part.${parsed.data.transactionType}`,
                entityType: 'spare_part',
                entityId: String(partId),
                summary: `Stock ${parsed.data.transactionType} (${delta >= 0 ? `+${delta}` : delta}) on ${out.sparePart.partCode}`,
              },
              tx
            );
            auditedInTx = true;
          },
        });

        if (!auditedInTx) {
          await deps.recordAuditLog({
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: `spare_part.${parsed.data.transactionType}`,
            entityType: 'spare_part',
            entityId: String(partId),
            summary: `Stock ${parsed.data.transactionType} (${delta >= 0 ? `+${delta}` : delta}) on ${result.sparePart.partCode}`,
          });
        }

        res.status(201).json(result);
      } catch (error) {
        handleDomainError(res, error, 'Failed to update spare part stock.');
      }
    }
  );

  router.get(
    '/parts/:id/transactions',
    authGuard,
    orgGuard,
    requirePermission('parts:read'),
    async (req: AuthRequest, res: Response) => {
      const partId = Number(req.params.id);
      if (!Number.isInteger(partId) || partId <= 0) {
        res.status(400).json({ error: 'Invalid spare part ID.' });
        return;
      }

      try {
        const orgId = req.orgContext!.organisation.id;
        const part = await deps.getSparePartInOrg(orgId, partId);
        if (!part) {
          res.status(404).json({ error: 'Spare part not found.' });
          return;
        }
        const transactions = await deps.listSparePartTransactions(orgId, partId);
        res.json({ part, transactions });
      } catch (error) {
        handleDomainError(res, error, 'Failed to load spare part transaction ledger.');
      }
    }
  );

  // ========================
  // 6. Asset Maintenance History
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

        const data = await deps.getAssetMaintenanceHistory(orgId, assetId);
        const totalMaintenanceCost = data.workOrders.reduce(
          (sum, w) => sum + (Number(w.totalCost) || 0),
          0
        );
        const totalDowntimeHours = data.workOrders.reduce(
          (sum, w) => sum + (Number(w.downtimeHours) || 0),
          0
        );

        res.json({
          ...data,
          totals: {
            totalMaintenanceCost,
            totalDowntimeHours,
            workOrderCount: data.workOrders.length,
            faultCount: data.faults.length,
          },
        });
      } catch (error) {
        handleDomainError(res, error, 'Failed to load asset maintenance history.');
      }
    }
  );

  // ========================
  // 7. Maintenance Dashboard & Reports
  // ========================
  router.get(
    '/reports',
    authGuard,
    orgGuard,
    requirePermission('reports:maintenance'),
    featureGuard('advancedReports'),
    async (req: AuthRequest, res: Response) => {
      try {
        const orgId = req.orgContext!.organisation.id;
        const { assetsList, schedulesList, faultsList, workOrdersList, partsList, membersList } =
          await deps.getMaintenanceReportsData(orgId);

        const today = getTodayIsoDate();
        const assetMap = new Map(assetsList.map((a) => [a.id, a]));

        const openFaults = faultsList.filter((f) => f.status !== 'closed' && f.status !== 'resolved');
        const criticalOpenFaults = openFaults.filter((f) => f.severity === 'critical' || f.severity === 'high');

        const openWorkOrders = workOrdersList.filter((w) =>
          ['open', 'assigned', 'in_progress', 'pending_verification'].includes(w.status)
        );
        const overdueWorkOrders = workOrdersList.filter((w) =>
          isMaintenanceOverdue(w.dueDate, w.status, today)
        );
        const completedWorkOrders = workOrdersList.filter((w) =>
          ['completed', 'closed'].includes(w.status)
        );
        const activeSchedules = schedulesList.filter((s) => s.status === 'active');
        const overdueSchedules = activeSchedules.filter((s) =>
          isMaintenanceOverdue(s.nextDueDate, s.status, today)
        );
        const upcomingSchedules = activeSchedules.filter((s) =>
          isUpcomingMaintenance(s.nextDueDate, s.status, 14, today)
        );

        const totalLabourCost = workOrdersList.reduce((acc, w) => acc + (Number(w.labourCost) || 0), 0);
        const totalPartsCost = workOrdersList.reduce((acc, w) => acc + (Number(w.partsCost) || 0), 0);
        const totalMaintenanceCost = workOrdersList.reduce((acc, w) => acc + (Number(w.totalCost) || 0), 0);
        const totalDowntimeHours = workOrdersList.reduce((acc, w) => acc + (Number(w.downtimeHours) || 0), 0);

        const nonCancelledCount = workOrdersList.filter((w) => w.status !== 'cancelled').length;
        const completionRatePercent =
          nonCancelledCount > 0 ? Math.round((completedWorkOrders.length / nonCancelledCount) * 100) : 0;

        const lowStockParts = partsList.filter((p) => p.quantityOnHand <= p.minimumStockLevel);
        const totalInventoryValue = partsList.reduce(
          (acc, p) => acc + (Number(p.unitCost) || 0) * p.quantityOnHand,
          0
        );

        // Expenditure & downtime per asset
        const assetStatsMap = new Map<
          number,
          { assetId: number; assetCode: string; assetName: string; totalCost: number; downtimeHours: number; workOrdersCount: number }
        >();
        for (const w of workOrdersList) {
          const asset = assetMap.get(w.assetId);
          if (!asset) continue;
          const entry = assetStatsMap.get(w.assetId) || {
            assetId: asset.id,
            assetCode: asset.assetCode,
            assetName: asset.name,
            totalCost: 0,
            downtimeHours: 0,
            workOrdersCount: 0,
          };
          entry.totalCost += Number(w.totalCost) || 0;
          entry.downtimeHours += Number(w.downtimeHours) || 0;
          entry.workOrdersCount += 1;
          assetStatsMap.set(w.assetId, entry);
        }
        const expenditureByAsset = Array.from(assetStatsMap.values()).sort(
          (a, b) => b.totalCost - a.totalCost
        );

        // Technician workload
        const techMembers = membersList.filter((m) =>
          ['technician', 'maintenance_manager', 'ict_manager'].includes(m.role)
        );
        const technicianWorkload = techMembers.map((m) => {
          const assigned = workOrdersList.filter((w) => w.assignedTechnicianMembershipId === m.id);
          return {
            membershipId: m.id,
            name: m.fullName || m.invitedEmail,
            role: m.role,
            assignedCount: assigned.length,
            openCount: assigned.filter((w) => ['open', 'assigned', 'in_progress'].includes(w.status)).length,
            overdueCount: assigned.filter((w) => isMaintenanceOverdue(w.dueDate, w.status, today)).length,
            completedCount: assigned.filter((w) => ['pending_verification', 'completed', 'closed'].includes(w.status)).length,
            labourHours: assigned.reduce((acc, w) => acc + (Number(w.labourHours) || 0), 0),
          };
        });

        // Maintenance Calendar items (schedules + open work orders)
        const calendarItems = [
          ...activeSchedules.map((s) => {
            const asset = s.assetId ? assetMap.get(s.assetId) : null;
            return {
              kind: 'schedule' as const,
              id: s.id,
              code: s.scheduleCode,
              title: s.title,
              dueDate: s.nextDueDate,
              status: s.status,
              assetCode: asset?.assetCode || null,
              assetName: asset?.name || null,
              assigneeName: s.assignedTechnicianName || 'Unassigned',
              isOverdue: isMaintenanceOverdue(s.nextDueDate, s.status, today),
            };
          }),
          ...openWorkOrders.map((w) => {
            const asset = assetMap.get(w.assetId);
            return {
              kind: 'work_order' as const,
              id: w.id,
              code: w.workOrderCode,
              title: w.title,
              dueDate: w.dueDate,
              status: w.status,
              assetCode: asset?.assetCode || null,
              assetName: asset?.name || null,
              assigneeName: w.assignedTechnicianName || 'Unassigned',
              isOverdue: isMaintenanceOverdue(w.dueDate, w.status, today),
            };
          }),
        ].sort((a, b) => a.dueDate.localeCompare(b.dueDate));

        res.json({
          summary: {
            openFaultsCount: openFaults.length,
            criticalOpenFaultsCount: criticalOpenFaults.length,
            openWorkOrdersCount: openWorkOrders.length,
            overdueWorkOrdersCount: overdueWorkOrders.length,
            completedWorkOrdersCount: completedWorkOrders.length,
            completionRatePercent,
            upcomingSchedulesCount: upcomingSchedules.length,
            overdueSchedulesCount: overdueSchedules.length,
            totalMaintenanceCost,
            totalLabourCost,
            totalPartsCost,
            totalDowntimeHours,
            lowStockPartsCount: lowStockParts.length,
            totalInventoryValue,
          },
          calendarItems,
          technicianWorkload,
          expenditureByAsset,
          lowStockParts,
        });
      } catch (error) {
        handleDomainError(res, error, 'Failed to generate maintenance report.');
      }
    }
  );

  // ========================
  // 8. Notifications & Live Alerts
  // ========================
  router.get(
    '/notifications',
    authGuard,
    orgGuard,
    requirePermission('org:read'),
    async (req: AuthRequest, res: Response) => {
      try {
        const orgId = req.orgContext!.organisation.id;
        const {
          persisted,
          schedules,
          workOrders: wos,
          lowStockParts,
          assignments = [],
          transfers = [],
          findings = [],
        } = await deps.listNotifications(orgId, req.authUser!.id, req.orgContext!.role);

        const today = getTodayIsoDate();
        const dynamicAlerts: Array<{
          id: string;
          category: string;
          title: string;
          message: string;
          entityType: string;
          entityId: string;
          severity: 'warning' | 'critical' | 'info';
        }> = [];

        const role = req.orgContext!.role;
        const userEmail = req.authUser!.email.trim().toLowerCase();

        if (hasPermission(role, 'maintenance:read')) {
          for (const s of schedules) {
            if (isMaintenanceOverdue(s.nextDueDate, s.status, today)) {
              dynamicAlerts.push({
                id: `sched-overdue-${s.id}`,
                category: 'overdue_task',
                title: `Overdue Maintenance: ${s.scheduleCode}`,
                message: `"${s.title}" was due on ${s.nextDueDate}.`,
                entityType: 'schedule',
                entityId: String(s.id),
                severity: 'critical',
              });
            } else if (isUpcomingMaintenance(s.nextDueDate, s.status, 7, today)) {
              dynamicAlerts.push({
                id: `sched-upcoming-${s.id}`,
                category: 'upcoming_maintenance',
                title: `Upcoming Maintenance: ${s.scheduleCode}`,
                message: `"${s.title}" is due on ${s.nextDueDate}.`,
                entityType: 'schedule',
                entityId: String(s.id),
                severity: 'info',
              });
            }
          }

          for (const w of wos) {
            if (isMaintenanceOverdue(w.dueDate, w.status, today)) {
              dynamicAlerts.push({
                id: `wo-overdue-${w.id}`,
                category: 'overdue_task',
                title: `Overdue Work Order: ${w.workOrderCode}`,
                message: `"${w.title}" deadline (${w.dueDate}) has passed.`,
                entityType: 'work_order',
                entityId: String(w.id),
                severity: 'critical',
              });
            }
          }
        }

        if (hasPermission(role, 'parts:read')) {
          for (const p of lowStockParts) {
            dynamicAlerts.push({
              id: `part-low-${p.id}`,
              category: 'low_stock',
              title: `Low Spare Part Stock: ${p.partCode}`,
              message: `"${p.name}" has ${p.quantityOnHand} ${p.unit} remaining (min: ${p.minimumStockLevel}).`,
              entityType: 'spare_part',
              entityId: String(p.id),
              severity: 'warning',
            });
          }
        }

        const canManageAssignments = hasPermission(role, 'assignments:manage');
        for (const asg of assignments) {
          const isCustodian = asg.custodianEmail.trim().toLowerCase() === userEmail;
          if (!canManageAssignments && !isCustodian) continue;

          if (isAssignmentReturnOverdue(asg.expectedReturnDate, asg.status, today)) {
            dynamicAlerts.push({
              id: `asg-overdue-${asg.id}`,
              category: 'overdue_return',
              title: `Overdue Asset Return: ${asg.assignmentCode}`,
              message: `Custodian ${asg.custodianName} was expected to return on ${asg.expectedReturnDate}.`,
              entityType: 'assignment',
              entityId: String(asg.id),
              severity: 'critical',
            });
          } else if (asg.acknowledgementStatus === 'pending') {
            dynamicAlerts.push({
              id: `asg-pending-${asg.id}`,
              category: 'handover_pending',
              title: `Handover Acknowledgement Pending: ${asg.assignmentCode}`,
              message: `Awaiting confirmation from ${asg.custodianName}.`,
              entityType: 'assignment',
              entityId: String(asg.id),
              severity: 'warning',
            });
          }
        }

        if (hasPermission(role, 'transfers:approve')) {
          for (const trf of transfers.filter((t) => t.status === 'pending')) {
            dynamicAlerts.push({
              id: `trf-pending-${trf.id}`,
              category: 'transfer_pending',
              title: `Transfer Approval Needed: ${trf.transferCode}`,
              message: `Destination: ${trf.toLocationSummary || 'See transfer request'}.`,
              entityType: 'transfer',
              entityId: String(trf.id),
              severity: 'warning',
            });
          }
        }

        if (hasPermission(req.orgContext!.role, 'audits:read')) {
          for (const fnd of findings.slice(0, 6)) {
            dynamicAlerts.push({
              id: `fnd-open-${fnd.id}`,
              category: 'audit_finding_open',
              title: `Audit Finding (${fnd.status}): ${fnd.findingCode}`,
              message: fnd.title,
              entityType: 'audit_finding',
              entityId: String(fnd.id),
              severity: fnd.severity === 'critical' || fnd.severity === 'high' ? 'critical' : 'warning',
            });
          }
        }

        res.json({
          notifications: persisted,
          alerts: dynamicAlerts,
          unreadCount: persisted.filter((n) => !n.isRead).length + dynamicAlerts.length,
        });
      } catch (error) {
        handleDomainError(res, error, 'Failed to load maintenance notifications.');
      }
    }
  );

  router.patch(
    '/notifications/:id/read',
    authGuard,
    orgGuard,
    requirePermission('org:read'),
    async (req: AuthRequest, res: Response) => {
      const notificationId = Number(req.params.id);
      if (!Number.isInteger(notificationId) || notificationId <= 0) {
        res.status(400).json({ error: 'Invalid notification ID.' });
        return;
      }

      try {
        const orgId = req.orgContext!.organisation.id;
        const updated = await deps.markNotificationRead(
          orgId,
          notificationId,
          req.authUser!.id,
          req.orgContext!.role
        );
        if (!updated) {
          res.status(404).json({ error: 'Notification not found.' });
          return;
        }
        res.json({ notification: updated });
      } catch (error) {
        handleDomainError(res, error, 'Failed to update notification.');
      }
    }
  );

  router.post(
    '/notifications/read-all',
    authGuard,
    orgGuard,
    requirePermission('org:read'),
    async (req: AuthRequest, res: Response) => {
      try {
        const orgId = req.orgContext!.organisation.id;
        await deps.markAllNotificationsRead(orgId, req.authUser!.id, req.orgContext!.role);
        res.json({ marked: true });
      } catch (error) {
        handleDomainError(res, error, 'Failed to mark notifications as read.');
      }
    }
  );

  return router;
}

export const maintenanceRouter = createMaintenanceRouter();
