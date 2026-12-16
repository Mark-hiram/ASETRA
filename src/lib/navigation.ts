import { hasPermission } from '../shared/asetra';
import type { PlatformCommandSection } from '../types/client';

export type ActiveRoute =
  | 'dashboard'
  | 'assets'
  | 'verify'
  | 'categories'
  | 'structure'
  | 'team'
  | 'maintenance'
  | 'faults'
  | 'work_orders'
  | 'technicians'
  | 'parts'
  | 'maint_reports'
  | 'assignments'
  | 'handovers'
  | 'transfers'
  | 'physical_verify'
  | 'audit_campaigns'
  | 'audit_findings'
  | 'accountability_reports'
  | 'finance_overview'
  | 'finance_valuation'
  | 'finance_depreciation'
  | 'finance_costs'
  | 'finance_warranties'
  | 'finance_suppliers'
  | 'finance_contracts'
  | 'finance_insurance'
  | 'asset_intelligence'
  | 'finance_reports'
  | 'offline_sync'
  | 'billing'
  | 'platform_admin';

export const ROUTE_LABELS: Record<ActiveRoute, string> = {
  dashboard: 'Dashboard',
  assets: 'Asset Register',
  verify: 'QR Verification',
  categories: 'Asset Categories',
  structure: 'Branches & Departments',
  team: 'Organisation & Team',
  maintenance: 'Preventive Maintenance',
  faults: 'Fault Reports',
  work_orders: 'Work Orders & Repairs',
  technicians: 'Technician Workload',
  parts: 'Spare Parts Inventory',
  maint_reports: 'Maintenance Reports',
  assignments: 'Asset Assignments',
  handovers: 'Handovers & Returns',
  transfers: 'Asset Transfers',
  physical_verify: 'Physical Verification',
  audit_campaigns: 'Audit Campaigns',
  audit_findings: 'Audit Findings',
  accountability_reports: 'Accountability Reports',
  finance_overview: 'Financial Overview',
  finance_valuation: 'Asset Valuation & Approval',
  finance_depreciation: 'Depreciation Register',
  finance_costs: 'Maintenance & Repair Costs',
  finance_warranties: 'Warranties & Claims',
  finance_suppliers: 'Suppliers & Vendors',
  finance_contracts: 'Service Contracts',
  finance_insurance: 'Insurance Coverage',
  asset_intelligence: 'Asset Health Intelligence',
  finance_reports: 'Financial Reports & Exports',
  offline_sync: 'Offline & Sync Center',
  billing: 'Subscription & Billing',
  platform_admin: 'Platform Super Admin',
};

export const PARENT_ROUTE_MAP: Record<ActiveRoute, ActiveRoute | null> = {
  dashboard: null,
  assets: 'dashboard',
  verify: 'dashboard',
  categories: 'dashboard',
  structure: 'dashboard',
  team: 'dashboard',
  maintenance: 'dashboard',
  faults: 'maintenance',
  work_orders: 'maintenance',
  technicians: 'maintenance',
  parts: 'maintenance',
  maint_reports: 'maintenance',
  assignments: 'dashboard',
  handovers: 'assignments',
  transfers: 'dashboard',
  physical_verify: 'audit_campaigns',
  audit_campaigns: 'dashboard',
  audit_findings: 'audit_campaigns',
  accountability_reports: 'audit_campaigns',
  finance_overview: 'dashboard',
  finance_valuation: 'finance_overview',
  finance_depreciation: 'finance_overview',
  finance_costs: 'finance_overview',
  finance_warranties: 'finance_overview',
  finance_suppliers: 'finance_overview',
  finance_contracts: 'finance_overview',
  finance_insurance: 'finance_overview',
  asset_intelligence: 'finance_overview',
  finance_reports: 'finance_overview',
  offline_sync: 'dashboard',
  billing: 'dashboard',
  platform_admin: 'dashboard',
};

export function isRoutePermitted(
  route: ActiveRoute,
  role: string | undefined | null,
  isPlatformSuperAdmin: boolean
): boolean {
  const normalizedRole = role ?? undefined;
  switch (route) {
    case 'dashboard':
    case 'assets':
    case 'verify':
    case 'categories':
    case 'structure':
    case 'team':
    case 'offline_sync':
      return true;
    case 'maintenance':
    case 'work_orders':
      return hasPermission(normalizedRole, 'maintenance:read');
    case 'faults':
      return hasPermission(normalizedRole, 'faults:read');
    case 'technicians':
      return (
        hasPermission(normalizedRole, 'maintenance:read') ||
        hasPermission(normalizedRole, 'faults:manage')
      );
    case 'parts':
      return hasPermission(normalizedRole, 'parts:read');
    case 'maint_reports':
      return hasPermission(normalizedRole, 'reports:maintenance');
    case 'assignments':
    case 'handovers':
      return hasPermission(normalizedRole, 'assignments:read');
    case 'transfers':
      return hasPermission(normalizedRole, 'transfers:read');
    case 'physical_verify':
      return (
        hasPermission(normalizedRole, 'audits:verify') ||
        hasPermission(normalizedRole, 'audits:read')
      );
    case 'audit_campaigns':
    case 'audit_findings':
      return hasPermission(normalizedRole, 'audits:read');
    case 'accountability_reports':
      return hasPermission(normalizedRole, 'reports:accountability');
    case 'finance_overview':
    case 'finance_valuation':
    case 'finance_depreciation':
    case 'finance_costs':
    case 'finance_warranties':
    case 'finance_suppliers':
    case 'finance_contracts':
    case 'finance_insurance':
    case 'asset_intelligence':
      return hasPermission(normalizedRole, 'finance:read');
    case 'finance_reports':
      return hasPermission(normalizedRole, 'reports:financial');
    case 'billing':
      return hasPermission(normalizedRole, 'org:update');
    case 'platform_admin':
      return isPlatformSuperAdmin === true;
    default:
      return false;
  }
}

export function resolveFallbackParentRoute(
  currentRoute: ActiveRoute,
  role: string | undefined | null,
  isPlatformSuperAdmin: boolean
): ActiveRoute {
  let cursor: ActiveRoute | null = PARENT_ROUTE_MAP[currentRoute] ?? null;
  const visited = new Set<ActiveRoute>([currentRoute]);

  while (cursor && !visited.has(cursor)) {
    visited.add(cursor);
    if (isRoutePermitted(cursor, role, isPlatformSuperAdmin)) {
      return cursor;
    }
    cursor = PARENT_ROUTE_MAP[cursor] ?? null;
  }

  return 'dashboard';
}

export function resolveBackDestination(
  currentRoute: ActiveRoute,
  history: ActiveRoute[],
  role: string | undefined | null,
  isPlatformSuperAdmin: boolean
): { target: ActiveRoute; remainingHistory: ActiveRoute[] } {
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const candidate = history[i];
    if (
      candidate !== currentRoute &&
      isRoutePermitted(candidate, role, isPlatformSuperAdmin)
    ) {
      return {
        target: candidate,
        remainingHistory: history.slice(0, i),
      };
    }
  }

  return {
    target: resolveFallbackParentRoute(currentRoute, role, isPlatformSuperAdmin),
    remainingHistory: [],
  };
}

export function resolvePlatformBackSection(
  currentSection: PlatformCommandSection,
  history: PlatformCommandSection[]
): { target: PlatformCommandSection; remainingHistory: PlatformCommandSection[] } {
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const candidate = history[i];
    if (candidate !== currentSection) {
      return {
        target: candidate,
        remainingHistory: history.slice(0, i),
      };
    }
  }

  return {
    target: 'overview',
    remainingHistory: [],
  };
}
