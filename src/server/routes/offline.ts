import { Router } from 'express';
import type { Response } from 'express';
import { and, count, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  assetCategories,
  assetEvents,
  assetMaintenanceHistory,
  assetTransfers,
  assets,
  branches,
  buildings,
  departments,
  faultReports,
  offlineSyncOperations,
  organisationMemberships,
  physicalVerifications,
  workOrders,
} from '../../db/schema.ts';
import {
  TenantOwnershipError,
  assertAssetInOrg,
  assertBranchInOrg,
  assertBuildingInOrg,
  assertDepartmentInOrg,
  generateNextScopedCode,
  queryAssets,
  recordAuditLog,
  recordBackgroundJob,
} from '../../db/queries.ts';
import {
  requireAuth,
  requireOrgContext,
  requirePermission,
} from '../../middleware/auth.ts';
import type { AuthRequest } from '../../middleware/auth.ts';
import {
  ASSET_CONDITIONS,
  FAULT_SEVERITIES,
  TECHNICIAN_ALLOWED_WORK_ORDER_STATUSES,
  VERIFICATION_OUTCOMES,
  canTransitionWorkOrderStatus,
  getDisallowedWorkOrderFieldsForRole,
  getTodayIsoDate,
  hasPermission,
} from '../../shared/asetra.ts';

const conditionValues = ASSET_CONDITIONS.map((c) => c.value) as [string, ...string[]];
const faultSeverityValues = FAULT_SEVERITIES.map((s) => s.value) as [string, ...string[]];
const verificationOutcomeValues = VERIFICATION_OUTCOMES.map((o) => o.value) as [string, ...string[]];

const qrVerificationPayloadSchema = z
  .object({
    assetId: z.number().int().positive(),
    verificationOutcome: z.enum(verificationOutcomeValues).default('verified'),
    observedBranchId: z.number().int().positive().nullable().optional(),
    observedBuildingId: z.number().int().positive().nullable().optional(),
    observedDepartmentId: z.number().int().positive().nullable().optional(),
    observedRoom: z.string().trim().max(80).default(''),
    observedCustodianName: z.string().trim().max(120).default(''),
    observedCondition: z.enum(conditionValues).optional(),
    findingsNotes: z.string().trim().max(800).default(''),
    verifiedDate: z.string().trim().max(20).default(''),
  })
  .strict();

const faultReportPayloadSchema = z
  .object({
    assetId: z.number().int().positive(),
    title: z.string().trim().min(3).max(180),
    description: z.string().trim().max(1000).default(''),
    severity: z.enum(faultSeverityValues).default('medium'),
    reportedDate: z.string().trim().max(20).default(''),
  })
  .strict();

const nonNegOfflineDecimalSchema = z
  .union([z.number(), z.string()])
  .refine(
    (v) => {
      if (typeof v === 'string' && v.trim() === '') return false;
      const n = Number(v);
      return Number.isFinite(n) && n >= 0;
    },
    { message: 'Must be a valid non-negative number.' }
  )
  .transform((v) => Number(v).toFixed(2));

const workOrderUpdatePayloadSchema = z
  .object({
    workOrderId: z.number().int().positive(),
    diagnosis: z.string().trim().max(1000).optional(),
    completionNotes: z.string().trim().max(1000).optional(),
    labourHours: nonNegOfflineDecimalSchema.optional(),
    labourCost: nonNegOfflineDecimalSchema.optional(),
    downtimeHours: nonNegOfflineDecimalSchema.optional(),
    status: z.enum(['in_progress', 'pending_verification', 'completed']).optional(),
  })
  .strict();

const transferDraftPayloadSchema = z
  .object({
    assetId: z.number().int().positive(),
    toBranchId: z.number().int().positive().nullable().optional(),
    toBuildingId: z.number().int().positive().nullable().optional(),
    toDepartmentId: z.number().int().positive().nullable().optional(),
    toFloor: z.string().trim().max(40).default(''),
    toRoom: z.string().trim().max(80).default(''),
    reason: z.string().trim().min(3).max(400),
    notes: z.string().trim().max(600).default(''),
  })
  .strict();

