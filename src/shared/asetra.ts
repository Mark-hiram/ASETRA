export const ORGANISATION_TYPES = [
  { value: 'company', label: 'Private Company' },
  { value: 'school', label: 'School' },
  { value: 'university', label: 'University / College' },
  { value: 'hospital', label: 'Hospital / Healthcare' },
  { value: 'government', label: 'Government Institution' },
  { value: 'ngo', label: 'NGO / Non-Profit' },
] as const;

export type OrganisationType = (typeof ORGANISATION_TYPES)[number]['value'];

export const SUBSCRIPTION_PLANS = [
  {
    value: 'starter',
    label: 'Starter',
    audience: 'For single-site teams',
    assetLimit: 'Up to 500 assets',
    branchLimit: '1 branch · 10 users',
    summary: 'Core register, QR tagging, and role-based access.',
  },
  {
    value: 'professional',
    label: 'Professional',
    audience: 'For multi-branch operations',
    assetLimit: 'Up to 10,000 assets',
    branchLimit: '15 branches · 100 users',
    summary: 'Multi-branch structure, maintenance workflows, and audits.',
  },
  {
    value: 'enterprise',
    label: 'Enterprise',
    audience: 'For institutions & national networks',
    assetLimit: 'Unlimited assets',
    branchLimit: 'Unlimited branches & SSO',
    summary: 'Dedicated SLA, financial depreciation, and offline PWA sync.',
  },
] as const;

export type SubscriptionPlan = (typeof SUBSCRIPTION_PLANS)[number]['value'];

export const USER_ROLES = [
  { value: 'platform_super_admin', label: 'Platform Super Administrator', scope: 'Platform' },
  { value: 'organisation_admin', label: 'Organisation Administrator', scope: 'Organisation' },
  { value: 'asset_manager', label: 'Asset Manager', scope: 'Assets & Lifecycle' },
  { value: 'ict_manager', label: 'ICT Manager', scope: 'ICT & Equipment' },
  { value: 'maintenance_manager', label: 'Maintenance Manager', scope: 'Maintenance' },
  { value: 'technician', label: 'Technician', scope: 'Field & Repairs' },
  { value: 'department_head', label: 'Department Head', scope: 'Department' },
  { value: 'staff_member', label: 'Staff Member', scope: 'Custodian' },
  { value: 'auditor', label: 'Auditor', scope: 'Verification & Audit' },
  { value: 'management', label: 'Management', scope: 'Executive View' },
] as const;

export type UserRole = (typeof USER_ROLES)[number]['value'];

export type Permission =
  | 'org:read'
  | 'org:update'
  | 'structure:manage'
  | 'users:read'
  | 'users:manage'
  | 'categories:read'
  | 'categories:manage'
  | 'assets:read'
  | 'assets:create'
  | 'assets:update'
  | 'assets:verify'
  | 'audit_logs:read'
  | 'faults:read'
  | 'faults:create'
  | 'faults:manage'
  | 'maintenance:read'
  | 'maintenance:manage'
  | 'maintenance:execute'
  | 'parts:read'
  | 'parts:manage'
  | 'parts:consume'
  | 'reports:maintenance'
  | 'assignments:read'
  | 'assignments:manage'
  | 'assignments:acknowledge'
  | 'transfers:read'
  | 'transfers:request'
  | 'transfers:approve'
  | 'transfers:complete'
  | 'audits:read'
  | 'audits:manage'
  | 'audits:verify'
  | 'audits:approve'
  | 'reports:accountability';

const ALL_PERMISSIONS: Permission[] = [
  'org:read',
  'org:update',
  'structure:manage',
  'users:read',
  'users:manage',
  'categories:read',
  'categories:manage',
  'assets:read',
  'assets:create',
  'assets:update',
  'assets:verify',
  'audit_logs:read',
  'faults:read',
  'faults:create',
  'faults:manage',
  'maintenance:read',
  'maintenance:manage',
  'maintenance:execute',
  'parts:read',
  'parts:manage',
  'parts:consume',
  'reports:maintenance',
  'assignments:read',
  'assignments:manage',
  'assignments:acknowledge',
  'transfers:read',
  'transfers:request',
  'transfers:approve',
  'transfers:complete',
  'audits:read',
  'audits:manage',
  'audits:verify',
  'audits:approve',
  'reports:accountability',
];

