import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import express from 'express';
import type { NextFunction, Response } from 'express';
import { TenantOwnershipError } from '../src/db/queries.ts';
import type { AuthRequest } from '../src/middleware/auth.ts';
import { createAccountabilityRouter } from '../src/server/routes/accountability.ts';
import { isAssignmentReturnOverdue } from '../src/shared/asetra.ts';

function createAccountabilityHarness() {
  const now = new Date();
  const users = new Map<
    number,
    { id: number; uid: string; email: string; fullName: string; avatarUrl: string; isPlatformSuperAdmin: boolean }
  >([
    [10, { id: 10, uid: 'uid-admin', email: 'admin@org1.com', fullName: 'Ada Admin', avatarUrl: '', isPlatformSuperAdmin: false }],
    [11, { id: 11, uid: 'uid-asset-mgr', email: 'assetmgr@org1.com', fullName: 'Alex Manager', avatarUrl: '', isPlatformSuperAdmin: false }],
    [12, { id: 12, uid: 'uid-staff-1', email: 'alice@org1.com', fullName: 'Alice Staff', avatarUrl: '', isPlatformSuperAdmin: false }],
    [13, { id: 13, uid: 'uid-staff-2', email: 'ben@org1.com', fullName: 'Ben Staff', avatarUrl: '', isPlatformSuperAdmin: false }],
    [14, { id: 14, uid: 'uid-auditor', email: 'auditor@org1.com', fullName: 'Ivy Auditor', avatarUrl: '', isPlatformSuperAdmin: false }],
    [20, { id: 20, uid: 'uid-org2-admin', email: 'admin@org2.com', fullName: 'Zoe Org2', avatarUrl: '', isPlatformSuperAdmin: false }],
  ]);

  const orgs = [
    { id: 1, name: 'Alpha School', slug: 'alpha-school', type: 'school', currency: 'USD', assetIdPrefix: 'ALS', subscriptionPlan: 'enterprise' },
    { id: 2, name: 'Beta Clinic', slug: 'beta-clinic', type: 'hospital', currency: 'USD', assetIdPrefix: 'BEC', subscriptionPlan: 'professional' },
  ];

  const memberships = [
    { id: 101, organisationId: 1, userId: 10, invitedEmail: 'admin@org1.com', fullName: 'Ada Admin', role: 'organisation_admin', branchId: null, departmentId: null, status: 'active', createdAt: now, updatedAt: now },
    { id: 102, organisationId: 1, userId: 11, invitedEmail: 'assetmgr@org1.com', fullName: 'Alex Manager', role: 'asset_manager', branchId: null, departmentId: null, status: 'active', createdAt: now, updatedAt: now },
    { id: 103, organisationId: 1, userId: 12, invitedEmail: 'alice@org1.com', fullName: 'Alice Staff', role: 'staff_member', branchId: null, departmentId: null, status: 'active', createdAt: now, updatedAt: now },
    { id: 104, organisationId: 1, userId: 13, invitedEmail: 'ben@org1.com', fullName: 'Ben Staff', role: 'staff_member', branchId: null, departmentId: null, status: 'active', createdAt: now, updatedAt: now },
    { id: 105, organisationId: 1, userId: 14, invitedEmail: 'auditor@org1.com', fullName: 'Ivy Auditor', role: 'auditor', branchId: null, departmentId: null, status: 'active', createdAt: now, updatedAt: now },
    { id: 201, organisationId: 2, userId: 20, invitedEmail: 'admin@org2.com', fullName: 'Zoe Org2', role: 'organisation_admin', branchId: null, departmentId: null, status: 'active', createdAt: now, updatedAt: now },
  ];

  const branchesStore = [
    { id: 10, organisationId: 1, name: 'Main Campus', code: 'MC' },
    { id: 11, organisationId: 1, name: 'North Annex', code: 'NA' },
    { id: 20, organisationId: 2, name: 'Beta Wing', code: 'BW' },
  ];

  const buildingsStore = [
    { id: 100, organisationId: 1, branchId: 10, name: 'Science Block', code: 'SB' },
    { id: 101, organisationId: 1, branchId: 11, name: 'Annex Block', code: 'AB' },
    { id: 200, organisationId: 2, branchId: 20, name: 'Clinic Tower', code: 'CT' },
  ];

  const departmentsStore = [
    { id: 1000, organisationId: 1, branchId: 10, name: 'Physics Dept', code: 'PHY' },
    { id: 1001, organisationId: 1, branchId: 11, name: 'ICT Dept', code: 'ICT' },
    { id: 2000, organisationId: 2, branchId: 20, name: 'Radiology', code: 'RAD' },
  ];

  const categoriesStore = [
    { id: 50, organisationId: 1, name: 'Lab Equipment', code: 'LAB' },
    { id: 60, organisationId: 2, name: 'Imaging', code: 'IMG' },
  ];

  const assetsStore: Array<Record<string, any>> = [
    {
      id: 300,
      organisationId: 1,
      assetCode: 'ALS-MC-2026-0001',
      qrToken: 'qr-als-300',
      name: 'Digital Microscope',
      categoryId: 50,
      description: 'Optical lab scope',
      serialNumber: 'MIC-300',
      manufacturer: 'Zeiss',
      model: 'Primostar',
      purchaseDate: '2026-01-05',
      purchaseCost: '2400.00',
      supplierName: 'LabSupply',
      warrantyExpiryDate: '2029-01-05',
      branchId: 10,
      buildingId: 100,
      departmentId: 1000,
      floor: '2',
      room: '204',
      custodianName: '',
      custodianEmail: '',
      condition: 'good',
      status: 'active',
      photoUrl: '',
      documentUrl: '',
      registeredByUserId: 10,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 301,
      organisationId: 1,
      assetCode: 'ALS-MC-2026-0002',
      qrToken: 'qr-als-301',
      name: 'Spectrometer',
      categoryId: 50,
      description: 'Lab unit 2',
      serialNumber: 'SPC-301',
      manufacturer: 'Agilent',
      model: 'S2',
      purchaseDate: '2026-01-06',
      purchaseCost: '4100.00',
      supplierName: 'LabSupply',
      warrantyExpiryDate: '2029-01-06',
      branchId: 10,
      buildingId: 100,
      departmentId: 1000,
      floor: '2',
      room: '205',
      custodianName: '',
      custodianEmail: '',
      condition: 'good',
      status: 'active',
      photoUrl: '',
      documentUrl: '',
      registeredByUserId: 10,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 400,
      organisationId: 2,
      assetCode: 'BEC-BW-2026-0001',
      qrToken: 'qr-bec-400',
      name: 'Ultrasound Probe',
      categoryId: 60,
      description: 'Beta clinical asset',
      serialNumber: 'US-400',
      manufacturer: 'GE',
      model: 'Logiq',
      purchaseDate: '2026-01-07',
      purchaseCost: '9000.00',
      supplierName: 'MedTech',
      warrantyExpiryDate: '2029-01-07',
      branchId: 20,
      buildingId: 200,
      departmentId: 2000,
      floor: '1',
      room: '101',
      custodianName: 'Zoe Org2',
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

  const assignmentsStore: Array<Record<string, any>> = [];
  const transfersStore: Array<Record<string, any>> = [];
  const verificationsStore: Array<Record<string, any>> = [];
  const campaignsStore: Array<Record<string, any>> = [];
  const campaignItemsStore: Array<Record<string, any>> = [];
  const findingsStore: Array<Record<string, any>> = [];
  const auditLogs: Array<Record<string, unknown>> = [];

  let nextId = 5000;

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

  const router = createAccountabilityRouter({
    requireAuthMiddleware,
    requireOrgContextMiddleware,
    assertAssetInOrg: async (orgId, assetId) => {
      const a = assetsStore.find((item) => item.id === assetId);
      if (!a) return null;
      if (a.organisationId !== orgId) throw new TenantOwnershipError(403, 'Cross-organisation access denied.');
      return a as any;
    },
    assertBranchInOrg: async (orgId, branchId) => {
      const b = branchesStore.find((item) => item.id === branchId);
      if (!b) throw new TenantOwnershipError(400, 'Selected branch does not exist.');
      if (b.organisationId !== orgId) throw new TenantOwnershipError(403, 'Cross-organisation access denied.');
      return b as any;
    },
    assertBuildingInOrg: async (orgId, buildingId, branchId) => {
      const b = buildingsStore.find((item) => item.id === buildingId);
      if (!b) throw new TenantOwnershipError(400, 'Selected building does not exist.');
      if (b.organisationId !== orgId) throw new TenantOwnershipError(403, 'Cross-organisation access denied.');
      if (branchId && b.branchId !== branchId) throw new TenantOwnershipError(400, 'Building branch mismatch.');
      return b as any;
    },
    assertDepartmentInOrg: async (orgId, deptId) => {
      const d = departmentsStore.find((item) => item.id === deptId);
      if (!d) throw new TenantOwnershipError(400, 'Selected department does not exist.');
      if (d.organisationId !== orgId) throw new TenantOwnershipError(403, 'Cross-organisation access denied.');
      return d as any;
    },
    assertCategoryInOrg: async (orgId, catId) => {
      const c = categoriesStore.find((item) => item.id === catId);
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
    resolveLocationNames: async (_orgId, ids) => {
      const br = branchesStore.find((b) => b.id === ids.branchId)?.name;
      const bld = buildingsStore.find((b) => b.id === ids.buildingId)?.name;
      const dept = departmentsStore.find((d) => d.id === ids.departmentId)?.name;
      return [br, bld, dept, ids.floor && `Floor ${ids.floor}`, ids.room && `Room ${ids.room}`]
        .filter(Boolean)
        .join(' / ') || 'Unassigned location';
    },

    listAssignments: async (orgId) =>
      assignmentsStore
        .filter((a) => a.organisationId === orgId)
        .map((a) => ({
          assignment: a as any,
          assetCode: assetsStore.find((item) => item.id === a.assetId)?.assetCode || null,
          assetName: assetsStore.find((item) => item.id === a.assetId)?.name || null,
          assetStatus: assetsStore.find((item) => item.id === a.assetId)?.status || null,
          departmentName: departmentsStore.find((d) => d.id === a.custodianDepartmentId)?.name || null,
        })),
    getAssignmentDetail: async (orgId, assignmentId) => {
      const found = assignmentsStore.find((a) => a.id === assignmentId);
      if (!found) return null;
      if (found.organisationId !== orgId) throw new TenantOwnershipError(403, 'Cross-organisation access denied.');
      return {
        assignment: found as any,
        assetCode: assetsStore.find((item) => item.id === found.assetId)?.assetCode || null,
        assetName: assetsStore.find((item) => item.id === found.assetId)?.name || null,
        departmentName: null,
        custodyHistory: assignmentsStore.filter((a) => a.assetId === found.assetId) as any,
      };
    },
    createAssignment: async (input) => {
      const activePrev = assignmentsStore.find(
        (a) => a.organisationId === input.organisationId && a.assetId === input.assetId && a.status === 'active'
      );
      let prevCustodian = '';
      if (activePrev) {
        prevCustodian = activePrev.custodianName;
        // Historical record preserved immutably as reassigned
        activePrev.status = 'reassigned';
        activePrev.updatedAt = new Date();
      }
      const id = nextId++;
      const row = {
        id,
        organisationId: input.organisationId,
        assignmentCode: `ASN-2026-${id}`,
        assetId: input.assetId,
        assignmentType: activePrev && input.assignmentType === 'issue' ? 'reassignment' : input.assignmentType,
        custodianType: input.custodianType,
        custodianMembershipId: input.custodianMembershipId,
        custodianDepartmentId: input.custodianDepartmentId,
        custodianUserId: input.custodianUserId,
        custodianName: input.custodianName,
        custodianEmail: input.custodianEmail,
        previousCustodianName: prevCustodian,
        issuingOfficerUserId: input.issuingOfficerUserId,
        issuingOfficerName: input.issuingOfficerName,
        receivingOfficerName: input.receivingOfficerName,
        assignedDate: input.assignedDate,
        expectedReturnDate: input.expectedReturnDate,
        returnedDate: '',
        conditionOnIssue: input.conditionOnIssue,
        conditionOnReturn: '',
        handoverNotes: input.handoverNotes,
        returnNotes: '',
        handoverPhotoUrl: input.handoverPhotoUrl,
        returnPhotoUrl: '',
        acknowledgementStatus: 'pending',
        acknowledgedByUserId: null,
        acknowledgedByName: '',
        acknowledgedSignature: '',
        acknowledgedAt: null,
        returnReceivedByUserId: null,
        returnReceivedByName: '',
        returnedAt: null,
        status: 'active',
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      assignmentsStore.push(row);
      const asset = assetsStore.find((a) => a.id === input.assetId);
      if (asset) {
        asset.custodianName = input.custodianName;
        asset.custodianEmail = input.custodianEmail;
        asset.status = 'in_use';
      }
      return row as any;
    },
    acknowledgeAssignment: async (input) => {
      const found = assignmentsStore.find((a) => a.id === input.assignmentId);
      if (!found || found.organisationId !== input.organisationId) {
        throw new TenantOwnershipError(403, 'Assignment not found in organisation.');
      }
      if (found.status !== 'active') {
        throw new TenantOwnershipError(409, 'Only active assignments can be acknowledged.');
      }
      if (found.acknowledgementStatus === 'acknowledged') {
        throw new TenantOwnershipError(409, 'Assignment custody handover has already been acknowledged.');
      }
      const isCustodian =
        (found.custodianMembershipId && found.custodianMembershipId === input.membershipId) ||
        (found.custodianUserId && found.custodianUserId === input.userId) ||
        (found.custodianEmail && found.custodianEmail.toLowerCase() === input.userEmail.toLowerCase());
      if (!isCustodian && !input.canManageAll) {
        throw new TenantOwnershipError(403, 'Only the designated custodian or an asset manager may acknowledge handover.');
      }
      found.acknowledgementStatus = 'acknowledged';
      found.acknowledgedByUserId = input.userId;
      found.acknowledgedByName = input.userName;
      found.acknowledgedSignature = input.acknowledgedSignature;
      found.acknowledgedAt = new Date();
      return found as any;
    },
    returnAssignment: async (input) => {
      const found = assignmentsStore.find((a) => a.id === input.assignmentId);
      if (!found || found.organisationId !== input.organisationId) {
        throw new TenantOwnershipError(403, 'Assignment not found in organisation.');
      }
      if (found.status !== 'active') {
        throw new TenantOwnershipError(409, 'Assignment is not currently active.');
      }
      found.status = 'returned';
      found.returnedDate = input.returnedDate;
      found.conditionOnReturn = input.conditionOnReturn;
      found.returnNotes = input.returnNotes;
      found.returnPhotoUrl = input.returnPhotoUrl;
      found.returnReceivedByUserId = input.actorUserId;
      found.returnReceivedByName = input.actorName;
      found.returnedAt = new Date();
      if (found.acknowledgementStatus === 'pending') found.acknowledgementStatus = 'returned';
      const asset = assetsStore.find((a) => a.id === found.assetId);
      if (asset) {
        asset.custodianName = '';
        asset.custodianEmail = '';
        asset.status = input.assetStatusAfterReturn;
        asset.condition = input.conditionOnReturn;
      }
      return found as any;
    },

    listTransfers: async (orgId) =>
      transfersStore
        .filter((t) => t.organisationId === orgId)
        .map((t) => ({
          transfer: t as any,
          assetCode: assetsStore.find((a) => a.id === t.assetId)?.assetCode || null,
          assetName: assetsStore.find((a) => a.id === t.assetId)?.name || null,
          assetStatus: assetsStore.find((a) => a.id === t.assetId)?.status || null,
        })),
    createTransfer: async (input) => {
      const asset = assetsStore.find((a) => a.id === input.assetId);
      if (!asset || asset.organisationId !== input.organisationId) {
        throw new TenantOwnershipError(403, 'Asset not found in organisation.');
      }
      const existingActive = transfersStore.find(
        (t) =>
          t.organisationId === input.organisationId &&
          t.assetId === input.assetId &&
          ['pending', 'approved', 'dispatched'].includes(t.status)
      );
      if (existingActive) {
        throw new TenantOwnershipError(
          409,
          `Asset already has an active transfer (${existingActive.transferCode}).`
        );
      }
      const id = nextId++;
      const row = {
        id,
        organisationId: input.organisationId,
        transferCode: `TRF-2026-${id}`,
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
        approvedByUserId: null,
        approvedByName: '',
        approvedAt: null,
        rejectionReason: '',
        dispatchedByUserId: null,
        dispatchedByName: '',
        dispatchedAt: null,
        receivedByUserId: null,
        receivedByName: '',
        receivedAt: null,
        notes: input.notes,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      transfersStore.push(row);
      return row as any;
    },
    approveOrRejectTransfer: async (input) => {
      const tr = transfersStore.find((t) => t.id === input.transferId);
      if (!tr || tr.organisationId !== input.organisationId) {
        throw new TenantOwnershipError(403, 'Transfer not found in organisation.');
      }
      if (tr.status !== 'pending') {
        throw new TenantOwnershipError(409, 'Transfer must be pending.');
      }
      tr.status = input.decision;
      tr.approvedByUserId = input.actorUserId;
      tr.approvedByName = input.actorName;
      tr.approvedAt = new Date();
      tr.rejectionReason = input.rejectionReason;
      return tr as any;
    },
    dispatchTransfer: async (input) => {
      const tr = transfersStore.find((t) => t.id === input.transferId);
      if (!tr || tr.organisationId !== input.organisationId) {
        throw new TenantOwnershipError(403, 'Transfer not found in organisation.');
      }
      if (tr.status !== 'approved') {
        throw new TenantOwnershipError(409, 'Transfer must be approved before dispatch.');
      }
      tr.status = 'dispatched';
      tr.dispatchedByUserId = input.actorUserId;
      tr.dispatchedByName = input.actorName;
      tr.dispatchedAt = new Date();
      const asset = assetsStore.find((a) => a.id === tr.assetId);
      if (asset) {
        asset.status = 'in_transit';
      }
      return tr as any;
    },
    receiveTransfer: async (input) => {
      const tr = transfersStore.find((t) => t.id === input.transferId);
      if (!tr || tr.organisationId !== input.organisationId) {
        throw new TenantOwnershipError(403, 'Transfer not found in organisation.');
      }
      if (!['approved', 'dispatched'].includes(tr.status)) {
        throw new TenantOwnershipError(409, 'Transfer must be approved or dispatched before receipt.');
      }
      tr.status = 'received';
      tr.receivedByUserId = input.actorUserId;
      tr.receivedByName = input.actorName;
      tr.receivedAt = new Date();
      const asset = assetsStore.find((a) => a.id === tr.assetId)!;
      asset.branchId = tr.toBranchId;
      asset.buildingId = tr.toBuildingId;
      asset.departmentId = tr.toDepartmentId;
      asset.floor = tr.toFloor;
      asset.room = tr.toRoom;
      asset.status = input.assetStatusOnReceipt || 'active';
      return { transfer: tr as any, asset: asset as any };
    },

    findAssetByCodeOrTokenInOrg: async (orgId, codeOrToken) => {
      const cleaned = codeOrToken.trim();
      return (
        (assetsStore.find(
          (a) =>
            a.organisationId === orgId &&
            (a.qrToken === cleaned || a.assetCode.toUpperCase() === cleaned.toUpperCase())
        ) as any) || null
      );
    },
    listVerifications: async (orgId) =>
      verificationsStore
        .filter((v) => v.organisationId === orgId)
        .map((v) => ({
          verification: v as any,
          assetCode: assetsStore.find((a) => a.id === v.assetId)?.assetCode || null,
          assetName: assetsStore.find((a) => a.id === v.assetId)?.name || null,
          campaignCode: campaignsStore.find((c) => c.id === v.auditCampaignId)?.campaignCode || null,
          campaignTitle: campaignsStore.find((c) => c.id === v.auditCampaignId)?.title || null,
        })),
    recordVerification: async (input) => {
      const asset = input.assetId ? assetsStore.find((a) => a.id === input.assetId) : null;
      const vid = nextId++;
      const verification = {
        id: vid,
        organisationId: input.organisationId,
        verificationCode: `VER-2026-${vid}`,
        assetId: input.assetId,
        auditCampaignId: input.auditCampaignId,
        verificationMethod: input.verificationMethod,
        verificationOutcome: input.verificationOutcome,
        expectedLocationSummary: asset ? `Branch ${asset.branchId}` : '',
        observedBranchId: input.observedBranchId,
        observedBuildingId: input.observedBuildingId,
        observedDepartmentId: input.observedDepartmentId,
        observedRoom: input.observedRoom,
        observedLocationSummary: input.observedLocationSummary,
        expectedCustodianName: asset?.custodianName || '',
        observedCustodianName: input.observedCustodianName,
        expectedCondition: asset?.condition || '',
        observedCondition: input.observedCondition,
        unregisteredAssetLabel: input.unregisteredAssetLabel,
        findingsNotes: input.findingsNotes,
        photoUrl: input.photoUrl,
        verifiedByUserId: input.actorUserId,
        verifiedByName: input.actorName,
        verifiedDate: input.verifiedDate,
        createdAt: new Date(),
      };
      verificationsStore.push(verification);

      if (input.auditCampaignId && input.assetId) {
        const item = campaignItemsStore.find(
          (i) => i.campaignId === input.auditCampaignId && i.assetId === input.assetId
        );
        if (item) {
          item.verificationStatus = input.verificationOutcome === 'verified' ? 'verified' : 'discrepancy';
          item.lastVerificationId = vid;
          item.verifiedByName = input.actorName;
          item.verifiedAt = new Date();
        }
        const camp = campaignsStore.find((c) => c.id === input.auditCampaignId);
        if (camp) {
          const items = campaignItemsStore.filter((i) => i.campaignId === camp.id);
          camp.verifiedAssetsCount = items.filter((i) => i.verificationStatus !== 'pending').length;
          camp.discrepancyCount = items.filter((i) => i.verificationStatus === 'discrepancy').length;
          camp.status = 'in_progress';
        }
      }

      let finding: Record<string, any> | null = null;
      if (input.verificationOutcome !== 'verified' && input.createFindingOnIssue) {
        const fid = nextId++;
        finding = {
          id: fid,
          organisationId: input.organisationId,
          findingCode: `FND-2026-${fid}`,
          auditCampaignId: input.auditCampaignId,
          verificationId: vid,
          assetId: input.assetId,
          findingType: input.verificationOutcome === 'missing' ? 'missing_asset' : 'incorrect_location',
          severity: input.verificationOutcome === 'missing' ? 'high' : 'medium',
          title: `Discrepancy on ${asset?.assetCode || input.unregisteredAssetLabel}`,
          description: input.findingsNotes,
          evidenceUrl: '',
          photoUrl: input.photoUrl,
          correctiveAction: '',
          assignedToMembershipId: null,
          assignedToName: '',
          dueDate: '',
          status: 'open',
          reportedByUserId: input.actorUserId,
          reportedByName: input.actorName,
          resolutionNotes: '',
          resolvedByUserId: null,
          resolvedByName: '',
          resolvedAt: null,
          approvedByUserId: null,
          approvedByName: '',
          approvedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        findingsStore.push(finding);
      }

      return { verification: verification as any, finding: finding as any };
    },

    listCampaigns: async (orgId) =>
      campaignsStore
        .filter((c) => c.organisationId === orgId)
        .map((c) => ({
          campaign: c as any,
          branchName: null,
          departmentName: null,
          categoryName: null,
        })),
    getCampaignDetail: async (orgId, campaignId) => {
      const camp = campaignsStore.find((c) => c.id === campaignId);
      if (!camp) return null;
      if (camp.organisationId !== orgId) throw new TenantOwnershipError(403, 'Cross-organisation access denied.');
      return {
        campaign: camp as any,
        items: campaignItemsStore
          .filter((i) => i.campaignId === campaignId)
          .map((i) => {
            const a = assetsStore.find((item) => item.id === i.assetId)!;
            return {
              item: i as any,
              assetCode: a.assetCode,
              assetName: a.name,
              assetStatus: a.status,
              assetCondition: a.condition,
              custodianName: a.custodianName,
              branchName: null,
              departmentName: null,
              room: a.room,
            };
          }),
        verifications: verificationsStore.filter((v) => v.auditCampaignId === campaignId) as any,
        findings: findingsStore.filter((f) => f.auditCampaignId === campaignId) as any,
      };
    },
    createCampaign: async (input) => {
      const targetAssets = assetsStore.filter((a) => {
        if (a.organisationId !== input.organisationId) return false;
        if (input.scopeType === 'branch') return a.branchId === input.branchId;
        if (input.scopeType === 'department') return a.departmentId === input.departmentId;
        if (input.scopeType === 'category') return a.categoryId === input.categoryId;
        if (input.scopeType === 'custom') return (input.customAssetIds || []).includes(a.id);
        return true;
      });
      const cid = nextId++;
      const camp = {
        id: cid,
        organisationId: input.organisationId,
        campaignCode: `AUD-2026-${cid}`,
        title: input.title,
        description: input.description,
        scopeType: input.scopeType,
        branchId: input.branchId,
        departmentId: input.departmentId,
        categoryId: input.categoryId,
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
        approvedByUserId: null,
        approvedByName: '',
        approvalNotes: '',
        approvedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      campaignsStore.push(camp);
      for (const a of targetAssets) {
        campaignItemsStore.push({
          id: nextId++,
          organisationId: input.organisationId,
          campaignId: cid,
          assetId: a.id,
          verificationStatus: 'pending',
          lastVerificationId: null,
          verifiedByName: '',
          verifiedAt: null,
          notes: '',
        });
      }
      return camp as any;
    },
    getCampaignInOrg: async (orgId, cid) => {
      const c = campaignsStore.find((item) => item.id === cid);
      if (!c) return null;
      if (c.organisationId !== orgId) throw new TenantOwnershipError(403, 'Cross-organisation access denied.');
      return c as any;
    },
    updateCampaign: async (orgId, cid, updates) => {
      const c = campaignsStore.find((item) => item.id === cid && item.organisationId === orgId);
      if (!c) return null;
      Object.assign(c, updates, { updatedAt: new Date() });
      return c as any;
    },
    approveCampaign: async (input) => {
      const c = campaignsStore.find((item) => item.id === input.campaignId);
      if (!c || c.organisationId !== input.organisationId) {
        throw new TenantOwnershipError(403, 'Audit campaign not found in organisation.');
      }
      c.status = input.decision;
      c.approvedByUserId = input.actorUserId;
      c.approvedByName = input.actorName;
      c.approvalNotes = input.approvalNotes;
      c.approvedAt = new Date();
      return c as any;
    },

    getVerificationInOrg: async (orgId, verificationId) => {
      const v = verificationsStore.find((item) => item.id === verificationId);
      if (!v || v.organisationId !== orgId) return null;
      return v as any;
    },
    listFindings: async (orgId) =>
      findingsStore
        .filter((f) => f.organisationId === orgId)
        .map((f) => ({
          finding: f as any,
          assetCode: assetsStore.find((a) => a.id === f.assetId)?.assetCode || null,
          assetName: assetsStore.find((a) => a.id === f.assetId)?.name || null,
          campaignCode: campaignsStore.find((c) => c.id === f.auditCampaignId)?.campaignCode || null,
          campaignTitle: campaignsStore.find((c) => c.id === f.auditCampaignId)?.title || null,
        })),
    getFindingInOrg: async (orgId, fid) => {
      const f = findingsStore.find((item) => item.id === fid);
      if (!f) return null;
      if (f.organisationId !== orgId) throw new TenantOwnershipError(403, 'Cross-organisation access denied.');
      return f as any;
    },
    createFinding: async (input) => {
      const fid = nextId++;
      const row = {
        id: fid,
        ...input,
        findingCode: `FND-2026-${fid}`,
        status: 'open',
        reportedByUserId: input.actorUserId,
        reportedByName: input.actorName,
        resolutionNotes: '',
        resolvedByUserId: null,
        resolvedByName: '',
        resolvedAt: null,
        approvedByUserId: null,
        approvedByName: '',
        approvedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      findingsStore.push(row);
      return row as any;
    },
    updateFinding: async ({ organisationId, findingId, updates }) => {
      const f = findingsStore.find((item) => item.id === findingId && item.organisationId === organisationId);
      if (!f) return null;
      Object.assign(f, updates, { updatedAt: new Date() });
      return f as any;
    },

    getAssetAccountabilityHistory: async (orgId, assetId) => ({
      assignments: assignmentsStore.filter((a) => a.organisationId === orgId && a.assetId === assetId) as any,
      transfers: transfersStore.filter((t) => t.organisationId === orgId && t.assetId === assetId) as any,
      verifications: verificationsStore.filter((v) => v.organisationId === orgId && v.assetId === assetId) as any,
      findings: findingsStore.filter((f) => f.organisationId === orgId && f.assetId === assetId) as any,
    }),

    getAccountabilityDashboardData: async (orgId) => ({
      assetsList: assetsStore.filter((a) => a.organisationId === orgId) as any,
      assignmentsList: assignmentsStore.filter((a) => a.organisationId === orgId) as any,
      transfersList: transfersStore.filter((t) => t.organisationId === orgId) as any,
      campaignsList: campaignsStore.filter((c) => c.organisationId === orgId) as any,
      findingsList: findingsStore.filter((f) => f.organisationId === orgId) as any,
      verificationsList: verificationsStore.filter((v) => v.organisationId === orgId) as any,
    }),
  });

  const app = express();
  app.use(express.json());
  app.use('/api/accountability', router);

  return {
    app,
    assetsStore,
    assignmentsStore,
    transfersStore,
    verificationsStore,
    campaignsStore,
    findingsStore,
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

describe('ASETRA Phase 3 Asset Accountability & Audit Management', () => {
  const h = createAccountabilityHarness();
  let server: http.Server;
  let baseUrl = '';
  let firstAssignmentId = 0;
  let secondAssignmentId = 0;
  let transferId = 0;
  let campaignId = 0;
  let findingId = 0;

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

  it('accurately identifies overdue asset returns', () => {
    assert.equal(isAssignmentReturnOverdue('2026-01-10', 'active', '2026-01-15'), true);
    assert.equal(isAssignmentReturnOverdue('2026-01-20', 'active', '2026-01-15'), false);
    assert.equal(isAssignmentReturnOverdue('2026-01-10', 'returned', '2026-01-15'), false);
    assert.equal(isAssignmentReturnOverdue('', 'active', '2026-01-15'), false);
  });

  it('preserves custody history across issue, acknowledgement, reassignment, and return', async () => {
    // 1. Issue Microscope (300) to Alice Staff (membership 103)
    const issueRes = await callJson(baseUrl, '/api/accountability/assignments', {
      method: 'POST',
      userId: 11,
      orgId: 1,
      body: {
        assetId: 300,
        assignmentType: 'issue',
        custodianType: 'staff',
        custodianMembershipId: 103,
        assignedDate: '2026-02-01',
        expectedReturnDate: '2026-02-15',
        conditionOnIssue: 'excellent',
        handoverNotes: 'Carrying case included',
      },
    });
    assert.equal(issueRes.status, 201);
    firstAssignmentId = issueRes.data.assignment.id;
    assert.equal(issueRes.data.assignment.custodianName, 'Alice Staff');

    // 2. Ben Staff (userId 13) cannot acknowledge Alice's handover
    const wrongAck = await callJson(baseUrl, `/api/accountability/assignments/${firstAssignmentId}/acknowledge`, {
      method: 'POST',
      userId: 13,
      orgId: 1,
      body: { acknowledgedSignature: 'Ben Staff' },
    });
    assert.equal(wrongAck.status, 403);

    // 3. Alice Staff acknowledges with electronic signature
    const aliceAck = await callJson(baseUrl, `/api/accountability/assignments/${firstAssignmentId}/acknowledge`, {
      method: 'POST',
      userId: 12,
      orgId: 1,
      body: { acknowledgedSignature: 'Alice Staff / Verified 2026-02-01' },
    });
    assert.equal(aliceAck.status, 200);
    assert.equal(aliceAck.data.assignment.acknowledgementStatus, 'acknowledged');

    // 4. Duplicate acknowledgement rejected (409)
    const dupAck = await callJson(baseUrl, `/api/accountability/assignments/${firstAssignmentId}/acknowledge`, {
      method: 'POST',
      userId: 12,
      orgId: 1,
      body: { acknowledgedSignature: 'Alice Staff' },
    });
    assert.equal(dupAck.status, 409);

    // 5. Reassign asset to Ben Staff (membership 104) -> preserves Alice's row as 'reassigned'
    const reassignRes = await callJson(baseUrl, '/api/accountability/assignments', {
      method: 'POST',
      userId: 11,
      orgId: 1,
      body: {
        assetId: 300,
        assignmentType: 'handover',
        custodianType: 'staff',
        custodianMembershipId: 104,
        assignedDate: '2026-02-10',
        conditionOnIssue: 'good',
      },
    });
    assert.equal(reassignRes.status, 201);
    secondAssignmentId = reassignRes.data.assignment.id;
    assert.equal(reassignRes.data.assignment.previousCustodianName, 'Alice Staff');

    const firstRow = h.assignmentsStore.find((a) => a.id === firstAssignmentId)!;
    assert.equal(firstRow.status, 'reassigned');
    assert.equal(firstRow.custodianName, 'Alice Staff');

    // 6. Staff cannot process formal return (requires assignments:manage)
    const staffReturn = await callJson(baseUrl, `/api/accountability/assignments/${secondAssignmentId}/return`, {
      method: 'POST',
      userId: 13,
      orgId: 1,
      body: { conditionOnReturn: 'good', assetStatusAfterReturn: 'active' },
    });
    assert.equal(staffReturn.status, 403);

    // 7. Asset Manager records return cleanly
    const mgrReturn = await callJson(baseUrl, `/api/accountability/assignments/${secondAssignmentId}/return`, {
      method: 'POST',
      userId: 11,
      orgId: 1,
      body: {
        returnedDate: '2026-02-14',
        conditionOnReturn: 'good',
        returnNotes: 'Returned clean with power adapter',
        assetStatusAfterReturn: 'active',
      },
    });
    assert.equal(mgrReturn.status, 200);
    assert.equal(mgrReturn.data.assignment.status, 'returned');
    assert.equal(h.assetsStore.find((a) => a.id === 300)?.custodianName, '');
  });

  it('enforces multi-step transfer approval and updates asset location only on receipt', async () => {
    // Request transfer of asset 300 from Main Campus (10) -> North Annex (11) / Annex Block (101) / ICT Dept (1001)
    const reqRes = await callJson(baseUrl, '/api/accountability/transfers', {
      method: 'POST',
      userId: 12,
      orgId: 1,
      body: {
        assetId: 300,
        toBranchId: 11,
        toBuildingId: 101,
        toDepartmentId: 1001,
        toFloor: '1',
        toRoom: 'Lab-B',
        reason: 'Term 2 ICT lab reallocation',
      },
    });
    assert.equal(reqRes.status, 201);
    transferId = reqRes.data.transfer.id;
    assert.equal(h.assetsStore.find((a) => a.id === 300)?.branchId, 10);

    // Duplicate active transfer rejected with 409
    const dupTransfer = await callJson(baseUrl, '/api/accountability/transfers', {
      method: 'POST',
      userId: 11,
      orgId: 1,
      body: { assetId: 300, toBranchId: 11, reason: 'Duplicate request' },
    });
    assert.equal(dupTransfer.status, 409);

    // Staff & Auditor cannot approve transfers
    const auditorApprove = await callJson(baseUrl, `/api/accountability/transfers/${transferId}/approve`, {
      method: 'POST',
      userId: 14,
      orgId: 1,
      body: { decision: 'approved' },
    });
    assert.equal(auditorApprove.status, 403);

    // Asset Manager approves -> authoritative branchId stays 10
    const mgrApprove = await callJson(baseUrl, `/api/accountability/transfers/${transferId}/approve`, {
      method: 'POST',
      userId: 11,
      orgId: 1,
      body: { decision: 'approved', notes: 'Approved for dispatch' },
    });
    assert.equal(mgrApprove.status, 200);
    assert.equal(h.assetsStore.find((a) => a.id === 300)?.branchId, 10);

    // Dispatch -> status becomes in_transit, origin FKs still preserved
    const dispatchRes = await callJson(baseUrl, `/api/accountability/transfers/${transferId}/dispatch`, {
      method: 'POST',
      userId: 11,
      orgId: 1,
      body: { notes: 'Courier manifest #91' },
    });
    assert.equal(dispatchRes.status, 200);
    assert.equal(h.assetsStore.find((a) => a.id === 300)?.status, 'in_transit');
    assert.equal(h.assetsStore.find((a) => a.id === 300)?.branchId, 10);

    // Receive -> authoritative location now transitions to Branch 11 / Room Lab-B
    const receiveRes = await callJson(baseUrl, `/api/accountability/transfers/${transferId}/receive`, {
      method: 'POST',
      userId: 11,
      orgId: 1,
      body: { notes: 'Signed at North Annex reception', assetStatusOnReceipt: 'active' },
    });
    assert.equal(receiveRes.status, 200);
    const updatedAsset = h.assetsStore.find((a) => a.id === 300)!;
    assert.equal(updatedAsset.branchId, 11);
    assert.equal(updatedAsset.buildingId, 101);
    assert.equal(updatedAsset.departmentId, 1001);
    assert.equal(updatedAsset.room, 'Lab-B');
    assert.equal(updatedAsset.status, 'active');
  });

  it('executes audit campaigns, logs physical verifications & findings, and enforces approval separation of duties', async () => {
    // Auditor launches full-organisation campaign
    const campRes = await callJson(baseUrl, '/api/accountability/campaigns', {
      method: 'POST',
      userId: 14,
      orgId: 1,
      body: {
        title: 'Q1 Physical Asset Audit',
        scopeType: 'organisation',
        assignedAuditorMembershipId: 105,
        startDate: '2026-03-01',
        dueDate: '2026-03-20',
      },
    });
    assert.equal(campRes.status, 201);
    campaignId = campRes.data.campaign.id;
    assert.equal(campRes.data.campaign.totalTargetAssets, 2);

    // Auditor records verified QR verification for asset 300 and discrepancy for asset 301
    const verifyOk = await callJson(baseUrl, '/api/accountability/verifications', {
      method: 'POST',
      userId: 14,
      orgId: 1,
      body: {
        qrOrAssetCode: 'qr-als-300',
        auditCampaignId: campaignId,
        verificationMethod: 'qr_scan',
        verificationOutcome: 'verified',
        observedBranchId: 11,
        observedRoom: 'Lab-B',
        observedCondition: 'good',
      },
    });
    assert.equal(verifyOk.status, 201);
    assert.equal(verifyOk.data.finding, null);

    const verifyIssue = await callJson(baseUrl, '/api/accountability/verifications', {
      method: 'POST',
      userId: 14,
      orgId: 1,
      body: {
        assetId: 301,
        auditCampaignId: campaignId,
        verificationMethod: 'manual',
        verificationOutcome: 'location_mismatch',
        observedBranchId: 11,
        observedRoom: 'Storage Room 4',
        observedCondition: 'good',
        findingsNotes: 'Found in Annex storage instead of Science Block 205',
        createFindingOnIssue: true,
      },
    });
    assert.equal(verifyIssue.status, 201);
    assert.ok(verifyIssue.data.finding);
    findingId = verifyIssue.data.finding.id;

    // Campaign metrics updated automatically
    const detailRes = await callJson(baseUrl, `/api/accountability/campaigns/${campaignId}`, {
      method: 'GET',
      userId: 14,
      orgId: 1,
    });
    assert.equal(detailRes.status, 200);
    assert.equal(detailRes.data.campaign.verifiedAssetsCount, 2);
    assert.equal(detailRes.data.campaign.discrepancyCount, 1);

    // Auditor can resolve finding, but CANNOT approve-close finding or approve campaign (separation of duties)
    const resolveByAuditor = await callJson(baseUrl, `/api/accountability/findings/${findingId}`, {
      method: 'PATCH',
      userId: 14,
      orgId: 1,
      body: { status: 'resolved', resolutionNotes: 'Confirmed temporary storage move' },
    });
    assert.equal(resolveByAuditor.status, 200);

    const closeByAuditor = await callJson(baseUrl, `/api/accountability/findings/${findingId}`, {
      method: 'PATCH',
      userId: 14,
      orgId: 1,
      body: { status: 'approved_closed' },
    });
    assert.equal(closeByAuditor.status, 403);

    const approveCampByAuditor = await callJson(baseUrl, `/api/accountability/campaigns/${campaignId}/approve`, {
      method: 'POST',
      userId: 14,
      orgId: 1,
      body: { decision: 'approved' },
    });
    assert.equal(approveCampByAuditor.status, 403);

    // Asset Manager / Org Admin formally closes finding and approves campaign
    const closeByMgr = await callJson(baseUrl, `/api/accountability/findings/${findingId}`, {
      method: 'PATCH',
      userId: 11,
      orgId: 1,
      body: { status: 'approved_closed' },
    });
    assert.equal(closeByMgr.status, 200);
    assert.equal(closeByMgr.data.finding.status, 'approved_closed');

    // Closed finding becomes immutable (409 on edit)
    const editClosedFinding = await callJson(baseUrl, `/api/accountability/findings/${findingId}`, {
      method: 'PATCH',
      userId: 10,
      orgId: 1,
      body: { severity: 'low' },
    });
    assert.equal(editClosedFinding.status, 409);

    const submitCampRes = await callJson(baseUrl, `/api/accountability/campaigns/${campaignId}/submit`, {
      method: 'POST',
      userId: 14,
      orgId: 1,
    });
    assert.equal(submitCampRes.status, 200);

    const approveCampByMgr = await callJson(baseUrl, `/api/accountability/campaigns/${campaignId}/approve`, {
      method: 'POST',
      userId: 11,
      orgId: 1,
      body: { decision: 'approved', approvalNotes: 'Q1 audit reconciled & signed off' },
    });
    assert.equal(approveCampByMgr.status, 200);
    assert.equal(approveCampByMgr.data.campaign.status, 'approved');
  });

  it('enforces multi-organisation isolation and accountability dashboard RBAC', async () => {
    const crossOrgAssign = await callJson(baseUrl, `/api/accountability/assignments/${firstAssignmentId}`, {
      method: 'GET',
      userId: 20,
      orgId: 2,
    });
    assert.equal(crossOrgAssign.status, 403);

    const crossOrgTransfer = await callJson(baseUrl, '/api/accountability/transfers', {
      method: 'POST',
      userId: 10,
      orgId: 1,
      body: { assetId: 400, toBranchId: 10, reason: 'Cross-tenant attempt' },
    });
    assert.equal(crossOrgTransfer.status, 403);

    const crossOrgCamp = await callJson(baseUrl, `/api/accountability/campaigns/${campaignId}`, {
      method: 'GET',
      userId: 20,
      orgId: 2,
    });
    assert.equal(crossOrgCamp.status, 403);

    const staffDash = await callJson(baseUrl, '/api/accountability/dashboard', {
      method: 'GET',
      userId: 12,
      orgId: 1,
    });
    assert.equal(staffDash.status, 403);

    const auditorDash = await callJson(baseUrl, '/api/accountability/dashboard', {
      method: 'GET',
      userId: 14,
      orgId: 1,
    });
    assert.equal(auditorDash.status, 200);
    assert.equal(auditorDash.data.summary.totalAssets, 2);
    assert.equal(auditorDash.data.summary.verificationsRecordedCount, 2);

    const historyRes = await callJson(baseUrl, '/api/accountability/assets/300/history', {
      method: 'GET',
      userId: 12,
      orgId: 1,
    });
    assert.equal(historyRes.status, 200);
    assert.equal(historyRes.data.assignments.length, 2);
    assert.equal(historyRes.data.transfers.length, 1);
    assert.equal(historyRes.data.verifications.length, 1);
  });

  it('enforces accountability date checks, asset status guards, transfer validation, campaign/finding transitions & separation of duties', async () => {
    const pHarness = createAccountabilityHarness();
    const pServer = http.createServer(pHarness.app);
    await new Promise<void>((resolve) => pServer.listen(0, '127.0.0.1', resolve));
    const addr = pServer.address() as { port: number };
    const pUrl = `http://127.0.0.1:${addr.port}`;

    try {
      // 1. Reject assignment when expectedReturnDate < assignedDate (400)
      const badReturnDate = await callJson(pUrl, '/api/accountability/assignments', {
        method: 'POST',
        userId: 11,
        orgId: 1,
        body: {
          assetId: 300,
          custodianType: 'staff',
          custodianMembershipId: 103,
          assignedDate: '2026-04-10',
          expectedReturnDate: '2026-04-05',
        },
      });
      assert.equal(badReturnDate.status, 400);

      // 2. Reject assignment of ineligible asset status (disposed / in_maintenance -> 409)
      pHarness.assetsStore[1].status = 'disposed';
      const disposedAssign = await callJson(pUrl, '/api/accountability/assignments', {
        method: 'POST',
        userId: 11,
        orgId: 1,
        body: {
          assetId: 301,
          custodianType: 'staff',
          custodianMembershipId: 103,
          assignedDate: '2026-04-10',
        },
      });
      assert.equal(disposedAssign.status, 409);

      // Restore 301 to in_transit and block transfer creation (409)
      pHarness.assetsStore[1].status = 'in_transit';
      const inTransitTransfer = await callJson(pUrl, '/api/accountability/transfers', {
        method: 'POST',
        userId: 11,
        orgId: 1,
        body: {
          assetId: 301,
          toBranchId: 11,
          reason: 'Cannot transfer asset already in transit',
        },
      });
      assert.equal(inTransitTransfer.status, 409);
      pHarness.assetsStore[1].status = 'active';

      // 3. Issuing officer (11) cannot self-acknowledge handover for another custodian (403)
      const issuedToAlice = await callJson(pUrl, '/api/accountability/assignments', {
        method: 'POST',
        userId: 11,
        orgId: 1,
        body: {
          assetId: 300,
          custodianType: 'staff',
          custodianMembershipId: 103,
          assignedDate: '2026-04-01',
        },
      });
      assert.equal(issuedToAlice.status, 201);
      const aId = issuedToAlice.data.assignment.id;

      const selfAckByIssuer = await callJson(pUrl, `/api/accountability/assignments/${aId}/acknowledge`, {
        method: 'POST',
        userId: 11,
        orgId: 1,
        body: { acknowledgedSignature: 'Issuer bypass attempt' },
      });
      assert.equal(selfAckByIssuer.status, 403);

      // Returned date earlier than assignedDate rejected (400)
      const badReturnedDate = await callJson(pUrl, `/api/accountability/assignments/${aId}/return`, {
        method: 'POST',
        userId: 10,
        orgId: 1,
        body: { returnedDate: '2026-03-20', conditionOnReturn: 'good' },
      });
      assert.equal(badReturnedDate.status, 400);

      // Custodian who holds asset cannot self-receive their own return (issue to manager 11, then 11 tries to receive return -> 403)
      const issuedToMgr = await callJson(pUrl, '/api/accountability/assignments', {
        method: 'POST',
        userId: 10,
        orgId: 1,
        body: {
          assetId: 301,
          custodianType: 'staff',
          custodianMembershipId: 102,
          assignedDate: '2026-04-02',
        },
      });
      assert.equal(issuedToMgr.status, 201);
      const mgrAsnId = issuedToMgr.data.assignment.id;

      const selfReturnByCustodian = await callJson(pUrl, `/api/accountability/assignments/${mgrAsnId}/return`, {
        method: 'POST',
        userId: 11,
        orgId: 1,
        body: { returnedDate: '2026-04-03', conditionOnReturn: 'good' },
      });
      assert.equal(selfReturnByCustodian.status, 403);

      // 4. Same-location transfer rejected (400) and transfer requester cannot self-approve (403)
      const sameLocTransfer = await callJson(pUrl, '/api/accountability/transfers', {
        method: 'POST',
        userId: 11,
        orgId: 1,
        body: {
          assetId: 301,
          toBranchId: 10,
          toBuildingId: 100,
          toDepartmentId: 1000,
          toFloor: '2',
          toRoom: '205',
          reason: 'No location change',
        },
      });
      assert.equal(sameLocTransfer.status, 400);

      const selfTransferReq = await callJson(pUrl, '/api/accountability/transfers', {
        method: 'POST',
        userId: 11,
        orgId: 1,
        body: {
          assetId: 301,
          toBranchId: 11,
          toBuildingId: 101,
          toDepartmentId: 1001,
          toRoom: 'Annex-1',
          reason: 'Department reallocation',
        },
      });
      assert.equal(selfTransferReq.status, 201);
      const trId = selfTransferReq.data.transfer.id;

      const selfApproveTr = await callJson(pUrl, `/api/accountability/transfers/${trId}/approve`, {
        method: 'POST',
        userId: 11,
        orgId: 1,
        body: { decision: 'approved' },
      });
      assert.equal(selfApproveTr.status, 403);

      // 5. Campaign guards: dueDate < startDate (400), PATCH status=approved blocked (403), 0 verifications approve blocked (409), verification on approved campaign blocked (409)
      const badCampDates = await callJson(pUrl, '/api/accountability/campaigns', {
        method: 'POST',
        userId: 10,
        orgId: 1,
        body: {
          title: 'Invalid Date Campaign',
          scopeType: 'organisation',
          startDate: '2026-05-10',
          dueDate: '2026-05-01',
        },
      });
      assert.equal(badCampDates.status, 400);

      const camp = await callJson(pUrl, '/api/accountability/campaigns', {
        method: 'POST',
        userId: 10,
        orgId: 1,
        body: {
          title: 'Strict Workflow Campaign',
          scopeType: 'organisation',
          assignedAuditorMembershipId: 105,
          startDate: '2026-05-01',
          dueDate: '2026-05-15',
        },
      });
      assert.equal(camp.status, 201);
      const cid = camp.data.campaign.id;

      // PATCH cannot set status=approved directly (removed from updateCampaignSchema -> 400)
      const patchApproveBypass = await callJson(pUrl, `/api/accountability/campaigns/${cid}`, {
        method: 'PATCH',
        userId: 10,
        orgId: 1,
        body: { status: 'approved' },
      });
      assert.equal(patchApproveBypass.status, 400);

      // Cannot approve campaign before any verification is recorded (409)
      const zeroVerifyApprove = await callJson(pUrl, `/api/accountability/campaigns/${cid}/approve`, {
        method: 'POST',
        userId: 11,
        orgId: 1,
        body: { decision: 'approved' },
      });
      assert.equal(zeroVerifyApprove.status, 409);

      // Record one verification with discrepancy creating a finding
      const verRes = await callJson(pUrl, '/api/accountability/verifications', {
        method: 'POST',
        userId: 14,
        orgId: 1,
        body: {
          assetId: 301,
          auditCampaignId: cid,
          verificationMethod: 'manual',
          verificationOutcome: 'damaged',
          observedCondition: 'fair',
          findingsNotes: 'Minor casing crack',
          createFindingOnIssue: true,
        },
      });
      assert.equal(verRes.status, 201);
      const fid = verRes.data.finding.id;

      // Finding cannot jump open -> approved_closed without resolved step (409)
      const skipResolveClose = await callJson(pUrl, `/api/accountability/findings/${fid}`, {
        method: 'PATCH',
        userId: 11,
        orgId: 1,
        body: { status: 'approved_closed' },
      });
      assert.equal(skipResolveClose.status, 409);

      // Submit campaign for approval first (in_progress -> pending_approval via /submit)
      const submitForApprove = await callJson(pUrl, `/api/accountability/campaigns/${cid}/submit`, {
        method: 'POST',
        userId: 14,
        orgId: 1,
      });
      assert.equal(submitForApprove.status, 200);

      // Creator (10) cannot self-approve campaign (403)
      const creatorApprove = await callJson(pUrl, `/api/accountability/campaigns/${cid}/approve`, {
        method: 'POST',
        userId: 10,
        orgId: 1,
        body: { decision: 'approved' },
      });
      assert.equal(creatorApprove.status, 403);

      // Independent manager (11) approves campaign (200) -> campaign locked against new verifications (409) and edits (409)
      const mgrApproveCamp = await callJson(pUrl, `/api/accountability/campaigns/${cid}/approve`, {
        method: 'POST',
        userId: 11,
        orgId: 1,
        body: { decision: 'approved', approvalNotes: 'Signed off by Asset Manager' },
      });
      assert.equal(mgrApproveCamp.status, 200);

      const postApproveVerify = await callJson(pUrl, '/api/accountability/verifications', {
        method: 'POST',
        userId: 14,
        orgId: 1,
        body: {
          assetId: 300,
          auditCampaignId: cid,
          verificationMethod: 'qr_scan',
          verificationOutcome: 'verified',
        },
      });
      assert.equal(postApproveVerify.status, 409);

      const postApproveEdit = await callJson(pUrl, `/api/accountability/campaigns/${cid}`, {
        method: 'PATCH',
        userId: 11,
        orgId: 1,
        body: { title: 'Post-approval edit attempt' },
      });
      assert.equal(postApproveEdit.status, 409);

      // 6. Cross-org verificationId rejected (404) on POST /findings, and org-scoped campaign ignores mismatched branchId/departmentId/categoryId
      const orgBVer = await callJson(pUrl, '/api/accountability/verifications', {
        method: 'POST',
        userId: 20,
        orgId: 2,
        body: {
          assetId: 400,
          verificationMethod: 'manual',
          verificationOutcome: 'verified',
        },
      });
      assert.equal(orgBVer.status, 201);

      const crossOrgVerFinding = await callJson(pUrl, '/api/accountability/findings', {
        method: 'POST',
        userId: 11,
        orgId: 1,
        body: {
          assetId: 300,
          verificationId: orgBVer.data.verification.id,
          findingType: 'condition_change',
          severity: 'medium',
          title: 'Cross-org verification reference attempt',
          description: 'Cross-organisation verification lookup must fail with 404.',
        },
      });
      assert.equal(crossOrgVerFinding.status, 404);

      const orgWideWithMismatchedFilters = await callJson(pUrl, '/api/accountability/campaigns', {
        method: 'POST',
        userId: 10,
        orgId: 1,
        body: {
          title: 'Org Wide Ignored Scope Params',
          scopeType: 'organisation',
          branchId: 10,
          departmentId: 1000,
          categoryId: 50,
          startDate: '2026-06-01',
          dueDate: '2026-06-15',
        },
      });
      assert.equal(orgWideWithMismatchedFilters.status, 201);
      assert.equal(orgWideWithMismatchedFilters.data.campaign.branchId, null);
      assert.equal(orgWideWithMismatchedFilters.data.campaign.departmentId, null);
      assert.equal(orgWideWithMismatchedFilters.data.campaign.categoryId, null);
    } finally {
      await new Promise<void>((resolve, reject) =>
        pServer.close((err) => (err ? reject(err) : resolve()))
      );
    }
  });
});
