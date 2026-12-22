import 'dotenv/config';
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import express from 'express';
import type { NextFunction, Response } from 'express';
import { eq, inArray } from 'drizzle-orm';
import { db } from '../src/db/index.ts';
import {
  auditLogs,
  invoiceRevisions,
  notifications,
  organisationMemberships,
  organisationSubscriptions,
  organisations,
  platformAuditLogs,
  subscriptionHistory,
  subscriptionInvoices,
  users,
} from '../src/db/schema.ts';
import type { AuthRequest } from '../src/middleware/auth.ts';
import {
  InvoiceEditError,
  createManualSubscriptionInvoice,
  editManualSubscriptionInvoice,
  ensureOrganisationSubscription,
  ensureSubscriptionPlansSeeded,
  getInvoiceRevisions,
  getOrganisationBillingSummary,
  getPlatformBillingOverview,
  voidManualSubscriptionInvoice,
} from '../src/server/billing/subscriptions.ts';
import { createApiRouter } from '../src/server/routes/api.ts';
import { createPlatformRouter } from '../src/server/routes/platform.ts';
import { processScannerKey } from '../src/lib/useBarcodeScanner.ts';

async function startServer(setup: (app: express.Express) => void) {
  const app = express();
  app.use(express.json());
  setup(app);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return {
    server,
    baseUrl: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      ),
  };
}