export const ROLE_PERMISSIONS: Record<UserRole, Permission[]> = {
  platform_super_admin: ALL_PERMISSIONS,
  organisation_admin: ALL_PERMISSIONS,
  asset_manager: [
    'org:read',
    'structure:manage',
    'users:read',
    'categories:read',
    'categories:manage',
    'assets:read',
    'assets:create',
    'assets:update',
    'assets:verify',
    'audit_logs:read',
    'faults:read',
    'faults:create',
    'faults:manage',
    'maintenance:read',
    'maintenance:manage',
    'maintenance:execute',
    'parts:read',
    'parts:manage',
    'parts:consume',
    'reports:maintenance',
    'assignments:read',
    'assignments:manage',
    'assignments:acknowledge',
    'transfers:read',
    'transfers:request',
    'transfers:approve',
    'transfers:complete',
    'audits:read',
    'audits:manage',
    'audits:verify',
    'audits:approve',
    'reports:accountability',
  ],
  ict_manager: [
    'org:read',
    'users:read',
    'categories:read',
    'categories:manage',
    'assets:read',
    'assets:create',
    'assets:update',
    'assets:verify',
    'faults:read',
    'faults:create',
    'faults:manage',
    'maintenance:read',
    'maintenance:manage',
    'maintenance:execute',
    'parts:read',
    'parts:consume',
    'reports:maintenance',
    'assignments:read',
    'assignments:manage',
    'assignments:acknowledge',
    'transfers:read',
    'transfers:request',
    'transfers:approve',
    'transfers:complete',
    'audits:read',
    'audits:verify',
    'reports:accountability',
  ],
  maintenance_manager: [
    'org:read',
    'users:read',
    'categories:read',
    'assets:read',
    'assets:update',
    'assets:verify',
    'faults:read',
    'faults:create',
    'faults:manage',
    'maintenance:read',
    'maintenance:manage',
    'maintenance:execute',
    'parts:read',
    'parts:manage',
    'parts:consume',
    'reports:maintenance',
    'assignments:read',
    'assignments:acknowledge',
    'transfers:read',
    'transfers:request',
    'audits:read',
    'audits:verify',
    'reports:accountability',
  ],
  technician: [
    'org:read',
    'categories:read',
    'assets:read',
    'assets:update',
    'assets:verify',
    'faults:read',
    'faults:create',
    'maintenance:read',
    'maintenance:execute',
    'parts:read',
    'parts:consume',
    'reports:maintenance',
    'assignments:read',
    'assignments:acknowledge',
    'transfers:read',
    'transfers:request',
    'audits:read',
    'audits:verify',
  ],
  department_head: [
    'org:read',
    'users:read',
    'categories:read',
    'assets:read',
    'assets:verify',
    'faults:read',
    'faults:create',
    'maintenance:read',
    'reports:maintenance',
    'assignments:read',
    'assignments:manage',
    'assignments:acknowledge',
    'transfers:read',
    'transfers:request',
    'transfers:complete',
    'audits:read',
    'audits:verify',
    'audits:approve',
    'reports:accountability',
  ],
  staff_member: [
    'org:read',
    'categories:read',
    'assets:read',
    'assets:verify',
    'faults:read',
    'faults:create',
    'assignments:read',
    'assignments:acknowledge',
    'transfers:read',
    'transfers:request',
    'audits:read',
    'audits:verify',
  ],
  auditor: [
    'org:read',
    'users:read',
    'categories:read',
    'assets:read',
    'assets:verify',
    'audit_logs:read',
    'faults:read',
    'maintenance:read',
    'parts:read',
    'reports:maintenance',
    'assignments:read',
    'transfers:read',
    'audits:read',
    'audits:manage',
    'audits:verify',
    'reports:accountability',
  ],
  management: [
    'org:read',
    'users:read',
    'categories:read',
    'assets:read',
    'audit_logs:read',
    'faults:read',
    'maintenance:read',
    'parts:read',
    'reports:maintenance',
    'assignments:read',
    'transfers:read',
    'audits:read',
    'reports:accountability',
  ],
};

