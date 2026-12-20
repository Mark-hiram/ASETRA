import 'dotenv/config';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import express from 'express';
import type { NextFunction, Response } from 'express';
import { eq, inArray } from 'drizzle-orm';
import { db } from '../src/db/index.ts';
import {
  assetCategories,
  assetEvents,
  assets,
  auditLogs,
  backgroundJobs,
  branches,
  invoiceRevisions,
  notifications,
  organisationMemberships,
  organisationSubscriptions,
  organisations,
  platformAuditLogs,
  subscriptionHistory,
  subscriptionInvoices,
  subscriptionUpgradeRequests,
  users,
} from '../src/db/schema.ts';
import type { AuthRequest } from '../src/middleware/auth.ts';
import { requirePlatformSuperAdmin } from '../src/middleware/auth.ts';
import { getActiveBillingPaymentProvider, ManualOfflinePaymentProvider } from '../src/server/billing/paymentProvider.ts';
import {
  ensureOrganisationSubscription,
  ensureSubscriptionPlansSeeded,
  evaluateSubscriptionState,
  resolveEffectiveLimits,
  runSubscriptionLifecycleJob,
} from '../src/server/billing/subscriptions.ts';
import { createApiRouter } from '../src/server/routes/api.ts';
import { createPlatformRouter } from '../src/server/routes/platform.ts';
import { SUBSCRIPTION_PLAN_CATALOG, formatStorageBytes } from '../src/shared/asetra.ts';

