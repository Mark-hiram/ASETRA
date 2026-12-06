import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import express from 'express';
import type { NextFunction, Response } from 'express';
import { TenantOwnershipError } from '../src/db/queries.ts';
import type { AuthRequest } from '../src/middleware/auth.ts';
import { createMaintenanceRouter } from '../src/server/routes/maintenance.ts';
import {
  computeNextDueDate,
  getDisallowedWorkOrderFieldsForRole,
  hasPermission,
  isMaintenanceOverdue,
  isUpcomingMaintenance,
} from '../src/shared/asetra.ts';

function createMaintenanceHarness() {
  const now = new Date();
  const users = new Map<
    number,
    { id: number; uid: string; email: string; fullName: string; avatarUrl: string; isPlatformSuperAdmin: boolean }
  >([
    [10, { id: 10, uid: 'uid-maint-mgr', email: 'maint@org1.com', fullName: 'Maya Manager', avatarUrl: '', isPlatformSuperAdmin: false }],
    [11, { id: 11, uid: 'uid-tech', email: 'tech@org1.com', fullName: 'Tariq Tech', avatarUrl: '', isPlatformSuperAdmin: false }],
    [12, { id: 12, uid: 'uid-staff', email: 'staff@org1.com', fullName: 'Sara Staff', avatarUrl: '', isPlatformSuperAdmin: false }],
    [13, { id: 13, uid: 'uid-tech-2', email: 'tech2@org1.com', fullName: 'Tunde Tech2', avatarUrl: '', isPlatformSuperAdmin: false }],
    [20, { id: 20, uid: 'uid-org2-mgr', email: 'admin@org2.com', fullName: 'Omar Org2', avatarUrl: '', isPlatformSuperAdmin: false }],
  ]);

  const orgs = [
    { id: 1, name: 'Alpha Org', slug: 'alpha', type: 'company', currency: 'USD', assetIdPrefix: 'ALP', subscriptionPlan: 'enterprise' },
    { id: 2, name: 'Beta Org', slug: 'beta', type: 'hospital', currency: 'USD', assetIdPrefix: 'BET', subscriptionPlan: 'professional' },
  ];

  const memberships = [
    { id: 101, organisationId: 1, userId: 10, invitedEmail: 'maint@org1.com', fullName: 'Maya Manager', role: 'maintenance_manager', branchId: null, departmentId: null, status: 'active', createdAt: now, updatedAt: now },
    { id: 102, organisationId: 1, userId: 11, invitedEmail: 'tech@org1.com', fullName: 'Tariq Tech', role: 'technician', branchId: null, departmentId: null, status: 'active', createdAt: now, updatedAt: now },
    { id: 103, organisationId: 1, userId: 12, invitedEmail: 'staff@org1.com', fullName: 'Sara Staff', role: 'staff_member', branchId: null, departmentId: null, status: 'active', createdAt: now, updatedAt: now },
    { id: 104, organisationId: 1, userId: 13, invitedEmail: 'tech2@org1.com', fullName: 'Tunde Tech2', role: 'technician', branchId: null, departmentId: null, status: 'active', createdAt: now, updatedAt: now },
    { id: 201, organisationId: 2, userId: 20, invitedEmail: 'admin@org2.com', fullName: 'Omar Org2', role: 'organisation_admin', branchId: null, departmentId: null, status: 'active', createdAt: now, updatedAt: now },
  ];

  const categories = [
    { id: 10, organisationId: 1, name: 'Generators', code: 'GEN', description: '', defaultUsefulLifeYears: 10, depreciationMethod: 'straight_line', requiresSerialNumber: true, createdAt: now },
    { id: 20, organisationId: 2, name: 'Medical Imaging', code: 'MED', description: '', defaultUsefulLifeYears: 8, depreciationMethod: 'straight_line', requiresSerialNumber: true, createdAt: now },
  ];

  const assetsStore: Array<Record<string, any>> = [
    {
      id: 100,
      organisationId: 1,
      assetCode: 'ALP-HQ-2026-0001',
      qrToken: 'qr-alp-0001',
      name: 'Backup Diesel Generator',
      categoryId: 10,
      description: 'Standby unit',
      serialNumber: 'GEN-8891',
      manufacturer: 'Cat',
      model: 'DE110',
      purchaseDate: '2026-01-10',
      purchaseCost: '15000.00',
      supplierName: 'PowerCo',
      warrantyExpiryDate: '2029-01-10',
      branchId: null,
      buildingId: null,
      departmentId: null,
      floor: 'G',
      room: 'Plant Room',
      custodianName: 'Sara Staff',
      custodianEmail: 'staff@org1.com',
      condition: 'good',
      status: 'active',
      photoUrl: '',
      documentUrl: '',
      registeredByUserId: 10,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 200,
      organisationId: 2,
      assetCode: 'BET-HQ-2026-0001',
      qrToken: 'qr-bet-0001',
      name: 'MRI Chiller',
      categoryId: 20,
      description: 'Clinical chiller',
      serialNumber: 'MRI-200',
      manufacturer: 'Siemens',
      model: 'C1',
      purchaseDate: '2026-01-10',
      purchaseCost: '22000.00',
      supplierName: 'MedCo',
      warrantyExpiryDate: '2029-01-10',
      branchId: null,
      buildingId: null,
      departmentId: null,
      floor: '1',
      room: 'Imaging',
      custodianName: 'Omar Org2',
      custodianEmail: 'admin@org2.com',
      condition: 'good',
      status: 'active',
      photoUrl: '',
      documentUrl: '',
      registeredByUserId: 20,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const schedulesStore: Array<Record<string, any>> = [];
  const faultsStore: Array<Record<string, any>> = [];
  const workOrdersStore: Array<Record<string, any>> = [];
  const partsStore: Array<Record<string, any>> = [
    {
      id: 500,
      organisationId: 1,
      partCode: 'PRT-2026-0001',
      name: 'Oil Filter Kit',
      description: 'Heavy duty filter',
      category: 'Filters',
      supplierName: 'PowerCo',
      unit: 'pcs',
      unitCost: '45.00',
      quantityOnHand: 4,
      minimumStockLevel: 2,
      storageLocation: 'Bay A',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 600,
      organisationId: 2,
      partCode: 'PRT-2026-9001',
      name: 'Cryogen Valve',
      description: 'Org 2 part',
      category: 'Medical',
      supplierName: 'MedCo',
      unit: 'pcs',
      unitCost: '320.00',
      quantityOnHand: 3,
      minimumStockLevel: 1,
      storageLocation: 'Med Store',
      createdAt: now,
      updatedAt: now,
    },
  ];
  const partTxStore: Array<Record<string, any>> = [];
  const historyStore: Array<Record<string, any>> = [];
  const notificationsStore: Array<Record<string, any>> = [
    {
      id: 901,
      organisationId: 1,
      recipientUserId: 11,
      recipientRole: 'technician',
      category: 'task_assigned',
      title: 'Technician Work Order Assigned',
      message: 'Inspect radiator clamp',
      entityType: 'work_order',
      entityId: '1',
      isRead: false,
      createdAt: now,
    },
    {
      id: 902,
      organisationId: 2,
      recipientUserId: 20,
      recipientRole: 'organisation_admin',
      category: 'fault_reported',
      title: 'Org 2 Alert',
      message: 'MRI Chiller check',
      entityType: 'fault',
      entityId: '2',
      isRead: false,
      createdAt: now,
    },
  ];
  const auditLogs: Array<Record<string, unknown>> = [];

  let nextId = 1000;

  const requireAuthMiddleware = async (req: AuthRequest, res: Response, next: NextFunction) => {
    const rawId = req.headers['x-test-user-id'];
    const uid = typeof rawId === 'string' ? Number(rawId) : NaN;
    const user = users.get(uid);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    req.authUser = user;
    next();
  };

  const requireOrgContextMiddleware = async (req: AuthRequest, res: Response, next: NextFunction) => {
    const rawOrg = req.headers['x-organisation-id'];
    const orgId = typeof rawOrg === 'string' ? Number(rawOrg) : NaN;
    const org = orgs.find((o) => o.id === orgId);
    if (!org) {
      res.status(400).json({ error: 'Valid X-Organisation-Id header is required.' });
      return;
    }
    const m = memberships.find(
      (item) => item.organisationId === orgId && item.userId === req.authUser!.id && item.status === 'active'
    );
    if (!m) {
      res.status(403).json({ error: 'Access denied: you do not belong to this organisation.' });
      return;
    }
    req.orgContext = { organisation: org as any, role: m.role, membershipId: m.id };
    next();
  };

  const router = createMaintenanceRouter({
    requireAuthMiddleware,
    requireOrgContextMiddleware,
    assertAssetInOrg: async (orgId, assetId) => {
      const a = assetsStore.find((item) => item.id === assetId);
      if (!a) return null;
      if (a.organisationId !== orgId) {
        throw new TenantOwnershipError(403, 'Cross-organisation access denied.');
      }
      return a as any;
    },
    assertCategoryInOrg: async (orgId, catId) => {
      const c = categories.find((item) => item.id === catId);
      if (!c) throw new TenantOwnershipError(400, 'Selected category does not exist.');
      if (c.organisationId !== orgId) throw new TenantOwnershipError(403, 'Cross-organisation access denied.');
      return c as any;
    },
    assertMembershipInOrg: async (orgId, membershipId) => {
      const m = memberships.find((item) => item.id === membershipId);
      if (!m) return null;
      if (m.organisationId !== orgId) throw new TenantOwnershipError(403, 'Cross-organisation access denied.');
      return m as any;
    },
    recordAuditLog: async (entry) => {
      auditLogs.push(entry);
    },

    listSchedules: async (orgId) =>
      schedulesStore
        .filter((s) => s.organisationId === orgId)
        .map((s) => ({
          schedule: s as any,
          assetCode: assetsStore.find((a) => a.id === s.assetId)?.assetCode || null,
          assetName: assetsStore.find((a) => a.id === s.assetId)?.name || null,
          categoryName: categories.find((c) => c.id === s.categoryId)?.name || null,
        })),
    createSchedule: async (input) => {
      const id = nextId++;
      const row = {
        id,
        ...input,
        scheduleCode: `PMS-2026-${String(id)}`,
        lastCompletedDate: '',
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      schedulesStore.push(row);
      return row as any;
    },
    getScheduleInOrg: async (orgId, id) => {
      const found = schedulesStore.find((s) => s.id === id);
      if (!found) return null;
      if (found.organisationId !== orgId) throw new TenantOwnershipError(403, 'Cross-organisation access denied.');
      return found as any;
    },
    updateSchedule: async (orgId, id, updates) => {
      const found = schedulesStore.find((s) => s.id === id && s.organisationId === orgId);
      if (!found) return null;
      Object.assign(found, updates, { updatedAt: new Date() });
      return found as any;
    },
    completeScheduleCycle: async (input) => {
      const found = schedulesStore.find((s) => s.id === input.scheduleId && s.organisationId === input.organisationId);
      if (!found) return null;
      found.lastCompletedDate = input.completedDate;
      found.nextDueDate = input.nextDueDate;
      found.updatedAt = new Date();
      if (found.assetId) {
        historyStore.push({
          id: nextId++,
          organisationId: input.organisationId,
          assetId: found.assetId,
          workOrderId: null,
          faultReportId: null,
          scheduleId: found.id,
          maintenanceType: 'preventive',
          summary: `Completed preventive schedule ${found.scheduleCode}`,
          reportedByName: '',
          assignedByName: '',
          performedByName: input.actorName,
          approvedByName: input.actorName,
          downtimeHours: input.downtimeHours,
          totalCost: input.totalCost,
          statusAtEvent: 'completed',
          occurredAt: new Date(),
        });
      }
      return found as any;
    },

    listFaults: async (orgId) =>
      faultsStore
        .filter((f) => f.organisationId === orgId)
        .map((f) => ({
          fault: f as any,
          assetCode: assetsStore.find((a) => a.id === f.assetId)?.assetCode || null,
          assetName: assetsStore.find((a) => a.id === f.assetId)?.name || null,
          assetStatus: assetsStore.find((a) => a.id === f.assetId)?.status || null,
          branchName: null,
          buildingName: null,
          departmentName: null,
        })),
    getFaultInOrg: async (orgId, id) => {
      const found = faultsStore.find((f) => f.id === id);
      if (!found) return null;
      if (found.organisationId !== orgId) throw new TenantOwnershipError(403, 'Cross-organisation access denied.');
      return found as any;
    },
    createFault: async (input) => {
      const id = nextId++;
      const row = {
        id,
        organisationId: input.organisationId,
        faultCode: `FLT-2026-${id}`,
        assetId: input.assetId,
        title: input.title,
        description: input.description,
        severity: input.severity,
        status: 'reported',
        reportedByUserId: input.reportedByUserId,
        reportedByName: input.reportedByName,
        reviewedByUserId: null,
        reviewedByName: '',
        assignedTechnicianMembershipId: null,
        assignedTechnicianName: '',
        reportedDate: input.reportedDate,
        locationSummary: input.locationSummary,
        photoUrl: input.photoUrl,
        resolutionNotes: '',
        resolvedAt: null,
        closedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      faultsStore.push(row);
      return row as any;
    },
    updateFault: async ({ organisationId, faultId, updates }) => {
      const found = faultsStore.find((f) => f.id === faultId && f.organisationId === organisationId);
      if (!found) return null;
      Object.assign(found, updates, { updatedAt: new Date() });
      return found as any;
    },
    convertFaultToWorkOrder: async (input) => {
      const fault = faultsStore.find((f) => f.id === input.faultId);
      if (!fault || fault.organisationId !== input.organisationId) {
        throw new TenantOwnershipError(403, 'Fault report does not belong to organisation.');
      }
      const woId = nextId++;
      const wo = {
        id: woId,
        organisationId: input.organisationId,
        workOrderCode: `WO-2026-${woId}`,
        assetId: fault.assetId,
        faultReportId: fault.id,
        scheduleId: null,
        maintenanceType: 'corrective',
        title: input.title,
        diagnosis: fault.description,
        repairInstructions: input.repairInstructions,
        priority: input.priority,
        dueDate: input.dueDate,
        status: input.assignedTechnicianMembershipId ? 'assigned' : 'open',
        assignedTechnicianMembershipId: input.assignedTechnicianMembershipId,
        assignedTechnicianName: input.assignedTechnicianName,
        maintenanceManagerMembershipId: input.maintenanceManagerMembershipId,
        maintenanceManagerName: input.maintenanceManagerName,
        labourHours: '0.00',
        labourCost: '0.00',
        partsCost: '0.00',
        totalCost: '0.00',
        downtimeHours: '0.00',
        completionNotes: '',
        verifiedByUserId: null,
        verifiedByName: '',
        verifiedAt: null,
        completedAt: null,
        createdByUserId: input.actorUserId,
        createdByName: input.actorName,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      workOrdersStore.push(wo);
      fault.status = 'in_progress';
      if (input.markAssetInMaintenance) {
        const asset = assetsStore.find((a) => a.id === fault.assetId);
        if (asset) asset.status = 'in_maintenance';
      }
      return { workOrder: wo as any, fault: fault as any };
    },

    listWorkOrders: async (orgId) =>
      workOrdersStore
        .filter((w) => w.organisationId === orgId)
        .map((w) => ({
          workOrder: w as any,
          assetCode: assetsStore.find((a) => a.id === w.assetId)?.assetCode || null,
          assetName: assetsStore.find((a) => a.id === w.assetId)?.name || null,
          faultCode: faultsStore.find((f) => f.id === w.faultReportId)?.faultCode || null,
          scheduleCode: null,
        })),
    getWorkOrderDetail: async (orgId, woId) => {
      const wo = workOrdersStore.find((w) => w.id === woId);
      if (!wo) return null;
      if (wo.organisationId !== orgId) throw new TenantOwnershipError(403, 'Cross-organisation access denied.');
      const partsUsed = partTxStore
        .filter((tx) => tx.workOrderId === woId)
        .map((tx) => {
          const p = partsStore.find((item) => item.id === tx.sparePartId);
          return { ...tx, partCode: p?.partCode || '', partName: p?.name || '', unit: p?.unit || 'pcs' };
        });
      return {
        workOrder: wo as any,
        assetCode: assetsStore.find((a) => a.id === wo.assetId)?.assetCode || null,
        assetName: assetsStore.find((a) => a.id === wo.assetId)?.name || null,
        faultCode: faultsStore.find((f) => f.id === wo.faultReportId)?.faultCode || null,
        partsUsed: partsUsed as any,
      };
    },
    createWorkOrder: async (input) => {
      const id = nextId++;
      const wo = {
        id,
        ...input,
        workOrderCode: `WO-2026-${id}`,
        status: input.assignedTechnicianMembershipId ? 'assigned' : 'open',
        labourHours: '0.00',
        labourCost: '0.00',
        partsCost: '0.00',
        totalCost: '0.00',
        downtimeHours: '0.00',
        completionNotes: '',
        verifiedByUserId: null,
        verifiedByName: '',
        verifiedAt: null,
        completedAt: null,
        createdByUserId: input.actorUserId,
        createdByName: input.actorName,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      workOrdersStore.push(wo);
      return wo as any;
    },
    updateWorkOrder: async ({ organisationId, workOrderId, updates }) => {
      const wo = workOrdersStore.find((w) => w.id === workOrderId);
      if (!wo) return null;
      if (wo.organisationId !== organisationId) throw new TenantOwnershipError(403, 'Cross-organisation access denied.');
      Object.assign(wo, updates, { updatedAt: new Date() });
      wo.totalCost = (Number(wo.labourCost) + Number(wo.partsCost)).toFixed(2);
      return wo as any;
    },
    consumeSparePartOnWorkOrder: async ({ organisationId, workOrderId, sparePartId, quantity, note, actorUserId, actorName }) => {
      const wo = workOrdersStore.find((w) => w.id === workOrderId);
      if (!wo || wo.organisationId !== organisationId) {
        throw new TenantOwnershipError(403, 'Work order does not belong to organisation.');
      }
      const part = partsStore.find((p) => p.id === sparePartId);
      if (!part || part.organisationId !== organisationId) {
        throw new TenantOwnershipError(403, 'Spare part does not belong to organisation.');
      }
      if (part.quantityOnHand < quantity) {
        throw new TenantOwnershipError(
          409,
          `Insufficient stock for ${part.name}. Available: ${part.quantityOnHand}, requested: ${quantity}.`
        );
      }
      const before = part.quantityOnHand;
      part.quantityOnHand -= quantity;
      const lineTotal = (Number(part.unitCost) * quantity).toFixed(2);
      wo.partsCost = (Number(wo.partsCost) + Number(lineTotal)).toFixed(2);
      wo.totalCost = (Number(wo.labourCost) + Number(wo.partsCost)).toFixed(2);

      const tx = {
        id: nextId++,
        organisationId,
        sparePartId,
        workOrderId,
        transactionType: 'consumed',
        quantityDelta: -quantity,
        quantityBefore: before,
        quantityAfter: part.quantityOnHand,
        unitCost: part.unitCost,
        totalCost: lineTotal,
        referenceNote: note,
        performedByUserId: actorUserId,
        performedByName: actorName,
        createdAt: new Date(),
      };
      partTxStore.push(tx);
      return { workOrder: wo as any, sparePart: part as any, transaction: tx as any };
    },
    verifyAndCloseWorkOrder: async (input) => {
      const wo = workOrdersStore.find((w) => w.id === input.workOrderId);
      if (!wo || wo.organisationId !== input.organisationId) {
        throw new TenantOwnershipError(403, 'Work order does not belong to organisation.');
      }
      wo.status = 'closed';
      wo.verifiedByUserId = input.actorUserId;
      wo.verifiedByName = input.actorName;
      wo.verifiedAt = new Date();
      wo.completedAt = wo.completedAt || new Date();
      if (input.completionNotes) wo.completionNotes = input.completionNotes;
      const asset = assetsStore.find((a) => a.id === wo.assetId);
      if (asset) {
        asset.status = input.assetStatusAfterRepair;
        if (input.assetConditionAfterRepair) asset.condition = input.assetConditionAfterRepair;
      }
      if (wo.faultReportId) {
        const fault = faultsStore.find((f) => f.id === wo.faultReportId);
        if (fault) fault.status = 'closed';
      }
      historyStore.push({
        id: nextId++,
        organisationId: input.organisationId,
        assetId: wo.assetId,
        workOrderId: wo.id,
        faultReportId: wo.faultReportId,
        scheduleId: wo.scheduleId,
        maintenanceType: wo.maintenanceType,
        summary: `Closed work order ${wo.workOrderCode}`,
        reportedByName: '',
        assignedByName: '',
        performedByName: wo.assignedTechnicianName,
        approvedByName: input.actorName,
        downtimeHours: wo.downtimeHours,
        totalCost: wo.totalCost,
        statusAtEvent: 'closed',
        occurredAt: new Date(),
      });
      return wo as any;
    },

    listTechnicians: async (orgId) =>
      memberships
        .filter((m) => m.organisationId === orgId && m.role === 'technician')
        .map((m) => ({
          membership: m as any,
          workOrders: workOrdersStore.filter((w) => w.assignedTechnicianMembershipId === m.id) as any,
          schedules: schedulesStore.filter((s) => s.assignedTechnicianMembershipId === m.id) as any,
        })),

    listSpareParts: async (orgId) => partsStore.filter((p) => p.organisationId === orgId) as any,
    getSparePartInOrg: async (orgId, partId) => {
      const p = partsStore.find((item) => item.id === partId);
      if (!p) return null;
      if (p.organisationId !== orgId) throw new TenantOwnershipError(403, 'Cross-organisation access denied.');
      return p as any;
    },
    createSparePart: async (input) => {
      const part = { id: nextId++, ...input, createdAt: new Date(), updatedAt: new Date() };
      partsStore.push(part);
      return part as any;
    },
    updateSparePart: async (orgId, partId, updates) => {
      const p = partsStore.find((item) => item.id === partId && item.organisationId === orgId);
      if (!p) return null;
      Object.assign(p, updates, { updatedAt: new Date() });
      return p as any;
    },
    adjustSparePartStock: async ({ organisationId, partId, transactionType, quantityDelta, referenceNote, actorUserId, actorName }) => {
      const p = partsStore.find((item) => item.id === partId);
      if (!p || p.organisationId !== organisationId) {
        throw new TenantOwnershipError(403, 'Spare part does not belong to organisation.');
      }
      if (p.quantityOnHand + quantityDelta < 0) {
        throw new TenantOwnershipError(409, 'Stock cannot drop below zero.');
      }
      const before = p.quantityOnHand;
      p.quantityOnHand += quantityDelta;
      const tx = {
        id: nextId++,
        organisationId,
        sparePartId: partId,
        workOrderId: null,
        transactionType,
        quantityDelta,
        quantityBefore: before,
        quantityAfter: p.quantityOnHand,
        unitCost: p.unitCost,
        totalCost: (Number(p.unitCost) * Math.abs(quantityDelta)).toFixed(2),
        referenceNote,
        performedByUserId: actorUserId,
        performedByName: actorName,
        createdAt: new Date(),
      };
      partTxStore.push(tx);
      return { sparePart: p as any, transaction: tx as any };
    },
    listSparePartTransactions: async (orgId, partId) =>
      partTxStore.filter((t) => t.organisationId === orgId && t.sparePartId === partId) as any,

    getAssetMaintenanceHistory: async (orgId, assetId) => ({
      history: historyStore.filter((h) => h.organisationId === orgId && h.assetId === assetId) as any,
      faults: faultsStore.filter((f) => f.organisationId === orgId && f.assetId === assetId) as any,
      workOrders: workOrdersStore.filter((w) => w.organisationId === orgId && w.assetId === assetId) as any,
      schedules: schedulesStore.filter((s) => s.organisationId === orgId && s.assetId === assetId) as any,
    }),

    getMaintenanceReportsData: async (orgId) => ({
      assetsList: assetsStore.filter((a) => a.organisationId === orgId) as any,
      schedulesList: schedulesStore.filter((s) => s.organisationId === orgId) as any,
      faultsList: faultsStore.filter((f) => f.organisationId === orgId) as any,
      workOrdersList: workOrdersStore.filter((w) => w.organisationId === orgId) as any,
      partsList: partsStore.filter((p) => p.organisationId === orgId) as any,
      membersList: memberships.filter((m) => m.organisationId === orgId) as any,
    }),

    listNotifications: async (orgId, userId, role) => {
      const isManagerOrAdmin =
        hasPermission(role, 'maintenance:manage') ||
        hasPermission(role, 'assignments:manage') ||
        hasPermission(role, 'org:update');
      return {
        persisted: notificationsStore.filter(
          (n) =>
            n.organisationId === orgId &&
            (isManagerOrAdmin || n.recipientUserId === userId || n.recipientRole === role)
        ) as any,
        schedules: schedulesStore.filter((s) => s.organisationId === orgId) as any,
        workOrders: workOrdersStore.filter((w) => w.organisationId === orgId) as any,
        lowStockParts: partsStore.filter((p) => p.organisationId === orgId && p.quantityOnHand <= p.minimumStockLevel) as any,
      };
    },
    markNotificationRead: async (orgId, id, userId, role) => {
      const isManagerOrAdmin =
        hasPermission(role, 'maintenance:manage') || hasPermission(role, 'org:update');
      const n = notificationsStore.find(
        (item) =>
          item.id === id &&
          item.organisationId === orgId &&
          (isManagerOrAdmin || item.recipientUserId === userId || item.recipientRole === role)
      );
      if (!n) return null;
      n.isRead = true;
      return n as any;
    },
    markAllNotificationsRead: async () => undefined,
  });

  const app = express();
  app.use(express.json());
  app.use('/api/maintenance', router);

  return {
    app,
    assetsStore,
    schedulesStore,
    faultsStore,
    workOrdersStore,
    partsStore,
    historyStore,
    notificationsStore,
    auditLogs,
  };
}

async function callJson(baseUrl: string, path: string, options: { method?: string; userId?: number; orgId?: number; body?: unknown }) {
  const headers: Record<string, string> = {};
  if (options.userId !== undefined) headers['x-test-user-id'] = String(options.userId);
  if (options.orgId !== undefined) headers['x-organisation-id'] = String(options.orgId);
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  return { status: res.status, data: await res.json() };
}

describe('ASETRA Phase 2 Maintenance & Repairs Module', () => {
  const h = createMaintenanceHarness();
  let server: http.Server;
  let baseUrl = '';
  let scheduleId = 0;
  let faultId = 0;
  let workOrderId = 0;

  before(async () => {
    server = http.createServer(h.app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  });

  it('computes preventive due dates and overdue/upcoming status accurately', () => {
    assert.equal(computeNextDueDate('2026-01-15', 'daily'), '2026-01-16');
    assert.equal(computeNextDueDate('2026-01-15', 'weekly'), '2026-01-22');
    assert.equal(computeNextDueDate('2026-01-15', 'monthly'), '2026-02-15');
    assert.equal(computeNextDueDate('2026-01-15', 'quarterly'), '2026-04-15');
    assert.equal(computeNextDueDate('2026-01-15', 'annual'), '2027-01-15');
    assert.equal(computeNextDueDate('2026-01-15', 'custom', 10), '2026-01-25');

    assert.equal(isMaintenanceOverdue('2026-01-01', 'open', '2026-01-10'), true);
    assert.equal(isMaintenanceOverdue('2026-01-01', 'closed', '2026-01-10'), false);
    assert.equal(isUpcomingMaintenance('2026-01-20', 'active', 14, '2026-01-10'), true);
    assert.equal(isUpcomingMaintenance('2026-02-10', 'active', 14, '2026-01-10'), false);
    assert.deepEqual(
      getDisallowedWorkOrderFieldsForRole('technician', ['diagnosis', 'priority']),
      ['priority']
    );
  });

  it('creates and completes preventive maintenance schedules cleanly', async () => {
    const createRes = await callJson(baseUrl, '/api/maintenance/schedules', {
      method: 'POST',
      userId: 10,
      orgId: 1,
      body: {
        title: 'Monthly Generator Load Test',
        assetId: 100,
        frequency: 'monthly',
        nextDueDate: '2026-03-01',
        assignedTechnicianMembershipId: 102,
        estimatedHours: '2.00',
        instructions: 'Run load bank for 45 mins',
      },
    });
    assert.equal(createRes.status, 201);
    scheduleId = createRes.data.schedule.id;

    const completeRes = await callJson(baseUrl, `/api/maintenance/schedules/${scheduleId}/complete`, {
      method: 'POST',
      userId: 11,
      orgId: 1,
      body: {
        completedDate: '2026-03-01',
        notes: 'Voltage stable at 400V',
        downtimeHours: '0.50',
        totalCost: '120.00',
      },
    });
    assert.equal(completeRes.status, 200);
    assert.equal(completeRes.data.schedule.nextDueDate, '2026-04-01');
  });

  it('lets staff report faults and managers convert faults into work orders', async () => {
    const faultRes = await callJson(baseUrl, '/api/maintenance/faults', {
      method: 'POST',
      userId: 12,
      orgId: 1,
      body: {
        assetId: 100,
        title: 'Coolant leak under radiator',
        description: 'Visible green coolant drip after test run',
        severity: 'high',
        locationSummary: 'Plant Room',
      },
    });
    assert.equal(faultRes.status, 201);
    faultId = faultRes.data.fault.id;

    // Staff cannot convert faults into work orders
    const staffConvert = await callJson(baseUrl, `/api/maintenance/faults/${faultId}/convert-to-work-order`, {
      method: 'POST',
      userId: 12,
      orgId: 1,
      body: {},
    });
    assert.equal(staffConvert.status, 403);

    const mgrConvert = await callJson(baseUrl, `/api/maintenance/faults/${faultId}/convert-to-work-order`, {
      method: 'POST',
      userId: 10,
      orgId: 1,
      body: {
        assignedTechnicianMembershipId: 102,
        dueDate: '2026-03-05',
        repairInstructions: 'Inspect hose clamp and pressure test cooling loop',
        markAssetInMaintenance: true,
      },
    });
    assert.equal(mgrConvert.status, 201);
    workOrderId = mgrConvert.data.workOrder.id;
    assert.equal(h.assetsStore.find((a) => a.id === 100)?.status, 'in_maintenance');
  });

  it('restricts technicians on work orders and tracks spare part consumption accurately', async () => {
    // Technician blocked from modifying managerial fields or closing WO
    const forbiddenField = await callJson(baseUrl, `/api/maintenance/work-orders/${workOrderId}`, {
      method: 'PATCH',
      userId: 11,
      orgId: 1,
      body: { priority: 'low' },
    });
    assert.equal(forbiddenField.status, 403);

    const forbiddenClose = await callJson(baseUrl, `/api/maintenance/work-orders/${workOrderId}`, {
      method: 'PATCH',
      userId: 11,
      orgId: 1,
      body: { status: 'closed' },
    });
    assert.equal(forbiddenClose.status, 403);

    // Technician can consume spare parts (valid qty) and gets 409 on insufficient stock
    const badPartRes = await callJson(baseUrl, `/api/maintenance/work-orders/${workOrderId}/parts`, {
      method: 'POST',
      userId: 11,
      orgId: 1,
      body: { sparePartId: 500, quantity: 99, note: 'Too many' },
    });
    assert.equal(badPartRes.status, 409);

    const goodPartRes = await callJson(baseUrl, `/api/maintenance/work-orders/${workOrderId}/parts`, {
      method: 'POST',
      userId: 11,
      orgId: 1,
      body: { sparePartId: 500, quantity: 2, note: 'Replaced seals & filter' },
    });
    assert.equal(goodPartRes.status, 201);
    assert.equal(goodPartRes.data.sparePart.quantityOnHand, 2);
    assert.equal(goodPartRes.data.workOrder.partsCost, '90.00');

    // Technician moves WO to pending_verification
    const techDone = await callJson(baseUrl, `/api/maintenance/work-orders/${workOrderId}`, {
      method: 'PATCH',
      userId: 11,
      orgId: 1,
      body: {
        diagnosis: 'Loose lower radiator clamp',
        completionNotes: 'Clamp replaced and pressure tested',
        labourHours: '1.50',
        labourCost: '75.00',
        downtimeHours: '2.00',
        status: 'pending_verification',
      },
    });
    assert.equal(techDone.status, 200);
    assert.equal(techDone.data.workOrder.totalCost, '165.00');

    // Technician cannot supervisor-verify closure
    const techVerify = await callJson(baseUrl, `/api/maintenance/work-orders/${workOrderId}/verify`, {
      method: 'POST',
      userId: 11,
      orgId: 1,
      body: { assetStatusAfterRepair: 'active' },
    });
    assert.equal(techVerify.status, 403);

    // Manager verifies and closes WO, restoring asset to active
    const mgrVerify = await callJson(baseUrl, `/api/maintenance/work-orders/${workOrderId}/verify`, {
      method: 'POST',
      userId: 10,
      orgId: 1,
      body: { assetStatusAfterRepair: 'active', assetConditionAfterRepair: 'good' },
    });
    assert.equal(mgrVerify.status, 200);
    assert.equal(mgrVerify.data.workOrder.status, 'closed');
    assert.equal(h.assetsStore.find((a) => a.id === 100)?.status, 'active');
  });

  it('enforces multi-organisation isolation and reporting RBAC', async () => {
    const crossOrgWo = await callJson(baseUrl, `/api/maintenance/work-orders/${workOrderId}`, {
      method: 'GET',
      userId: 20,
      orgId: 2,
    });
    assert.equal(crossOrgWo.status, 403);

    const openWoRes = await callJson(baseUrl, '/api/maintenance/work-orders', {
      method: 'POST',
      userId: 10,
      orgId: 1,
      body: {
        assetId: 100,
        title: 'Cross-org spare part isolation check',
        maintenanceType: 'corrective',
        priority: 'medium',
        dueDate: '2026-03-10',
      },
    });
    assert.equal(openWoRes.status, 201);

    const crossOrgPart = await callJson(
      baseUrl,
      `/api/maintenance/work-orders/${openWoRes.data.workOrder.id}/parts`,
      {
        method: 'POST',
        userId: 10,
        orgId: 1,
        body: { sparePartId: 600, quantity: 1 },
      }
    );
    assert.equal(crossOrgPart.status, 403);

    const staffReport = await callJson(baseUrl, '/api/maintenance/reports', {
      method: 'GET',
      userId: 12,
      orgId: 1,
    });
    assert.equal(staffReport.status, 403);

    const mgrReport = await callJson(baseUrl, '/api/maintenance/reports', {
      method: 'GET',
      userId: 10,
      orgId: 1,
    });
    assert.equal(mgrReport.status, 200);
    assert.equal(mgrReport.data.summary.totalMaintenanceCost, 165);
  });

  it('scopes notifications by organisation and recipient role/user (prevents IDOR)', async () => {
    // Staff member (User 12) cannot mark Technician (User 11) notification 901 as read
    const staffAttempt = await callJson(baseUrl, '/api/maintenance/notifications/901/read', {
      method: 'PATCH',
      userId: 12,
      orgId: 1,
    });
    assert.equal(staffAttempt.status, 404);
    assert.equal(h.notificationsStore.find((n) => n.id === 901)?.isRead, false);

    // Org 2 admin (User 20) cannot mark Org 1 notification 901 as read
    const crossOrgAttempt = await callJson(baseUrl, '/api/maintenance/notifications/901/read', {
      method: 'PATCH',
      userId: 20,
      orgId: 2,
    });
    assert.equal(crossOrgAttempt.status, 404);
    assert.equal(h.notificationsStore.find((n) => n.id === 901)?.isRead, false);

    // Staff member listing does not include technician-only notification 901
    const staffList = await callJson(baseUrl, '/api/maintenance/notifications', {
      method: 'GET',
      userId: 12,
      orgId: 1,
    });
    assert.equal(staffList.status, 200);
    assert.equal(staffList.data.notifications.some((n: any) => n.id === 901), false);

    // Assigned technician (User 11) can read and mark notification 901 as read
    const techMark = await callJson(baseUrl, '/api/maintenance/notifications/901/read', {
      method: 'PATCH',
      userId: 11,
      orgId: 1,
    });
    assert.equal(techMark.status, 200);
    assert.equal(techMark.data.notification.isRead, true);
  });

  it('enforces negative decimal validation, schedule/work-order/fault workflow states, ownership & separation of duties', async () => {
    // 1. Negative decimal fields rejected with 400 (never silently clamped to 0.00)
    const negSchedule = await callJson(baseUrl, '/api/maintenance/schedules', {
      method: 'POST',
      userId: 10,
      orgId: 1,
      body: {
        title: 'Negative hours test',
        assetId: 100,
        frequency: 'monthly',
        nextDueDate: '2026-06-01',
        estimatedHours: -2,
      },
    });
    assert.equal(negSchedule.status, 400);

    // 2. Schedule completion: unassigned technician blocked (403); paused schedule blocked (409)
    const pausedSched = await callJson(baseUrl, '/api/maintenance/schedules', {
      method: 'POST',
      userId: 10,
      orgId: 1,
      body: {
        title: 'Quarterly Valve Check',
        assetId: 100,
        frequency: 'quarterly',
        nextDueDate: '2026-06-01',
        assignedTechnicianMembershipId: 102,
      },
    });
    assert.equal(pausedSched.status, 201);
    const sid = pausedSched.data.schedule.id;

    const otherTechComplete = await callJson(baseUrl, `/api/maintenance/schedules/${sid}/complete`, {
      method: 'POST',
      userId: 13,
      orgId: 1,
      body: { completedDate: '2026-06-01' },
    });
    assert.equal(otherTechComplete.status, 403);

    await callJson(baseUrl, `/api/maintenance/schedules/${sid}`, {
      method: 'PATCH',
      userId: 10,
      orgId: 1,
      body: { status: 'paused' },
    });
    const completePaused = await callJson(baseUrl, `/api/maintenance/schedules/${sid}/complete`, {
      method: 'POST',
      userId: 11,
      orgId: 1,
      body: { completedDate: '2026-06-01' },
    });
    assert.equal(completePaused.status, 409);

    // 3. Work order guards: unowned tech blocked (403), manager PATCH status=closed blocked (403), invalid open->pending_verification blocked (409), verify before completion blocked (409), self-verify blocked (403)
    const openWoRes = await callJson(baseUrl, '/api/maintenance/work-orders', {
      method: 'POST',
      userId: 10,
      orgId: 1,
      body: {
        assetId: 100,
        title: 'Inspect Oil Pump',
        dueDate: '2026-06-15',
      },
    });
    assert.equal(openWoRes.status, 201);
    const openWoId = openWoRes.data.workOrder.id;

    // Cannot jump directly from open -> pending_verification without execution
    const invalidTransition = await callJson(baseUrl, `/api/maintenance/work-orders/${openWoId}`, {
      method: 'PATCH',
      userId: 10,
      orgId: 1,
      body: { status: 'pending_verification' },
    });
    assert.equal(invalidTransition.status, 409);

    // Assign to technician 11 (membership 102)
    await callJson(baseUrl, `/api/maintenance/work-orders/${openWoId}`, {
      method: 'PATCH',
      userId: 10,
      orgId: 1,
      body: { assignedTechnicianMembershipId: 102, status: 'assigned' },
    });

    // Unassigned technician 13 cannot update WO or issue parts
    const otherTechWo = await callJson(baseUrl, `/api/maintenance/work-orders/${openWoId}`, {
      method: 'PATCH',
      userId: 13,
      orgId: 1,
      body: { status: 'in_progress' },
    });
    assert.equal(otherTechWo.status, 403);

    const otherTechPart = await callJson(baseUrl, `/api/maintenance/work-orders/${openWoId}/parts`, {
      method: 'POST',
      userId: 13,
      orgId: 1,
      body: { sparePartId: 500, quantity: 1 },
    });
    assert.equal(otherTechPart.status, 403);

    // Manager blocked from setting status='closed' via PATCH (must use /verify)
    const mgrPatchClose = await callJson(baseUrl, `/api/maintenance/work-orders/${openWoId}`, {
      method: 'PATCH',
      userId: 10,
      orgId: 1,
      body: { status: 'closed' },
    });
    assert.equal(mgrPatchClose.status, 403);

    // Negative labourCost returns 400
    const negWoCost = await callJson(baseUrl, `/api/maintenance/work-orders/${openWoId}`, {
      method: 'PATCH',
      userId: 11,
      orgId: 1,
      body: { labourCost: -25 },
    });
    assert.equal(negWoCost.status, 400);

    // Cannot verify WO that is not pending_verification/completed (409)
    const earlyVerify = await callJson(baseUrl, `/api/maintenance/work-orders/${openWoId}/verify`, {
      method: 'POST',
      userId: 10,
      orgId: 1,
      body: { assetStatusAfterRepair: 'active' },
    });
    assert.equal(earlyVerify.status, 409);

    // Assigned manager (10 -> membership 101) cannot self-verify a WO assigned to themselves (403)
    const selfAssignedWo = await callJson(baseUrl, '/api/maintenance/work-orders', {
      method: 'POST',
      userId: 10,
      orgId: 1,
      body: {
        assetId: 100,
        title: 'Self-verify separation check',
        dueDate: '2026-06-20',
        assignedTechnicianMembershipId: 101,
      },
    });
    assert.equal(selfAssignedWo.status, 201);
    const selfWoId = selfAssignedWo.data.workOrder.id;
    await callJson(baseUrl, `/api/maintenance/work-orders/${selfWoId}`, {
      method: 'PATCH',
      userId: 10,
      orgId: 1,
      body: { status: 'pending_verification' },
    });
    const selfVerifyRes = await callJson(baseUrl, `/api/maintenance/work-orders/${selfWoId}/verify`, {
      method: 'POST',
      userId: 10,
      orgId: 1,
      body: { assetStatusAfterRepair: 'active' },
    });
    assert.equal(selfVerifyRes.status, 403);

    // Closed work order blocks same-org part issuance (409)
    const closedWoPart = await callJson(baseUrl, `/api/maintenance/work-orders/${workOrderId}/parts`, {
      method: 'POST',
      userId: 10,
      orgId: 1,
      body: { sparePartId: 500, quantity: 1 },
    });
    assert.equal(closedWoPart.status, 409);

    // 4. Fault report workflow guards: cannot skip resolved -> closed (409); reporter cannot self-close (403); closed fault immutable (409)
    const faultByMgr = await callJson(baseUrl, '/api/maintenance/faults', {
      method: 'POST',
      userId: 10,
      orgId: 1,
      body: {
        assetId: 100,
        title: 'Control panel flicker',
        description: 'Voltage indicator flickers under load',
        severity: 'medium',
      },
    });
    assert.equal(faultByMgr.status, 201);
    const fId = faultByMgr.data.fault.id;

    const skipFaultClose = await callJson(baseUrl, `/api/maintenance/faults/${fId}`, {
      method: 'PATCH',
      userId: 10,
      orgId: 1,
      body: { status: 'closed' },
    });
    assert.equal(skipFaultClose.status, 409);

    await callJson(baseUrl, `/api/maintenance/faults/${fId}`, {
      method: 'PATCH',
      userId: 10,
      orgId: 1,
      body: { status: 'resolved', resolutionNotes: 'Loose fuse replaced' },
    });

    const selfCloseFault = await callJson(baseUrl, `/api/maintenance/faults/${fId}`, {
      method: 'PATCH',
      userId: 10,
      orgId: 1,
      body: { status: 'closed' },
    });
    assert.equal(selfCloseFault.status, 403);

    // Staff cannot close existing resolved fault unless authorized; test immutability on existing closed fault `faultId`
    const editClosedFault = await callJson(baseUrl, `/api/maintenance/faults/${faultId}`, {
      method: 'PATCH',
      userId: 10,
      orgId: 1,
      body: { severity: 'low' },
    });
    assert.equal(editClosedFault.status, 409);
  });
});
