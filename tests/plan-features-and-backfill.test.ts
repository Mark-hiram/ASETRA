import 'dotenv/config';
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import express from 'express';
import type { NextFunction, Response } from 'express';
import { eq, inArray } from 'drizzle-orm';
import { db } from '../src/db/index.ts';
import {
  organisationSubscriptions,
  organisations,
  subscriptionHistory,
} from '../src/db/schema.ts';
import type { AuthRequest } from '../src/middleware/auth.ts';
import {
  backfillMissingOrganisationSubscriptions,
  createRequirePlanFeature,
  enforceSubscriptionQuotaInTx,
  ensureOrganisationSubscription,
  ensureSubscriptionPlansSeeded,
  requirePlanFeature,
  resolveOrganisationPlanFeatures,
} from '../src/server/billing/subscriptions.ts';
import { createFinanceRouter } from '../src/server/routes/finance.ts';
import { createMaintenanceRouter } from '../src/server/routes/maintenance.ts';
import { createOfflineRouter } from '../src/server/routes/offline.ts';
import {
  SUBSCRIPTION_PLAN_CATALOG,
  getSubscriptionPlanDefinition,
  mergeSubscriptionPlanFeatures,
} from '../src/shared/asetra.ts';
import type {
  PlanFeatureKey,
  SubscriptionPlanFeatures,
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
    server,
    baseUrl: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      ),
  };
}

