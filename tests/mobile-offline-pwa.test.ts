import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import express from 'express';
import type { NextFunction, Response } from 'express';
import {
  MAX_INLINE_PHOTO_DATA_URL_LENGTH,
  extractQrVerifyToken,
  isSafeAssetPhotoValue,
} from '../src/shared/asetra.ts';
import { dataUrlToBlob, makeOfflinePhotoBlobKey, makeOfflineScopeKey } from '../src/lib/offlineDb.ts';
import type { AuthRequest } from '../src/middleware/auth.ts';
import { createOfflineRouter } from '../src/server/routes/offline.ts';

describe('ASETRA Mobile, Camera Scanning, Offline Storage & Conflict Resolution', () => {
  let server: http.Server;
  let baseUrl = '';
  const recordedAudits: Array<{
    organisationId: number | null;
    action: string;
    entityType: string;
    entityId: string;
    summary: string;
  }> = [];

  before(async () => {
    const app = express();
    app.use(express.json({ limit: '2mb' }));

    const usersMap = new Map([
      [
        10,
        {
          id: 10,
          uid: 'uid-tech-1',
          email: 'tech1@org1.com',
          fullName: 'Field Tech',
          avatarUrl: '',
          isPlatformSuperAdmin: false,
        },
      ],
      [
        20,
        {
          id: 20,
          uid: 'uid-staff-1',
          email: 'staff1@org1.com',
          fullName: 'Custodian Staff',
          avatarUrl: '',
          isPlatformSuperAdmin: false,
        },
      ],
    ]);

    const memberships = [
      { organisationId: 1, userId: 10, role: 'technician', membershipId: 501 },
      { organisationId: 1, userId: 20, role: 'staff_member', membershipId: 502 },
    ];

    const router = createOfflineRouter({
      requireAuthMiddleware: async (req: AuthRequest, res: Response, next: NextFunction) => {
        const uid = Number(req.headers['x-test-user-id']);
        const user = usersMap.get(uid);
        if (!user) {
          res.status(401).json({ error: 'Authentication required.' });
          return;
        }
        req.authUser = user;
        next();
      },
      requireOrgContextMiddleware: async (req: AuthRequest, res: Response, next: NextFunction) => {
        const orgId = Number(req.headers['x-organisation-id']);
        const m = memberships.find(
          (row) => row.organisationId === orgId && row.userId === req.authUser!.id
        );
        if (!m) {
          res.status(403).json({ error: 'Access denied.' });
          return;
        }
        req.orgContext = {
          organisation: { id: orgId, name: 'Field Ops Org', currency: 'USD' } as any,
          role: m.role,
          membershipId: m.membershipId,
        };
        next();
      },
      async recordAuditLog(entry) {
        recordedAudits.push({
          organisationId: entry.organisationId ?? null,
          action: entry.action,
          entityType: entry.entityType,
          entityId: entry.entityId,
          summary: entry.summary,
        });
      },
      async recordBackgroundJob() {
        return null;
      },
      async getOfflineBundleData(orgId, role, membershipId) {
        const sampleAsset = {
          asset: {
            id: 1,
            organisationId: orgId,
            assetCode: 'FLD-HQ-2026-0001',
            qrToken: '9f8e7d6c-5b4a-3210-fedc-ba9876543210',
            name: 'Portable Oscilloscope',
            serialNumber: 'OSC-9921',
            custodianName: 'Custodian Staff',
            room: 'Lab 3',
            condition: 'good',
            status: 'active',
          } as any,
          categoryName: 'Diagnostics',
          categoryCode: 'DIAG',
          branchName: 'Main',
          branchCode: 'HQ',
          buildingName: null,
          departmentName: null,
        };
        return {
          assets: [sampleAsset],
          workOrders:
            role === 'technician'
              ? [
                  {
                    workOrder: {
                      id: 90,
                      organisationId: orgId,
                      workOrderCode: 'WO-2026-0090',
                      assetId: 1,
                      title: 'Calibrate probe',
                      status: 'assigned',
                      assignedTechnicianMembershipId: membershipId,
                      updatedAt: new Date('2026-12-01T10:00:00.000Z'),
                    } as any,
                    assetCode: 'FLD-HQ-2026-0001',
                    assetName: 'Portable Oscilloscope',
                    faultCode: null,
                    scheduleCode: null,
                  },
                ]
              : [],
          faults: [
            {
              fault: {
                id: 77,
                organisationId: orgId,
                faultCode: 'FLT-2026-0077',
                assetId: 1,
                title: 'Loose BNC connector',
                severity: 'medium',
                status: 'reported',
                reportedDate: '2026-12-01',
              } as any,
              assetCode: 'FLD-HQ-2026-0001',
              assetName: 'Portable Oscilloscope',
              assetStatus: 'active',
              branchName: 'Main',
              buildingName: null,
              departmentName: null,
            },
          ],
          assignments: [
            {
              assignment: {
                id: 44,
                organisationId: orgId,
                assignmentCode: 'ASG-2026-0044',
                assetId: 1,
                custodianName: 'Custodian Staff',
                assignedDate: '2026-11-01',
                acknowledgementStatus: 'acknowledged',
              } as any,
              assetCode: 'FLD-HQ-2026-0001',
              assetName: 'Portable Oscilloscope',
              assetStatus: 'active',
              departmentName: 'Labs',
              isOverdueReturn: false,
            },
          ],
          spareParts:
            role === 'technician'
              ? [
                  {
                    id: 12,
                    organisationId: orgId,
                    partCode: 'PRT-0012',
                    name: 'BNC Shield Cap',
                    unit: 'pcs',
                    quantityOnHand: 8,
                    minimumStockLevel: 2,
                    storageLocation: 'Bin A4',
                  } as any,
                ]
              : [],
          auditCampaigns: [
            {
              campaign: {
                id: 30,
                organisationId: orgId,
                campaignCode: 'AUD-2026-0030',
                title: 'Q4 Lab Verification',
                dueDate: '2026-12-31',
                status: 'active',
              } as any,
              items: [
                {
                  id: 301,
                  campaignId: 30,
                  assetId: 1,
                  verificationStatus: 'pending',
                  notes: '',
                  assetCode: 'FLD-HQ-2026-0001',
                  assetName: 'Portable Oscilloscope',
                  room: 'Lab 3',
                },
              ],
            },
          ],
          structure: { branches: [], buildings: [], departments: [] },
          categories: [],
        };
      },
      async processOfflineOperation({ organisationId, op, recordAuditLogFn }) {
        if (op.operationType === 'qr_verification' && recordAuditLogFn) {
          await recordAuditLogFn({
            organisationId,
            actorUserId: 10,
            actorEmail: 'tech1@org1.com',
            action: 'offline.qr_verification_synced',
            entityType: 'physical_verification',
            entityId: '1',
            summary: `Photo length: ${String(op.payload.photoUrl || '').length}`,
          });
        }
        return {
          operationId: op.operationId,
          status: 'applied',
          message: 'Applied cleanly.',
          entityType: op.operationType,
          entityId: '1',
        };
      },
    });

    app.use('/api/offline', router);
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('extracts QR verify tokens safely from full URLs, query parameters, and plain codes', () => {
    assert.equal(
      extractQrVerifyToken('https://asetra.app/verify?verify=9f8e7d6c-5b4a-3210-fedc-ba9876543210'),
      '9f8e7d6c-5b4a-3210-fedc-ba9876543210'
    );
    assert.equal(extractQrVerifyToken('AST-HQ-2026-0042'), 'AST-HQ-2026-0042');
    assert.equal(extractQrVerifyToken('   '), '');
  });

  it('validates compressed inline camera photos while blocking SVG, HTML, scripts, and oversized data URLs', () => {
    assert.equal(isSafeAssetPhotoValue(''), true);
    assert.equal(isSafeAssetPhotoValue('https://cdn.example.com/photo.jpg'), true);
    assert.equal(
      isSafeAssetPhotoValue('data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAA=='),
      true
    );
    assert.equal(isSafeAssetPhotoValue('data:image/png;base64,iVBORw0KGgo='), true);
    assert.equal(isSafeAssetPhotoValue('data:image/webp;base64,UklGRh4AAABXRUJQ'), true);

    assert.equal(
      isSafeAssetPhotoValue('data:image/svg+xml;base64,PHN2Zz48c2NyaXB0Lz48L3N2Zz4='),
      false
    );
    assert.equal(isSafeAssetPhotoValue('javascript:alert(1)'), false);
    assert.equal(isSafeAssetPhotoValue('data:text/html;base64,PHNjcmlwdD4='), false);

    const oversized = `data:image/jpeg;base64,${'A'.repeat(MAX_INLINE_PHOTO_DATA_URL_LENGTH + 10)}`;
    assert.equal(isSafeAssetPhotoValue(oversized), false);
  });

  it('converts compressed JPEG data URLs to binary Blobs and isolates IndexedDB keys by user and org', () => {
    const scopeA = makeOfflineScopeKey(10, 1);
    const scopeB = makeOfflineScopeKey(10, 2);
    assert.notEqual(scopeA, scopeB);
    assert.equal(makeOfflinePhotoBlobKey(scopeA, 'op-123'), '10:1:op-123');

    const sampleDataUrl = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAA==';
    const blob = dataUrlToBlob(sampleDataUrl);
    assert.equal(blob.type, 'image/jpeg');
    assert.ok(blob.size > 10);
  });

  it('returns expanded offline bundle datasets scoped by role permissions without auth secrets', async () => {
    const techRes = await fetch(`${baseUrl}/api/offline/bundle`, {
      headers: { 'x-test-user-id': '10', 'x-organisation-id': '1' },
    });
    assert.equal(techRes.status, 200);
    const techData = (await techRes.json()) as any;
    assert.equal(techData.assets.length, 1);
    assert.equal(techData.workOrders.length, 1);
    assert.equal(techData.faults.length, 1);
    assert.equal(techData.assignments.length, 1);
    assert.equal(techData.spareParts.length, 1);
    assert.equal(techData.auditCampaigns.length, 1);
    assert.equal(techData.auditCampaigns[0].items.length, 1);

    const serialized = JSON.stringify(techData);
    assert.equal(serialized.includes('Bearer '), false);
    assert.equal(serialized.includes('idToken'), false);

    // Staff role must not receive technician-only spare parts or maintenance work orders
    const staffRes = await fetch(`${baseUrl}/api/offline/bundle`, {
      headers: { 'x-test-user-id': '20', 'x-organisation-id': '1' },
    });
    assert.equal(staffRes.status, 200);
    const staffData = (await staffRes.json()) as any;
    assert.equal(staffData.workOrders.length, 0);
    assert.equal(staffData.spareParts.length, 0);
  });

  it('audits keep_server conflict resolutions and accepts resolved photo payloads on sync', async () => {
    const resolveRes = await fetch(`${baseUrl}/api/offline/conflicts/resolve`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-test-user-id': '10',
        'x-organisation-id': '1',
      },
      body: JSON.stringify({
        operationId: 'op-conflict-991',
        operationType: 'work_order_update',
        resolution: 'keep_server',
        entityType: 'work_order',
        entityId: '90',
        summary: 'Kept server version of WO-2026-0090 after side-by-side review.',
      }),
    });
    assert.equal(resolveRes.status, 200);

    assert.ok(
      recordedAudits.some(
        (a) =>
          a.action === 'offline.conflict_resolved' &&
          a.entityType === 'work_order' &&
          a.entityId === '90'
      )
    );

    const photoDataUrl = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAA==';
    const syncRes = await fetch(`${baseUrl}/api/offline/sync`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-test-user-id': '10',
        'x-organisation-id': '1',
      },
      body: JSON.stringify({
        operations: [
          {
            operationId: 'op-photo-verify-001',
            operationType: 'qr_verification',
            createdAt: '2026-12-01T14:00:00.000Z',
            payload: {
              assetId: 1,
              verificationOutcome: 'verified',
              photoUrl: photoDataUrl,
              verifiedDate: '2026-12-01',
            },
          },
        ],
      }),
    });
    assert.equal(syncRes.status, 200);
    const syncBody = (await syncRes.json()) as any;
    assert.equal(syncBody.results[0].status, 'applied');
  });
});