export const TECHNICIAN_UPDATABLE_ASSET_FIELDS = [
  'condition',
  'status',
  'description',
  'photoUrl',
] as const;

export type TechnicianUpdatableAssetField = (typeof TECHNICIAN_UPDATABLE_ASSET_FIELDS)[number];

export function getDisallowedAssetFieldsForRole(
  role: string | undefined,
  payloadKeys: string[]
): string[] {
  if (role !== 'technician') return [];
  const allowed = new Set<string>(TECHNICIAN_UPDATABLE_ASSET_FIELDS);
  return payloadKeys.filter((key) => !allowed.has(key));
}

export const TECHNICIAN_UPDATABLE_WORK_ORDER_FIELDS = [
  'diagnosis',
  'completionNotes',
  'labourHours',
  'labourCost',
  'downtimeHours',
  'status',
] as const;

export const TECHNICIAN_ALLOWED_WORK_ORDER_STATUSES = [
  'in_progress',
  'pending_verification',
  'completed',
] as const;

export function getDisallowedWorkOrderFieldsForRole(
  role: string | undefined,
  payloadKeys: string[]
): string[] {
  if (hasPermission(role, 'maintenance:manage')) return [];
  const allowed = new Set<string>(TECHNICIAN_UPDATABLE_WORK_ORDER_FIELDS);
  return payloadKeys.filter((key) => !allowed.has(key));
}

export function hasPermission(role: string | undefined, permission: Permission): boolean {
  if (!role) return false;
  const perms = ROLE_PERMISSIONS[role as UserRole];
  if (!perms) return false;
  return perms.includes(permission);
}

export function getRoleLabel(role: string): string {
  return USER_ROLES.find((r) => r.value === role)?.label ?? role;
}

export function getOrgTypeLabel(type: string): string {
  return ORGANISATION_TYPES.find((t) => t.value === type)?.label ?? type;
}

export const ASSET_STATUSES = [
  { value: 'active', label: 'Active' },
  { value: 'in_use', label: 'In Use' },
  { value: 'in_maintenance', label: 'In Maintenance' },
  { value: 'in_transit', label: 'In Transit' },
  { value: 'retired', label: 'Retired' },
  { value: 'disposed', label: 'Disposed' },
  { value: 'missing', label: 'Missing' },
] as const;

export type AssetStatus = (typeof ASSET_STATUSES)[number]['value'];

export const ASSET_CONDITIONS = [
  { value: 'excellent', label: 'Excellent' },
  { value: 'good', label: 'Good' },
  { value: 'fair', label: 'Fair' },
  { value: 'poor', label: 'Poor' },
  { value: 'damaged', label: 'Damaged' },
] as const;

export type AssetCondition = (typeof ASSET_CONDITIONS)[number]['value'];

export const MAINTENANCE_FREQUENCIES = [
  { value: 'daily', label: 'Daily', defaultDays: 1 },
  { value: 'weekly', label: 'Weekly', defaultDays: 7 },
  { value: 'monthly', label: 'Monthly', defaultDays: 30 },
  { value: 'quarterly', label: 'Quarterly', defaultDays: 90 },
  { value: 'annual', label: 'Annual', defaultDays: 365 },
  { value: 'custom', label: 'Custom Interval', defaultDays: 14 },
] as const;

export type MaintenanceFrequency = (typeof MAINTENANCE_FREQUENCIES)[number]['value'];

export const SCHEDULE_STATUSES = [
  { value: 'active', label: 'Active' },
  { value: 'paused', label: 'Paused' },
  { value: 'completed', label: 'Completed' },
] as const;

export const FAULT_SEVERITIES = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'critical', label: 'Critical' },
] as const;

export const FAULT_STATUSES = [
  { value: 'reported', label: 'Reported' },
  { value: 'reviewed', label: 'Reviewed' },
  { value: 'assigned', label: 'Assigned' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'closed', label: 'Closed' },
] as const;

export const WORK_ORDER_PRIORITIES = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'critical', label: 'Critical' },
] as const;

