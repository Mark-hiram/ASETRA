import 'dotenv/config';
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import express from 'express';
import type { NextFunction, Response } from 'express';
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '../src/db/index.ts';
import {
  auditLogs,
  invoiceRevisions,
  organisationMemberships,
  organisationSubscriptions,
  organisations,
  platformAuditLogs,
  platformExchangeRateHistory,
  platformExchangeRates,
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
  listPlatformExchangeRates,
  updatePlatformExchangeRate,
} from '../src/server/billing/subscriptions.ts';
import { createPlatformRouter } from '../src/server/routes/platform.ts';
import {
  ALLOWED_INVOICE_CURRENCIES,
  convertUsdCentsToCurrencyCents,
  formatCentsUsd,
  formatFxBreakdownLine,
  getCurrencyDecimals,
  isExchangeRateStale,
} from '../src/shared/asetra.ts';

async function startServer(setup: (app: express.Express) => void) {
  const app = express();
  app.use(express.json());
  setup(app);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return {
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

describe('Manual Exchange Rates & Currency-Aware Invoices', () => {
  const uniq = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  let serverClose: (() => Promise<void>) | null = null;
  let baseUrl = '';

  let superUserId = 0;
  let superEmail = '';
  let orgKesId = 0;
  let originalKesRow: typeof platformExchangeRates.$inferSelect | null = null;
  const createdInvoiceIds: number[] = [];

  before(async () => {
    await ensureSubscriptionPlansSeeded(db);

    const [kesRow] = await db
      .select()
      .from(platformExchangeRates)
      .where(eq(platformExchangeRates.currency, 'KES'))
      .limit(1);
    originalKesRow = kesRow ?? null;

    const [uSuper] = await db
      .insert(users)
      .values({
        uid: `fx-super-${uniq}`,
        email: `fx-super-${uniq}@example.com`,
        fullName: 'FX Test Super',
        isPlatformSuperAdmin: false,
      })
      .returning();
    superUserId = uSuper.id;
    superEmail = uSuper.email;

    const [orgKes] = await db
      .insert(organisations)
      .values({
        name: `FX Org KES ${uniq}`,
        slug: `fx-org-kes-${uniq}`,
        type: 'company',
        currency: 'KES',
        assetIdPrefix: 'FXK',
        subscriptionPlan: 'starter',
        status: 'active',
      })
      .returning();
    orgKesId = orgKes.id;

    await db.insert(organisationMemberships).values({
      organisationId: orgKesId,
      userId: superUserId,
      invitedEmail: superEmail,
      role: 'organisation_admin',
      status: 'active',
    });
    await ensureOrganisationSubscription(orgKesId, {
      planCode: 'starter',
      initialStatus: 'trial',
    });

    const started = await startServer((app) => {
      const authMiddleware = async (req: AuthRequest, _res: Response, next: NextFunction) => {
        const authAgeSec = Number(req.headers['x-test-auth-age-sec'] || '30');
        req.authUser = {
          id: superUserId,
          uid: `fx-super-${uniq}`,
          email: superEmail,
          fullName: 'FX Test Super',
          avatarUrl: '',
          isPlatformSuperAdmin: true,
          authTime: Math.floor(Date.now() / 1000) - authAgeSec,
        };
        next();
      };
      app.use('/api/platform', authMiddleware, createPlatformRouter({ requireAuthMiddleware: authMiddleware }));
    });
    baseUrl = started.baseUrl;
    serverClose = started.close;
  });

  after(async () => {
    if (serverClose) await serverClose();

    if (originalKesRow) {
      await db
        .update(platformExchangeRates)
        .set({
          ratePerUsd: originalKesRow.ratePerUsd,
          needsReview: originalKesRow.needsReview,
          updatedAt: originalKesRow.updatedAt,
          updatedByEmail: originalKesRow.updatedByEmail,
        })
        .where(eq(platformExchangeRates.currency, 'KES'));
    }

    await db
      .delete(platformExchangeRateHistory)
      .where(eq(platformExchangeRateHistory.actorEmail, superEmail));
    await db
      .delete(platformAuditLogs)
      .where(and(eq(platformAuditLogs.actorEmail, superEmail), eq(platformAuditLogs.targetEntityType, 'exchange_rate')));

    if (createdInvoiceIds.length > 0) {
      await db
        .delete(invoiceRevisions)
        .where(inArray(invoiceRevisions.invoiceId, createdInvoiceIds));
      await db
        .delete(subscriptionInvoices)
        .where(inArray(subscriptionInvoices.id, createdInvoiceIds));
    }

    if (orgKesId > 0) {
      await db
        .delete(subscriptionInvoices)
        .where(eq(subscriptionInvoices.organisationId, orgKesId));
      await db
        .delete(subscriptionHistory)
        .where(eq(subscriptionHistory.organisationId, orgKesId));
      await db
        .delete(organisationSubscriptions)
        .where(eq(organisationSubscriptions.organisationId, orgKesId));
      await db.delete(auditLogs).where(eq(auditLogs.organisationId, orgKesId));
      await db
        .delete(platformAuditLogs)
        .where(eq(platformAuditLogs.targetOrganisationId, orgKesId));
      await db
        .delete(organisationMemberships)
        .where(eq(organisationMemberships.organisationId, orgKesId));
      await db.delete(organisations).where(eq(organisations.id, orgKesId));
    }
    if (superUserId > 0) {
      await db.delete(users).where(eq(users.id, superUserId));
    }
  });

  it('rounds converted amounts correctly for UGX (0 dec), TZS (0 dec), KES (2 dec), and USD (1:1)', () => {
    assert.equal(getCurrencyDecimals('UGX'), 0);
    assert.equal(getCurrencyDecimals('TZS'), 0);
    assert.equal(getCurrencyDecimals('KES'), 2);
    assert.equal(getCurrencyDecimals('USD'), 2);

    // USD 149.00 × 1 = USD 149.00 (14900 cents)
    assert.equal(convertUsdCentsToCurrencyCents(14900, 1, 'USD'), 14900);

    // USD 149.00 × 129.50 = KES 19,295.50 (1929550 cents)
    assert.equal(convertUsdCentsToCurrencyCents(14900, 129.5, 'KES'), 1929550);

    // USD 49.00 × 129.555 = KES 6,348.195 -> rounds to 6,348.20 (634820 cents)
    assert.equal(convertUsdCentsToCurrencyCents(4900, 129.555, 'KES'), 634820);

    // USD 149.00 × 3700.49 = 551,373.01 UGX -> rounds to whole 551,373 UGX (55137300 cents)
    assert.equal(convertUsdCentsToCurrencyCents(14900, 3700.49, 'UGX'), 55137300);

    // USD 149.00 × 2600.51 = 387,475.99 TZS -> rounds to whole 387,476 TZS (38747600 cents)
    assert.equal(convertUsdCentsToCurrencyCents(14900, 2600.51, 'TZS'), 38747600);

    const line = formatFxBreakdownLine({
      usdCents: 14900,
      ratePerUsd: 129.5,
      currency: 'KES',
      convertedCents: 1929550,
      rateUpdatedAt: '2026-12-22T00:00:00.000Z',
    });
    assert.equal(line, 'USD 149.00 × 129.50 = KES 19,295.50 (rate updated 22 Dec 2026)');
    assert.equal(formatCentsUsd(55137300, 'UGX'), 'UGX 551,373');

    const now = new Date('2026-12-22T00:00:00.000Z');
    assert.equal(isExchangeRateStale('2026-11-10T00:00:00.000Z', now), true);
    assert.equal(isExchangeRateStale('2026-12-10T00:00:00.000Z', now), false);
  });

  it('has seeded exchange rates for every allowed currency with USD = 1', async () => {
    const { rates } = await listPlatformExchangeRates();
    const codes = rates.map((r) => r.currency);
    for (const allowed of ALLOWED_INVOICE_CURRENCIES) {
      assert.ok(codes.includes(allowed), `Missing seeded rate for ${allowed}`);
    }
    const usd = rates.find((r) => r.currency === 'USD');
    assert.ok(usd);
    assert.equal(Number(usd.ratePerUsd), 1);
    assert.equal(usd.needsReview, false);
  });

  it('rejects mismatched amount when not overridden, rejects fractional UGX, and accepts exact converted amount & override', async () => {
    const { rates } = await listPlatformExchangeRates();
    const kesRate = rates.find((r) => r.currency === 'KES')!;
    const ugxRate = rates.find((r) => r.currency === 'UGX')!;
    const expectedKesCents = convertUsdCentsToCurrencyCents(
      14900,
      Number(kesRate.ratePerUsd),
      'KES'
    );

    // 1. Mismatched amount rejected when amountOverridden is false
    await assert.rejects(
      () =>
        createManualSubscriptionInvoice({
          organisationId: orgKesId,
          planCode: 'professional',
          billingCycle: 'monthly',
          amountCents: 14900, // stale USD number submitted for KES
          currency: 'KES',
          amountOverridden: false,
          periodStart: '2026-01-01',
          periodEnd: '2026-01-31',
          status: 'pending',
          actorUserId: superUserId,
          actorEmail: superEmail,
        }),
      (err: unknown) => err instanceof InvoiceEditError && err.code === 'AMOUNT_MISMATCH' && err.statusCode === 400
    );

    // 2. Fractional UGX rejected
    await assert.rejects(
      () =>
        createManualSubscriptionInvoice({
          organisationId: orgKesId,
          planCode: 'starter',
          billingCycle: 'monthly',
          amountCents: 18130050, // .50 UGX
          currency: 'UGX',
          amountOverridden: true,
          periodStart: '2026-01-01',
          periodEnd: '2026-01-31',
          status: 'pending',
          actorUserId: superUserId,
          actorEmail: superEmail,
        }),
      (err: unknown) => err instanceof InvoiceEditError && err.code === 'INVALID_CURRENCY_DECIMALS' && err.statusCode === 400
    );

    // 3. Exact converted amount accepted and FX snapshot stored
    const exactInv = await createManualSubscriptionInvoice({
      organisationId: orgKesId,
      planCode: 'professional',
      billingCycle: 'monthly',
      amountCents: expectedKesCents,
      currency: 'KES',
      amountOverridden: false,
      periodStart: '2026-02-01',
      periodEnd: '2026-02-28',
      status: 'pending',
      actorUserId: superUserId,
      actorEmail: superEmail,
    });
    assert.ok(exactInv);
    createdInvoiceIds.push(exactInv.id);
    assert.equal(exactInv.amountCents, expectedKesCents);
    assert.equal(exactInv.baseUsdAmount, '149.00');
    assert.equal(exactInv.fxRateUsed, kesRate.ratePerUsd);
    assert.ok(exactInv.fxRateDate);
    assert.equal(exactInv.amountOverridden, false);

    // 4. Manual override accepted and flagged with FX snapshot intact
    const overrideInv = await createManualSubscriptionInvoice({
      organisationId: orgKesId,
      planCode: 'professional',
      billingCycle: 'monthly',
      amountCents: convertUsdCentsToCurrencyCents(14900, Number(ugxRate.ratePerUsd), 'UGX') - 10000,
      currency: 'UGX',
      amountOverridden: true,
      periodStart: '2026-03-01',
      periodEnd: '2026-03-31',
      status: 'pending',
      actorUserId: superUserId,
      actorEmail: superEmail,
    });
    assert.ok(overrideInv);
    createdInvoiceIds.push(overrideInv.id);
    assert.equal(overrideInv.baseUsdAmount, '149.00');
    assert.equal(overrideInv.fxRateUsed, ugxRate.ratePerUsd);
    assert.equal(overrideInv.amountOverridden, true);

    // 5. Editing preserves FX snapshot in invoice_revisions
    const edited = await editManualSubscriptionInvoice({
      invoiceId: exactInv.id,
      paymentReference: 'MPESA-FX-100',
      reason: 'Added M-Pesa transaction reference',
      expectedVersion: exactInv.version,
      actorUserId: superUserId,
      actorEmail: superEmail,
      hasRecentAuth: true,
    });
    assert.equal(edited.status, 'updated');
    const revData = await getInvoiceRevisions(exactInv.id);
    assert.ok(revData && revData.revisions.length === 1);
    assert.equal(revData.revisions[0].oldValues.baseUsdAmount, '149.00');
    assert.equal(revData.revisions[0].newValues.baseUsdAmount, '149.00');
    assert.equal(revData.revisions[0].oldValues.fxRateUsed, kesRate.ratePerUsd);
    assert.equal(revData.revisions[0].newValues.fxRateUsed, kesRate.ratePerUsd);
    assert.equal(revData.revisions[0].oldValues.amountOverridden, false);
    assert.equal(revData.revisions[0].newValues.amountOverridden, false);
    assert.ok(revData.revisions[0].oldValues.fxRateDate);
  });

  it('keeps legacy invoices without FX metadata intact and returns org FX rate for approx billing prices', async () => {
    const [legacyInv] = await db
      .insert(subscriptionInvoices)
      .values({
        organisationId: orgKesId,
        invoiceNumber: `INV-LEGACY-${uniq}`,
        planCode: 'starter',
        billingCycle: 'monthly',
        amountCents: 4900,
        currency: 'USD',
        baseUsdAmount: null,
        fxRateUsed: null,
        fxRateDate: null,
        amountOverridden: false,
        periodStart: '2025-11-01',
        periodEnd: '2025-11-30',
        dueDate: '',
        status: 'pending',
        issuedDate: '2025-11-01',
        recordedByUserId: superUserId,
        recordedByEmail: superEmail,
      })
      .returning();
    createdInvoiceIds.push(legacyInv.id);

    const summary = await getOrganisationBillingSummary(orgKesId);
    assert.ok(summary);
    assert.equal(summary.organisationCurrency, 'KES');
    assert.ok(summary.organisationExchangeRate);
    assert.equal(summary.organisationExchangeRate.currency, 'KES');

    const found = summary.invoices.find((i) => i.id === legacyInv.id);
    assert.ok(found);
    assert.equal(found.currency, 'USD');
    assert.equal(found.amountCents, 4900);
    assert.equal(found.baseUsdAmount, null);
    assert.equal(found.fxRateUsed, null);
  });

  it('validates rate edits (reason, >0, USD=1), audits in same tx, and rolls back on audit failure', async () => {
    // Missing/short reason
    await assert.rejects(
      () =>
        updatePlatformExchangeRate({
          currency: 'KES',
          ratePerUsd: 130,
          reason: 'no',
          actorUserId: superUserId,
          actorEmail: superEmail,
        }),
      (err: unknown) => err instanceof InvoiceEditError && err.code === 'REASON_REQUIRED' && err.statusCode === 400
    );

    // Zero rate
    await assert.rejects(
      () =>
        updatePlatformExchangeRate({
          currency: 'KES',
          ratePerUsd: 0,
          reason: 'Attempted zero rate',
          actorUserId: superUserId,
          actorEmail: superEmail,
        }),
      (err: unknown) => err instanceof InvoiceEditError && err.code === 'INVALID_EXCHANGE_RATE' && err.statusCode === 400
    );

    // Negative rate
    await assert.rejects(
      () =>
        updatePlatformExchangeRate({
          currency: 'KES',
          ratePerUsd: -5.5,
          reason: 'Attempted negative rate',
          actorUserId: superUserId,
          actorEmail: superEmail,
        }),
      (err: unknown) => err instanceof InvoiceEditError && err.code === 'INVALID_EXCHANGE_RATE' && err.statusCode === 400
    );

    // USD locked to 1
    await assert.rejects(
      () =>
        updatePlatformExchangeRate({
          currency: 'USD',
          ratePerUsd: 1.1,
          reason: 'Attempted USD rate edit',
          actorUserId: superUserId,
          actorEmail: superEmail,
        }),
      (err: unknown) => err instanceof InvoiceEditError && err.code === 'USD_RATE_LOCKED' && err.statusCode === 400
    );

    // HTTP route also rejects 0 / negative / missing reason
    const httpZero = await reqJson(baseUrl, '/api/platform/billing/exchange-rates/KES', {
      method: 'PATCH',
      body: { ratePerUsd: 0, reason: 'Zero via HTTP' },
    });
    assert.equal(httpZero.status, 400);

    const httpNeg = await reqJson(baseUrl, '/api/platform/billing/exchange-rates/KES', {
      method: 'PATCH',
      body: { ratePerUsd: -12, reason: 'Negative via HTTP' },
    });
    assert.equal(httpNeg.status, 400);

    // Successful HTTP update writes history & audit log and clears needsReview
    const httpOk = await reqJson(baseUrl, '/api/platform/billing/exchange-rates/KES', {
      method: 'PATCH',
      body: { ratePerUsd: 131.25, reason: 'CBK monthly manual rate review' },
    });
    assert.equal(httpOk.status, 200);
    assert.equal(httpOk.data.rate.ratePerUsd, '131.250000');
    assert.equal(httpOk.data.rate.needsReview, false);

    const auditRows = await db
      .select()
      .from(platformAuditLogs)
      .where(
        and(
          eq(platformAuditLogs.actorEmail, superEmail),
          eq(platformAuditLogs.action, 'platform.exchange_rate_updated'),
          eq(platformAuditLogs.targetEntityId, 'KES')
        )
      );
    assert.equal(auditRows.length, 1);

    // Rollback on audit failure
    await assert.rejects(
      () =>
        updatePlatformExchangeRate({
          currency: 'KES',
          ratePerUsd: 140,
          reason: 'Should roll back on audit failure',
          actorUserId: superUserId,
          actorEmail: superEmail,
          recordPlatformAuditLogFn: async () => {
            throw new Error('Simulated FX audit failure');
          },
        }),
      /Simulated FX audit failure/
    );

    const [afterRollback] = await db
      .select()
      .from(platformExchangeRates)
      .where(eq(platformExchangeRates.currency, 'KES'));
    assert.equal(afterRollback.ratePerUsd, '131.250000');

    const histRows = await db
      .select()
      .from(platformExchangeRateHistory)
      .where(eq(platformExchangeRateHistory.actorEmail, superEmail));
    assert.equal(histRows.length, 1);
  });

  it('rejects invoice creation with a clear error when a currency exchange rate is missing', async () => {
    const [audRow] = await db
      .select()
      .from(platformExchangeRates)
      .where(eq(platformExchangeRates.currency, 'AUD'))
      .limit(1);
    assert.ok(audRow, 'Expected AUD seeded rate');

    await db.delete(platformExchangeRates).where(eq(platformExchangeRates.currency, 'AUD'));
    try {
      await assert.rejects(
        () =>
          createManualSubscriptionInvoice({
            organisationId: orgKesId,
            planCode: 'starter',
            billingCycle: 'monthly',
            currency: 'AUD',
            periodStart: '2026-06-01',
            periodEnd: '2026-06-30',
            status: 'pending',
            actorUserId: superUserId,
            actorEmail: superEmail,
          }),
        (err: unknown) => err instanceof InvoiceEditError && err.code === 'MISSING_EXCHANGE_RATE' && err.statusCode === 400
      );
    } finally {
      await db
        .insert(platformExchangeRates)
        .values({
          currency: audRow.currency,
          ratePerUsd: audRow.ratePerUsd,
          needsReview: audRow.needsReview,
          updatedAt: audRow.updatedAt,
          updatedByEmail: audRow.updatedByEmail,
        })
        .onConflictDoNothing({ target: platformExchangeRates.currency });
    }
  });
});