const syncOperationSchema = z
  .object({
    operationId: z.string().trim().min(6).max(120),
    operationType: z.enum([
      'qr_verification',
      'fault_report',
      'work_order_update',
      'transfer_draft',
    ]),
    clientBaseUpdatedAt: z.string().trim().max(60).optional(),
    createdAt: z.string().trim().max(60),
    payload: z.record(z.string(), z.unknown()),
  })
  .strict();

const syncBatchSchema = z
  .object({
    operations: z.array(syncOperationSchema).min(1).max(50),
  })
  .strict();

export interface OfflineSyncResult {
  operationId: string;
  status: 'applied' | 'duplicate' | 'conflict' | 'rejected';
  message: string;
  entityType?: string;
  entityId?: string;
  serverRecord?: Record<string, unknown>;
}

export interface OfflineRouterDeps {
  requireAuthMiddleware: typeof requireAuth;
  requireOrgContextMiddleware: typeof requireOrgContext;
  assertAssetInOrg: typeof assertAssetInOrg;
  assertBranchInOrg: typeof assertBranchInOrg;
  assertBuildingInOrg: typeof assertBuildingInOrg;
  assertDepartmentInOrg: typeof assertDepartmentInOrg;
  recordAuditLog: typeof recordAuditLog;
  recordBackgroundJob: typeof recordBackgroundJob;
  getOfflineBundleData: (
    organisationId: number,
    role: string,
    membershipId: number | null
  ) => Promise<{
    assets: Awaited<ReturnType<typeof queryAssets>>;
    workOrders: Array<{
      workOrder: typeof workOrders.$inferSelect;
      assetCode: string | null;
      assetName: string | null;
      faultCode: string | null;
      scheduleCode: string | null;
    }>;
    structure: {
      branches: Array<typeof branches.$inferSelect>;
      buildings: Array<typeof buildings.$inferSelect>;
      departments: Array<typeof departments.$inferSelect>;
    };
    categories: Array<typeof assetCategories.$inferSelect>;
  }>;
  processOfflineOperation: (input: {
    organisationId: number;
    userId: number;
    actorName: string;
    actorEmail: string;
    role: string;
    membershipId: number | null;
    op: z.infer<typeof syncOperationSchema>;
    recordAuditLogFn?: typeof recordAuditLog;
  }) => Promise<OfflineSyncResult>;
}

