import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import express from 'express';
import type { NextFunction, Response } from 'express';
import { TenantOwnershipError } from '../src/db/queries.ts';
import type { AuthRequest } from '../src/middleware/auth.ts';
import { createOfflineRouter } from '../src/server/routes/offline.ts';
import type { OfflineSyncResult } from '../src/server/routes/offline.ts';
import { hasPermission } from '../src/shared/asetra.ts';

function createOfflineHarness() {
  const now = new Date('2026-12-01T10:00:00.000Z');
  const users = new Map<
    number,
    { id: number; uid: string; email: string; fullName: string; avatarUrl: string; isPlatformSuperAdmin: boolean }
  >([
    [10, { id: 10, uid: 'uid-tech', email: 'tech@org1.com', fullName: 'Tariq Tech', avatarUrl: '', isPlatformSuperAdmin: false }],
    [11, { id: 11, uid: 'uid-staff', email: 'staff@org1.com', fullName: 'Sara Staff', avatarUrl: '', isPlatformSuperAdmin: false }],
    [20, { id: 20, uid: 'uid-org2', email: 'admin@org2.com', fullName: 'Omar Org2', avatarUrl: '', isPlatformSuperAdmin: false }],
  ]);

  const orgs = [
    { id: 1, name: 'Org One', slug: 'org-one', type: 'company', currency: 'USD', assetIdPrefix: 'OR1', subscriptionPlan: 'enterprise' },
    { id: 2, name: 'Org Two', slug: 'org-two', type: 'company', currency: 'USD', assetIdPrefix: 'OR2', subscriptionPlan: 'starter' },
  ];

  const memberships = [
    { id: 101, organisationId: 1, userId: 10, role: 'technician', status: 'active' },
    { id: 102, organisationId: 1, userId: 11, role: 'staff_member', status: 'active' },
    { id: 201, organisationId: 2, userId: 20, role: 'organisation_admin', status: 'active' },
  ];

  const assetsStore: any[] = [
    {
      id: 100,
      organisationId: 1,
      assetCode: 'OR1-HQ-2026-0001',
      qrToken: 'qr-100',
      name: 'Field Generator',
      categoryId: 1,
      condition: 'good',
      status: 'active',
      custodianName: 'Sara Staff',
      room: 'Plant Room',
      updatedAt: now,
    },
    {
      id: 200,
      organisationId: 2,
      assetCode: 'OR2-HQ-2026-0001',
      qrToken: 'qr-200',
      name: 'Org2 Router',
      categoryId: 2,
      condition: 'good',
      status: 'active',
      custodianName: 'Omar Org2',
      room: 'MDF',
      updatedAt: now,
    },
  ];

  const workOrdersStore: any[] = [
    {
      id: 301,
      organisationId: 1,
      workOrderCode: 'WO-2026-0001',
      assetId: 100,
      title: 'Inspect fuel line',
      assignedTechnicianMembershipId: 101,
      status: 'assigned',
      diagnosis: '',
      completionNotes: '',
      labourHours: '0.00',
      labourCost: '0.00',
      partsCost: '0.00',
      totalCost: '0.00',
      downtimeHours: '0.00',
      updatedAt: new Date('2026-12-01T12:00:00.000Z'),
    },
  ];

  const syncedOps = new Map<string, { id: number; organisationId: number; operationId: string; status: string; entityType: string; entityId: string; summary: string }>();
  const createdFaults: any[] = [];
  const createdTransfers: any[] = [];
  let seq = 1;

  const router = createOfflineRouter({
    requireAuthMiddleware: async (req: AuthRequest, res: Response, next: NextFunction) => {
      const uid = Number(req.headers['x-test-user-id']);
      const u = users.get(uid);
      if (!u) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      req.authUser = u;
      next();
    },
    requireOrgContextMiddleware: async (req: AuthRequest, res: Response, next: NextFunction) => {
      const orgId = Number(req.headers['x-organisation-id']);
      const org = orgs.find((o) => o.id === orgId);
      const m = memberships.find((row) => row.organisationId === orgId && row.userId === req.authUser!.id);
      if (!org || !m) {
        res.status(403).json({ error: 'Access denied.' });
        return;
      }
      req.orgContext = { organisation: org, role: m.role, membershipId: m.id };
      next();
    },
    async assertAssetInOrg(orgId, assetId) {
      const a = assetsStore.find((r) => r.id === assetId);
      if (!a) return null;
      if (a.organisationId !== orgId) throw new TenantOwnershipError(403, 'Cross-org asset blocked.');
      return a;
    },
    async assertBranchInOrg() { return {} as any; },
    async assertBuildingInOrg() { return {} as any; },
    async assertDepartmentInOrg() { return {} as any; },
    async recordAuditLog() {},
    async recordBackgroundJob() { return null; },

    async getOfflineBundleData(orgId, role, membershipId) {
      const orgAssets = assetsStore.filter((a) => a.organisationId === orgId);
      const orgWos = hasPermission(role, 'maintenance:read')
        ? workOrdersStore.filter((w) => w.organisationId === orgId && (!membershipId || w.assignedTechnicianMembershipId === membershipId))
        : [];
      return {
        assets: orgAssets.map((asset) => ({
          asset,
          categoryName: 'Equipment',
          categoryCode: 'EQ',
          branchName: 'HQ',
          branchCode: 'HQ',
          buildingName: null,
          departmentName: null,
        })),
        workOrders: orgWos.map((workOrder) => ({
          workOrder,
          assetCode: 'OR1-HQ-2026-0001',
          assetName: 'Field Generator',
          faultCode: null,
          scheduleCode: null,
        })),
        structure: { branches: [], buildings: [], departments: [] },
        categories: [],
      };
    },

    async processOfflineOperation({ organisationId, role, op }): Promise<OfflineSyncResult> {
      const key = `${organisationId}:${op.operationId}`;
      const existing = syncedOps.get(key);
      if (existing) {
        return {
          operationId: op.operationId,
          status: 'duplicate',
          message: `Operation ${op.operationId} already synced (${existing.summary}).`,
          entityType: existing.entityType,
          entityId: existing.entityId,
        };
      }

      if (op.operationType === 'fault_report') {
        const assetId = Number(op.payload.assetId);
        const asset = assetsStore.find((a) => a.id === assetId);
        if (!asset || asset.organisationId !== organisationId) {
          return { operationId: op.operationId, status: 'rejected', message: 'Cross-organisation asset rejected.' };
        }
        const fault = { id: seq++, organisationId, assetId, title: op.payload.title };
        createdFaults.push(fault);
        syncedOps.set(key, { id: seq, organisationId, operationId: op.operationId, status: 'applied', entityType: 'fault_report', entityId: String(fault.id), summary: 'Fault created' });
        return { operationId: op.operationId, status: 'applied', message: 'Offline fault report logged.', entityType: 'fault_report', entityId: String(fault.id) };
      }

      if (op.operationType === 'work_order_update') {
        if (!hasPermission(role, 'maintenance:execute')) {
          return { operationId: op.operationId, status: 'rejected', message: 'Permission denied: cannot execute work orders.' };
        }
        const wo = workOrdersStore.find((w) => w.id === Number(op.payload.workOrderId) && w.organisationId === organisationId);
        if (!wo) return { operationId: op.operationId, status: 'rejected', message: 'Work order not found.' };
        if (op.clientBaseUpdatedAt) {
          const baseMs = Date.parse(op.clientBaseUpdatedAt);
          if (Number.isFinite(baseMs) && wo.updatedAt.getTime() > baseMs + 1000) {
            return {
              operationId: op.operationId,
              status: 'conflict',
              message: 'Server work order was modified after offline snapshot.',
              entityType: 'work_order',
              entityId: String(wo.id),
              serverRecord: { id: wo.id, status: wo.status, updatedAt: wo.updatedAt.toISOString() },
            };
          }
        }
        wo.diagnosis = String(op.payload.diagnosis || wo.diagnosis);
        wo.status = String(op.payload.status || wo.status);
        wo.updatedAt = new Date();
        syncedOps.set(key, { id: seq, organisationId, operationId: op.operationId, status: 'applied', entityType: 'work_order', entityId: String(wo.id), summary: 'WO updated' });
        return { operationId: op.operationId, status: 'applied', message: 'Work order updated.', entityType: 'work_order', entityId: String(wo.id) };
      }

      if (op.operationType === 'transfer_draft') {
        const asset = assetsStore.find((a) => a.id === Number(op.payload.assetId) && a.organisationId === organisationId);
        if (!asset) return { operationId: op.operationId, status: 'rejected', message: 'Asset not in org.' };
        const trf = { id: seq++, organisationId, assetId: asset.id, status: 'pending', reason: op.payload.reason };
        createdTransfers.push(trf);
        syncedOps.set(key, { id: seq, organisationId, operationId: op.operationId, status: 'applied', entityType: 'transfer', entityId: String(trf.id), summary: 'Transfer draft queued' });
        return { operationId: op.operationId, status: 'applied', message: 'Transfer draft saved as pending approval.', entityType: 'transfer', entityId: String(trf.id) };
      }

      return { operationId: op.operationId, status: 'rejected', message: 'Unsupported operation' };
    },
  });

  const app = express();
  app.use(express.json());
  app.use('/api/offline', router);
  return { app, createdFaults, createdTransfers };
}

