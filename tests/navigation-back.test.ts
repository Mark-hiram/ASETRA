import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  PARENT_ROUTE_MAP,
  ROUTE_LABELS,
  isRoutePermitted,
  resolveBackDestination,
  resolveFallbackParentRoute,
  resolvePlatformBackSection,
} from '../src/lib/navigation.ts';
import type { ActiveRoute } from '../src/lib/navigation.ts';
import type { PlatformCommandSection } from '../src/types/client.ts';

describe('ASETRA Back Navigation & Role-Safe History Resolution', () => {
  it('defines dashboard as root with no parent destination', () => {
    assert.equal(PARENT_ROUTE_MAP.dashboard, null);
    assert.equal(ROUTE_LABELS.dashboard, 'Dashboard');
  });

  it('returns to the previous meaningful page from history stack', () => {
    const history: ActiveRoute[] = ['dashboard', 'assets', 'faults'];

    const step1 = resolveBackDestination('work_orders', history, 'organisation_admin', false);
    assert.equal(step1.target, 'faults');
    assert.deepEqual(step1.remainingHistory, ['dashboard', 'assets']);

    const step2 = resolveBackDestination(
      step1.target,
      step1.remainingHistory,
      'organisation_admin',
      false
    );
    assert.equal(step2.target, 'assets');
    assert.deepEqual(step2.remainingHistory, ['dashboard']);

    const step3 = resolveBackDestination(
      step2.target,
      step2.remainingHistory,
      'organisation_admin',
      false
    );
    assert.equal(step3.target, 'dashboard');
    assert.deepEqual(step3.remainingHistory, []);
  });

  it('falls back to the appropriate parent page when browser history is unavailable', () => {
    assert.equal(
      resolveBackDestination('work_orders', [], 'organisation_admin', false).target,
      'maintenance'
    );
    assert.equal(
      resolveBackDestination('faults', [], 'organisation_admin', false).target,
      'maintenance'
    );
    assert.equal(
      resolveBackDestination('handovers', [], 'asset_manager', false).target,
      'assignments'
    );
    assert.equal(
      resolveBackDestination('physical_verify', [], 'auditor', false).target,
      'audit_campaigns'
    );
    assert.equal(
      resolveBackDestination('finance_valuation', [], 'management', false).target,
      'finance_overview'
    );
    assert.equal(
      resolveBackDestination('assets', [], 'staff_member', false).target,
      'dashboard'
    );
  });

  it('enforces user role permissions across fallback parents and stale history', () => {
    // Staff member can view fault reports, but cannot view maintenance overview
    assert.equal(isRoutePermitted('faults', 'staff_member', false), true);
    assert.equal(isRoutePermitted('maintenance', 'staff_member', false), false);

    // Fallback from faults skips unauthorized maintenance and returns to dashboard
    assert.equal(resolveFallbackParentRoute('faults', 'staff_member', false), 'dashboard');

    // Technician can access audits/verification & maintenance, but not financial pages or accountability reports
    assert.equal(isRoutePermitted('physical_verify', 'technician', false), true);
    assert.equal(isRoutePermitted('finance_overview', 'technician', false), false);
    assert.equal(isRoutePermitted('accountability_reports', 'technician', false), false);

    // Stale history containing restricted routes is skipped safely for staff_member and technician
    const staleHistory: ActiveRoute[] = ['dashboard', 'finance_overview', 'platform_admin'];
    const staffBack = resolveBackDestination('assets', staleHistory, 'staff_member', false);
    assert.equal(staffBack.target, 'dashboard');
    assert.deepEqual(staffBack.remainingHistory, []);

    const techBack = resolveBackDestination('work_orders', ['maintenance', 'finance_valuation'], 'technician', false);
    assert.equal(techBack.target, 'maintenance');
    assert.deepEqual(techBack.remainingHistory, []);

    // Department head and auditor fallbacks resolve properly
    assert.equal(resolveFallbackParentRoute('finance_reports', 'department_head', false), 'finance_overview');
    assert.equal(resolveFallbackParentRoute('audit_findings', 'auditor', false), 'audit_campaigns');

    // Platform super admin can still return to platform_admin if visited previously
    const superBack = resolveBackDestination('assets', ['platform_admin'], 'organisation_admin', true);
    assert.equal(superBack.target, 'platform_admin');
  });

  it('resolves Platform Command Centre section history and defaults to overview', () => {
    const history: PlatformCommandSection[] = ['overview', 'organisations'];
    const back1 = resolvePlatformBackSection('security', history);
    assert.equal(back1.target, 'organisations');
    assert.deepEqual(back1.remainingHistory, ['overview']);

    const back2 = resolvePlatformBackSection(back1.target, back1.remainingHistory);
    assert.equal(back2.target, 'overview');
    assert.deepEqual(back2.remainingHistory, []);

    const directFallback = resolvePlatformBackSection('infrastructure', []);
    assert.equal(directFallback.target, 'overview');
  });
});
