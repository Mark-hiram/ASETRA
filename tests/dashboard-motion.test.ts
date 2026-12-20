import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MotionConfig } from 'motion/react';
import {
  computeAnimatedCounterValue,
  computeRowChangeIds,
  easeOutCubic,
  formatCounterValue,
  getEntranceTiming,
  hasDashboardEntered,
  isUrgentStatusLabel,
  markDashboardEntered,
  resetDashboardEntranceCache,
  shouldAnimateDashboard,
  shouldAnimateRow,
} from '../src/lib/dashboardMotion';
import {
  AnimatedNumber,
  AnimatedProgressBar,
  DashboardEntranceCard,
  HeaderCircuitBand,
  LiveStatusDot,
  SkeletonShimmer,
} from '../src/components/DashboardMotionPrimitives';
import {
  AnimatedPlanDonut,
  CategoryBarChart,
  StatusDonutChart,
} from '../src/components/DashboardMotionCharts';
import { PlatformDashboardHome } from '../src/components/platform/PlatformDashboardHome';
import type {
  PlatformOrganisationSummary,
  PlatformOverviewPayload,
} from '../src/types/client';

function makeOverview(
  overrides: Partial<PlatformOverviewPayload> = {}
): PlatformOverviewPayload {
  return {
    stats: {
      totalOrganisations: 12,
      activeOrganisations: 10,
      suspendedOrganisations: 2,
      onboardingOrganisations: 1,
      totalUsers: 1250,
      totalAssets: 4820,
      assetsAddedThisMonth: 145,
      totalWorkOrders: 39,
      totalOfflineSyncOps: 18,
      planBreakdown: { starter: 5, professional: 4, enterprise: 3 },
    },
    health: {
      databaseStatus: 'healthy',
      databaseLatencyMs: 14,
      firebaseAdminConfigured: true,
      firebaseTokenRevocationChecked: true,
      revocationCheckWarningInProduction: false,
      environment: 'test',
      backups: {
        configured: true,
        statusLabel: 'Configured',
        lastBackupAt: '2026-12-20T06:00:00.000Z',
      },
      serverTimestamp: '2026-12-20T08:00:00.000Z',
      nodeVersion: 'v22.0.0',
    },
    apiTelemetry: {
      startedAt: '2026-12-20T00:00:00.000Z',
      uptimeSeconds: 28800,
      totalRequests: 1500,
      status2xx: 1495,
      status4xx: 5,
      status5xx: 0,
      avgLatencyMs: 42,
      maxLatencyMs: 110,
      availabilityPercent: 100,
      recentErrors: [],
    },
    settings: {
      id: 1,
      settingKey: 'default',
      maintenanceMode: false,
      allowPublicOrgRegistration: true,
      defaultSubscriptionPlan: 'starter',
      supportEmail: 'support@example.com',
      platformNotice: '',
      webhookUrl: '',
      updatedAt: '2026-12-20T00:00:00.000Z',
    },
    recentJobs: [
      {
        id: 1,
        organisationId: null,
        jobType: 'depreciation-rollup',
        status: 'completed',
        itemsProcessed: 120,
        summary: 'OK',
        triggeredByName: 'system',
        durationMs: 2000,
        createdAt: '2026-12-20T05:00:00.000Z',
      },
    ],
    recoveryStatus: {
      recoveryEmailConfigured: true,
      recoveryCodeConfigured: true,
      bootstrapEmailConfigured: true,
    },
    ...overrides,
  };
}

function makeOrgSummary(id: number, overrides: Partial<PlatformOrganisationSummary> = {}): PlatformOrganisationSummary {
  return {
    organisation: {
      id,
      name: `Org ${id}`,
      slug: `org-${id}`,
      type: 'corporate',
      registrationNumber: `REG-${id}`,
      email: `org${id}@example.com`,
      phone: '+254700000000',
      address: 'Nairobi',
      country: 'KE',
      currency: 'USD',
      assetIdPrefix: `O${id}`,
      subscriptionPlan: 'starter',
      status: 'active',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-12-20T00:00:00.000Z',
      ...(overrides.organisation ?? {}),
    },
    membersCount: overrides.membersCount ?? 8,
    assetsCount: overrides.assetsCount ?? 450,
    branchesCount: overrides.branchesCount ?? 1,
    openWorkOrdersCount: overrides.openWorkOrdersCount ?? 2,
    totalAssetValue: overrides.totalAssetValue ?? 125000.5,
    lastActivityAt: overrides.lastActivityAt ?? '2026-12-20T07:00:00.000Z',
  };
}