async function callJson(baseUrl: string, path: string, opts: { method?: string; userId?: number; orgId?: number; body?: unknown }) {
  const headers: Record<string, string> = {};
  if (opts.userId !== undefined) headers['x-test-user-id'] = String(opts.userId);
  if (opts.orgId !== undefined) headers['x-organisation-id'] = String(opts.orgId);
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method: opts.method || 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  return { status: res.status, data: await res.json() };
}

describe('ASETRA Phase 5: Offline Bundle, Idempotent Sync & Conflict Detection', () => {
  let server: http.Server;
  let baseUrl = '';
  let harness: ReturnType<typeof createOfflineHarness>;

  before(async () => {
    harness = createOfflineHarness();
    await new Promise<void>((resolve) => {
      server = harness.app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('downloads tenant-scoped offline bundle without cross-org records', async () => {
    const res = await callJson(baseUrl, '/api/offline/bundle', { userId: 10, orgId: 1 });
    assert.equal(res.status, 200);
    assert.equal(res.data.assets.length, 1);
    assert.equal(res.data.assets[0].asset.organisationId, 1);
    assert.equal(res.data.workOrders.length, 1);
  });

  it('enforces idempotency, conflict detection, RBAC, and transfer draft pending status on batch sync', async () => {
    // 1. Stale work order timestamp triggers conflict; fault report + transfer draft succeed
    const batch1 = await callJson(baseUrl, '/api/offline/sync', {
      method: 'POST',
      userId: 10,
      orgId: 1,
      body: {
        operations: [
          {
            operationId: 'op-fault-001',
            operationType: 'fault_report',
            createdAt: '2026-12-01T12:10:00.000Z',
            payload: { assetId: 100, title: 'Fuel filter leak offline', severity: 'high' },
          },
          {
            operationId: 'op-wo-stale-001',
            operationType: 'work_order_update',
            clientBaseUpdatedAt: '2026-12-01T08:00:00.000Z',
            createdAt: '2026-12-01T12:11:00.000Z',
            payload: { workOrderId: 301, diagnosis: 'Offline check', status: 'in_progress' },
          },
          {
            operationId: 'op-trf-draft-001',
            operationType: 'transfer_draft',
            createdAt: '2026-12-01T12:12:00.000Z',
            payload: { assetId: 100, reason: 'Move to north generator bay' },
          },
          {
            operationId: 'op-cross-org-001',
            operationType: 'fault_report',
            createdAt: '2026-12-01T12:13:00.000Z',
            payload: { assetId: 200, title: 'Org2 asset attack', severity: 'low' },
          },
        ],
      },
    });
    assert.equal(batch1.status, 200);
    assert.equal(batch1.data.results[0].status, 'applied');
    assert.equal(batch1.data.results[1].status, 'conflict');
    assert.equal(batch1.data.results[2].status, 'applied');
    assert.equal(batch1.data.results[3].status, 'rejected');
    assert.equal(harness.createdTransfers[0].status, 'pending');

    // 2. Replaying op-fault-001 returns duplicate without inserting second fault
    const replay = await callJson(baseUrl, '/api/offline/sync', {
      method: 'POST',
      userId: 10,
      orgId: 1,
      body: {
        operations: [
          {
            operationId: 'op-fault-001',
            operationType: 'fault_report',
            createdAt: '2026-12-01T12:10:00.000Z',
            payload: { assetId: 100, title: 'Fuel filter leak offline', severity: 'high' },
          },
        ],
      },
    });
    assert.equal(replay.data.results[0].status, 'duplicate');
    assert.equal(harness.createdFaults.length, 1);

    // 3. Staff member cannot sync work_order_update
    const staffWo = await callJson(baseUrl, '/api/offline/sync', {
      method: 'POST',
      userId: 11,
      orgId: 1,
      body: {
        operations: [
          {
            operationId: 'op-staff-wo-001',
            operationType: 'work_order_update',
            createdAt: '2026-12-01T12:15:00.000Z',
            payload: { workOrderId: 301, diagnosis: 'Bypass', status: 'completed' },
          },
        ],
      },
    });
    assert.equal(staffWo.data.results[0].status, 'rejected');
  });
});
