import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MotionConfig } from 'motion/react';
import { apiRequest } from '../src/lib/api';
import { PlatformDashboardHome } from '../src/components/platform/PlatformDashboardHome';
import type { PlatformOverviewPayload } from '../src/types/client';

function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectSourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function makeOverview(pendingUpgradeRequests: number): PlatformOverviewPayload {
  return {
    stats: {
      totalOrganisations: 2,
      activeOrganisations: 2,
      suspendedOrganisations: 0,
      onboardingOrganisations: 0,
      totalUsers: 5,
      totalAssets: 25,
      assetsAddedThisMonth: 3,
      totalWorkOrders: 1,
      totalOfflineSyncOps: 0,
      pendingUpgradeRequests,
      planBreakdown: { starter: 2, professional: 0, enterprise: 0 },
    },
    health: {
      databaseStatus: 'healthy',
      databaseLatencyMs: 8,
      firebaseAdminConfigured: true,
      firebaseTokenRevocationChecked: true,
      revocationCheckWarningInProduction: false,
      environment: 'test',
      serverTimestamp: '2026-12-20T08:00:00.000Z',
      nodeVersion: 'v22.0.0',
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
    recentJobs: [],
  };
}

describe('Plan upgrade request end-to-end client regressions', () => {
  it('never double-JSON-stringifies body in any apiRequest call across src/', () => {
    const srcDir = path.resolve('src');
    const files = collectSourceFiles(srcDir);
    const offenders: string[] = [];
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      if (/apiRequest[\s\S]{0,450}body\s*:\s*JSON\.stringify\s*\(/.test(content)) {
        offenders.push(path.relative(process.cwd(), file));
      }
    }
    assert.deepEqual(
      offenders,
      [],
      `Found apiRequest calls passing JSON.stringify(body): ${offenders.join(', ')}`
    );
  });

  it('apiRequest throws a clear developer error when body is a string', async () => {
    await assert.rejects(
      () =>
        apiRequest('/api/billing/upgrade-requests', {
          method: 'POST',
          token: 'test-token',
          body: JSON.stringify({ requestedPlanCode: 'professional' }),
        }),
      (err: unknown) =>
        err instanceof TypeError && /string body/i.test(err.message) && /plain object/i.test(err.message)
    );
  });

  it('keeps BillingView upgrade request notes maxLength aligned with server schema (500) and filters plans above current tier', () => {
    const billingSrc = fs.readFileSync(path.resolve('src/components/BillingView.tsx'), 'utf8');
    const match = billingSrc.match(/value=\{requestNotes\}[\s\S]{0,160}maxLength=\{(\d+)\}/);
    assert.ok(match, 'Expected requestNotes textarea maxLength in BillingView.tsx');
    assert.ok(Number(match[1]) <= 500, `Expected maxLength <= 500, got ${match[1]}`);
    assert.ok(
      billingSrc.includes('getSubscriptionPlanRank(p.code) > currentPlanRank'),
      'Expected BillingView to filter upgrade options strictly above the current plan'
    );
  });

  it('apiRequest single-encodes upgrade request payload as valid JSON object', async () => {
    const originalFetch = globalThis.fetch;
    let capturedBody = '';
    let capturedContentType = '';
    let capturedOrgHeader = '';
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      capturedBody = String(init?.body ?? '');
      const headers = (init?.headers ?? {}) as Record<string, string>;
      capturedContentType = headers['Content-Type'] || '';
      capturedOrgHeader = headers['X-Organisation-Id'] || '';
      return new Response(JSON.stringify({ upgradeRequest: { id: 42, status: 'pending' } }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    try {
      const result = await apiRequest<{ upgradeRequest: { id: number; status: string } }>(
        '/api/billing/upgrade-requests',
        {
          method: 'POST',
          token: 'test-token',
          organisationId: 7,
          body: {
            requestedPlanCode: 'professional',
            billingCycle: 'annual',
            notes: 'Growing to 3 branches',
          },
        }
      );
      assert.equal(capturedContentType, 'application/json');
      assert.equal(capturedOrgHeader, '7');
      const parsed = JSON.parse(capturedBody);
      assert.equal(typeof parsed, 'object');
      assert.equal(parsed.requestedPlanCode, 'professional');
      assert.equal(parsed.billingCycle, 'annual');
      assert.equal(parsed.notes, 'Growing to 3 branches');
      assert.equal(result.upgradeRequest.status, 'pending');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('PlatformDashboardHome shows pending upgrade request alert banner when count > 0', () => {
    const noop = () => {};
    const noopTrue = async () => true;
    const noopVoid = async () => {};

    const withPending = renderToStaticMarkup(
      React.createElement(
        MotionConfig,
        { reducedMotion: 'always' },
        React.createElement(PlatformDashboardHome, {
          overview: makeOverview(2),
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
          onSaveOrgGovernance: noopTrue,
          onUpdatePlan: noopVoid,
          onInspectSupportSession: noopTrue,
          onEndSupportSession: noopTrue,
          onClearSupportInspection: noop,
        })
      )
    );
    assert.ok(withPending.includes('2 pending plan upgrade requests'));
    assert.ok(withPending.includes('Review Requests'));

    const withoutPending = renderToStaticMarkup(
      React.createElement(
        MotionConfig,
        { reducedMotion: 'always' },
        React.createElement(PlatformDashboardHome, {
          overview: makeOverview(0),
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
          onSaveOrgGovernance: noopTrue,
          onUpdatePlan: noopVoid,
          onInspectSupportSession: noopTrue,
          onEndSupportSession: noopTrue,
          onClearSupportInspection: noop,
        })
      )
    );
    assert.equal(withoutPending.includes('pending plan upgrade request'), false);
  });
});