describe('ASETRA Subscriptions, Hard Quotas, Storage Metering & Manual Billing', () => {
  const uniq = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  let server: http.Server | null = null;
  let baseUrl = '';

  let superUserId = 0;
  let orgAdminUserId = 0;
  let memberUserId = 0;
  let testOrgId = 0;
  let lifecycleOrgId = 0;
  let branchId = 0;
  let categoryId = 0;
  const createdInvoiceIds: number[] = [];
  const createdJobIds: number[] = [];

  before(async () => {
    await ensureSubscriptionPlansSeeded(db);

    const [uSuper] = await db
      .insert(users)
      .values({
        uid: `sub-super-${uniq}`,
        email: `sub-super-${uniq}@example.com`,
        fullName: 'Subscription Test Super',
        isPlatformSuperAdmin: false,
      })
      .returning();
    superUserId = uSuper.id;

    const [uAdmin] = await db
      .insert(users)
      .values({
        uid: `sub-admin-${uniq}`,
        email: `sub-admin-${uniq}@example.com`,
        fullName: 'Subscription Org Admin',
        isPlatformSuperAdmin: false,
      })
      .returning();
    orgAdminUserId = uAdmin.id;

    const [uMember] = await db
      .insert(users)
      .values({
        uid: `sub-member-${uniq}`,
        email: `sub-member-${uniq}@example.com`,
        fullName: 'Subscription Asset Manager',
        isPlatformSuperAdmin: false,
      })
      .returning();
    memberUserId = uMember.id;

    const [org] = await db
      .insert(organisations)
      .values({
        name: `Sub Quota Org ${uniq}`,
        slug: `sub-quota-${uniq}`,
        type: 'company',
        assetIdPrefix: 'SQO',
        subscriptionPlan: 'starter',
        status: 'active',
        createdByUserId: orgAdminUserId,
      })
      .returning();
    testOrgId = org.id;

    const [lifecycleOrg] = await db
      .insert(organisations)
      .values({
        name: `Sub Lifecycle Org ${uniq}`,
        slug: `sub-life-${uniq}`,
        type: 'company',
        assetIdPrefix: 'SLO',
        subscriptionPlan: 'starter',
        status: 'active',
        createdByUserId: orgAdminUserId,
      })
      .returning();
    lifecycleOrgId = lifecycleOrg.id;

    await db.insert(organisationMemberships).values([
      {
        organisationId: testOrgId,
        userId: orgAdminUserId,
        invitedEmail: uAdmin.email,
        fullName: uAdmin.fullName,
        role: 'organisation_admin',
        status: 'active',
      },
      {
        organisationId: lifecycleOrgId,
        userId: orgAdminUserId,
        invitedEmail: uAdmin.email,
        fullName: uAdmin.fullName,
        role: 'organisation_admin',
        status: 'active',
      },
    ]);

    const [b] = await db
      .insert(branches)
      .values({
        organisationId: testOrgId,
        name: 'Primary HQ',
        code: 'HQ-1',
      })
      .returning();
    branchId = b.id;

    const [cat] = await db
      .insert(assetCategories)
      .values({
        organisationId: testOrgId,
        name: 'Computing',
        code: 'COMP',
      })
      .returning();
    categoryId = cat.id;

    const testAuthMiddleware = async (req: AuthRequest, res: Response, next: NextFunction) => {
      const uid = Number(req.headers['x-test-user-id']);
      const asSuper = req.headers['x-test-super-admin'] === 'true';
      const authTimeHeader = req.headers['x-test-auth-time'];
      const authTime =
        authTimeHeader !== undefined
          ? Number(authTimeHeader)
          : Math.floor(Date.now() / 1000);

      if (uid === superUserId && asSuper) {
        req.authUser = {
          id: superUserId,
          uid: uSuper.uid,
          email: uSuper.email,
          fullName: uSuper.fullName,
          avatarUrl: '',
          isPlatformSuperAdmin: true,
          authTime,
        };
        next();
        return;
      }
      if (uid === orgAdminUserId) {
        req.authUser = {
          id: orgAdminUserId,
          uid: uAdmin.uid,
          email: uAdmin.email,
          fullName: uAdmin.fullName,
          avatarUrl: '',
          isPlatformSuperAdmin: false,
          authTime,
        };
        next();
        return;
      }
      if (uid === memberUserId) {
        req.authUser = {
          id: memberUserId,
          uid: uMember.uid,
          email: uMember.email,
          fullName: uMember.fullName,
          avatarUrl: '',
          isPlatformSuperAdmin: false,
          authTime,
        };
        next();
        return;
      }
      res.status(401).json({ error: 'Authentication required.' });
    };

    const app = express();
    app.use(express.json({ limit: '2mb' }));
    app.use(
      '/api/platform',
      createPlatformRouter({
        requireAuthMiddleware: testAuthMiddleware,
        requirePlatformSuperAdminMiddleware: requirePlatformSuperAdmin,
      })
    );
    app.use(
      '/api',
      createApiRouter({
        requireAuthMiddleware: testAuthMiddleware,
      })
    );

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server!.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }

    const orgIds = [testOrgId, lifecycleOrgId].filter((id) => id > 0);
    if (orgIds.length > 0) {
      await db.delete(invoiceRevisions).where(inArray(invoiceRevisions.organisationId, orgIds));
      await db.delete(subscriptionInvoices).where(inArray(subscriptionInvoices.organisationId, orgIds));
      await db
        .delete(subscriptionUpgradeRequests)
        .where(inArray(subscriptionUpgradeRequests.organisationId, orgIds));
      await db.delete(subscriptionHistory).where(inArray(subscriptionHistory.organisationId, orgIds));
      await db
        .delete(organisationSubscriptions)
        .where(inArray(organisationSubscriptions.organisationId, orgIds));
      await db.delete(notifications).where(inArray(notifications.organisationId, orgIds));
      await db.delete(platformAuditLogs).where(inArray(platformAuditLogs.targetOrganisationId, orgIds));
      await db.delete(auditLogs).where(inArray(auditLogs.organisationId, orgIds));
      await db.delete(assetEvents).where(inArray(assetEvents.organisationId, orgIds));
      await db.delete(assets).where(inArray(assets.organisationId, orgIds));
      await db.delete(assetCategories).where(inArray(assetCategories.organisationId, orgIds));
      await db.delete(branches).where(inArray(branches.organisationId, orgIds));
      await db
        .delete(organisationMemberships)
        .where(inArray(organisationMemberships.organisationId, orgIds));
      await db.delete(organisations).where(inArray(organisations.id, orgIds));
    }

    if (createdInvoiceIds.length > 0) {
      await db.delete(invoiceRevisions).where(inArray(invoiceRevisions.invoiceId, createdInvoiceIds));
      await db.delete(subscriptionInvoices).where(inArray(subscriptionInvoices.id, createdInvoiceIds));
    }
    if (createdJobIds.length > 0) {
      await db.delete(backgroundJobs).where(inArray(backgroundJobs.id, createdJobIds));
    }

    const userIds = [superUserId, orgAdminUserId, memberUserId].filter((id) => id > 0);
    if (userIds.length > 0) {
      await db.delete(users).where(inArray(users.id, userIds));
    }
  });

  it('defines Starter, Professional, and Enterprise limits and evaluates usage thresholds accurately', () => {
    assert.equal(SUBSCRIPTION_PLAN_CATALOG.starter.maxUsers, 10);
    assert.equal(SUBSCRIPTION_PLAN_CATALOG.starter.maxAssets, 500);
    assert.equal(SUBSCRIPTION_PLAN_CATALOG.starter.maxBranches, 1);
    assert.equal(SUBSCRIPTION_PLAN_CATALOG.starter.maxStorageBytes, 50 * 1024 * 1024);

    assert.equal(SUBSCRIPTION_PLAN_CATALOG.professional.maxUsers, 100);
    assert.equal(SUBSCRIPTION_PLAN_CATALOG.professional.maxAssets, 10000);
    assert.equal(SUBSCRIPTION_PLAN_CATALOG.professional.maxBranches, 15);
    assert.equal(SUBSCRIPTION_PLAN_CATALOG.professional.maxStorageBytes, 500 * 1024 * 1024);

    assert.equal(SUBSCRIPTION_PLAN_CATALOG.enterprise.maxUsers, null);
    assert.equal(SUBSCRIPTION_PLAN_CATALOG.enterprise.maxAssets, null);
    assert.equal(SUBSCRIPTION_PLAN_CATALOG.enterprise.maxBranches, null);
    assert.equal(SUBSCRIPTION_PLAN_CATALOG.enterprise.maxStorageBytes, 5 * 1024 * 1024 * 1024);

    const limits = resolveEffectiveLimits({
      planCode: 'starter',
      sub: {
        id: 1,
        organisationId: 999,
        planCode: 'starter',
        status: 'trial',
        billingCycle: 'monthly',
        trialEndsAt: new Date(Date.now() + 3 * 86_400_000),
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 3 * 86_400_000),
        graceEndsAt: null,
        customMaxUsers: 5,
        customMaxAssets: null,
        customMaxBranches: null,
        customMaxStorageBytes: null,
        notes: '',
        updatedByUserId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    assert.equal(limits.maxUsers, 5);
    assert.equal(limits.maxAssets, 500);

    const evaluated = evaluateSubscriptionState({
      org: {
        subscriptionPlan: 'starter',
        status: 'active',
      },
      sub: {
        id: 1,
        organisationId: 999,
        planCode: 'starter',
        status: 'grace',
        billingCycle: 'monthly',
        trialEndsAt: new Date(Date.now() - 86_400_000),
        currentPeriodStart: new Date(Date.now() - 15 * 86_400_000),
        currentPeriodEnd: new Date(Date.now() - 86_400_000),
        graceEndsAt: new Date(Date.now() + 5 * 86_400_000),
        customMaxUsers: 5,
        customMaxAssets: null,
        customMaxBranches: null,
        customMaxStorageBytes: null,
        notes: '',
        updatedByUserId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      usage: {
        usersCount: 4, // 80% of 5 -> near limit
        activeUsersCount: 4,
        invitedUsersCount: 0,
        assetsCount: 510, // > 500 -> over limit
        branchesCount: 2, // > 1 -> over limit
        storageBytes: 500,
      },
    });

    assert.equal(evaluated.isWriteLocked, false);
    assert.ok(evaluated.nearLimitResources.includes('users'));
    assert.ok(evaluated.overLimitResources.includes('assets'));
    assert.ok(evaluated.overLimitResources.includes('branches'));
    assert.equal(evaluated.onlinePaymentsConnected, false);
    assert.equal(formatStorageBytes(50 * 1024 * 1024), '50.0 MB');
  });

  it('enforces concurrent FOR UPDATE asset, branch, user, and attachment storage quotas', async () => {
    const sub = await ensureOrganisationSubscription(testOrgId, {
      initialStatus: 'active',
      planCode: 'starter',
      executor: db,
    });
    await db
      .update(organisationSubscriptions)
      .set({
        status: 'active',
        customMaxAssets: 2,
        customMaxBranches: 1,
        customMaxUsers: 2,
        customMaxStorageBytes: 600,
      })
      .where(eq(organisationSubscriptions.id, sub.id));

    const headers = {
      'Content-Type': 'application/json',
      'x-test-user-id': String(orgAdminUserId),
      'x-organisation-id': String(testOrgId),
    };

    // Concurrent asset creation attempt: 4 requests against limit of 2
    const concurrentResults = await Promise.all(
      [1, 2, 3, 4].map((idx) =>
        fetch(`${baseUrl}/api/assets`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            name: `Quota Laptop ${idx}`,
            categoryId,
            branchId,
            serialNumber: `SN-QUOTA-${idx}`,
            status: 'active',
            condition: 'good',
          }),
        })
      )
    );

    const parsedBodies = await Promise.all(
      concurrentResults.map(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }))
    );
    assert.equal(
      parsedBodies.filter((r) => r.status === 201).length,
      2,
      `Expected 2 created assets, got: ${JSON.stringify(parsedBodies)}`
    );
    assert.equal(
      parsedBodies.filter((r) => r.status === 403).length,
      2,
      `Expected 2 quota rejections, got: ${JSON.stringify(parsedBodies)}`
    );

    const rejected = parsedBodies.find((r) => r.status === 403)!;
    assert.equal((rejected.body as { code?: string })?.code, 'SUBSCRIPTION_LIMIT_REACHED');

    // Branch quota check (already has 1 HQ branch)
    const branchResp = await fetch(`${baseUrl}/api/branches`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Overflow Branch', code: 'OVF' }),
    });
    assert.equal(branchResp.status, 403);
    const branchBody = (await branchResp.json()) as { code?: string };
    assert.equal(branchBody.code, 'SUBSCRIPTION_LIMIT_REACHED');

    // User quota check (1 active member + 1 invite succeeds; 2nd invite fails)
    const invite1 = await fetch(`${baseUrl}/api/members`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        email: `invite1-${uniq}@example.com`,
        fullName: 'Invited One',
        role: 'staff_member',
      }),
    });
    assert.equal(invite1.status, 201);

    const invite2 = await fetch(`${baseUrl}/api/members`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        email: `invite2-${uniq}@example.com`,
        fullName: 'Invited Two',
        role: 'staff_member',
      }),
    });
    assert.equal(invite2.status, 403);
    const invite2Body = (await invite2.json()) as { code?: string };
    assert.equal(invite2Body.code, 'SUBSCRIPTION_LIMIT_REACHED');

    // Attachment storage quota check (raise asset limit to 5 while leaving storage cap at 600 bytes)
    await db
      .update(organisationSubscriptions)
      .set({ customMaxAssets: 5 })
      .where(eq(organisationSubscriptions.id, sub.id));

    const oversizedPhoto = `data:image/png;base64,${'A'.repeat(1000)}`;
    const storageFail = await fetch(`${baseUrl}/api/assets`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'Oversized Photo Asset',
        categoryId,
        branchId,
        serialNumber: 'SN-STORAGE-OVER',
        status: 'active',
        condition: 'good',
        photoUrl: oversizedPhoto,
      }),
    });
    assert.equal(storageFail.status, 403);
    const storageBody = (await storageFail.json()) as { code?: string };
    assert.equal(storageBody.code, 'STORAGE_LIMIT_REACHED');
  });

  it('keeps existing data readable/exportable during read-only suspension while permitting upgrade requests', async () => {
    await db
      .update(organisationSubscriptions)
      .set({
        status: 'suspended',
        graceEndsAt: new Date(Date.now() - 3600_000),
      })
      .where(eq(organisationSubscriptions.organisationId, testOrgId));

    const headers = {
      'Content-Type': 'application/json',
      'x-test-user-id': String(orgAdminUserId),
      'x-organisation-id': String(testOrgId),
    };

    // Writes to operational tables are blocked with SUBSCRIPTION_WRITE_LOCKED
    const writeAttempt = await fetch(`${baseUrl}/api/assets`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'Blocked Write Asset',
        categoryId,
        branchId,
        serialNumber: 'SN-BLOCKED',
        status: 'active',
        condition: 'good',
      }),
    });
    assert.equal(writeAttempt.status, 403);
    const writeErr = (await writeAttempt.json()) as { code?: string };
    assert.equal(writeErr.code, 'SUBSCRIPTION_WRITE_LOCKED');

    // Existing records remain intact and readable
    const readAssets = await fetch(`${baseUrl}/api/assets`, { headers });
    assert.equal(readAssets.status, 200);
    const assetsPayload = (await readAssets.json()) as { assets: unknown[] };
    assert.equal(assetsPayload.assets.length, 2);

    // Billing summary remains readable
    const summaryResp = await fetch(`${baseUrl}/api/billing/summary`, { headers });
    assert.equal(summaryResp.status, 200);
    const summaryJson = (await summaryResp.json()) as {
      subscription: { isWriteLocked: boolean; onlinePaymentsConnected: boolean };
    };
    assert.equal(summaryJson.subscription.isWriteLocked, true);
    assert.equal(summaryJson.subscription.onlinePaymentsConnected, false);

    // Upgrade requests stay unlocked so org admin can request reactivation
    const upgradeReqResp = await fetch(`${baseUrl}/api/billing/upgrade-requests`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        requestedPlanCode: 'professional',
        billingCycle: 'annual',
        notes: 'Reactivating via manual purchase order #PO-901',
      }),
    });
    assert.equal(upgradeReqResp.status, 201);
  });

  it('enforces Platform Admin authorization, recent auth, manual upgrade approval, and sequential INV-YYYY-XXXX invoices', async () => {
    const orgHeaders = {
      'Content-Type': 'application/json',
      'x-test-user-id': String(orgAdminUserId),
      'x-organisation-id': String(testOrgId),
    };

    // Org Admin cannot access /api/platform/billing
    const forbiddenRes = await fetch(`${baseUrl}/api/platform/billing`, { headers: orgHeaders });
    assert.equal(forbiddenRes.status, 403);

    // Fetch upgrade request created in previous test
    const summaryResp = await fetch(`${baseUrl}/api/billing/summary`, { headers: orgHeaders });
    assert.equal(summaryResp.status, 200);
    const summaryJson = (await summaryResp.json()) as {
      upgradeRequests: Array<{ id: number; status: string }>;
    };
    const pendingReq = summaryJson.upgradeRequests.find((r) => r.status === 'pending');
    assert.ok(pendingReq, 'Expected pending upgrade request');

    // Stale authTime rejected by requireRecentPlatformAuth
    const staleHeaders = {
      'Content-Type': 'application/json',
      'x-test-user-id': String(superUserId),
      'x-test-super-admin': 'true',
      'x-test-auth-time': String(Math.floor(Date.now() / 1000) - 3600),
    };
    const staleResolve = await fetch(
      `${baseUrl}/api/platform/billing/upgrade-requests/${pendingReq!.id}/resolve`,
      {
        method: 'POST',
        headers: staleHeaders,
        body: JSON.stringify({
          decision: 'approved',
          reason: 'Should fail due to stale reauth',
        }),
      }
    );
    assert.equal(staleResolve.status, 403);
    const staleBody = (await staleResolve.json()) as { code?: string };
    assert.equal(staleBody.code, 'REAUTH_REQUIRED');

    // Fresh auth resolves upgrade request -> lifts write-lock and transitions to professional
    const freshPlatformHeaders = {
      'Content-Type': 'application/json',
      'x-test-user-id': String(superUserId),
      'x-test-super-admin': 'true',
      'x-test-auth-time': String(Math.floor(Date.now() / 1000)),
    };

    const approveRes = await fetch(
      `${baseUrl}/api/platform/billing/upgrade-requests/${pendingReq!.id}/resolve`,
      {
        method: 'POST',
        headers: freshPlatformHeaders,
        body: JSON.stringify({
          decision: 'approved',
          reason: 'Verified signed purchase order #PO-901 offline',
        }),
      }
    );
    assert.equal(approveRes.status, 200);

    // Confirm org subscription is now active on professional & write-lock lifted
    const [updatedSub] = await db
      .select()
      .from(organisationSubscriptions)
      .where(eq(organisationSubscriptions.organisationId, testOrgId));
    assert.equal(updatedSub.planCode, 'professional');
    assert.equal(updatedSub.status, 'active');

    // Create sequential manual invoice INV-YYYY-XXXX
    const year = new Date().getUTCFullYear();
    const invRes1 = await fetch(`${baseUrl}/api/platform/billing/invoices`, {
      method: 'POST',
      headers: freshPlatformHeaders,
      body: JSON.stringify({
        organisationId: testOrgId,
        planCode: 'professional',
        billingCycle: 'annual',
        periodStart: `${year}-01-01`,
        periodEnd: `${year}-12-31`,
        status: 'pending',
        paymentMethodNote: 'Wire transfer / Purchase Order',
        notes: 'Annual offline subscription invoice',
      }),
    });
    assert.equal(invRes1.status, 201);
    const invJson1 = (await invRes1.json()) as {
      invoice: { id: number; invoiceNumber: string; recordedManually: boolean; status: string };
    };
    createdInvoiceIds.push(invJson1.invoice.id);
    assert.match(invJson1.invoice.invoiceNumber, new RegExp(`^INV-${year}-\\d{4}$`));
    assert.equal(invJson1.invoice.recordedManually, true);
    assert.equal(invJson1.invoice.status, 'pending');

    // Mark invoice recorded_paid
    const payRes = await fetch(`${baseUrl}/api/platform/billing/invoices/${invJson1.invoice.id}`, {
      method: 'PATCH',
      headers: freshPlatformHeaders,
      body: JSON.stringify({
        status: 'recorded_paid',
        paidDate: `${year}-01-10`,
        reason: 'Confirmed bank settlement reference #WIRE-4410',
      }),
    });
    assert.equal(payRes.status, 200);
    const payJson = (await payRes.json()) as {
      invoice: { status: string; paidDate: string };
    };
    assert.equal(payJson.invoice.status, 'recorded_paid');
    assert.equal(payJson.invoice.paidDate, `${year}-01-10`);

    // Check audit & platform audit logs recorded
    const orgAudits = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.organisationId, testOrgId));
    assert.ok(orgAudits.some((a) => a.action === 'platform.upgrade_request_approved'));
    assert.ok(orgAudits.some((a) => a.action === 'platform.invoice_recorded'));
    assert.ok(orgAudits.some((a) => a.action === 'platform.invoice_updated'));

    const platformAudits = await db
      .select()
      .from(platformAuditLogs)
      .where(eq(platformAuditLogs.targetOrganisationId, testOrgId));
    assert.ok(platformAudits.some((a) => a.action === 'platform.upgrade_request_approved'));
    assert.ok(platformAudits.some((a) => a.action === 'platform.invoice_recorded'));
  });

  it('transitions trial -> grace -> suspended idempotently with deduplicated notifications via lifecycle job', async () => {
    const baseNow = new Date('2030-05-15T12:00:00.000Z');
    const sub = await ensureOrganisationSubscription(lifecycleOrgId, {
      initialStatus: 'trial',
      planCode: 'starter',
      executor: db,
    });

    // 3 days before expiry
    const inThreeDays = new Date(baseNow.getTime() + 3 * 86_400_000);
    await db
      .update(organisationSubscriptions)
      .set({
        status: 'trial',
        trialEndsAt: inThreeDays,
        graceEndsAt: null,
      })
      .where(eq(organisationSubscriptions.id, sub.id));

    await runSubscriptionLifecycleJob({ now: baseNow, recordJobRow: false });
    await runSubscriptionLifecycleJob({ now: baseNow, recordJobRow: false });

    const threeDayNotifs = await db
      .select()
      .from(notifications)
      .where(eq(notifications.organisationId, lifecycleOrgId));
    assert.equal(
      threeDayNotifs.filter((n) => n.category === 'trial_expiring_3d').length,
      1,
      '3-day trial warning should be deduplicated across repeated job runs'
    );

    // Move past trial end -> transitions to grace (7 days)
    const pastTrial = new Date(baseNow.getTime() - 2 * 3600_000);
    await db
      .update(organisationSubscriptions)
      .set({
        status: 'trial',
        trialEndsAt: pastTrial,
        graceEndsAt: null,
      })
      .where(eq(organisationSubscriptions.id, sub.id));

    await runSubscriptionLifecycleJob({ now: baseNow, recordJobRow: false });

    const [graceSub] = await db
      .select()
      .from(organisationSubscriptions)
      .where(eq(organisationSubscriptions.id, sub.id));
    assert.equal(graceSub.status, 'grace');
    assert.ok(graceSub.graceEndsAt !== null);

    // Move past grace end -> transitions to suspended (read-only)
    await db
      .update(organisationSubscriptions)
      .set({
        graceEndsAt: new Date(baseNow.getTime() - 3600_000),
      })
      .where(eq(organisationSubscriptions.id, sub.id));

    const jobResult = await runSubscriptionLifecycleJob({ now: baseNow, recordJobRow: false });
    assert.ok(jobResult.organisationsScanned >= 1);

    const [suspendedSub] = await db
      .select()
      .from(organisationSubscriptions)
      .where(eq(organisationSubscriptions.id, sub.id));
    assert.equal(suspendedSub.status, 'suspended');

    const lifecycleNotifs = await db
      .select()
      .from(notifications)
      .where(eq(notifications.organisationId, lifecycleOrgId));
    assert.ok(lifecycleNotifs.some((n) => n.category === 'subscription_grace'));
    assert.ok(lifecycleNotifs.some((n) => n.category === 'subscription_suspended'));
  });

  it('keeps zero payment provider SDK dependencies or webhook routes in the codebase', async () => {
    const provider = getActiveBillingPaymentProvider();
    assert.ok(provider instanceof ManualOfflinePaymentProvider);
    assert.equal(provider.isOnlineProviderConnected, false);

    const checkout = await provider.createCheckoutSession({
      organisationId: 1,
      organisationName: 'Demo Corp',
      planCode: 'professional',
      billingCycle: 'monthly',
      customerEmail: 'admin@demo.test',
    });
    assert.equal(checkout.mode, 'manual_offline');
    assert.equal(checkout.requiresPlatformApproval, true);
    assert.equal(checkout.checkoutUrl, null);

    const webhook = await provider.verifyWebhookEvent({ rawBody: '{}', headers: {} });
    assert.equal(webhook.verified, false);

    const pkgRaw = await fs.readFile(path.resolve(process.cwd(), 'package.json'), 'utf8');
    const pkg = JSON.parse(pkgRaw) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const allDeps = [
      ...Object.keys(pkg.dependencies || {}),
      ...Object.keys(pkg.devDependencies || {}),
    ].map((d) => d.toLowerCase());

    const forbiddenSdks = [
      'stripe',
      'paystack',
      'flutterwave',
      'mpesa',
      'paypal',
      'razorpay',
      'paddle',
      'braintree',
    ];
    for (const sdk of forbiddenSdks) {
      assert.equal(
        allDeps.some((dep) => dep.includes(sdk)),
        false,
        `Unexpected payment gateway dependency matching "${sdk}" found in package.json`
      );
    }
  });
});
