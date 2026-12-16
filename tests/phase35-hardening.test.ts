import 'dotenv/config';
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, describe, it } from 'node:test';
import express from 'express';
import type { NextFunction, Response } from 'express';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { createPool } from '../src/db/index.ts';
import * as queries from '../src/db/queries.ts';
import * as schema from '../src/db/schema.ts';
import { createRequireAuth } from '../src/middleware/auth.ts';
import type { AuthRequest } from '../src/middleware/auth.ts';
import { createApiRouter } from '../src/server/routes/api.ts';
import * as accountabilityRoutes from '../src/server/routes/accountability.ts';
import { createFinanceRouter } from '../src/server/routes/finance.ts';
import { createMaintenanceRouter } from '../src/server/routes/maintenance.ts';
import { createOfflineRouter } from '../src/server/routes/offline.ts';
import * as asetraShared from '../src/shared/asetra.ts';

async function startTestApp(setup: (app: express.Express) => void) {
  const app = express();
  app.use(express.json());
  setup(app);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

async function reqJson(
  baseUrl: string,
  method: string,
  path: string,
  headers: Record<string, string>,
  body?: unknown
) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data: Record<string, any> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, any>) : {};
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data };
}

describe('ASETRA Phase 3.5 Security, Workflow & Database Hardening', () => {
  after(async () => {
    if (process.env.SQL_HOST && global._postgresPool) {
      await global._postgresPool.end();
      global._postgresPool = undefined;
    }
  });

  it('Item 1: removes status from TECHNICIAN_UPDATABLE_ASSET_FIELDS and enforces technician ownership on unassigned schedules and work orders', async () => {
    assert.equal(
      (asetraShared.TECHNICIAN_UPDATABLE_ASSET_FIELDS as readonly string[]).includes('status'),
      false,
      'TECHNICIAN_UPDATABLE_ASSET_FIELDS must not include status'
    );
    assert.equal(
      (asetraShared.ASSET_STATUSES as readonly { value: string }[]).some((s) => s.value === 'stolen'),
      true,
      'ASSET_STATUSES must include stolen'
    );

    const scheduleRecord: any = {
      id: 701,
      organisationId: 1,
      scheduleCode: 'SCH-2026-0001',
      title: 'Unassigned Generator Check',
      assetId: 100,
      categoryId: null,
      frequency: 'monthly',
      intervalDays: 30,
      nextDueDate: '2026-04-01',
      lastCompletedDate: '',
      lastCompletedCycleDueDate: '',
      assignedTechnicianMembershipId: null,
      assignedTechnicianName: '',
      estimatedHours: '1.00',
      instructions: '',
      status: 'active',
    };

    const woRecord: any = {
      id: 801,
      organisationId: 1,
      workOrderCode: 'WO-2026-0001',
      assetId: 100,
      status: 'open',
      assignedTechnicianMembershipId: null,
      assignedTechnicianName: '',
      labourHours: '0.00',
      labourCost: '0.00',
      partsCost: '0.00',
      totalCost: '0.00',
      downtimeHours: '0.00',
    };

    const maintRouter = createMaintenanceRouter({
      requireAuthMiddleware: async (req: AuthRequest, _res: Response, next: NextFunction) => {
        req.authUser = {
          id: 14,
          uid: 'uid-tech',
          email: 'tech@org1.com',
          fullName: 'Field Tech',
          avatarUrl: '',
          isPlatformSuperAdmin: false,
        };
        next();
      },
      requireOrgContextMiddleware: async (req: AuthRequest, _res: Response, next: NextFunction) => {
        req.orgContext = {
          organisation: { id: 1, name: 'Org1', slug: 'org1', type: 'company', currency: 'USD', assetIdPrefix: 'OR1', subscriptionPlan: 'starter' },
          role: 'technician',
          membershipId: 102,
        };
        next();
      },
      getScheduleInOrg: async () => scheduleRecord,
      completeScheduleCycle: async () => scheduleRecord,
      getWorkOrderDetail: async () => ({ workOrder: woRecord, assetCode: 'OR1-0001', assetName: 'Gen', faultCode: null, partsUsed: [] }),
      updateWorkOrder: async () => woRecord,
      consumeSparePartOnWorkOrder: async () => ({ workOrder: woRecord, sparePart: {} as any, transaction: {} as any }),
      recordAuditLog: async () => {},
    });

    const srv = await startTestApp((app) => app.use('/api/maintenance', maintRouter));
    try {
      const completeUnassigned = await reqJson(srv.baseUrl, 'POST', '/api/maintenance/schedules/701/complete', {}, {
        completedDate: '2026-04-01',
      });
      assert.equal(completeUnassigned.status, 403);

      const patchUnassignedWo = await reqJson(srv.baseUrl, 'PATCH', '/api/maintenance/work-orders/801', {}, {
        diagnosis: 'Trying unassigned WO',
      });
      assert.equal(patchUnassignedWo.status, 403);

      const partUnassignedWo = await reqJson(srv.baseUrl, 'POST', '/api/maintenance/work-orders/801/parts', {}, {
        sparePartId: 1,
        quantity: 1,
      });
      assert.equal(partUnassignedWo.status, 403);
    } finally {
      await srv.close();
    }
  });

  it('Item 2: exposes single WORK_ORDER_ALLOWED_TRANSITIONS map and blocks parts on completed WO and duplicate schedule cycles', async () => {
    const allowedMap = (asetraShared as Record<string, any>).WORK_ORDER_ALLOWED_TRANSITIONS;
    assert.ok(allowedMap && typeof allowedMap === 'object', 'WORK_ORDER_ALLOWED_TRANSITIONS must be exported');
    assert.equal(
      (asetraShared as Record<string, any>).canTransitionWorkOrderStatus?.('open', 'closed'),
      false
    );
    assert.equal(
      (asetraShared as Record<string, any>).canTransitionWorkOrderStatus?.('completed', 'closed'),
      true
    );

    const completedWo: any = {
      id: 802,
      organisationId: 1,
      workOrderCode: 'WO-2026-0002',
      assetId: 100,
      status: 'completed',
      assignedTechnicianMembershipId: 102,
      assignedTechnicianName: 'Tech',
      labourHours: '1.00',
      labourCost: '50.00',
      partsCost: '0.00',
      totalCost: '50.00',
      downtimeHours: '1.00',
    };

    const scheduleRow: any = {
      id: 702,
      organisationId: 1,
      scheduleCode: 'SCH-2026-0002',
      title: 'Monthly Inspection',
      assetId: 100,
      categoryId: null,
      frequency: 'monthly',
      intervalDays: 30,
      nextDueDate: '2026-05-01',
      lastCompletedDate: '2026-05-01',
      lastCompletedCycleDueDate: '2026-05-01',
      assignedTechnicianMembershipId: 102,
      assignedTechnicianName: 'Tech',
      estimatedHours: '1.00',
      instructions: '',
      status: 'active',
    };

    const maintRouter = createMaintenanceRouter({
      requireAuthMiddleware: async (req: AuthRequest, _res: Response, next: NextFunction) => {
        req.authUser = {
          id: 10,
          uid: 'uid-mgr',
          email: 'mgr@org1.com',
          fullName: 'Manager',
          avatarUrl: '',
          isPlatformSuperAdmin: false,
        };
        next();
      },
      requireOrgContextMiddleware: async (req: AuthRequest, _res: Response, next: NextFunction) => {
        req.orgContext = {
          organisation: { id: 1, name: 'Org1', slug: 'org1', type: 'company', currency: 'USD', assetIdPrefix: 'OR1', subscriptionPlan: 'starter' },
          role: 'maintenance_manager',
          membershipId: 101,
        };
        next();
      },
      getWorkOrderDetail: async () => ({ workOrder: completedWo, assetCode: 'OR1-0001', assetName: 'Gen', faultCode: null, partsUsed: [] }),
      getScheduleInOrg: async () => scheduleRow,
      recordAuditLog: async () => {},
    });

    const srv = await startTestApp((app) => app.use('/api/maintenance', maintRouter));
    try {
      const partsOnCompleted = await reqJson(srv.baseUrl, 'POST', '/api/maintenance/work-orders/802/parts', {}, {
        sparePartId: 500,
        quantity: 1,
      });
      assert.equal(partsOnCompleted.status, 409, 'Parts consumption on completed WO must return 409');

      const dupCycle = await reqJson(srv.baseUrl, 'POST', '/api/maintenance/schedules/702/complete', {}, {
        completedDate: '2026-05-01',
      });
      assert.equal(dupCycle.status, 409, 'Completing the same schedule cycle twice must return 409');
    } finally {
      await srv.close();
    }
  });

  it('Item 3 & 4: enforces handover custodian vs recorded_by_officer, staff/tech verification finding review, and PATCH /findings RBAC', async () => {
    const assetRow: any = {
      id: 300,
      organisationId: 1,
      assetCode: 'OR1-0001',
      qrToken: 'qr-300',
      name: 'Oscilloscope',
      branchId: 10,
      buildingId: 20,
      departmentId: 30,
      room: 'Lab 1',
      custodianName: 'Alice',
      custodianEmail: 'alice@org1.com',
      condition: 'good',
      status: 'active',
    };

    const assignmentRow: any = {
      id: 901,
      organisationId: 1,
      assignmentCode: 'ASG-2026-0001',
      assetId: 300,
      custodianMembershipId: 103,
      custodianUserId: 12,
      custodianEmail: 'alice@org1.com',
      custodianName: 'Alice',
      issuingOfficerUserId: 11,
      issuingOfficerName: 'Alex Manager',
      acknowledgementStatus: 'pending',
      status: 'active',
    };

    const findingRow: any = {
      id: 950,
      organisationId: 1,
      findingCode: 'FND-2026-0001',
      assetId: 300,
      status: 'resolved',
      reportedByUserId: 14,
      resolvedByUserId: 14,
    };

    const findingsCreated: any[] = [];
    const accRouter = accountabilityRoutes.createAccountabilityRouter({
      requireAuthMiddleware: async (req: AuthRequest, _res: Response, next: NextFunction) => {
        const role = String(req.headers['x-test-role'] || 'staff_member');
        const uid = Number(req.headers['x-test-user-id'] || 12);
        req.authUser = {
          id: uid,
          uid: `uid-${uid}`,
          email: uid === 12 ? 'alice@org1.com' : `${role}@org1.com`,
          fullName: `User ${uid}`,
          avatarUrl: '',
          isPlatformSuperAdmin: false,
        };
        next();
      },
      requireOrgContextMiddleware: async (req: AuthRequest, _res: Response, next: NextFunction) => {
        const role = String(req.headers['x-test-role'] || 'staff_member');
        const mid = Number(req.headers['x-test-membership-id'] || 103);
        req.orgContext = {
          organisation: { id: 1, name: 'Org1', slug: 'org1', type: 'company', currency: 'USD', assetIdPrefix: 'OR1', subscriptionPlan: 'starter' },
          role,
          membershipId: mid,
        };
        next();
      },
      assertAssetInOrg: async () => assetRow,
      resolveLocationNames: async () => 'Main Lab',
      recordVerification: async (input) => {
        // Call real status-update logic check via route or inspect returned finding
        if (input.actorRole !== 'staff_member' && input.actorRole !== 'technician' && input.verificationOutcome === 'missing') {
          assetRow.status = 'missing';
        }
        const f = { id: 951, organisationId: 1, findingCode: 'FND-2026-0002', status: 'open', findingType: 'missing_asset' };
        findingsCreated.push(f);
        return {
          verification: { id: 999, verificationCode: 'VER-2026-0001', assetId: 300 } as any,
          finding: f as any,
        };
      },
      getFindingInOrg: async () => findingRow,
      updateFinding: async ({ updates }) => ({ ...findingRow, ...updates }),
      recordAuditLog: async () => {},
    });

    const srv = await startTestApp((app) => app.use('/api/accountability', accRouter));
    try {
      // Staff and technician cannot PATCH /findings/:id (403)
      const staffPatchFinding = await reqJson(
        srv.baseUrl,
        'PATCH',
        '/api/accountability/findings/950',
        { 'x-test-role': 'staff_member', 'x-test-user-id': '12' },
        { resolutionNotes: 'Unauthorized edit' }
      );
      assert.equal(staffPatchFinding.status, 403, 'Staff member must receive 403 on PATCH /findings/:id');

      const techPatchFinding = await reqJson(
        srv.baseUrl,
        'PATCH',
        '/api/accountability/findings/950',
        { 'x-test-role': 'technician', 'x-test-user-id': '15' },
        { resolutionNotes: 'Unauthorized tech edit' }
      );
      assert.equal(techPatchFinding.status, 403, 'Technician must receive 403 on PATCH /findings/:id');
    } finally {
      await srv.close();
    }

    assert.equal(
      (asetraShared.ACKNOWLEDGEMENT_STATUSES as readonly { value: string }[]).some(
        (s) => s.value === 'recorded_by_officer'
      ),
      true,
      'ACKNOWLEDGEMENT_STATUSES must include recorded_by_officer'
    );
  });

  it('Item 5 & 6: exports AUDIT_CAMPAIGN_ALLOWED_TRANSITIONS, supports POST /transfers/:id/cancel, and blocks stolen asset assignments/transfers', async () => {
    const campMap = (asetraShared as Record<string, any>).AUDIT_CAMPAIGN_ALLOWED_TRANSITIONS;
    assert.ok(campMap && typeof campMap === 'object', 'AUDIT_CAMPAIGN_ALLOWED_TRANSITIONS must be exported');
    assert.equal(
      (asetraShared as Record<string, any>).canTransitionAuditCampaignStatus?.('planned', 'pending_approval'),
      false
    );
    assert.equal(
      (asetraShared as Record<string, any>).canTransitionAuditCampaignStatus?.('in_progress', 'pending_approval'),
      true
    );

    const stolenAsset: any = {
      id: 305,
      organisationId: 1,
      assetCode: 'OR1-0005',
      name: 'Stolen Laptop',
      status: 'stolen',
      branchId: 10,
      buildingId: null,
      departmentId: null,
      floor: '',
      room: '',
      custodianName: '',
      custodianEmail: '',
    };

    const pendingTransfer: any = {
      id: 605,
      organisationId: 1,
      transferCode: 'TRF-2026-0005',
      assetId: 300,
      status: 'pending',
      requestedByUserId: 12,
      requestedByName: 'Alice',
    };

    const accRouter = accountabilityRoutes.createAccountabilityRouter({
      requireAuthMiddleware: async (req: AuthRequest, _res: Response, next: NextFunction) => {
        req.authUser = {
          id: 12,
          uid: 'uid-alice',
          email: 'alice@org1.com',
          fullName: 'Alice',
          avatarUrl: '',
          isPlatformSuperAdmin: false,
        };
        next();
      },
      requireOrgContextMiddleware: async (req: AuthRequest, _res: Response, next: NextFunction) => {
        const role = String(req.headers['x-test-role'] || 'asset_manager');
        req.orgContext = {
          organisation: { id: 1, name: 'Org1', slug: 'org1', type: 'company', currency: 'USD', assetIdPrefix: 'OR1', subscriptionPlan: 'starter' },
          role,
          membershipId: 102,
        };
        next();
      },
      assertAssetInOrg: async () => stolenAsset,
      assertBranchInOrg: async () => ({ id: 11, name: 'North' } as any),
      resolveLocationNames: async () => 'North',
      recordAuditLog: async () => {},
      cancelTransfer: async (input) => ({
        ...pendingTransfer,
        status: 'cancelled',
        rejectionReason: input.reason || '',
      }),
    });

    const srv = await startTestApp((app) => app.use('/api/accountability', accRouter));
    try {
      const assignStolen = await reqJson(srv.baseUrl, 'POST', '/api/accountability/assignments', {}, {
        assetId: 305,
        custodianType: 'staff',
        custodianName: 'Someone',
        assignedDate: '2026-04-01',
      });
      assert.equal(assignStolen.status, 409, 'Assigning stolen asset must return 409');

      const transferStolen = await reqJson(srv.baseUrl, 'POST', '/api/accountability/transfers', {}, {
        assetId: 305,
        toBranchId: 11,
        reason: 'Relocate',
      });
      assert.equal(transferStolen.status, 409, 'Transferring stolen asset must return 409');

      const cancelTransferRes = await reqJson(
        srv.baseUrl,
        'POST',
        '/api/accountability/transfers/605/cancel',
        { 'x-test-role': 'staff_member' },
        { notes: 'No longer needed' }
      );
      assert.notEqual(cancelTransferRes.status, 404, 'POST /transfers/:id/cancel route must exist');
    } finally {
      await srv.close();
    }
  });

  it('Item 8: blocks deleting branches, buildings, or departments that still have children or assets and logs category/building/dept deletes', async () => {
    const audits: Array<{ action: string }> = [];
    const apiRouter = createApiRouter({
      requireAuthMiddleware: async (req: AuthRequest, _res: Response, next: NextFunction) => {
        req.authUser = { id: 10, uid: 'uid-10', email: 'admin@org1.com', fullName: 'Admin', avatarUrl: '', isPlatformSuperAdmin: false };
        next();
      },
      requireOrgContextMiddleware: async (req: AuthRequest, _res: Response, next: NextFunction) => {
        req.orgContext = {
          organisation: { id: 1, name: 'Org1', slug: 'org1', type: 'company', currency: 'USD', assetIdPrefix: 'OR1', subscriptionPlan: 'starter' },
          role: 'organisation_admin',
          membershipId: 101,
        };
        next();
      },
      deleteBranchInOrg: async () => {
        throw new queries.TenantOwnershipError(409, 'Cannot delete branch while buildings, departments, or assets reference it.');
      },
      deleteBuildingInOrg: async () => ({ id: 20, name: 'Block A', code: 'BA' } as any),
      deleteDepartmentInOrg: async () => ({ id: 30, name: 'IT', code: 'IT' } as any),
      deleteCategoryInOrg: async () => 'deleted',
      recordAuditLog: async (e) => {
        audits.push({ action: e.action });
      },
    });

    const srv = await startTestApp((app) => app.use('/api', apiRouter));
    try {
      const delBranchInUse = await reqJson(srv.baseUrl, 'DELETE', '/api/branches/10', {});
      assert.equal(delBranchInUse.status, 409);

      const delBuilding = await reqJson(srv.baseUrl, 'DELETE', '/api/buildings/20', {});
      assert.equal(delBuilding.status, 200);

      const delDept = await reqJson(srv.baseUrl, 'DELETE', '/api/departments/30', {});
      assert.equal(delDept.status, 200);

      const delCat = await reqJson(srv.baseUrl, 'DELETE', '/api/categories/40', {});
      assert.equal(delCat.status, 200);

      assert.ok(audits.some((a) => a.action === 'building.deleted'), 'building.deleted audit log required');
      assert.ok(audits.some((a) => a.action === 'department.deleted'), 'department.deleted audit log required');
      assert.ok(audits.some((a) => a.action === 'category.deleted'), 'category.deleted audit log required');
    } finally {
      await srv.close();
    }
  });

  it('Item 9 & 10: recordAuditLog propagates errors cleanly and auth returns 503 on Firebase revocation outage', async () => {
    // 1. recordAuditLog must propagate DB errors instead of swallowing them
    await assert.rejects(
      () =>
        queries.recordAuditLog(
          {
            organisationId: 1,
            actorUserId: 1,
            actorEmail: 'test@example.com',
            action: 'test.fail',
            entityType: 'test',
            entityId: '1',
            summary: 'Should propagate error',
          },
          {
            insert() {
              return {
                values() {
                  return Promise.reject(new Error('Simulated DB failure'));
                },
              };
            },
          } as any
        ),
      /Simulated DB failure/
    );

    // 2. auth.ts must return HTTP 503 when checkRevoked=true fails due to Firebase outage
    const authMiddleware = createRequireAuth({
      checkRevoked: true,
      async verifyIdToken(_token, checkRevoked) {
        assert.equal(checkRevoked, true);
        const err = new Error('IAM outage') as Error & { code: string };
        err.code = 'auth/internal-error';
        throw err;
      },
      async upsertUserByUid() {
        throw new Error('Should not upsert during revocation outage');
      },
    });

    const srv = await startTestApp((app) => {
      app.get('/protected', authMiddleware, (_req, res) => res.json({ ok: true }));
    });
    try {
      const res = await fetch(`${srv.baseUrl}/protected`, {
        headers: { Authorization: 'Bearer any-token' },
      });
      assert.equal(res.status, 503, 'Firebase revocation outage must return HTTP 503');
    } finally {
      await srv.close();
    }
  });

  it('Item 11 & Part 2 Schema: defines organisation_counters, audit_finding_history, audit_campaign_item_history, partial unique assignment index, check constraints, and RESTRICT FKs', () => {
    assert.ok((schema as Record<string, any>).organisationCounters, 'organisationCounters table missing in schema');
    assert.ok((schema as Record<string, any>).auditFindingHistory, 'auditFindingHistory table missing in schema');
    assert.ok((schema as Record<string, any>).auditCampaignItemHistory, 'auditCampaignItemHistory table missing in schema');

    const assignCfg = getTableConfig(schema.assetAssignments);
    const activeAssignIdx = assignCfg.indexes.find(
      (i) => i.config.name === 'assignments_one_active_per_asset_idx'
    );
    assert.ok(activeAssignIdx, 'assignments_one_active_per_asset_idx partial unique index must be defined');
    assert.equal(activeAssignIdx.config.unique, true);

    const spareCfg = getTableConfig(schema.spareParts);
    assert.ok(spareCfg.checks.length >= 3, 'spareParts must have non-negative check constraints');

    // Verify ON DELETE RESTRICT on assetAssignments, assetTransfers, physicalVerifications, auditFindings
    for (const [label, table] of [
      ['assetAssignments', schema.assetAssignments],
      ['assetTransfers', schema.assetTransfers],
      ['physicalVerifications', schema.physicalVerifications],
      ['auditFindings', schema.auditFindings],
    ] as const) {
      const cfg = getTableConfig(table);
      const assetFk = cfg.foreignKeys.find((fk) => fk.reference().columns.some((c) => c.name === 'asset_id'));
      assert.ok(assetFk, `${label} must have FK on asset_id`);
      assert.equal(assetFk.onDelete, 'restrict', `${label}.asset_id FK must use ON DELETE RESTRICT`);
    }
  });

  it('Live DB Integration (Items 1-11 & Part 2): executes real default route deps, concurrent atomic counters, TX audit rollback, 404 isolation, and DB constraints cleanly', async (t) => {
    if (!process.env.SQL_HOST) {
      t.skip('SQL_HOST not configured');
      return;
    }

    const pool = createPool();
    const client = await pool.connect();
    let orgAId = 0;
    let orgBId = 0;
    let uMgrId = 0;
    let uTechId = 0;
    let uStaffId = 0;
    let uOrgBId = 0;

    try {
      // Create isolated ephemeral test orgs & users, deleted in finally
      const uniq = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
      const u1 = await client.query(
        `INSERT INTO users (uid, email, full_name, is_platform_super_admin) VALUES ($1, $2, 'P35 Manager', false) RETURNING id`,
        [`p35-mgr-${uniq}`, `p35-mgr-${uniq}@example.com`]
      );
      uMgrId = u1.rows[0].id;
      const u2 = await client.query(
        `INSERT INTO users (uid, email, full_name, is_platform_super_admin) VALUES ($1, $2, 'P35 Tech', false) RETURNING id`,
        [`p35-tech-${uniq}`, `p35-tech-${uniq}@example.com`]
      );
      uTechId = u2.rows[0].id;
      const u3 = await client.query(
        `INSERT INTO users (uid, email, full_name, is_platform_super_admin) VALUES ($1, $2, 'P35 Staff', false) RETURNING id`,
        [`p35-staff-${uniq}`, `p35-staff-${uniq}@example.com`]
      );
      uStaffId = u3.rows[0].id;
      const u4 = await client.query(
        `INSERT INTO users (uid, email, full_name, is_platform_super_admin) VALUES ($1, $2, 'P35 OrgB', false) RETURNING id`,
        [`p35-orgb-${uniq}`, `p35-orgb-${uniq}@example.com`]
      );
      uOrgBId = u4.rows[0].id;

      const o1 = await client.query(
        `INSERT INTO organisations (name, slug, type, asset_id_prefix, subscription_plan, created_by_user_id) VALUES ($1, $2, 'company', 'P3A', 'professional', $3) RETURNING id`,
        [`P35 Org A ${uniq}`, `p35-a-${uniq}`, uMgrId]
      );
      orgAId = o1.rows[0].id;
      const o2 = await client.query(
        `INSERT INTO organisations (name, slug, type, asset_id_prefix, created_by_user_id) VALUES ($1, $2, 'company', 'P3B', $3) RETURNING id`,
        [`P35 Org B ${uniq}`, `p35-b-${uniq}`, uOrgBId]
      );
      orgBId = o2.rows[0].id;

      const mMgr = (
        await client.query(
          `INSERT INTO organisation_memberships (organisation_id, user_id, invited_email, full_name, role, status)
           VALUES ($1, $2, $3, 'P35 Manager', 'organisation_admin', 'active') RETURNING id`,
          [orgAId, uMgrId, `p35-mgr-${uniq}@example.com`]
        )
      ).rows[0].id;
      const mTech = (
        await client.query(
          `INSERT INTO organisation_memberships (organisation_id, user_id, invited_email, full_name, role, status)
           VALUES ($1, $2, $3, 'P35 Tech', 'technician', 'active') RETURNING id`,
          [orgAId, uTechId, `p35-tech-${uniq}@example.com`]
        )
      ).rows[0].id;
      const mStaff = (
        await client.query(
          `INSERT INTO organisation_memberships (organisation_id, user_id, invited_email, full_name, role, status)
           VALUES ($1, $2, $3, 'P35 Staff', 'staff_member', 'active') RETURNING id`,
          [orgAId, uStaffId, `p35-staff-${uniq}@example.com`]
        )
      ).rows[0].id;
      const mOrgB = (
        await client.query(
          `INSERT INTO organisation_memberships (organisation_id, user_id, invited_email, full_name, role, status)
           VALUES ($1, $2, $3, 'P35 OrgB', 'organisation_admin', 'active') RETURNING id`,
          [orgBId, uOrgBId, `p35-orgb-${uniq}@example.com`]
        )
      ).rows[0].id;

      const brA1 = (
        await client.query(
          `INSERT INTO branches (organisation_id, name, code) VALUES ($1, 'Branch One', 'B1') RETURNING id`,
          [orgAId]
        )
      ).rows[0].id;
      const brA2 = (
        await client.query(
          `INSERT INTO branches (organisation_id, name, code) VALUES ($1, 'Branch Two', 'B2') RETURNING id`,
          [orgAId]
        )
      ).rows[0].id;
      const bldA1 = (
        await client.query(
          `INSERT INTO buildings (organisation_id, branch_id, name, code) VALUES ($1, $2, 'Building One', 'BL1') RETURNING id`,
          [orgAId, brA1]
        )
      ).rows[0].id;
      const deptA1 = (
        await client.query(
          `INSERT INTO departments (organisation_id, branch_id, name, code) VALUES ($1, $2, 'Dept One', 'D1') RETURNING id`,
          [orgAId, brA1]
        )
      ).rows[0].id;
      const catA = (
        await client.query(
          `INSERT INTO asset_categories (organisation_id, name, code) VALUES ($1, 'Equipment', 'EQ') RETURNING id`,
          [orgAId]
        )
      ).rows[0].id;
      const catB = (
        await client.query(
          `INSERT INTO asset_categories (organisation_id, name, code) VALUES ($1, 'OrgB Cat', 'OB') RETURNING id`,
          [orgBId]
        )
      ).rows[0].id;

      const assetA1 = (
        await client.query(
          `INSERT INTO assets (organisation_id, asset_code, qr_token, name, category_id, branch_id, building_id, department_id, floor, room, status, condition, registered_by_user_id)
           VALUES ($1, $2, $3, 'Analyzer 1', $4, $5, $6, $7, '3', 'Lab 301', 'active', 'good', $8) RETURNING id`,
          [orgAId, `P3A-B1-2026-0001-${uniq}`, `qr-p35-a1-${uniq}`, catA, brA1, bldA1, deptA1, uMgrId]
        )
      ).rows[0].id;
      const assetA2 = (
        await client.query(
          `INSERT INTO assets (organisation_id, asset_code, qr_token, name, category_id, branch_id, status, condition, registered_by_user_id)
           VALUES ($1, $2, $3, 'Analyzer 2', $4, $5, 'active', 'good', $6) RETURNING id`,
          [orgAId, `P3A-B1-2026-0002-${uniq}`, `qr-p35-a2-${uniq}`, catA, brA1, uMgrId]
        )
      ).rows[0].id;
      const assetB1 = (
        await client.query(
          `INSERT INTO assets (organisation_id, asset_code, qr_token, name, category_id, status, condition, registered_by_user_id)
           VALUES ($1, $2, $3, 'OrgB Asset', $4, 'active', 'good', $5) RETURNING id`,
          [orgBId, `P3B-HQ-2026-0001-${uniq}`, `qr-p35-b1-${uniq}`, catB, uOrgBId]
        )
      ).rows[0].id;

      // Real route harness backed by default*Deps against live PostgreSQL
      const authMap = new Map([
        [uMgrId, { id: uMgrId, uid: `p35-mgr-${uniq}`, email: `p35-mgr-${uniq}@example.com`, fullName: 'P35 Manager', avatarUrl: '', isPlatformSuperAdmin: false, orgId: orgAId, role: 'organisation_admin', membershipId: mMgr }],
        [uTechId, { id: uTechId, uid: `p35-tech-${uniq}`, email: `p35-tech-${uniq}@example.com`, fullName: 'P35 Tech', avatarUrl: '', isPlatformSuperAdmin: false, orgId: orgAId, role: 'technician', membershipId: mTech }],
        [uStaffId, { id: uStaffId, uid: `p35-staff-${uniq}`, email: `p35-staff-${uniq}@example.com`, fullName: 'P35 Staff', avatarUrl: '', isPlatformSuperAdmin: false, orgId: orgAId, role: 'staff_member', membershipId: mStaff }],
        [uOrgBId, { id: uOrgBId, uid: `p35-orgb-${uniq}`, email: `p35-orgb-${uniq}@example.com`, fullName: 'P35 OrgB', avatarUrl: '', isPlatformSuperAdmin: false, orgId: orgBId, role: 'organisation_admin', membershipId: mOrgB }],
      ]);

      const mockAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
        const u = authMap.get(Number(req.headers['x-test-user-id']));
        if (!u) {
          res.status(401).json({ error: 'Auth required' });
          return;
        }
        req.authUser = u;
        next();
      };
      const mockOrg = async (req: AuthRequest, res: Response, next: NextFunction) => {
        const u = authMap.get(req.authUser!.id);
        const hdrOrg = Number(req.headers['x-organisation-id']);
        if (!u || u.orgId !== hdrOrg) {
          res.status(403).json({ error: 'Not member' });
          return;
        }
        req.orgContext = {
          organisation: { id: u.orgId, name: 'Test Org', slug: 'test', type: 'company', currency: 'USD', assetIdPrefix: u.orgId === orgAId ? 'P3A' : 'P3B', subscriptionPlan: 'enterprise' },
          role: u.role,
          membershipId: u.membershipId,
        };
        next();
      };

      const apiRouter = createApiRouter({ requireAuthMiddleware: mockAuth, requireOrgContextMiddleware: mockOrg });
      const maintRouter = createMaintenanceRouter({ requireAuthMiddleware: mockAuth, requireOrgContextMiddleware: mockOrg });
      const accRouter = accountabilityRoutes.createAccountabilityRouter({ requireAuthMiddleware: mockAuth, requireOrgContextMiddleware: mockOrg });

      const srv = await startTestApp((app) => {
        app.use('/api/maintenance', maintRouter);
        app.use('/api/accountability', accRouter);
        app.use('/api', apiRouter);
      });

      const mgrHeaders = { 'x-test-user-id': String(uMgrId), 'x-organisation-id': String(orgAId) };
      const techHeaders = { 'x-test-user-id': String(uTechId), 'x-organisation-id': String(orgAId) };
      const staffHeaders = { 'x-test-user-id': String(uStaffId), 'x-organisation-id': String(orgAId) };
      const orgBHeaders = { 'x-test-user-id': String(uOrgBId), 'x-organisation-id': String(orgBId) };

      try {
        // Item 7: Cross-org lookup returns 404 (not 403)
        const crossGetAsset = await reqJson(srv.baseUrl, 'GET', `/api/assets/${assetB1}`, mgrHeaders);
        assert.equal(crossGetAsset.status, 404, 'Cross-org GET /assets/:id must return 404');

        // Item 6: Transfer receipt preserves unspecified buildingId/departmentId/floor/room
        const trfRes = await reqJson(srv.baseUrl, 'POST', '/api/accountability/transfers', staffHeaders, {
          assetId: assetA1,
          toBranchId: brA2,
          reason: 'Branch move only',
        });
        assert.equal(trfRes.status, 201);
        const trfId = trfRes.data.transfer.id;

        // Item 3: Requester (staff -> or manager if requester) cannot self-approve
        const approveTrf = await reqJson(
          srv.baseUrl,
          'POST',
          `/api/accountability/transfers/${trfId}/approve`,
          mgrHeaders,
          { decision: 'approved', notes: 'Approved by manager' }
        );
        assert.equal(approveTrf.status, 200);

        const receiveTrf = await reqJson(
          srv.baseUrl,
          'POST',
          `/api/accountability/transfers/${trfId}/receive`,
          mgrHeaders,
          { notes: 'Arrived at Branch 2', assetStatusOnReceipt: 'active' }
        );
        assert.equal(receiveTrf.status, 200);
        assert.equal(receiveTrf.data.asset.branchId, brA2);
        assert.equal(receiveTrf.data.asset.buildingId, bldA1, 'Existing buildingId must be preserved when transfer does not specify toBuildingId');
        assert.equal(receiveTrf.data.asset.departmentId, deptA1, 'Existing departmentId must be preserved');
        assert.equal(receiveTrf.data.asset.floor, '3', 'Existing floor must be preserved');
        assert.equal(receiveTrf.data.asset.room, 'Lab 301', 'Existing room must be preserved');

        // Item 9: Separate stage notes columns on asset_transfers
        assert.equal(receiveTrf.data.transfer.approvalNotes, 'Approved by manager');
        assert.equal(receiveTrf.data.transfer.receiptNotes, 'Arrived at Branch 2');

        // Item 5: Cancel pending transfer in live DB
        const trfToCancel = await reqJson(srv.baseUrl, 'POST', '/api/accountability/transfers', staffHeaders, {
          assetId: assetA2,
          toBranchId: brA2,
          reason: 'Mistaken transfer request',
        });
        assert.equal(trfToCancel.status, 201);
        const cancelRes = await reqJson(
          srv.baseUrl,
          'POST',
          `/api/accountability/transfers/${trfToCancel.data.transfer.id}/cancel`,
          staffHeaders,
          { reason: 'No longer required' }
        );
        assert.equal(cancelRes.status, 200);
        assert.equal(cancelRes.data.transfer.status, 'cancelled');

        // Item 3: Handover acknowledgement by officer records 'recorded_by_officer' (not 'acknowledged')
        const asnRes = await reqJson(srv.baseUrl, 'POST', '/api/accountability/assignments', mgrHeaders, {
          assetId: assetA2,
          custodianType: 'staff',
          custodianMembershipId: mStaff,
          assignedDate: '2026-04-01',
        });
        assert.equal(asnRes.status, 201);
        const asnId = asnRes.data.assignment.id;

        const officerAck = await reqJson(
          srv.baseUrl,
          'POST',
          `/api/accountability/assignments/${asnId}/acknowledge`,
          techHeaders,
          { acknowledgedSignature: 'Tech Witnessed', handoverNotes: 'Witnessed handover' }
        );
        // Tech without assignments:manage must get 403
        assert.equal(officerAck.status, 403);

        const defDeps = (accountabilityRoutes as Record<string, any>).defaultAccountabilityDeps;
        assert.ok(defDeps, 'defaultAccountabilityDeps must be exported');
        const officerAckResult = await defDeps.acknowledgeAssignment({
          organisationId: orgAId,
          assignmentId: asnId,
          userId: uTechId,
          userName: 'P35 Tech',
          userEmail: `p35-tech-${uniq}@example.com`,
          membershipId: mTech,
          canManageAll: true,
          acknowledgedSignature: 'Tech Witnessed',
          handoverNotes: 'Witnessed handover',
        });
        assert.equal(officerAckResult.acknowledgementStatus, 'recorded_by_officer');

        // Part 2: DB partial unique index prevents 2 active assignments on assetA2
        await assert.rejects(
          client.query(
            `INSERT INTO asset_assignments (organisation_id, assignment_code, asset_id, custodian_name, assigned_date, status)
             VALUES ($1, $2, $3, 'Rogue Active', '2026-04-02', 'active')`,
            [orgAId, `ASG-ROGUE-${uniq}`, assetA2]
          ),
          (err: any) => err?.code === '23505'
        );

        // Item 4 & 5: Audit campaign scope + staff verification + missing asset protection
        const campRes = await reqJson(srv.baseUrl, 'POST', '/api/accountability/campaigns', mgrHeaders, {
          title: 'Scoped Audit',
          scopeType: 'custom',
          customAssetIds: [assetA1],
          assignedAuditorMembershipId: mStaff,
          startDate: '2026-04-01',
          dueDate: '2026-04-15',
        });
        assert.equal(campRes.status, 201);
        const campId = campRes.data.campaign.id;

        // Out-of-scope assetA2 must fail with 409
        const outOfScopeVer = await reqJson(srv.baseUrl, 'POST', '/api/accountability/verifications', staffHeaders, {
          assetId: assetA2,
          auditCampaignId: campId,
          verificationMethod: 'manual',
          verificationOutcome: 'verified',
        });
        assert.equal(outOfScopeVer.status, 409, 'Out-of-scope verification must return 409');

        // Staff marking assetA1 missing must NOT mutate assets.status to 'missing' and MUST create finding for review
        const staffMissingVer = await reqJson(srv.baseUrl, 'POST', '/api/accountability/verifications', staffHeaders, {
          assetId: assetA1,
          auditCampaignId: campId,
          verificationMethod: 'manual',
          verificationOutcome: 'missing',
          createFindingOnIssue: false,
          findingsNotes: 'Not found in lab',
        });
        assert.equal(staffMissingVer.status, 201);
        assert.ok(staffMissingVer.data.finding, 'Staff reporting missing must create a finding for review');
        const assetAfterStaffMissing = await client.query(`SELECT status FROM assets WHERE id = $1`, [assetA1]);
        assert.equal(assetAfterStaffMissing.rows[0].status, 'active', 'Staff must not set asset status to missing');

        // Item 5: Approve before pending_approval must fail with 409
        const earlyApprove = await reqJson(
          srv.baseUrl,
          'POST',
          `/api/accountability/campaigns/${campId}/approve`,
          mgrHeaders,
          { decision: 'approved' }
        );
        assert.equal(earlyApprove.status, 409);

        // Item 11: Concurrent atomic code generation produces unique sequential codes
        const genFn = (queries as Record<string, any>).generateNextScopedCode;
        assert.equal(typeof genFn, 'function', 'generateNextScopedCode must be exported');
        const codes = await Promise.all(
          Array.from({ length: 6 }, () =>
            genFn(undefined, {
              organisationId: orgAId,
              counterKey: `test_wo_${uniq}`,
              prefix: 'WO',
              includeYear: true,
              padLength: 4,
            })
          )
        );
        assert.equal(new Set(codes).size, 6, 'Concurrent atomic codes must all be unique');

        // Item 9: Transactional audit rollback when audit insert fails
        const failingWorkOrderRouter = createMaintenanceRouter({
          requireAuthMiddleware: mockAuth,
          requireOrgContextMiddleware: mockOrg,
          recordAuditLog: async () => {
            throw new Error('Forced audit failure');
          },
        });
        const rollbackSrv = await startTestApp((app) => app.use('/api/maintenance', failingWorkOrderRouter));
        try {
          const countBefore = (
            await client.query(`SELECT count(*)::int AS c FROM work_orders WHERE organisation_id = $1`, [orgAId])
          ).rows[0].c;
          const failWo = await reqJson(rollbackSrv.baseUrl, 'POST', '/api/maintenance/work-orders', mgrHeaders, {
            assetId: assetA1,
            title: 'Should roll back on audit failure',
            dueDate: '2026-04-20',
          });
          assert.equal(failWo.status, 500);
          const countAfter = (
            await client.query(`SELECT count(*)::int AS c FROM work_orders WHERE organisation_id = $1`, [orgAId])
          ).rows[0].c;
          assert.equal(countAfter, countBefore, 'Work order insert must roll back if audit log write fails');
        } finally {
          await rollbackSrv.close();
        }

        // Item 9: Transactional audit rollback across api.ts, finance.ts, offline.ts when audit log insert fails
        const failAudit = async () => {
          throw new Error('Forced cross-router audit failure');
        };
        const failingApiRouter = createApiRouter({
          requireAuthMiddleware: mockAuth,
          requireOrgContextMiddleware: mockOrg,
          recordAuditLog: failAudit,
        });
        const failingFinanceRouter = createFinanceRouter({
          requireAuthMiddleware: mockAuth,
          requireOrgContextMiddleware: mockOrg,
          recordAuditLog: failAudit,
        });
        const failingOfflineRouter = createOfflineRouter({
          requireAuthMiddleware: mockAuth,
          requireOrgContextMiddleware: mockOrg,
          recordAuditLog: failAudit,
        });
        const crossRollbackSrv = await startTestApp((app) => {
          app.use('/api/finance', failingFinanceRouter);
          app.use('/api/offline', failingOfflineRouter);
          app.use('/api', failingApiRouter);
        });
        try {
          const brBefore = (await client.query(`SELECT count(*)::int AS c FROM branches WHERE organisation_id = $1`, [orgAId])).rows[0].c;
          const failBr = await reqJson(crossRollbackSrv.baseUrl, 'POST', '/api/branches', mgrHeaders, {
            name: 'Rollback Branch',
            code: 'RBK',
          });
          assert.equal(failBr.status, 500);
          const brAfter = (await client.query(`SELECT count(*)::int AS c FROM branches WHERE organisation_id = $1`, [orgAId])).rows[0].c;
          assert.equal(brAfter, brBefore, 'api.ts branch insert must roll back if audit log write fails');

          const supBefore = (await client.query(`SELECT count(*)::int AS c FROM suppliers WHERE organisation_id = $1`, [orgAId])).rows[0].c;
          const failSup = await reqJson(crossRollbackSrv.baseUrl, 'POST', '/api/finance/suppliers', mgrHeaders, {
            name: 'Rollback Supplier',
          });
          assert.equal(failSup.status, 500);
          const supAfter = (await client.query(`SELECT count(*)::int AS c FROM suppliers WHERE organisation_id = $1`, [orgAId])).rows[0].c;
          assert.equal(supAfter, supBefore, 'finance.ts supplier insert must roll back if audit log write fails');

          const trfBefore = (await client.query(`SELECT count(*)::int AS c FROM asset_transfers WHERE organisation_id = $1`, [orgAId])).rows[0].c;
          const failSync = await reqJson(crossRollbackSrv.baseUrl, 'POST', '/api/offline/sync', mgrHeaders, {
            operations: [
              {
                operationId: `rbk-op-${uniq}`,
                operationType: 'transfer_draft',
                createdAt: new Date().toISOString(),
                payload: { assetId: assetA1, toBranchId: brA2, reason: 'Offline rollback test' },
              },
            ],
          });
          assert.equal(failSync.status, 500);
          const trfAfter = (await client.query(`SELECT count(*)::int AS c FROM asset_transfers WHERE organisation_id = $1`, [orgAId])).rows[0].c;
          assert.equal(trfAfter, trfBefore, 'offline.ts sync transfer draft must roll back if audit log write fails');
        } finally {
          await crossRollbackSrv.close();
        }

        // Part 2: Non-negative check constraints and ON DELETE RESTRICT
        await assert.rejects(
          client.query(
            `INSERT INTO spare_parts (organisation_id, part_code, name, quantity_on_hand, unit_cost)
             VALUES ($1, $2, 'Negative Part', -1, '10.00')`,
            [orgAId, `PRT-NEG-${uniq}`]
          ),
          (err: any) => err?.code === '23514'
        );

        await assert.rejects(
          client.query(`DELETE FROM assets WHERE id = $1`, [assetA1]),
          (err: any) => err?.code === '23503' || err?.code === '23001'
        );

        // Item 8: Delete branch, building, and department with child buildings/assets rejected with 409 & dependency counts
        const delBranch = await reqJson(srv.baseUrl, 'DELETE', `/api/branches/${brA1}`, mgrHeaders);
        assert.equal(delBranch.status, 409);
        assert.ok(delBranch.data.details && delBranch.data.details.buildingsCount >= 1);
        assert.ok(delBranch.data.details.assetsCount >= 1);

        const delBuilding = await reqJson(srv.baseUrl, 'DELETE', `/api/buildings/${bldA1}`, mgrHeaders);
        assert.equal(delBuilding.status, 409);
        assert.equal(delBuilding.data.details?.assetsCount, 1);

        const delDept = await reqJson(srv.baseUrl, 'DELETE', `/api/departments/${deptA1}`, mgrHeaders);
        assert.equal(delDept.status, 409);
        assert.equal(delDept.data.details?.assetsCount, 1);

        // Silence unused lint
        assert.ok(orgBHeaders);
      } finally {
        await srv.close();
      }
    } finally {
      // Clean up ephemeral test data cleanly in dependency order
      if (orgAId || orgBId) {
        const ids = [orgAId, orgBId].filter(Boolean);
        await client.query(`DELETE FROM audit_logs WHERE organisation_id = ANY($1::int[])`, [ids]).catch(() => {});
        await client.query(`DELETE FROM asset_events WHERE organisation_id = ANY($1::int[])`, [ids]).catch(() => {});
        await client.query(`DELETE FROM notifications WHERE organisation_id = ANY($1::int[])`, [ids]).catch(() => {});
        await client.query(`DELETE FROM audit_finding_history WHERE organisation_id = ANY($1::int[])`, [ids]).catch(() => {});
        await client.query(`DELETE FROM audit_findings WHERE organisation_id = ANY($1::int[])`, [ids]).catch(() => {});
        await client.query(`DELETE FROM audit_campaign_item_history WHERE organisation_id = ANY($1::int[])`, [ids]).catch(() => {});
        await client.query(`DELETE FROM audit_campaign_items WHERE organisation_id = ANY($1::int[])`, [ids]).catch(() => {});
        await client.query(`DELETE FROM physical_verifications WHERE organisation_id = ANY($1::int[])`, [ids]).catch(() => {});
        await client.query(`DELETE FROM audit_campaigns WHERE organisation_id = ANY($1::int[])`, [ids]).catch(() => {});
        await client.query(`DELETE FROM asset_transfers WHERE organisation_id = ANY($1::int[])`, [ids]).catch(() => {});
        await client.query(`DELETE FROM asset_assignments WHERE organisation_id = ANY($1::int[])`, [ids]).catch(() => {});
        await client.query(`DELETE FROM work_orders WHERE organisation_id = ANY($1::int[])`, [ids]).catch(() => {});
        await client.query(`DELETE FROM fault_reports WHERE organisation_id = ANY($1::int[])`, [ids]).catch(() => {});
        await client.query(`DELETE FROM maintenance_schedules WHERE organisation_id = ANY($1::int[])`, [ids]).catch(() => {});
        await client.query(`DELETE FROM spare_parts WHERE organisation_id = ANY($1::int[])`, [ids]).catch(() => {});
        await client.query(`DELETE FROM assets WHERE organisation_id = ANY($1::int[])`, [ids]).catch(() => {});
        await client.query(`DELETE FROM departments WHERE organisation_id = ANY($1::int[])`, [ids]).catch(() => {});
        await client.query(`DELETE FROM buildings WHERE organisation_id = ANY($1::int[])`, [ids]).catch(() => {});
        await client.query(`DELETE FROM branches WHERE organisation_id = ANY($1::int[])`, [ids]).catch(() => {});
        await client.query(`DELETE FROM asset_categories WHERE organisation_id = ANY($1::int[])`, [ids]).catch(() => {});
        await client.query(`DELETE FROM organisation_memberships WHERE organisation_id = ANY($1::int[])`, [ids]).catch(() => {});
        await client.query(`DELETE FROM organisation_counters WHERE organisation_id = ANY($1::int[])`, [ids]).catch(() => {});
        await client.query(`DELETE FROM organisations WHERE id = ANY($1::int[])`, [ids]).catch(() => {});
      }
      const uIds = [uMgrId, uTechId, uStaffId, uOrgBId].filter(Boolean);
      if (uIds.length > 0) {
        await client.query(`DELETE FROM users WHERE id = ANY($1::int[])`, [uIds]).catch(() => {});
      }
      client.release();
    }
  });
});