export const WORK_ORDER_STATUSES = [
  { value: 'open', label: 'Open' },
  { value: 'assigned', label: 'Assigned' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'pending_verification', label: 'Pending Verification' },
  { value: 'completed', label: 'Completed' },
  { value: 'closed', label: 'Closed' },
  { value: 'cancelled', label: 'Cancelled' },
] as const;

export const SPARE_PART_TX_TYPES = [
  { value: 'received', label: 'Stock Received' },
  { value: 'issued', label: 'Issued' },
  { value: 'consumed', label: 'Consumed on Repair' },
  { value: 'adjustment', label: 'Inventory Adjustment' },
] as const;

export function getTodayIsoDate(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function computeNextDueDate(
  baseDateStr: string,
  frequency: string,
  intervalDays?: number
): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(baseDateStr.trim());
  const baseDate = match
    ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
    : new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate()));

  const result = new Date(baseDate.getTime());

  switch (frequency) {
    case 'daily':
      result.setUTCDate(result.getUTCDate() + 1);
      break;
    case 'weekly':
      result.setUTCDate(result.getUTCDate() + 7);
      break;
    case 'monthly':
      result.setUTCMonth(result.getUTCMonth() + 1);
      break;
    case 'quarterly':
      result.setUTCMonth(result.getUTCMonth() + 3);
      break;
    case 'annual':
      result.setUTCFullYear(result.getUTCFullYear() + 1);
      break;
    case 'custom': {
      const days = Number.isFinite(intervalDays) && (intervalDays as number) > 0 ? Math.floor(intervalDays as number) : 30;
      result.setUTCDate(result.getUTCDate() + days);
      break;
    }
    default: {
      const days = Number.isFinite(intervalDays) && (intervalDays as number) > 0 ? Math.floor(intervalDays as number) : 30;
      result.setUTCDate(result.getUTCDate() + days);
      break;
    }
  }

  return result.toISOString().slice(0, 10);
}

export function isMaintenanceOverdue(
  dueDateStr: string,
  status: string,
  todayStr: string = getTodayIsoDate()
): boolean {
  if (!dueDateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dueDateStr)) return false;
  const closedStatuses = new Set(['completed', 'closed', 'cancelled', 'paused', 'resolved']);
  if (closedStatuses.has(status)) return false;
  return dueDateStr < todayStr;
}

export function isUpcomingMaintenance(
  dueDateStr: string,
  status: string,
  windowDays = 14,
  todayStr: string = getTodayIsoDate()
): boolean {
  if (!dueDateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dueDateStr)) return false;
  const closedStatuses = new Set(['completed', 'closed', 'cancelled', 'paused', 'resolved']);
  if (closedStatuses.has(status)) return false;
  if (dueDateStr < todayStr) return false;
  const [y, m, d] = todayStr.split('-').map(Number);
  const limit = new Date(Date.UTC(y, m - 1, d + windowDays)).toISOString().slice(0, 10);
  return dueDateStr <= limit;
}

export const ASSIGNMENT_TYPES = [
  { value: 'issue', label: 'Standard Issue' },
  { value: 'handover', label: 'Custodian Handover' },
  { value: 'temporary_loan', label: 'Temporary Loan' },
  { value: 'reassignment', label: 'Reassignment' },
] as const;

export const ASSIGNMENT_STATUSES = [
  { value: 'active', label: 'Active Custody' },
  { value: 'returned', label: 'Returned' },
  { value: 'reassigned', label: 'Reassigned' },
  { value: 'cancelled', label: 'Cancelled' },
] as const;

export const ACKNOWLEDGEMENT_STATUSES = [
  { value: 'pending', label: 'Pending Acknowledgement' },
  { value: 'acknowledged', label: 'Acknowledged' },
  { value: 'returned', label: 'Returned' },
  { value: 'cancelled', label: 'Cancelled' },
] as const;

export const TRANSFER_STATUSES = [
  { value: 'pending', label: 'Pending Approval' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'dispatched', label: 'Dispatched / In Transit' },
  { value: 'received', label: 'Received / Completed' },
  { value: 'cancelled', label: 'Cancelled' },
] as const;