function makeTestAuth(planOverride: () => { id: number; plan: string }) {
  const auth = async (req: AuthRequest, _res: Response, next: NextFunction) => {
    req.authUser = {
      id: 999001,
      uid: 'uid-plan-test',
      email: 'admin@plan-test.example',
      fullName: 'Plan Tester',
      avatarUrl: '',
      isPlatformSuperAdmin: false,
    };
    next();
  };
  const org = async (req: AuthRequest, _res: Response, next: NextFunction) => {
    const current = planOverride();
    req.orgContext = {
      organisation: {
        id: current.id,
        name: 'Plan Test Org',
        slug: 'plan-test-org',
        type: 'company',
        currency: 'USD',
        assetIdPrefix: 'PLT',
        subscriptionPlan: current.plan,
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
  return { auth, org };
}

async function reqJson(
  baseUrl: string,
  path: string,
  options: { method?: string; body?: unknown } = {}
) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers: options.body ? { 'content-type': 'application/json' } : undefined,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
}

describe('Plan Feature Flags & Missing Subscription Backfill', () => {
  const createdOrgIds: number[] = [];
  const hasDb = Boolean(process.env.SQL_HOST || process.env.DATABASE_URL);

  before(async () => {
    if (hasDb) {
      await ensureSubscriptionPlansSeeded();
    }
  });

  after(async () => {
    if (hasDb && createdOrgIds.length > 0) {
      await db
        .delete(subscriptionHistory)
        .where(inArray(subscriptionHistory.organisationId, createdOrgIds));
      await db
        .delete(organisationSubscriptions)
        .where(inArray(organisationSubscriptions.organisationId, createdOrgIds));
      await db
        .delete(organisations)
        .where(inArray(organisations.id, createdOrgIds));
    }
  });

  it('defines plan feature defaults and safely merges legacy partial JSON', () => {
    assert.equal(SUBSCRIPTION_PLAN_CATALOG.starter.features.financialReports, false);
    assert.equal(SUBSCRIPTION_PLAN_CATALOG.starter.features.assetIntelligence, false);
    assert.equal(SUBSCRIPTION_PLAN_CATALOG.starter.features.advancedReports, false);
    assert.equal(SUBSCRIPTION_PLAN_CATALOG.starter.features.apiAccess, false);

    assert.equal(SUBSCRIPTION_PLAN_CATALOG.professional.features.financialReports, true);
    assert.equal(SUBSCRIPTION_PLAN_CATALOG.professional.features.assetIntelligence, true);
    assert.equal(SUBSCRIPTION_PLAN_CATALOG.professional.features.advancedReports, true);
    assert.equal(SUBSCRIPTION_PLAN_CATALOG.professional.features.apiAccess, false);

    assert.equal(SUBSCRIPTION_PLAN_CATALOG.enterprise.features.apiAccess, true);

    const legacyMerged = mergeSubscriptionPlanFeatures(
      'enterprise',
      JSON.stringify({ offlineSync: false })
    );
    assert.equal(legacyMerged.offlineSync, false);
    assert.equal(legacyMerged.apiAccess, true);
    assert.equal(legacyMerged.advancedReports, true);
  });

  it('enforces 403 "Not included in your plan" for finance, offline sync, advanced reports, AI insights, and API access', async () => {
    let activePlan = 'starter';
    let featureOverrides: Partial<SubscriptionPlanFeatures> = {};

    const resolver = async (_orgId: number, fallbackPlanCode?: string | null) => {
      const def = getSubscriptionPlanDefinition(fallbackPlanCode || activePlan);
      return {
        planCode: def.code,
        planName: def.label,
        features: { ...def.features, ...featureOverrides },
      };
    };
    const featureGuard = createRequirePlanFeature(resolver);
    const { auth, org } = makeTestAuth(() => ({ id: 99901, plan: activePlan }));

    const financeRouter = createFinanceRouter({
      requireAuthMiddleware: auth,
      requireOrgContextMiddleware: org,
      requirePlanFeatureMiddleware: featureGuard,
      getFinanceSnapshot: async () => ({
        assetsList: [],
        categoriesList: [],
        branchesList: [],
        departmentsList: [],
        financialsList: [],
        transactionsList: [],
        depreciationList: [],
        suppliersList: [],
        warrantiesList: [],
        claimsList: [],
        contractsList: [],
        policiesList: [],
        workOrdersList: [],
        faultsList: [],
        schedulesList: [],
      }),
      recordAuditLog: async () => ({} as any),
    });

    const offlineRouter = createOfflineRouter({
      requireAuthMiddleware: auth,
      requireOrgContextMiddleware: org,
      requirePlanFeatureMiddleware: featureGuard,
      getOfflineBundleData: async () => ({
        assets: [],
        workOrders: [],
        faults: [],
        assignments: [],
        spareParts: [],
        auditCampaigns: [],
        structure: { branches: [], buildings: [], departments: [] },
        categories: [],
      }),
      processOfflineOperation: async ({ op }) => ({
        operationId: op.operationId,
        status: 'applied',
        message: 'ok',
      }),
      recordAuditLog: async () => ({} as any),
      recordBackgroundJob: async () => ({} as any),
    });

    const maintenanceRouter = createMaintenanceRouter({
      requireAuthMiddleware: auth,
      requireOrgContextMiddleware: org,
      requirePlanFeatureMiddleware: featureGuard,
      getMaintenanceReportsData: async () => ({
        assetsList: [],
        schedulesList: [],
        faultsList: [],
        workOrdersList: [],
        partsList: [],
        membersList: [],
      }),
      recordAuditLog: async () => ({} as any),
    });

    const srv = await startServer((app) => {
      app.use('/api/finance', financeRouter);
      app.use('/api/offline', offlineRouter);
      app.use('/api/maintenance', maintenanceRouter);
      app.get('/api/v1/test-api-access', auth, org, featureGuard('apiAccess'), (_req, res) => {
        res.json({ ok: true });
      });
    });

    try {
      // 1. Finance routes blocked on Starter
      activePlan = 'starter';
      featureOverrides = {};
      for (const path of ['/api/finance/overview', '/api/finance/reports']) {
        const res = await reqJson(srv.baseUrl, path);
        assert.equal(res.status, 403, `expected 403 on ${path}`);
        assert.equal(res.data.code, 'PLAN_FEATURE_NOT_INCLUDED');
        assert.match(String(res.data.error), /Not included in your plan/i);
      }
      const finExport = await reqJson(srv.baseUrl, '/api/finance/reports/audit-export', {
        method: 'POST',
        body: { format: 'csv', reportType: 'valuation', rowCount: 0 },
      });
      assert.equal(finExport.status, 403);
      assert.match(String(finExport.data.error), /Not included in your plan/i);

      // Allowed on Professional
      activePlan = 'professional';
      const finOk = await reqJson(srv.baseUrl, '/api/finance/overview');
      assert.equal(finOk.status, 200);

      // 2. AI insights (asset intelligence) blocked on Starter, allowed on Professional
      activePlan = 'starter';
      const aiBlocked = await reqJson(srv.baseUrl, '/api/finance/intelligence');
      assert.equal(aiBlocked.status, 403);
      assert.equal(aiBlocked.data.feature, 'assetIntelligence');
      assert.match(String(aiBlocked.data.error), /Not included in your plan/i);

      activePlan = 'professional';
      const aiOk = await reqJson(srv.baseUrl, '/api/finance/intelligence');
      assert.equal(aiOk.status, 200);

      // 3. Advanced reports blocked when advancedReports is false, allowed when true
      activePlan = 'starter';
      const maintRepBlocked = await reqJson(srv.baseUrl, '/api/maintenance/reports');
      assert.equal(maintRepBlocked.status, 403);
      assert.equal(maintRepBlocked.data.feature, 'advancedReports');
      assert.match(String(maintRepBlocked.data.error), /Not included in your plan/i);

      activePlan = 'professional';
      const maintRepOk = await reqJson(srv.baseUrl, '/api/maintenance/reports');
      assert.equal(maintRepOk.status, 200);
      const finRepOk = await reqJson(srv.baseUrl, '/api/finance/reports');
      assert.equal(finRepOk.status, 200);

      // Even if financialReports is true, disabling advancedReports blocks /api/finance/reports
      featureOverrides = { advancedReports: false };
      const finRepFlagBlocked = await reqJson(srv.baseUrl, '/api/finance/reports');
      assert.equal(finRepFlagBlocked.status, 403);
      assert.equal(finRepFlagBlocked.data.feature, 'advancedReports');
      assert.match(String(finRepFlagBlocked.data.error), /Not included in your plan/i);

      // 4. Offline sync routes blocked when offlineSync is false, allowed when true
      featureOverrides = { offlineSync: false };
      for (const reqCfg of [
        { path: '/api/offline/bundle', method: 'GET' },
        { path: '/api/offline/status', method: 'GET' },
        {
          path: '/api/offline/sync',
          method: 'POST',
          body: { operations: [] },
        },
        {
          path: '/api/offline/conflicts/resolve',
          method: 'POST',
          body: {
            operationId: 'op-1',
            operationType: 'fault_report',
            resolution: 'keep_server',
          },
        },
      ]) {
        const res = await reqJson(srv.baseUrl, reqCfg.path, reqCfg);
        assert.equal(res.status, 403, `expected 403 on ${reqCfg.path}`);
        assert.equal(res.data.feature, 'offlineSync');
        assert.match(String(res.data.error), /Not included in your plan/i);
      }

      featureOverrides = { offlineSync: true };
      const bundleOk = await reqJson(srv.baseUrl, '/api/offline/bundle');
      assert.equal(bundleOk.status, 200);

      // 5. API access blocked on Starter & Professional, allowed on Enterprise
      featureOverrides = {};
      for (const plan of ['starter', 'professional']) {
        activePlan = plan;
        const apiBlocked = await reqJson(srv.baseUrl, '/api/v1/test-api-access');
        assert.equal(apiBlocked.status, 403, `expected 403 on ${plan}`);
        assert.equal(apiBlocked.data.feature, 'apiAccess');
        assert.match(String(apiBlocked.data.error), /Not included in your plan/i);
      }

      activePlan = 'enterprise';
      const apiOk = await reqJson(srv.baseUrl, '/api/v1/test-api-access');
      assert.equal(apiOk.status, 200);
    } finally {
      await srv.close();
    }
  });

  it('enforces live DB plan entitlements through requirePlanFeature', async (t) => {
    if (!hasDb) {
      t.skip('SQL_HOST/DATABASE_URL not configured');
      return;
    }

    const suffix = Date.now().toString(36);
    const [starterOrg] = await db
      .insert(organisations)
      .values({
        name: `Feature Starter ${suffix}`,
        slug: `feature-starter-${suffix}`,
        type: 'company',
        currency: 'USD',
        assetIdPrefix: 'FST',
        subscriptionPlan: 'starter',
        status: 'active',
      })
      .returning();
    createdOrgIds.push(starterOrg.id);
    await ensureOrganisationSubscription(starterOrg.id, {
      planCode: 'starter',
      initialStatus: 'active',
    });

    const [entOrg] = await db
      .insert(organisations)
      .values({
        name: `Feature Enterprise ${suffix}`,
        slug: `feature-enterprise-${suffix}`,
        type: 'company',
        currency: 'USD',
        assetIdPrefix: 'FEN',
        subscriptionPlan: 'enterprise',
        status: 'active',
      })
      .returning();
    createdOrgIds.push(entOrg.id);
    await ensureOrganisationSubscription(entOrg.id, {
      planCode: 'enterprise',
      initialStatus: 'active',
    });

    const starterResolved = await resolveOrganisationPlanFeatures(starterOrg.id);
    assert.equal(starterResolved.planCode, 'starter');
    assert.equal(starterResolved.features.financialReports, false);
    assert.equal(starterResolved.features.assetIntelligence, false);
    assert.equal(starterResolved.features.advancedReports, false);
    assert.equal(starterResolved.features.apiAccess, false);

    const entResolved = await resolveOrganisationPlanFeatures(entOrg.id);
    assert.equal(entResolved.planCode, 'enterprise');
    assert.equal(entResolved.features.apiAccess, true);

    let current = { id: starterOrg.id, plan: 'starter' };
    const { auth, org } = makeTestAuth(() => current);
    const srv = await startServer((app) => {
      const features: PlanFeatureKey[] = [
        'financialReports',
        'assetIntelligence',
        'advancedReports',
        'apiAccess',
      ];
      for (const f of features) {
        app.get(`/check/${f}`, auth, org, requirePlanFeature(f), (_req, res) => {
          res.json({ allowed: true, feature: f });
        });
      }
    });

    try {
      for (const f of ['financialReports', 'assetIntelligence', 'advancedReports', 'apiAccess']) {
        current = { id: starterOrg.id, plan: 'starter' };
        const blocked = await reqJson(srv.baseUrl, `/check/${f}`);
        assert.equal(blocked.status, 403);
        assert.match(String(blocked.data.error), /Not included in your plan/i);

        current = { id: entOrg.id, plan: 'enterprise' };
        const allowed = await reqJson(srv.baseUrl, `/check/${f}`);
        assert.equal(allowed.status, 200);
        assert.equal(allowed.data.allowed, true);
      }
    } finally {
      await srv.close();
    }
  });

  it('backfills missing subscriptions without altering existing rows and auto-creates inside enforceSubscriptionQuotaInTx', async (t) => {
    if (!hasDb) {
      t.skip('SQL_HOST/DATABASE_URL not configured');
      return;
    }

    const suffix = Date.now().toString(36);
    const [missingOrg] = await db
      .insert(organisations)
      .values({
        name: `Backfill Missing ${suffix}`,
        slug: `backfill-missing-${suffix}`,
        type: 'company',
        currency: 'USD',
        assetIdPrefix: 'BFM',
        subscriptionPlan: 'custom_legacy',
        status: 'active',
      })
      .returning();
    createdOrgIds.push(missingOrg.id);

    const [existingOrg] = await db
      .insert(organisations)
      .values({
        name: `Backfill Existing ${suffix}`,
        slug: `backfill-existing-${suffix}`,
        type: 'company',
        currency: 'USD',
        assetIdPrefix: 'BFE',
        subscriptionPlan: 'enterprise',
        status: 'active',
      })
      .returning();
    createdOrgIds.push(existingOrg.id);

    await ensureOrganisationSubscription(existingOrg.id, {
      planCode: 'enterprise',
      initialStatus: 'active',
    });
    await db
      .update(organisationSubscriptions)
      .set({ customMaxAssets: 999 })
      .where(eq(organisationSubscriptions.organisationId, existingOrg.id));

    const result = await backfillMissingOrganisationSubscriptions({
      defaultPlanCode: 'professional',
      defaultStatus: 'trial',
    });
    assert.ok(result.createdOrganisationIds.includes(missingOrg.id));
    assert.ok(!result.createdOrganisationIds.includes(existingOrg.id));

    const [createdSub] = await db
      .select()
      .from(organisationSubscriptions)
      .where(eq(organisationSubscriptions.organisationId, missingOrg.id));
    assert.ok(createdSub);
    assert.equal(createdSub.planCode, 'professional');
    assert.equal(createdSub.status, 'trial');

    const [existingSub] = await db
      .select()
      .from(organisationSubscriptions)
      .where(eq(organisationSubscriptions.organisationId, existingOrg.id));
    assert.equal(existingSub.planCode, 'enterprise');
    assert.equal(existingSub.status, 'active');
    assert.equal(existingSub.customMaxAssets, 999);

    const histRows = await db
      .select()
      .from(subscriptionHistory)
      .where(eq(subscriptionHistory.organisationId, missingOrg.id));
    assert.ok(histRows.some((h) => h.eventType === 'subscription_backfilled'));

    // Re-running is idempotent
    const secondRun = await backfillMissingOrganisationSubscriptions({
      defaultPlanCode: 'professional',
      defaultStatus: 'trial',
    });
    assert.ok(!secondRun.createdOrganisationIds.includes(missingOrg.id));

    // Delete subscription and confirm enforceSubscriptionQuotaInTx creates it automatically
    await db
      .delete(organisationSubscriptions)
      .where(eq(organisationSubscriptions.organisationId, missingOrg.id));

    const quotaState = await db.transaction(async (tx) => {
      return enforceSubscriptionQuotaInTx(tx, {
        organisationId: missingOrg.id,
        resource: 'asset',
      });
    });
    assert.equal(quotaState.planCode, 'professional');

    const [recreatedSub] = await db
      .select()
      .from(organisationSubscriptions)
      .where(eq(organisationSubscriptions.organisationId, missingOrg.id));
    assert.ok(recreatedSub);
    assert.equal(recreatedSub.planCode, 'professional');
  });
});