const defaultOfflineDeps: OfflineRouterDeps = {
  requireAuthMiddleware: requireAuth,
  requireOrgContextMiddleware: requireOrgContext,
  assertAssetInOrg,
  assertBranchInOrg,
  assertBuildingInOrg,
  assertDepartmentInOrg,
  recordAuditLog,
  recordBackgroundJob,

  async getOfflineBundleData(organisationId, role, membershipId) {
    const [assetRows, branchRows, buildingRows, deptRows, categoryRows, woRows] =
      await Promise.all([
        queryAssets(organisationId, {}),
        db.select().from(branches).where(eq(branches.organisationId, organisationId)),
        db.select().from(buildings).where(eq(buildings.organisationId, organisationId)),
        db.select().from(departments).where(eq(departments.organisationId, organisationId)),
        db
          .select()
          .from(assetCategories)
          .where(eq(assetCategories.organisationId, organisationId)),
        hasPermission(role, 'maintenance:read')
          ? db.select().from(workOrders).where(eq(workOrders.organisationId, organisationId))
          : Promise.resolve([]),
      ]);

    const assetMap = new Map(assetRows.map((a) => [a.asset.id, a.asset]));
    const canManageMaint = hasPermission(role, 'maintenance:manage');
    const scopedWos = woRows.filter((w) =>
      canManageMaint || !membershipId ? true : w.assignedTechnicianMembershipId === membershipId
    );

    return {
      assets: assetRows,
      workOrders: scopedWos.map((w) => ({
        workOrder: w,
        assetCode: assetMap.get(w.assetId)?.assetCode ?? null,
        assetName: assetMap.get(w.assetId)?.name ?? null,
        faultCode: null,
        scheduleCode: null,
      })),
      structure: {
        branches: branchRows,
        buildings: buildingRows,
        departments: deptRows,
      },
      categories: categoryRows,
    };
  },

  async processOfflineOperation({
    organisationId,
    userId,
    actorName,
    actorEmail,
    role,
    membershipId,
    op,
    recordAuditLogFn = recordAuditLog,
  }) {
    return db.transaction(async (tx) => {
      // Idempotency guard per organisation + operationId
      const [alreadySynced] = await tx
        .select()
        .from(offlineSyncOperations)
        .where(
          and(
            eq(offlineSyncOperations.organisationId, organisationId),
            eq(offlineSyncOperations.operationId, op.operationId)
          )
        )
        .limit(1);

      if (alreadySynced) {
        return {
          operationId: op.operationId,
          status: 'duplicate' as const,
          message: 'Operation already synchronised previously.',
          entityType: alreadySynced.entityType,
          entityId: alreadySynced.entityId,
        };
      }

      if (op.operationType === 'qr_verification') {
        if (!hasPermission(role, 'assets:verify') && !hasPermission(role, 'audits:verify')) {
          return {
            operationId: op.operationId,
            status: 'rejected' as const,
            message: `Role (${role}) lacks permission to verify assets.`,
          };
        }
        const parsed = qrVerificationPayloadSchema.safeParse(op.payload);
        if (!parsed.success) {
          return {
            operationId: op.operationId,
            status: 'rejected' as const,
            message: 'Invalid offline verification payload.',
          };
        }

        const asset = await assertAssetInOrg(organisationId, parsed.data.assetId);
        if (!asset) {
          return {
            operationId: op.operationId,
            status: 'rejected' as const,
            message: 'Referenced asset not found in organisation.',
          };
        }

        if (parsed.data.observedBranchId) {
          await assertBranchInOrg(organisationId, parsed.data.observedBranchId);
        }
        if (parsed.data.observedBuildingId) {
          await assertBuildingInOrg(
            organisationId,
            parsed.data.observedBuildingId,
            parsed.data.observedBranchId ?? undefined
          );
        }
        if (parsed.data.observedDepartmentId) {
          await assertDepartmentInOrg(
            organisationId,
            parsed.data.observedDepartmentId,
            parsed.data.observedBranchId ?? undefined
          );
        }

        const year = new Date().getFullYear();
        const verificationCode = await generateNextScopedCode(tx, {
          organisationId,
          counterKey: `verification:${year}`,
          prefix: 'VER',
          includeYear: true,
          padLength: 4,
        });
        const verifiedDate =
          parsed.data.verifiedDate && /^\d{4}-\d{2}-\d{2}$/.test(parsed.data.verifiedDate)
            ? parsed.data.verifiedDate
            : getTodayIsoDate();

        const [verification] = await tx
          .insert(physicalVerifications)
          .values({
            organisationId,
            verificationCode,
            assetId: asset.id,
            verificationMethod: 'qr_scan',
            verificationOutcome: parsed.data.verificationOutcome,
            expectedLocationSummary: asset.room || 'Registered location',
            observedBranchId: parsed.data.observedBranchId ?? asset.branchId,
            observedBuildingId: parsed.data.observedBuildingId ?? asset.buildingId,
            observedDepartmentId: parsed.data.observedDepartmentId ?? asset.departmentId,
            observedRoom: parsed.data.observedRoom || asset.room,
            observedLocationSummary: parsed.data.observedRoom || asset.room || 'Field verified',
            expectedCustodianName: asset.custodianName,
            observedCustodianName: parsed.data.observedCustodianName || asset.custodianName,
            expectedCondition: asset.condition,
            observedCondition: parsed.data.observedCondition || asset.condition,
            findingsNotes: `${parsed.data.findingsNotes ? `${parsed.data.findingsNotes} ` : ''}[Synced from offline device]`,
            verifiedByUserId: userId,
            verifiedByName: actorName,
            verifiedDate,
          })
          .returning();

        await tx.insert(assetEvents).values({
          organisationId,
          assetId: asset.id,
          eventType: 'qr_verified',
          summary: `Offline QR verification ${verification.verificationCode} (${verification.verificationOutcome}) synchronised by ${actorName}.`,
          actorUserId: userId,
          actorName,
        });

        await tx.insert(offlineSyncOperations).values({
          organisationId,
          userId,
          operationId: op.operationId,
          operationType: op.operationType,
          entityType: 'physical_verification',
          entityId: String(verification.id),
          clientBaseUpdatedAt: op.clientBaseUpdatedAt || '',
          status: 'applied',
          summary: `Synced ${verification.verificationCode} for ${asset.assetCode}.`,
        });

        await recordAuditLogFn(
          {
            organisationId,
            actorUserId: userId,
            actorEmail: actorEmail || actorName,
            action: 'offline.qr_verification_synced',
            entityType: 'physical_verification',
            entityId: String(verification.id),
            summary: `Synced offline QR verification ${verification.verificationCode} (${verification.verificationOutcome}) for ${asset.assetCode}.`,
          },
          tx
        );

        return {
          operationId: op.operationId,
          status: 'applied' as const,
          message: `Recorded verification ${verification.verificationCode} for ${asset.assetCode}.`,
          entityType: 'physical_verification',
          entityId: String(verification.id),
        };
      }

      if (op.operationType === 'fault_report') {
        if (!hasPermission(role, 'faults:create')) {
          return {
            operationId: op.operationId,
            status: 'rejected' as const,
            message: `Role (${role}) cannot submit fault reports.`,
          };
        }
        const parsed = faultReportPayloadSchema.safeParse(op.payload);
        if (!parsed.success) {
          return {
            operationId: op.operationId,
            status: 'rejected' as const,
            message: 'Invalid offline fault report payload.',
          };
        }

        const asset = await assertAssetInOrg(organisationId, parsed.data.assetId);
        if (!asset) {
          return {
            operationId: op.operationId,
            status: 'rejected' as const,
            message: 'Referenced asset not found in organisation.',
          };
        }

        const year = new Date().getFullYear();
        const faultCode = await generateNextScopedCode(tx, {
          organisationId,
          counterKey: `fault:${year}`,
          prefix: 'FLT',
          includeYear: true,
          padLength: 4,
        });
        const reportedDate =
          parsed.data.reportedDate && /^\d{4}-\d{2}-\d{2}$/.test(parsed.data.reportedDate)
            ? parsed.data.reportedDate
            : getTodayIsoDate();

        const [fault] = await tx
          .insert(faultReports)
          .values({
            organisationId,
            faultCode,
            assetId: asset.id,
            title: parsed.data.title,
            description: `${parsed.data.description ? `${parsed.data.description}\n` : ''}[Submitted offline and synchronised]`,
            severity: parsed.data.severity,
            reportedDate,
            locationSummary: asset.room || 'Field asset',
            status: 'reported',
            reportedByUserId: userId,
            reportedByName: actorName,
          })
          .returning();

        await tx.insert(assetMaintenanceHistory).values({
          organisationId,
          assetId: asset.id,
          faultReportId: fault.id,
          maintenanceType: 'fault',
          summary: `Offline fault reported (${fault.faultCode}): ${fault.title}`,
          reportedByName: actorName,
          statusAtEvent: asset.status,
        });

        await tx.insert(offlineSyncOperations).values({
          organisationId,
          userId,
          operationId: op.operationId,
          operationType: op.operationType,
          entityType: 'fault_report',
          entityId: String(fault.id),
          clientBaseUpdatedAt: op.clientBaseUpdatedAt || '',
          status: 'applied',
          summary: `Synced fault ${fault.faultCode} for ${asset.assetCode}.`,
        });

        await recordAuditLogFn(
          {
            organisationId,
            actorUserId: userId,
            actorEmail: actorEmail || actorName,
            action: 'offline.fault_report_synced',
            entityType: 'fault_report',
            entityId: String(fault.id),
            summary: `Synced offline fault report ${fault.faultCode} for ${asset.assetCode}.`,
          },
          tx
        );

        return {
          operationId: op.operationId,
          status: 'applied' as const,
          message: `Synced fault report ${fault.faultCode} for ${asset.assetCode}.`,
          entityType: 'fault_report',
          entityId: String(fault.id),
        };
      }

      if (op.operationType === 'work_order_update') {
        if (!hasPermission(role, 'maintenance:execute')) {
          return {
            operationId: op.operationId,
            status: 'rejected' as const,
            message: `Role (${role}) cannot update work orders.`,
          };
        }
        const parsed = workOrderUpdatePayloadSchema.safeParse(op.payload);
        if (!parsed.success) {
          return {
            operationId: op.operationId,
            status: 'rejected' as const,
            message: 'Invalid offline work order update payload.',
          };
        }

        const payloadKeys = Object.keys(op.payload).filter((k) => k !== 'workOrderId');
        const disallowed = getDisallowedWorkOrderFieldsForRole(role, payloadKeys);
        if (disallowed.length > 0) {
          return {
            operationId: op.operationId,
            status: 'rejected' as const,
            message: `Disallowed work order fields for role (${role}): ${disallowed.join(', ')}.`,
          };
        }

        const [existingWo] = await tx
          .select()
          .from(workOrders)
          .where(
            and(
              eq(workOrders.id, parsed.data.workOrderId),
              eq(workOrders.organisationId, organisationId)
            )
          )
          .for('update')
          .limit(1);

        if (!existingWo) {
          return {
            operationId: op.operationId,
            status: 'rejected' as const,
            message: 'Work order not found in active organisation.',
          };
        }

        if (
          !hasPermission(role, 'maintenance:manage') &&
          existingWo.assignedTechnicianMembershipId !== membershipId
        ) {
          return {
            operationId: op.operationId,
            status: 'rejected' as const,
            message: 'Technicians may only sync updates for their assigned work orders.',
          };
        }

        if (existingWo.status === 'closed' || existingWo.status === 'cancelled') {
          return {
            operationId: op.operationId,
            status: 'rejected' as const,
            message: `Work order ${existingWo.workOrderCode} is ${existingWo.status} and cannot be modified.`,
          };
        }

        if ((parsed.data.status as string | undefined) === 'closed') {
          return {
            operationId: op.operationId,
            status: 'rejected' as const,
            message: 'Work orders cannot be closed via offline sync; supervisor verification is required.',
          };
        }

        if (
          parsed.data.status &&
          !hasPermission(role, 'maintenance:manage') &&
          !(TECHNICIAN_ALLOWED_WORK_ORDER_STATUSES as readonly string[]).includes(
            parsed.data.status
          )
        ) {
          return {
            operationId: op.operationId,
            status: 'rejected' as const,
            message: `Status "${parsed.data.status}" is not permitted for offline technician sync.`,
          };
        }

        if (parsed.data.status && !canTransitionWorkOrderStatus(existingWo.status, parsed.data.status)) {
          return {
            operationId: op.operationId,
            status: 'rejected' as const,
            message: `Cannot transition work order from "${existingWo.status}" to "${parsed.data.status}".`,
          };
        }

        // Conflict Detection: never silently overwrite newer server records
        if (op.clientBaseUpdatedAt) {
          const clientMs = new Date(op.clientBaseUpdatedAt).getTime();
          const serverMs = new Date(existingWo.updatedAt).getTime();
          if (Number.isFinite(clientMs) && Number.isFinite(serverMs) && serverMs > clientMs + 1000) {
            return {
              operationId: op.operationId,
              status: 'conflict' as const,
              message: `Conflict detected: ${existingWo.workOrderCode} was updated on the server (${existingWo.updatedAt.toISOString()}) after your offline copy (${op.clientBaseUpdatedAt}).`,
              entityType: 'work_order',
              entityId: String(existingWo.id),
              serverRecord: existingWo as unknown as Record<string, unknown>,
            };
          }
        }

        const nextLabourCost =
          parsed.data.labourCost !== undefined
            ? Number(parsed.data.labourCost)
            : Number(existingWo.labourCost) || 0;
        const partsCostNum = Number(existingWo.partsCost) || 0;
        const nextTotalCost = (nextLabourCost + partsCostNum).toFixed(2);

        const [updatedWo] = await tx
          .update(workOrders)
          .set({
            diagnosis: parsed.data.diagnosis ?? existingWo.diagnosis,
            completionNotes: parsed.data.completionNotes ?? existingWo.completionNotes,
            labourHours: parsed.data.labourHours ?? existingWo.labourHours,
            labourCost: parsed.data.labourCost ?? existingWo.labourCost,
            downtimeHours: parsed.data.downtimeHours ?? existingWo.downtimeHours,
            totalCost: nextTotalCost,
            status: parsed.data.status ?? existingWo.status,
            updatedAt: new Date(),
          })
          .where(eq(workOrders.id, existingWo.id))
          .returning();

        await tx.insert(assetMaintenanceHistory).values({
          organisationId,
          assetId: existingWo.assetId,
          workOrderId: existingWo.id,
          maintenanceType: existingWo.maintenanceType,
          summary: `Offline update synced for ${existingWo.workOrderCode} (status: ${updatedWo.status}).`,
          performedByName: actorName,
          downtimeHours: updatedWo.downtimeHours,
          totalCost: updatedWo.totalCost,
          statusAtEvent: updatedWo.status,
        });

        await tx.insert(offlineSyncOperations).values({
          organisationId,
          userId,
          operationId: op.operationId,
          operationType: op.operationType,
          entityType: 'work_order',
          entityId: String(updatedWo.id),
          clientBaseUpdatedAt: op.clientBaseUpdatedAt || '',
          status: 'applied',
          summary: `Synced update to ${updatedWo.workOrderCode}.`,
        });

        await recordAuditLogFn(
          {
            organisationId,
            actorUserId: userId,
            actorEmail: actorEmail || actorName,
            action: 'offline.work_order_synced',
            entityType: 'work_order',
            entityId: String(updatedWo.id),
            summary: `Synced offline work order update for ${updatedWo.workOrderCode} (status: ${updatedWo.status}).`,
          },
          tx
        );

        return {
          operationId: op.operationId,
          status: 'applied' as const,
          message: `Synced update to ${updatedWo.workOrderCode}.`,
          entityType: 'work_order',
          entityId: String(updatedWo.id),
          serverRecord: updatedWo as unknown as Record<string, unknown>,
        };
      }

      if (op.operationType === 'transfer_draft') {
        if (!hasPermission(role, 'transfers:request')) {
          return {
            operationId: op.operationId,
            status: 'rejected' as const,
            message: `Role (${role}) cannot submit transfer requests.`,
          };
        }
        const parsed = transferDraftPayloadSchema.safeParse(op.payload);
        if (!parsed.success) {
          return {
            operationId: op.operationId,
            status: 'rejected' as const,
            message: 'Invalid offline transfer draft payload.',
          };
        }

        const asset = await assertAssetInOrg(organisationId, parsed.data.assetId);
        if (!asset) {
          return {
            operationId: op.operationId,
            status: 'rejected' as const,
            message: 'Referenced asset not found in organisation.',
          };
        }
        if (['disposed', 'retired', 'missing', 'stolen', 'in_transit'].includes(asset.status)) {
          return {
            operationId: op.operationId,
            status: 'rejected' as const,
            message: `Assets with status "${asset.status}" cannot be transferred.`,
          };
        }
        if (
          (asset.branchId ?? null) === (parsed.data.toBranchId ?? null) &&
          (asset.buildingId ?? null) === (parsed.data.toBuildingId ?? null) &&
          (asset.departmentId ?? null) === (parsed.data.toDepartmentId ?? null) &&
          (asset.floor || '') === parsed.data.toFloor &&
          (asset.room || '') === parsed.data.toRoom
        ) {
          return {
            operationId: op.operationId,
            status: 'rejected' as const,
            message: 'Transfer destination matches the asset’s current location.',
          };
        }
        if (parsed.data.toBranchId) {
          await assertBranchInOrg(organisationId, parsed.data.toBranchId);
        }
        if (parsed.data.toBuildingId) {
          await assertBuildingInOrg(
            organisationId,
            parsed.data.toBuildingId,
            parsed.data.toBranchId ?? undefined
          );
        }
        if (parsed.data.toDepartmentId) {
          await assertDepartmentInOrg(
            organisationId,
            parsed.data.toDepartmentId,
            parsed.data.toBranchId ?? undefined
          );
        }

        const year = new Date().getFullYear();
        const transferCode = await generateNextScopedCode(tx, {
          organisationId,
          counterKey: `transfer:${year}`,
          prefix: 'TRF',
          includeYear: true,
          padLength: 4,
        });

        // Strictly created as 'pending' requiring server approval
        const [transfer] = await tx
          .insert(assetTransfers)
          .values({
            organisationId,
            transferCode,
            assetId: asset.id,
            fromBranchId: asset.branchId,
            fromBuildingId: asset.buildingId,
            fromDepartmentId: asset.departmentId,
            fromLocationSummary: asset.room || 'Registered location',
            toBranchId: parsed.data.toBranchId ?? null,
            toBuildingId: parsed.data.toBuildingId ?? null,
            toDepartmentId: parsed.data.toDepartmentId ?? null,
            toFloor: parsed.data.toFloor,
            toRoom: parsed.data.toRoom,
            toLocationSummary: parsed.data.toRoom || 'Requested destination',
            reason: parsed.data.reason,
            status: 'pending',
            requestedByUserId: userId,
            requestedByName: actorName,
            requestNotes: `${parsed.data.notes ? `${parsed.data.notes} ` : ''}[Offline draft — requires server validation & approval]`,
            notes: `${parsed.data.notes ? `${parsed.data.notes} ` : ''}[Offline draft — requires server validation & approval]`,
          })
          .returning();

        await tx.insert(offlineSyncOperations).values({
          organisationId,
          userId,
          operationId: op.operationId,
          operationType: op.operationType,
          entityType: 'asset_transfer',
          entityId: String(transfer.id),
          clientBaseUpdatedAt: op.clientBaseUpdatedAt || '',
          status: 'applied',
          summary: `Created pending transfer request ${transfer.transferCode} from offline draft.`,
        });

        await recordAuditLogFn(
          {
            organisationId,
            actorUserId: userId,
            actorEmail: actorEmail || actorName,
            action: 'offline.transfer_draft_synced',
            entityType: 'asset_transfer',
            entityId: String(transfer.id),
            summary: `Created pending transfer ${transfer.transferCode} for ${asset.assetCode} from offline draft.`,
          },
          tx
        );

        return {
          operationId: op.operationId,
          status: 'applied' as const,
          message: `Submitted transfer request ${transfer.transferCode} for supervisor approval.`,
          entityType: 'asset_transfer',
          entityId: String(transfer.id),
        };
      }

      return {
        operationId: op.operationId,
        status: 'rejected' as const,
        message: 'Unsupported offline operation type.',
      };
    });
  },
};