const noop = () => {};
const noopAsyncTrue = async () => true;
const noopAsyncVoid = async () => {};

describe('dashboardMotion pure helpers', () => {
  beforeEach(() => {
    resetDashboardEntranceCache();
  });

  it('easeOutCubic starts at 0, slows down, and ends at 1', () => {
    assert.equal(easeOutCubic(-0.2), 0);
    assert.equal(easeOutCubic(0), 0);
    assert.ok(easeOutCubic(0.5) > 0.8);
    assert.equal(easeOutCubic(1), 1);
    assert.equal(easeOutCubic(1.5), 1);
  });

  it('computeAnimatedCounterValue starts at 0 and ends on the exact final value', () => {
    // Integers
    assert.equal(computeAnimatedCounterValue(4820, 0), 0);
    const midInt = computeAnimatedCounterValue(4820, 0.5);
    assert.ok(midInt > 0 && midInt < 4820);
    assert.equal(computeAnimatedCounterValue(4820, 1), 4820);

    // Decimals
    assert.equal(computeAnimatedCounterValue(12345.67, 0), 0);
    assert.equal(computeAnimatedCounterValue(12345.67, 1), 12345.67);

    // Zero & non-finite
    assert.equal(computeAnimatedCounterValue(0, 0.4), 0);
    assert.equal(computeAnimatedCounterValue(Number.NaN, 0.5), 0);
  });

  it('formatCounterValue uses locale grouping and custom formatters', () => {
    assert.equal(formatCounterValue(1250, 1250), '1,250');
    assert.equal(formatCounterValue(-0, 0), '0');
    assert.equal(
      formatCounterValue(1234.5, 1234.5, (n) => `$${n.toFixed(2)}`),
      '$1234.50'
    );
  });

  it('shouldAnimateDashboard blocks replay on refetch, loading, and reduced motion', () => {
    assert.equal(
      shouldAnimateDashboard({
        prefersReducedMotion: false,
        hasEnteredOnce: false,
        isLoading: false,
      }),
      true
    );
    assert.equal(
      shouldAnimateDashboard({
        prefersReducedMotion: true,
        hasEnteredOnce: false,
        isLoading: false,
      }),
      false
    );
    assert.equal(
      shouldAnimateDashboard({
        prefersReducedMotion: false,
        hasEnteredOnce: true,
        isLoading: false,
      }),
      false
    );
    assert.equal(
      shouldAnimateDashboard({
        prefersReducedMotion: false,
        hasEnteredOnce: false,
        isLoading: true,
      }),
      false
    );

    assert.equal(hasDashboardEntered('platform-dashboard'), false);
    markDashboardEntered('platform-dashboard');
    assert.equal(hasDashboardEntered('platform-dashboard'), true);
    resetDashboardEntranceCache();
    assert.equal(hasDashboardEntered('platform-dashboard'), false);
  });

  it('shouldAnimateRow caps animation at 10 desktop / 6 mobile rows and page 1 only', () => {
    const desktopTiming = getEntranceTiming(false);
    assert.equal(desktopTiming.maxRows, 10);
    assert.equal(desktopTiming.stagger, 0.06);

    const mobileTiming = getEntranceTiming(true);
    assert.equal(mobileTiming.maxRows, 6);
    assert.ok(mobileTiming.duration < desktopTiming.duration);

    assert.equal(shouldAnimateRow(0, { enabled: true, isMobile: false, page: 1 }), true);
    assert.equal(shouldAnimateRow(9, { enabled: true, isMobile: false, page: 1 }), true);
    assert.equal(shouldAnimateRow(10, { enabled: true, isMobile: false, page: 1 }), false);
    assert.equal(shouldAnimateRow(0, { enabled: true, isMobile: false, page: 2 }), false);

    assert.equal(shouldAnimateRow(5, { enabled: true, isMobile: true, page: 1 }), true);
    assert.equal(shouldAnimateRow(6, { enabled: true, isMobile: true, page: 1 }), false);
    assert.equal(shouldAnimateRow(0, { enabled: false, isMobile: false, page: 1 }), false);
  });

  it('computeRowChangeIds returns empty on first snapshot and flags added/changed rows on refetch', () => {
    const initial = computeRowChangeIds(new Map(), [
      { id: 1, fingerprint: 'a|1' },
      { id: 2, fingerprint: 'b|2' },
    ]);
    assert.equal(initial.size, 0);

    const prev = new Map<string | number, string>([
      [1, 'a|1'],
      [2, 'b|2'],
    ]);
    const next = computeRowChangeIds(prev, [
      { id: 1, fingerprint: 'a|1' }, // unchanged
      { id: 2, fingerprint: 'b|3' }, // modified
      { id: 3, fingerprint: 'c|1' }, // added
    ]);
    assert.equal(next.has(1), false);
    assert.equal(next.has(2), true);
    assert.equal(next.has(3), true);
  });

  it('isUrgentStatusLabel detects overdue, pending, and failed statuses', () => {
    assert.equal(isUrgentStatusLabel('Overdue'), true);
    assert.equal(isUrgentStatusLabel('Pending Approval'), true);
    assert.equal(isUrgentStatusLabel('backup-job (failed)'), true);
    assert.equal(isUrgentStatusLabel('Healthy'), false);
    assert.equal(isUrgentStatusLabel('Active'), false);
    assert.equal(isUrgentStatusLabel('Completed'), false);
  });
});