export const VERIFICATION_OUTCOMES = [
  { value: 'verified', label: 'Verified (Matched)' },
  { value: 'location_mismatch', label: 'Incorrect Location' },
  { value: 'custodian_mismatch', label: 'Custodian Discrepancy' },
  { value: 'damaged', label: 'Damaged / Condition Change' },
  { value: 'missing', label: 'Missing Asset' },
  { value: 'unregistered', label: 'Unregistered Asset' },
  { value: 'duplicate', label: 'Duplicate Asset / Tag' },
] as const;

export const AUDIT_CAMPAIGN_SCOPES = [
  { value: 'organisation', label: 'Full Organisation' },
  { value: 'branch', label: 'Specific Branch' },
  { value: 'department', label: 'Specific Department' },
  { value: 'category', label: 'Specific Category' },
  { value: 'custom', label: 'Selected Individual Assets' },
] as const;

export const AUDIT_CAMPAIGN_STATUSES = [
  { value: 'planned', label: 'Planned' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'pending_approval', label: 'Pending Supervisor Approval' },
  { value: 'approved', label: 'Approved' },
  { value: 'closed', label: 'Closed' },
] as const;

export const AUDIT_FINDING_TYPES = [
  { value: 'missing_asset', label: 'Missing Asset' },
  { value: 'incorrect_location', label: 'Incorrect Location' },
  { value: 'condition_change', label: 'Condition Change / Damage' },
  { value: 'custodian_discrepancy', label: 'Custodian Discrepancy' },
  { value: 'unregistered_asset', label: 'Unregistered Asset' },
  { value: 'duplicate_asset', label: 'Duplicate Asset' },
] as const;

export const AUDIT_FINDING_STATUSES = [
  { value: 'open', label: 'Open' },
  { value: 'in_progress', label: 'Action In Progress' },
  { value: 'resolved', label: 'Resolved (Pending Approval)' },
  { value: 'approved_closed', label: 'Approved & Closed' },
] as const;

export function isAssignmentReturnOverdue(
  expectedReturnDate: string,
  status: string,
  todayStr: string = getTodayIsoDate()
): boolean {
  if (!expectedReturnDate || !/^\d{4}-\d{2}-\d{2}$/.test(expectedReturnDate)) return false;
  if (status !== 'active') return false;
  return expectedReturnDate < todayStr;
}

export interface PlannedModuleInfo {
  id: string;
  title: string;
  phase: string;
  summary: string;
  capabilities: string[];
  dataEntities: string[];
}

export const PLANNED_MODULES: PlannedModuleInfo[] = [
  {
    id: 'contracts',
    title: 'Suppliers & Service Contracts',
    phase: 'Phase 3',
    summary: 'Vendor directory, external service level agreements, and automated warranty renewal alerts.',
    capabilities: [
      'Vendor contracts, SLA terms, and automated expiry reminders',
      'Approved contractor directory linked to corrective repairs',
      'Warranty claim tracking against suppliers',
    ],
    dataEntities: ['suppliers', 'service_contracts', 'warranty_claims'],
  },
  {
    id: 'finance',
    title: 'Financials, Depreciation & Exports',
    phase: 'Phase 4',
    summary: 'Depreciation schedules, net book value calculation, replacement forecasting, and PDF/Excel/CSV exports.',
    capabilities: [
      'Straight-line and reducing-balance depreciation ledgers',
      'Capital replacement planning and lifecycle cost analysis',
      'Role-specific Asset Register, Audit, and Maintenance exports (PDF, XLSX, CSV)',
    ],
    dataEntities: ['depreciation_entries', 'replacement_forecasts', 'scheduled_reports'],
  },
  {
    id: 'offline_pwa',
    title: 'Offline PWA & Field Sync',
    phase: 'Phase 4',
    summary: 'Installable Progressive Web App with offline asset cache, QR verification, and queued sync.',
    capabilities: [
      'Installable app shell for desktop, tablet, and smartphone',
      'Offline-cached asset subsets for basement/remote facilities',
      'Conflict-safe background sync for field audits and fault reports',
    ],
    dataEntities: ['offline_sync_queue', 'cached_manifest'],
  },
];