export function createOfflineRouter(overrides: Partial<OfflineRouterDeps> = {}) {
  const deps: OfflineRouterDeps = { ...defaultOfflineDeps, ...overrides };
  const authGuard = deps.requireAuthMiddleware;
  const orgGuard = deps.requireOrgContextMiddleware;
  const router = Router();

  router.get(
    '/bundle',
    authGuard,
    orgGuard,
    requirePermission('assets:read'),
    async (req: AuthRequest, res: Response) => {
      try {
        const org = req.orgContext!.organisation;
        const data = await deps.getOfflineBundleData(
          org.id,
          req.orgContext!.role,
          req.orgContext!.membershipId
        );
        res.json({
          organisationId: org.id,
          organisationName: org.name,
          currency: org.currency,
          syncedAt: new Date().toISOString(),
          ...data,
        });
      } catch (error) {
        console.error('Failed to prepare offline bundle:', error);
        res.status(500).json({ error: 'Failed to prepare offline sync bundle.' });
      }
    }
  );

  router.post(
    '/sync',
    authGuard,
    orgGuard,
    requirePermission('org:read'),
    async (req: AuthRequest, res: Response) => {
      const parsed = syncBatchSchema.safeParse(req.body);
      if (!parsed.success) {
        const first = parsed.error.issues[0];
        res.status(400).json({
          error: first
            ? `${first.path.join('.') || 'Input'}: ${first.message}`
            : 'Invalid sync payload.',
        });
        return;
      }

      try {
        const started = Date.now();
        const orgId = req.orgContext!.organisation.id;
        const actorName = req.authUser!.fullName || req.authUser!.email;
        const results: OfflineSyncResult[] = [];

        for (const op of parsed.data.operations) {
          let auditFailed = false;
          try {
            const result = await deps.processOfflineOperation({
              organisationId: orgId,
              userId: req.authUser!.id,
              actorName,
              actorEmail: req.authUser!.email,
              role: req.orgContext!.role,
              membershipId: req.orgContext!.membershipId,
              op,
              recordAuditLogFn: async (entry, tx) => {
                try {
                  await deps.recordAuditLog(entry, tx);
                } catch (auditErr) {
                  auditFailed = true;
                  throw auditErr;
                }
              },
            });
            results.push(result);
          } catch (error) {
            if (auditFailed) {
              throw error;
            }
            if (error instanceof TenantOwnershipError) {
              results.push({
                operationId: op.operationId,
                status: 'rejected',
                message: error.message,
              });
            } else {
              results.push({
                operationId: op.operationId,
                status: 'rejected',
                message: 'Failed to process offline operation due to server validation error.',
              });
            }
          }
        }

        const appliedCount = results.filter((r) => r.status === 'applied').length;
        const conflictCount = results.filter((r) => r.status === 'conflict').length;

        if (appliedCount > 0) {
          await deps.recordAuditLog({
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'offline.batch_synced',
            entityType: 'offline_sync',
            entityId: `${appliedCount}`,
            summary: `Synchronised ${appliedCount} offline operation(s) (${conflictCount} conflict(s)).`,
          });
        }

        await deps.recordBackgroundJob({
          organisationId: orgId,
          jobType: 'offline_sync',
          status: conflictCount > 0 ? 'warning' : 'completed',
          itemsProcessed: results.length,
          summary: `Offline sync batch: ${appliedCount} applied, ${conflictCount} conflict(s).`,
          triggeredByUserId: req.authUser!.id,
          triggeredByName: actorName,
          durationMs: Date.now() - started,
        });

        res.json({
          syncedAt: new Date().toISOString(),
          results,
        });
      } catch (error) {
        console.error('Failed to synchronise offline operations:', error);
        res.status(500).json({ error: 'Failed to synchronise offline operations.' });
      }
    }
  );

  // Verify membership rows can also be inspected for offline capability without exposing tokens
  router.get(
    '/status',
    authGuard,
    orgGuard,
    requirePermission('org:read'),
    async (req: AuthRequest, res: Response) => {
      try {
        const orgId = req.orgContext!.organisation.id;
        const [{ total }] = await db
          .select({ total: count() })
          .from(offlineSyncOperations)
          .where(
            and(
              eq(offlineSyncOperations.organisationId, orgId),
              eq(offlineSyncOperations.userId, req.authUser!.id)
            )
          );
        const [{ membersCount }] = await db
          .select({ membersCount: count() })
          .from(organisationMemberships)
          .where(eq(organisationMemberships.organisationId, orgId));
        res.json({
          serverTime: new Date().toISOString(),
          syncedOperationsCount: Number(total),
          organisationMembersCount: Number(membersCount),
        });
      } catch {
        res.status(500).json({ error: 'Failed to check offline sync status.' });
      }
    }
  );

  return router;
}

export const offlineRouter = createOfflineRouter();