describe('Dashboard animation components SSR rendering', () => {
  beforeEach(() => {
    resetDashboardEntranceCache();
  });

  it('renders final values immediately under reduced motion and while loading', () => {
    const alwaysReducedHtml = renderToStaticMarkup(
      React.createElement(
        MotionConfig,
        { reducedMotion: 'always' },
        React.createElement(AnimatedNumber, {
          value: 4820,
          counterKey: 'test:reduced-always',
        })
      )
    );
    assert.ok(alwaysReducedHtml.includes('4,820'));

    const reducedHtml = renderToStaticMarkup(
      React.createElement(
        MotionConfig,
        { reducedMotion: 'user' },
        React.createElement(AnimatedNumber, {
          value: 4820,
          counterKey: 'test:reduced-user',
        })
      )
    );
    assert.ok(reducedHtml.includes('4,820'));

    const loadingHtml = renderToStaticMarkup(
      React.createElement(AnimatedNumber, {
        value: 950,
        counterKey: 'test:loading',
        loading: true,
      })
    );
    assert.ok(loadingHtml.includes('950'));
  });

  it('renders primitives and charts cleanly without throwing', () => {
    const html = renderToStaticMarkup(
      React.createElement(
        MotionConfig,
        { reducedMotion: 'user' },
        React.createElement(
          'div',
          null,
          React.createElement(SkeletonShimmer, { dark: true, className: 'h-4 w-20' }),
          React.createElement(LiveStatusDot, { tone: 'emerald', mode: 'heartbeat' }),
          React.createElement(AnimatedProgressBar, { pct: 88, tone: 'amber', limitAlert: true }),
          React.createElement(HeaderCircuitBand, null),
          React.createElement(DashboardEntranceCard, {
            index: 0,
            enabled: false,
            dark: true,
            children: 'Card Content',
          }),
          React.createElement(CategoryBarChart, {
            items: [{ id: 1, name: 'Laptops', code: 'LAP', count: 12, value: 18000 }],
            totalAssets: 20,
            currency: 'USD',
            formatMoney: (n, c) => `${c} ${n}`,
          }),
          React.createElement(StatusDonutChart, {
            entries: [['active', 15], ['maintenance', 5]],
            labelMap: new Map([['active', 'Active'], ['maintenance', 'Maintenance']]),
            total: 20,
          }),
          React.createElement(AnimatedPlanDonut, {
            planBreakdown: { starter: 5, professional: 4, enterprise: 3 },
            totalOrganisations: 12,
          })
        )
      )
    );
    assert.ok(html.includes('Card Content'));
    assert.ok(html.includes('Laptops'));
    assert.ok(html.includes('Starter'));
    assert.ok(html.includes('Enterprise'));
  });

  it('PlatformDashboardHome renders cleanly with empty data', () => {
    const html = renderToStaticMarkup(
      React.createElement(
        MotionConfig,
        { reducedMotion: 'user' },
        React.createElement(PlatformDashboardHome, {
          overview: null,
          organisations: [],
          recentAuditLogs: [],
          supportSessions: [],
          activeSupportInspection: null,
          loadingOverview: false,
          loadingOrganisations: false,
          loadingAuditLogs: false,
          loadingSupportSessions: false,
          overviewError: null,
          organisationsError: null,
          auditLogsError: null,
          supportSessionsError: null,
          onRetryCore: noop,
          onRetryAuditLogs: noop,
          onNavigateSection: noop,
          onSaveOrgGovernance: noopAsyncTrue,
          onUpdatePlan: noopAsyncVoid,
          onInspectSupportSession: noopAsyncTrue,
          onEndSupportSession: noopAsyncTrue,
          onClearSupportInspection: noop,
        })
      )
    );
    assert.ok(html.includes('No platform summary telemetry returned.'));
    assert.ok(html.includes('No organisations have been created yet.'));
    assert.ok(html.includes('No platform audit log entries recorded yet.'));
  });

  it('PlatformDashboardHome renders cleanly with error states', () => {
    const html = renderToStaticMarkup(
      React.createElement(
        MotionConfig,
        { reducedMotion: 'user' },
        React.createElement(PlatformDashboardHome, {
          overview: null,
          organisations: [],
          recentAuditLogs: [],
          supportSessions: [],
          activeSupportInspection: null,
          loadingOverview: false,
          loadingOrganisations: false,
          loadingAuditLogs: false,
          loadingSupportSessions: false,
          overviewError: 'Overview unavailable',
          organisationsError: 'Organisations load failed',
          auditLogsError: 'Audit logs failed',
          supportSessionsError: 'Support sessions failed',
          onRetryCore: noop,
          onRetryAuditLogs: noop,
          onNavigateSection: noop,
          onSaveOrgGovernance: noopAsyncTrue,
          onUpdatePlan: noopAsyncVoid,
          onInspectSupportSession: noopAsyncTrue,
          onEndSupportSession: noopAsyncTrue,
          onClearSupportInspection: noop,
        })
      )
    );
    assert.ok(html.includes('Overview unavailable'));
    assert.ok(html.includes('Organisations load failed'));
    assert.ok(html.includes('Audit logs failed'));
    assert.ok(html.includes('Support sessions failed'));
  });

  it('PlatformDashboardHome renders skeleton shimmers while loading', () => {
    const html = renderToStaticMarkup(
      React.createElement(
        MotionConfig,
        { reducedMotion: 'user' },
        React.createElement(PlatformDashboardHome, {
          overview: null,
          organisations: [],
          recentAuditLogs: [],
          supportSessions: [],
          activeSupportInspection: null,
          loadingOverview: true,
          loadingOrganisations: true,
          loadingAuditLogs: true,
          loadingSupportSessions: true,
          overviewError: null,
          organisationsError: null,
          auditLogsError: null,
          supportSessionsError: null,
          onRetryCore: noop,
          onRetryAuditLogs: noop,
          onNavigateSection: noop,
          onSaveOrgGovernance: noopAsyncTrue,
          onUpdatePlan: noopAsyncVoid,
          onInspectSupportSession: noopAsyncTrue,
          onEndSupportSession: noopAsyncTrue,
          onClearSupportInspection: noop,
        })
      )
    );
    assert.ok(html.includes('aria-busy="true"'));
    assert.ok(html.includes('asetra-shimmer-dark'));
  });

  it('PlatformDashboardHome renders exact metrics, near-limit bars, and live status dots under reduced motion', () => {
    const overview = makeOverview();
    const orgs = [makeOrgSummary(1, { assetsCount: 475, membersCount: 9 })];
    const html = renderToStaticMarkup(
      React.createElement(
        MotionConfig,
        { reducedMotion: 'user' },
        React.createElement(PlatformDashboardHome, {
          overview,
          organisations: orgs,
          recentAuditLogs: [
            {
              id: 1,
              actorUserId: 1,
              actorEmail: 'admin@example.com',
              action: 'org.plan.updated',
              targetOrganisationId: 1,
              targetEntityType: 'organisation',
              targetEntityId: '1',
              reason: 'Upgrade test',
              summary: 'Changed plan',
              createdAt: '2026-12-20T07:30:00.000Z',
            },
          ],
          supportSessions: [],
          activeSupportInspection: null,
          loadingOverview: false,
          loadingOrganisations: false,
          loadingAuditLogs: false,
          loadingSupportSessions: false,
          overviewError: null,
          organisationsError: null,
          auditLogsError: null,
          supportSessionsError: null,
          onRetryCore: noop,
          onRetryAuditLogs: noop,
          onNavigateSection: noop,
          onSaveOrgGovernance: noopAsyncTrue,
          onUpdatePlan: noopAsyncVoid,
          onInspectSupportSession: noopAsyncTrue,
          onEndSupportSession: noopAsyncTrue,
          onClearSupportInspection: noop,
        })
      )
    );
    assert.ok(html.includes('12'));
    assert.ok(html.includes('1,250'));
    assert.ok(html.includes('4,820'));
    assert.ok(html.includes('145'));
    assert.ok(html.includes('475/500 (95%)'));
    assert.ok(html.includes('Healthy'));
    assert.ok(html.includes('100% availability'));
    assert.ok(html.includes('org.plan.updated'));
  });
});