async function reqJson(
  baseUrl: string,
  path: string,
  options: { method?: string; headers?: Record<string, string>; body?: unknown } = {}
) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers: {
      ...(options.body ? { 'content-type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

describe('Manual Invoice Editing, Revisions, Voiding & Safety Rules', () => {
  const uniq = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  let serverClose: (() => Promise<void>) | null = null;
  let baseUrl = '';

  let superUserId = 0;
  let superEmail = '';
  let orgAdminAId = 0;
  let orgAdminAEmail = '';
  let orgAdminBId = 0;
  let orgAId = 0;
  let orgBId = 0;
  const createdInvoiceIds: number[] = [];

  before(async () => {
    await ensureSubscriptionPlansSeeded(db);

    const [uSuper] = await db
      .insert(users)
      .values({
        uid: `inv-super-${uniq}`,
        email: `inv-super-${uniq}@example.com`,
        fullName: 'Invoice Test Super',
        isPlatformSuperAdmin: false,
      })
      .returning();
    superUserId = uSuper.id;
    superEmail = uSuper.email;

    const [uAdminA] = await db
      .insert(users)
      .values({
        uid: `inv-admin-a-${uniq}`,
        email: `inv-admin-a-${uniq}@example.com`,
        fullName: 'Org A Admin',
        isPlatformSuperAdmin: false,
      })
      .returning();
    orgAdminAId = uAdminA.id;
    orgAdminAEmail = uAdminA.email;

    const [uAdminB] = await db
      .insert(users)
      .values({
        uid: `inv-admin-b-${uniq}`,
        email: `inv-admin-b-${uniq}@example.com`,
        fullName: 'Org B Admin',
        isPlatformSuperAdmin: false,
      })
      .returning();
    orgAdminBId = uAdminB.id;

    const [orgA] = await db
      .insert(organisations)
      .values({
        name: `Invoice Org A ${uniq}`,
        slug: `inv-org-a-${uniq}`,
        type: 'company',
        assetIdPrefix: 'IVA',
        subscriptionPlan: 'starter',
        status: 'active',
        createdByUserId: orgAdminAId,
      })
      .returning();
    orgAId = orgA.id;

    const [orgB] = await db
      .insert(organisations)
      .values({
        name: `Invoice Org B ${uniq}`,
        slug: `inv-org-b-${uniq}`,
        type: 'company',
        assetIdPrefix: 'IVB',
        subscriptionPlan: 'starter',
        status: 'active',
        createdByUserId: orgAdminBId,
      })
      .returning();
    orgBId = orgB.id;

    await db.insert(organisationMemberships).values([
      {
        organisationId: orgAId,
        userId: orgAdminAId,
        invitedEmail: orgAdminAEmail,
        role: 'organisation_admin',
        status: 'active',
      },
      {
        organisationId: orgBId,
        userId: orgAdminBId,
        invitedEmail: `inv-admin-b-${uniq}@example.com`,
        role: 'organisation_admin',
        status: 'active',
      },
    ]);

    await ensureOrganisationSubscription(orgAId, { planCode: 'starter', initialStatus: 'trial' });
    await ensureOrganisationSubscription(orgBId, { planCode: 'starter', initialStatus: 'trial' });

    const started = await startServer((app) => {
      const authMiddleware = async (req: AuthRequest, _res: Response, next: NextFunction) => {
        const asRole = String(req.headers['x-test-role'] || 'org_a');
        const authAgeSec = Number(req.headers['x-test-auth-age-sec'] || '30');
        const authTime = Math.floor(Date.now() / 1000) - authAgeSec;

        if (asRole === 'super') {
          req.authUser = {
            id: superUserId,
            uid: `inv-super-${uniq}`,
            email: superEmail,
            fullName: 'Invoice Test Super',
            avatarUrl: '',
            isPlatformSuperAdmin: true,
            authTime,
          };
        } else if (asRole === 'org_b') {
          req.authUser = {
            id: orgAdminBId,
            uid: `inv-admin-b-${uniq}`,
            email: `inv-admin-b-${uniq}@example.com`,
            fullName: 'Org B Admin',
            avatarUrl: '',
            isPlatformSuperAdmin: false,
            authTime,
          };
        } else {
          req.authUser = {
            id: orgAdminAId,
            uid: `inv-admin-a-${uniq}`,
            email: orgAdminAEmail,
            fullName: 'Org A Admin',
            avatarUrl: '',
            isPlatformSuperAdmin: false,
            authTime,
          };
        }
        next();
      };

      const orgMiddleware = async (req: AuthRequest, _res: Response, next: NextFunction) => {
        const orgIdHeader = Number(req.headers['x-organisation-id'] || orgAId);
        const isOrgB = orgIdHeader === orgBId;
        req.orgContext = {
          organisation: {
            id: isOrgB ? orgBId : orgAId,
            name: isOrgB ? `Invoice Org B ${uniq}` : `Invoice Org A ${uniq}`,
            slug: isOrgB ? `inv-org-b-${uniq}` : `inv-org-a-${uniq}`,
            type: 'company',
            currency: 'USD',
            assetIdPrefix: isOrgB ? 'IVB' : 'IVA',
            subscriptionPlan: 'starter',
            status: 'active',
            suspensionReason: '',
            maxAssetsLimit: null,
            maxUsersLimit: null,
          },
          role: 'organisation_admin',
          membershipId: 1,
        };
        next();
      };

      app.use('/api/platform', authMiddleware, createPlatformRouter({ requireAuthMiddleware: authMiddleware }));
      app.use(
        '/api',
        createApiRouter({
          requireAuthMiddleware: authMiddleware,
          requireOrgContextMiddleware: orgMiddleware,
        })
      );
    });

    baseUrl = started.baseUrl;
    serverClose = started.close;
  });

  after(async () => {
    if (serverClose) {
      await serverClose();
    }
    const orgIds = [orgAId, orgBId].filter((id) => id > 0);
    if (orgIds.length > 0) {
      // Delete revisions first because invoice_revisions.invoice_id uses ON DELETE RESTRICT.
      await db.delete(invoiceRevisions).where(inArray(invoiceRevisions.organisationId, orgIds));
      await db
        .delete(subscriptionInvoices)
        .where(inArray(subscriptionInvoices.organisationId, orgIds));
      await db
        .delete(subscriptionHistory)
        .where(inArray(subscriptionHistory.organisationId, orgIds));
      await db
        .delete(organisationSubscriptions)
        .where(inArray(organisationSubscriptions.organisationId, orgIds));
      await db.delete(notifications).where(inArray(notifications.organisationId, orgIds));
      await db.delete(auditLogs).where(inArray(auditLogs.organisationId, orgIds));
      await db
        .delete(platformAuditLogs)
        .where(inArray(platformAuditLogs.targetOrganisationId, orgIds));
      await db
        .delete(organisationMemberships)
        .where(inArray(organisationMemberships.organisationId, orgIds));
      await db.delete(organisations).where(inArray(organisations.id, orgIds));
    }
    const userIds = [superUserId, orgAdminAId, orgAdminBId].filter((id) => id > 0);
    if (userIds.length > 0) {
      await db.delete(users).where(inArray(users.id, userIds));
    }
  });

  it('rejects non-Platform Admin access to edit, void, replace, and revisions routes', async () => {
    const created = await createManualSubscriptionInvoice({
      organisationId: orgAId,
      planCode: 'professional',
      billingCycle: 'monthly',
      amountCents: 14900,
      currency: 'USD',
      periodStart: '2026-01-01',
      periodEnd: '2026-01-31',
      status: 'pending',
      actorUserId: superUserId,
      actorEmail: superEmail,
    });
    assert.ok(created);
    createdInvoiceIds.push(created.id);

    const editRes = await reqJson(baseUrl, `/api/platform/billing/invoices/${created.id}`, {
      method: 'PATCH',
      headers: { 'x-test-role': 'org_a' },
      body: { amountCents: 15000, reason: 'Attempted org admin edit' },
    });
    assert.equal(editRes.status, 403);

    const voidRes = await reqJson(baseUrl, `/api/platform/billing/invoices/${created.id}/void`, {
      method: 'POST',
      headers: { 'x-test-role': 'org_a' },
      body: { reason: 'Attempted org admin void' },
    });
    assert.equal(voidRes.status, 403);

    const replaceRes = await reqJson(
      baseUrl,
      `/api/platform/billing/invoices/${created.id}/replace`,
      {
        method: 'POST',
        headers: { 'x-test-role': 'org_a' },
        body: {
          organisationId: orgAId,
          planCode: 'professional',
          billingCycle: 'monthly',
          amountCents: 14900,
          periodStart: '2026-01-01',
          periodEnd: '2026-01-31',
          status: 'pending',
        },
      }
    );
    assert.equal(replaceRes.status, 403);

    const revRes = await reqJson(
      baseUrl,
      `/api/platform/billing/invoices/${created.id}/revisions`,
      { headers: { 'x-test-role': 'org_a' } }
    );
    assert.equal(revRes.status, 403);
  });

  it('rejects missing reason and invalid amounts, currencies, period dates, and future paidDate', async () => {
    const invoiceId = createdInvoiceIds[0];

    const noReason = await reqJson(baseUrl, `/api/platform/billing/invoices/${invoiceId}`, {
      method: 'PATCH',
      headers: { 'x-test-role': 'super' },
      body: { amountCents: 15500, reason: 'no' },
    });
    assert.equal(noReason.status, 400);

    const badAmount = await reqJson(baseUrl, `/api/platform/billing/invoices/${invoiceId}`, {
      method: 'PATCH',
      headers: { 'x-test-role': 'super' },
      body: { amountCents: -100, reason: 'Negative amount test' },
    });
    assert.equal(badAmount.status, 400);

    const badCurrency = await reqJson(baseUrl, `/api/platform/billing/invoices/${invoiceId}`, {
      method: 'PATCH',
      headers: { 'x-test-role': 'super' },
      body: { currency: 'XYZ', reason: 'Invalid currency test' },
    });
    assert.equal(badCurrency.status, 400);

    const badPeriod = await reqJson(baseUrl, `/api/platform/billing/invoices/${invoiceId}`, {
      method: 'PATCH',
      headers: { 'x-test-role': 'super' },
      body: {
        periodStart: '2026-03-10',
        periodEnd: '2026-03-01',
        reason: 'Period end before start test',
      },
    });
    assert.equal(badPeriod.status, 400);

    const futurePaid = await reqJson(baseUrl, `/api/platform/billing/invoices/${invoiceId}`, {
      method: 'PATCH',
      headers: { 'x-test-role': 'super' },
      body: {
        status: 'recorded_paid',
        paidDate: '2099-12-31',
        reason: 'Future paid date test',
      },
    });
    assert.equal(futurePaid.status, 400);
  });

  it('records immutable invoice_revisions with old/new values and preserves invoice number', async () => {
    const invoiceId = createdInvoiceIds[0];
    const [beforeRow] = await db
      .select()
      .from(subscriptionInvoices)
      .where(eq(subscriptionInvoices.id, invoiceId));

    const editRes = await reqJson(baseUrl, `/api/platform/billing/invoices/${invoiceId}`, {
      method: 'PATCH',
      headers: { 'x-test-role': 'super' },
      body: {
        amountCents: 16000,
        currency: 'KES',
        amountOverridden: true,
        paymentMethod: 'mpesa',
        paymentReference: 'QKL99881',
        notes: 'CONFIDENTIAL internal reconciliation note',
        reason: 'Updated currency and M-Pesa ref after bank check',
        expectedVersion: beforeRow.version,
      },
    });
    assert.equal(editRes.status, 200);
    assert.equal(editRes.data.invoice.invoiceNumber, beforeRow.invoiceNumber);
    assert.equal(editRes.data.invoice.version, beforeRow.version + 1);
    assert.equal(editRes.data.invoice.amountCents, 16000);
    assert.equal(editRes.data.invoice.currency, 'KES');

    const revPayload = await getInvoiceRevisions(invoiceId);
    assert.ok(revPayload);
    const revisions = revPayload.revisions;
    assert.equal(revisions.length, 1);
    assert.equal(revisions[0].revisionNumber, 1);
    assert.equal(revisions[0].actorEmail, superEmail);
    assert.equal(revisions[0].reason, 'Updated currency and M-Pesa ref after bank check');
    assert.equal(revisions[0].oldValues.amountCents, 14900);
    assert.equal(revisions[0].newValues.amountCents, 16000);
    assert.ok(revisions[0].changedFields.includes('amountCents'));
    assert.ok(revisions[0].changedFields.includes('currency'));
    assert.ok(revisions[0].changedFields.includes('paymentMethod'));
    assert.ok(revisions[0].changedFields.includes('paymentReference'));
  });

  it('prevents lost updates with HTTP 409 on simultaneous edits sharing expectedVersion', async () => {
    const inv = await createManualSubscriptionInvoice({
      organisationId: orgAId,
      planCode: 'professional',
      billingCycle: 'monthly',
      amountCents: 10000,
      currency: 'USD',
      amountOverridden: true,
      periodStart: '2026-02-01',
      periodEnd: '2026-02-28',
      status: 'pending',
      actorUserId: superUserId,
      actorEmail: superEmail,
    });
    assert.ok(inv);
    createdInvoiceIds.push(inv.id);

    const [res1, res2] = await Promise.all([
      reqJson(baseUrl, `/api/platform/billing/invoices/${inv.id}`, {
        method: 'PATCH',
        headers: { 'x-test-role': 'super' },
        body: {
          amountCents: 11000,
          reason: 'Concurrent edit alpha',
          expectedVersion: inv.version,
        },
      }),
      reqJson(baseUrl, `/api/platform/billing/invoices/${inv.id}`, {
        method: 'PATCH',
        headers: { 'x-test-role': 'super' },
        body: {
          amountCents: 12000,
          reason: 'Concurrent edit beta',
          expectedVersion: inv.version,
        },
      }),
    ]);

    const statuses = [res1.status, res2.status].sort();
    assert.deepEqual(statuses, [200, 409]);
    const conflict = res1.status === 409 ? res1 : res2;
    assert.equal(conflict.data.code, 'INVOICE_VERSION_CONFLICT');
  });

  it('activates subscription on paid and reverts subscription state when reversed to unpaid or void', async () => {
    const [subBefore] = await db
      .select()
      .from(organisationSubscriptions)
      .where(eq(organisationSubscriptions.organisationId, orgBId));
    assert.equal(subBefore.status, 'trial');

    const paidInv = await createManualSubscriptionInvoice({
      organisationId: orgBId,
      planCode: 'enterprise',
      billingCycle: 'monthly',
      amountCents: 39900,
      currency: 'USD',
      periodStart: '2026-03-01',
      periodEnd: '2026-03-31',
      status: 'pending',
      actorUserId: superUserId,
      actorEmail: superEmail,
    });
    assert.ok(paidInv);
    createdInvoiceIds.push(paidInv.id);

    const overviewBeforePaid = await getPlatformBillingOverview();
    const totalBefore = overviewBeforePaid.summary.totalRecordedPaidInvoicesCents;

    const markPaidRes = await reqJson(baseUrl, `/api/platform/billing/invoices/${paidInv.id}`, {
      method: 'PATCH',
      headers: { 'x-test-role': 'super' },
      body: {
        status: 'recorded_paid',
        paidDate: new Date().toISOString().slice(0, 10),
        paymentReference: 'EFT-REV-01',
        reason: 'Bank transfer cleared for Org B',
        expectedVersion: paidInv.version,
      },
    });
    assert.equal(markPaidRes.status, 200);

    const [subWhilePaid] = await db
      .select()
      .from(organisationSubscriptions)
      .where(eq(organisationSubscriptions.organisationId, orgBId));
    assert.equal(subWhilePaid.status, 'active');
    assert.equal(subWhilePaid.planCode, 'enterprise');

    const overviewWhilePaid = await getPlatformBillingOverview();
    assert.equal(
      overviewWhilePaid.summary.totalRecordedPaidInvoicesCents,
      totalBefore + 39900
    );

    // Reverse by voiding the paid invoice.
    const voidRes = await voidManualSubscriptionInvoice({
      invoiceId: paidInv.id,
      reason: 'Bank transfer bounced / recalled',
      expectedVersion: markPaidRes.data.invoice.version,
      actorUserId: superUserId,
      actorEmail: superEmail,
      hasRecentAuth: true,
    });
    assert.equal(voidRes.invoice.status, 'void');
    assert.equal(voidRes.invoice.voidReason, 'Bank transfer bounced / recalled');

    const [subAfterVoid] = await db
      .select()
      .from(organisationSubscriptions)
      .where(eq(organisationSubscriptions.organisationId, orgBId));
    assert.notEqual(subAfterVoid.status, 'active');
    assert.equal(subAfterVoid.status, 'trial');

    const overviewAfterVoid = await getPlatformBillingOverview();
    assert.equal(overviewAfterVoid.summary.totalRecordedPaidInvoicesCents, totalBefore);

    // Create linked replacement invoice.
    const replaceRes = await reqJson(
      baseUrl,
      `/api/platform/billing/invoices/${paidInv.id}/replace`,
      {
        method: 'POST',
        headers: { 'x-test-role': 'super' },
        body: {
          organisationId: orgBId,
          planCode: 'enterprise',
          billingCycle: 'monthly',
          amountCents: 39900,
          currency: 'USD',
          periodStart: '2026-03-01',
          periodEnd: '2026-03-31',
          status: 'pending',
        },
      }
    );
    assert.equal(replaceRes.status, 201);
    assert.equal(replaceRes.data.invoice.replacesInvoiceId, paidInv.id);
    const [origAfterReplace] = await db
      .select()
      .from(subscriptionInvoices)
      .where(eq(subscriptionInvoices.id, paidInv.id));
    assert.equal(origAfterReplace.replacedByInvoiceId, replaceRes.data.invoice.id);
  });

  it('requires recent sign-in for >50% amount change or invoices older than 90 days', async () => {
    const inv = await createManualSubscriptionInvoice({
      organisationId: orgAId,
      planCode: 'professional',
      billingCycle: 'monthly',
      amountCents: 10000,
      currency: 'USD',
      amountOverridden: true,
      periodStart: '2026-04-01',
      periodEnd: '2026-04-30',
      status: 'pending',
      actorUserId: superUserId,
      actorEmail: superEmail,
    });
    assert.ok(inv);
    createdInvoiceIds.push(inv.id);

    const staleLarge = await reqJson(baseUrl, `/api/platform/billing/invoices/${inv.id}`, {
      method: 'PATCH',
      headers: { 'x-test-role': 'super', 'x-test-auth-age-sec': '3600' },
      body: {
        amountCents: 20000,
        reason: 'Doubling invoice amount with stale login',
        expectedVersion: inv.version,
      },
    });
    assert.equal(staleLarge.status, 403);
    assert.equal(staleLarge.data.code, 'REAUTH_REQUIRED');

    const freshLarge = await reqJson(baseUrl, `/api/platform/billing/invoices/${inv.id}`, {
      method: 'PATCH',
      headers: { 'x-test-role': 'super', 'x-test-auth-age-sec': '30' },
      body: {
        amountCents: 20000,
        reason: 'Doubling invoice amount with fresh login',
        expectedVersion: inv.version,
      },
    });
    assert.equal(freshLarge.status, 200);

    // Backdate issuedDate > 90 days ago and verify stale auth is rejected even for tiny edit.
    await db
      .update(subscriptionInvoices)
      .set({ issuedDate: '2025-01-01' })
      .where(eq(subscriptionInvoices.id, inv.id));

    const staleOld = await reqJson(baseUrl, `/api/platform/billing/invoices/${inv.id}`, {
      method: 'PATCH',
      headers: { 'x-test-role': 'super', 'x-test-auth-age-sec': '3600' },
      body: {
        paymentReference: 'OLD-REF-01',
        reason: 'Editing invoice older than 90 days',
        expectedVersion: freshLarge.data.invoice.version,
      },
    });
    assert.equal(staleOld.status, 403);
    assert.equal(staleOld.data.code, 'REAUTH_REQUIRED');
  });

  it('strips internal notes, voidReason, and actor email from org summary and isolates org invoices', async () => {
    const orgASummary = await getOrganisationBillingSummary(orgAId);
    assert.ok(orgASummary);
    const editedOrgAInv = orgASummary.invoices.find((i) => i.id === createdInvoiceIds[0]);
    assert.ok(editedOrgAInv);
    assert.ok(editedOrgAInv.lastEditedAt);
    assert.equal('notes' in editedOrgAInv, false);
    assert.equal('voidReason' in editedOrgAInv, false);
    assert.equal('lastEditedByEmail' in editedOrgAInv, false);

    // Ensure Org A cannot see any invoice from Org B.
    const orgBIdsInA = orgASummary.invoices.filter((i) => i.organisationId === orgBId);
    assert.equal(orgBIdsInA.length, 0);

    // Ensure Org B summary does not expose voidReason on voided invoice.
    const orgBSummary = await getOrganisationBillingSummary(orgBId);
    assert.ok(orgBSummary);
    const voidedInB = orgBSummary.invoices.find((i) => i.status === 'void');
    assert.ok(voidedInB);
    assert.equal('voidReason' in voidedInB, false);
    assert.equal('notes' in voidedInB, false);
  });

  it('rolls back invoice edit and revision row if audit log write fails', async () => {
    const inv = await createManualSubscriptionInvoice({
      organisationId: orgAId,
      planCode: 'starter',
      billingCycle: 'monthly',
      amountCents: 4900,
      currency: 'USD',
      periodStart: '2026-05-01',
      periodEnd: '2026-05-31',
      status: 'pending',
      actorUserId: superUserId,
      actorEmail: superEmail,
    });
    assert.ok(inv);
    createdInvoiceIds.push(inv.id);

    await assert.rejects(
      () =>
        editManualSubscriptionInvoice({
          invoiceId: inv.id,
          amountCents: 5900,
          reason: 'Should roll back on audit failure',
          expectedVersion: inv.version,
          actorUserId: superUserId,
          actorEmail: superEmail,
          hasRecentAuth: true,
          recordPlatformAuditLogFn: async () => {
            throw new Error('Simulated audit log failure');
          },
        }),
      /Simulated audit log failure/
    );

    const [unchanged] = await db
      .select()
      .from(subscriptionInvoices)
      .where(eq(subscriptionInvoices.id, inv.id));
    assert.equal(unchanged.amountCents, 4900);
    assert.equal(unchanged.version, inv.version);

    const revs = await getInvoiceRevisions(inv.id);
    assert.ok(revs);
    assert.equal(revs.revisions.length, 0);
  });

  it('detects continuous hardware barcode scanner bursts while ignoring slow human typing', () => {
    let state = { buffer: '', lastKeyTime: 0 };
    const code = 'AST-HQ-2026-0042';
    let t = 1000;
    for (const ch of code) {
      const action = processScannerKey(state, ch, t, { maxIntervalMs: 50, minLength: 4 });
      assert.equal(action.type, 'append');
      state = action.next;
      t += 15;
    }
    const enterAction = processScannerKey(state, 'Enter', t, { maxIntervalMs: 50, minLength: 4 });
    assert.equal(enterAction.type, 'commit');
    if (enterAction.type === 'commit') {
      assert.equal(enterAction.code, code);
      // Buffer clears immediately for the next continuous scan.
      assert.equal(enterAction.next.buffer, '');
    }

    // Slow human typing resets buffer between chars and does not commit.
    let humanState = { buffer: '', lastKeyTime: 0 };
    let ht = 2000;
    for (const ch of 'AB') {
      const a = processScannerKey(humanState, ch, ht, { maxIntervalMs: 50, minLength: 4 });
      assert.equal(a.type, 'append');
      humanState = a.next;
      ht += 220;
    }
    const humanEnter = processScannerKey(humanState, 'Enter', ht, {
      maxIntervalMs: 50,
      minLength: 4,
    });
    assert.equal(humanEnter.type, 'reset');
  });
});
