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

export const ORG_ASSIGNABLE_ROLES = USER_ROLES.filter(
  (r) => r.value !== 'platform_super_admin'
);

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
  | 'reports:accountability'
  | 'finance:read'
  | 'finance:manage'
  | 'finance:approve'
  | 'reports:financial';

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
  'finance:read',
  'finance:manage',
  'finance:approve',
  'reports:financial',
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
    'finance:read',
    'finance:manage',
    'finance:approve',
    'reports:financial',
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
    'finance:read',
    'reports:financial',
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
    'finance:read',
    'finance:manage',
    'reports:financial',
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
    'finance:read',
    'reports:financial',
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
    'finance:read',
    'reports:financial',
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
    'finance:read',
    'finance:approve',
    'reports:financial',
  ],
};

export const TECHNICIAN_UPDATABLE_ASSET_FIELDS = [
  'condition',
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

export const WORK_ORDER_ALLOWED_TRANSITIONS: Record<string, readonly string[]> = {
  open: ['open', 'assigned', 'in_progress', 'cancelled'],
  assigned: ['assigned', 'in_progress', 'pending_verification', 'completed', 'cancelled'],
  in_progress: ['in_progress', 'pending_verification', 'completed', 'cancelled'],
  pending_verification: ['pending_verification', 'in_progress', 'completed', 'closed', 'cancelled'],
  completed: ['completed', 'pending_verification', 'in_progress', 'closed', 'cancelled'],
  closed: [],
  cancelled: [],
};

export function canTransitionWorkOrderStatus(from: string, to: string): boolean {
  return (WORK_ORDER_ALLOWED_TRANSITIONS[from] ?? []).includes(to);
}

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
  { value: 'stolen', label: 'Stolen' },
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
  { value: 'recorded_by_officer', label: 'Recorded by Officer' },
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

export const AUDIT_CAMPAIGN_ALLOWED_TRANSITIONS: Record<string, readonly string[]> = {
  planned: ['planned', 'in_progress'],
  in_progress: ['in_progress', 'pending_approval'],
  pending_approval: ['pending_approval', 'in_progress', 'approved', 'closed'],
  approved: ['approved', 'closed'],
  closed: [],
};

export function canTransitionAuditCampaignStatus(from: string, to: string): boolean {
  return (AUDIT_CAMPAIGN_ALLOWED_TRANSITIONS[from] ?? []).includes(to);
}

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

// ========================
// Phase 4: Financial Management & Asset Intelligence
// ========================
export const FUNDING_SOURCES = [
  { value: 'capex', label: 'Capital Expenditure (CapEx)' },
  { value: 'internal_budget', label: 'Operating / Internal Budget' },
  { value: 'grant', label: 'Government / Institutional Grant' },
  { value: 'donor', label: 'Donor / NGO Funding' },
  { value: 'lease', label: 'Lease Financing' },
  { value: 'other', label: 'Other Funding' },
] as const;

export const ACQUISITION_METHODS = [
  { value: 'purchase', label: 'Direct Purchase' },
  { value: 'donation', label: 'Donation / Grant In-Kind' },
  { value: 'lease_buyout', label: 'Lease Buyout' },
  { value: 'transfer_in', label: 'Inter-Entity Transfer' },
  { value: 'construction', label: 'Self-Constructed / Assembled' },
] as const;

export const DEPRECIATION_METHODS = [
  { value: 'straight_line', label: 'Straight-Line Depreciation' },
  { value: 'reducing_balance', label: 'Reducing Balance (200% Declining)' },
] as const;

export const FINANCIAL_TX_TYPES = [
  { value: 'acquisition', label: 'Asset Acquisition' },
  { value: 'maintenance', label: 'Preventive Maintenance' },
  { value: 'repair', label: 'Corrective Repair' },
  { value: 'spare_parts', label: 'Spare Parts' },
  { value: 'labour', label: 'Technician / Contractor Labour' },
  { value: 'service_contract', label: 'Service Contract Fee' },
  { value: 'insurance_premium', label: 'Insurance Premium' },
  { value: 'other', label: 'Other Expenditure' },
] as const;

export const SUPPLIER_TYPES = [
  { value: 'vendor', label: 'Equipment Supplier / Vendor' },
  { value: 'service_provider', label: 'Maintenance Service Provider' },
  { value: 'insurer', label: 'Insurance Underwriter / Broker' },
  { value: 'both', label: 'Supplier & Service Provider' },
] as const;

export const WARRANTY_STATUSES = [
  { value: 'active', label: 'Active Coverage' },
  { value: 'expired', label: 'Expired' },
  { value: 'claimed', label: 'Claim Filed' },
  { value: 'void', label: 'Void / Cancelled' },
] as const;

export const WARRANTY_CLAIM_STATUSES = [
  { value: 'submitted', label: 'Submitted' },
  { value: 'in_review', label: 'Under Provider Review' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'settled', label: 'Settled' },
] as const;

export const CONTRACT_TYPES = [
  { value: 'maintenance_sla', label: 'Maintenance SLA' },
  { value: 'support', label: 'Technical Support' },
  { value: 'calibration', label: 'Calibration & Compliance' },
  { value: 'lease', label: 'Equipment Lease' },
  { value: 'other', label: 'Other Agreement' },
] as const;

export const CONTRACT_STATUSES = [
  { value: 'active', label: 'Active' },
  { value: 'expiring_soon', label: 'Expiring Soon' },
  { value: 'expired', label: 'Expired' },
  { value: 'terminated', label: 'Terminated' },
] as const;

export const INSURANCE_STATUSES = [
  { value: 'active', label: 'Active Policy' },
  { value: 'expired', label: 'Expired' },
  { value: 'cancelled', label: 'Cancelled' },
] as const;

export const ORGANISATION_STATUSES = [
  { value: 'active', label: 'Active' },
  { value: 'onboarding', label: 'Onboarding' },
  { value: 'suspended', label: 'Suspended' },
] as const;

function parseIsoUtcParts(dateStr: string): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dateStr || '').trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

export function computeMonthsElapsed(startDate: string, asOfDate: string): number {
  const start = parseIsoUtcParts(startDate);
  const end = parseIsoUtcParts(asOfDate);
  if (!start || !end) return 0;

  let months = (end.year - start.year) * 12 + (end.month - start.month);
  if (end.day < start.day) {
    months -= 1;
  }
  return Math.max(0, months);
}

export interface DepreciationCalculationResult {
  purchaseCost: number;
  residualValue: number;
  depreciableBase: number;
  usefulLifeYears: number;
  usefulLifeMonths: number;
  elapsedMonths: number;
  remainingUsefulMonths: number;
  annualDepreciation: number;
  monthlyDepreciation: number;
  accumulatedDepreciation: number;
  estimatedBookValue: number;
  percentDepreciated: number;
  isFullyDepreciated: boolean;
  method: string;
}

export function calculateDepreciation(input: {
  purchaseCost: number;
  residualValue?: number;
  usefulLifeYears?: number;
  startDate?: string;
  asOfDate?: string;
  method?: string;
}): DepreciationCalculationResult {
  const purchaseCost = Math.max(0, Number(input.purchaseCost) || 0);
  const usefulLifeYears = Math.max(1, Math.floor(Number(input.usefulLifeYears) || 5));
  const usefulLifeMonths = usefulLifeYears * 12;
  const rawResidual = Math.max(0, Number(input.residualValue) || 0);
  const residualValue = Math.min(rawResidual, purchaseCost);
  const depreciableBase = Math.max(0, Number((purchaseCost - residualValue).toFixed(2)));
  const method = input.method === 'reducing_balance' ? 'reducing_balance' : 'straight_line';
  const asOfDate = input.asOfDate || getTodayIsoDate();
  const elapsedMonths = input.startDate
    ? Math.min(usefulLifeMonths, computeMonthsElapsed(input.startDate, asOfDate))
    : 0;
  const remainingUsefulMonths = Math.max(0, usefulLifeMonths - elapsedMonths);

  if (purchaseCost <= 0) {
    return {
      purchaseCost: 0,
      residualValue: 0,
      depreciableBase: 0,
      usefulLifeYears,
      usefulLifeMonths,
      elapsedMonths,
      remainingUsefulMonths,
      annualDepreciation: 0,
      monthlyDepreciation: 0,
      accumulatedDepreciation: 0,
      estimatedBookValue: 0,
      percentDepreciated: 0,
      isFullyDepreciated: false,
      method,
    };
  }

  let accumulatedDepreciation = 0;
  let annualDepreciation = Number((depreciableBase / usefulLifeYears).toFixed(2));
  let monthlyDepreciation = Number((depreciableBase / usefulLifeMonths).toFixed(2));

  if (method === 'straight_line') {
    const rawAccum = (depreciableBase * elapsedMonths) / usefulLifeMonths;
    accumulatedDepreciation = Number(Math.min(depreciableBase, rawAccum).toFixed(2));
  } else {
    // 200% declining balance prorated monthly, floored at residualValue
    const annualRate = Math.min(0.95, 2 / usefulLifeYears);
    const monthlyRate = annualRate / 12;
    let bv = purchaseCost;
    for (let m = 0; m < elapsedMonths; m++) {
      const charge = bv * monthlyRate;
      const nextBv = Math.max(residualValue, bv - charge);
      bv = nextBv;
    }
    accumulatedDepreciation = Number(Math.min(depreciableBase, purchaseCost - bv).toFixed(2));
    annualDepreciation = Number((bv * annualRate).toFixed(2));
    monthlyDepreciation = Number((bv * monthlyRate).toFixed(2));
  }

  const estimatedBookValue = Number(Math.max(residualValue, purchaseCost - accumulatedDepreciation).toFixed(2));
  const percentDepreciated =
    depreciableBase > 0
      ? Math.min(100, Math.round((accumulatedDepreciation / depreciableBase) * 100))
      : 0;

  return {
    purchaseCost,
    residualValue,
    depreciableBase,
    usefulLifeYears,
    usefulLifeMonths,
    elapsedMonths,
    remainingUsefulMonths,
    annualDepreciation,
    monthlyDepreciation,
    accumulatedDepreciation,
    estimatedBookValue,
    percentDepreciated,
    isFullyDepreciated: estimatedBookValue <= residualValue + 0.01 && elapsedMonths >= usefulLifeMonths,
    method,
  };
}

export interface AssetHealthEvaluation {
  healthScore: number;
  statusBand: 'healthy' | 'monitor' | 'at_risk' | 'critical';
  recommendation: 'retain' | 'schedule_preventive' | 'review_for_replacement';
  factors: {
    conditionPoints: number;
    agePoints: number;
    faultFrequencyPoints: number;
    repairCostPoints: number;
    downtimePoints: number;
    compliancePoints: number;
  };
  repairToCostPercent: number | null;
  ageUsedPercent: number;
  reasons: string[];
  missingDataWarnings: string[];
}

export function evaluateAssetHealth(input: {
  condition: string;
  status: string;
  purchaseCost: number;
  purchaseDate: string;
  usefulLifeYears: number;
  faultCount: number;
  totalRepairCost: number;
  totalDowntimeHours: number;
  overdueMaintenanceCount: number;
  completedMaintenanceCount: number;
  replacementThresholdPercent?: number;
  asOfDate?: string;
}): AssetHealthEvaluation {
  const asOfDate = input.asOfDate || getTodayIsoDate();
  const thresholdPct = Math.max(10, Math.min(100, input.replacementThresholdPercent ?? 65));
  const missingDataWarnings: string[] = [];
  const reasons: string[] = [];

  // 1. Condition (0–25 pts)
  const conditionMap: Record<string, number> = {
    excellent: 25,
    good: 21,
    fair: 14,
    poor: 6,
    damaged: 2,
  };
  const conditionPoints = conditionMap[input.condition] ?? 15;
  if (conditionPoints <= 6) {
    reasons.push(`Physical condition is rated "${input.condition}".`);
  }

  // 2. Age vs Useful Life (0–20 pts)
  const usefulLifeMonths = Math.max(12, (input.usefulLifeYears || 5) * 12);
  let ageMonths = 0;
  let ageUsedPercent = 0;
  if (input.purchaseDate && /^\d{4}-\d{2}-\d{2}$/.test(input.purchaseDate)) {
    ageMonths = computeMonthsElapsed(input.purchaseDate, asOfDate);
    ageUsedPercent = Math.min(150, Math.round((ageMonths / usefulLifeMonths) * 100));
  } else {
    missingDataWarnings.push('Acquisition date missing; age factor estimated neutrally.');
  }
  const agePoints = !input.purchaseDate
    ? 14
    : ageUsedPercent >= 100
      ? 2
      : ageUsedPercent >= 80
        ? 7
        : ageUsedPercent >= 50
          ? 14
          : 20;
  if (ageUsedPercent >= 80) {
    reasons.push(`Asset has reached ${ageUsedPercent}% of its configured useful life.`);
  }

  // 3. Fault Frequency (0–20 pts)
  const faultPoints =
    input.faultCount === 0
      ? 20
      : input.faultCount === 1
        ? 16
        : input.faultCount === 2
          ? 11
          : input.faultCount <= 4
            ? 5
            : 0;
  if (input.faultCount >= 3) {
    reasons.push(`High fault frequency (${input.faultCount} logged faults).`);
  }

  // 4. Repair Cost vs Recorded Value (0–15 pts)
  let repairToCostPercent: number | null = null;
  let repairCostPoints = 12;
  if (input.purchaseCost > 0) {
    repairToCostPercent = Number(((input.totalRepairCost / input.purchaseCost) * 100).toFixed(1));
    if (repairToCostPercent >= thresholdPct) {
      repairCostPoints = 0;
      reasons.push(
        `Cumulative maintenance/repair spend (${repairToCostPercent}% of purchase value) meets or exceeds the ${thresholdPct}% replacement review threshold.`
      );
    } else if (repairToCostPercent >= thresholdPct * 0.6) {
      repairCostPoints = 6;
      reasons.push(
        `Elevated maintenance expenditure (${repairToCostPercent}% of recorded purchase value).`
      );
    } else if (repairToCostPercent > 0) {
      repairCostPoints = 13;
    } else {
      repairCostPoints = 15;
    }
  } else {
    missingDataWarnings.push('Purchase cost not recorded; repair-to-value ratio unavailable.');
  }

  // 5. Downtime Impact (0–10 pts)
  const downtimePoints =
    input.totalDowntimeHours <= 4
      ? 10
      : input.totalDowntimeHours <= 24
        ? 7
        : input.totalDowntimeHours <= 72
          ? 4
          : 0;
  if (input.totalDowntimeHours > 24) {
    reasons.push(`Operational downtime totals ${input.totalDowntimeHours} hours.`);
  }

  // 6. Maintenance Compliance (0–10 pts)
  let compliancePoints = 10;
  if (input.overdueMaintenanceCount > 0) {
    compliancePoints = input.overdueMaintenanceCount >= 2 ? 0 : 4;
    reasons.push(`${input.overdueMaintenanceCount} overdue preventive/work-order task(s).`);
  } else if (input.completedMaintenanceCount > 0) {
    compliancePoints = 10;
  } else {
    compliancePoints = 8;
  }

  let healthScore = Math.max(
    0,
    Math.min(
      100,
      conditionPoints + agePoints + faultPoints + repairCostPoints + downtimePoints + compliancePoints
    )
  );
  if (input.status === 'missing' || input.status === 'disposed') {
    healthScore = Math.min(healthScore, 20);
  }

  const statusBand: AssetHealthEvaluation['statusBand'] =
    healthScore >= 80
      ? 'healthy'
      : healthScore >= 60
        ? 'monitor'
        : healthScore >= 40
          ? 'at_risk'
          : 'critical';

  const needsReplacementReview =
    statusBand === 'critical' ||
    (repairToCostPercent !== null && repairToCostPercent >= thresholdPct) ||
    (ageUsedPercent >= 95 && conditionPoints <= 14);

  const recommendation: AssetHealthEvaluation['recommendation'] = needsReplacementReview
    ? 'review_for_replacement'
    : input.overdueMaintenanceCount > 0 || statusBand === 'at_risk' || statusBand === 'monitor'
      ? 'schedule_preventive'
      : 'retain';

  if (reasons.length === 0) {
    reasons.push('Consistent condition, low fault incidence, and current preventive compliance.');
  }

  return {
    healthScore,
    statusBand,
    recommendation,
    factors: {
      conditionPoints,
      agePoints,
      faultFrequencyPoints: faultPoints,
      repairCostPoints,
      downtimePoints,
      compliancePoints,
    },
    repairToCostPercent,
    ageUsedPercent,
    reasons,
    missingDataWarnings,
  };
}

export const MAX_INLINE_PHOTO_DATA_URL_LENGTH = 450_000;

const SAFE_RASTER_DATA_URL_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;

export function isInlineImageDataUrl(val: string): boolean {
  const trimmed = (val || '').trim();
  if (!trimmed || trimmed.length > MAX_INLINE_PHOTO_DATA_URL_LENGTH) return false;
  return SAFE_RASTER_DATA_URL_RE.test(trimmed);
}

export function isSafeHttpUrl(val: string): boolean {
  const trimmed = (val || '').trim();
  if (!trimmed || trimmed.length > 500) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isSafeAssetPhotoValue(val: string): boolean {
  const trimmed = (val || '').trim();
  if (!trimmed) return true;
  return isInlineImageDataUrl(trimmed) || isSafeHttpUrl(trimmed);
}

export function extractQrVerifyToken(rawInput: string): string {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    try {
      const parsed = new URL(trimmed);
      const token = parsed.searchParams.get('verify');
      if (token && token.trim()) {
        return token.trim();
      }
    } catch {
      // treat as raw code/token
    }
  }
  return trimmed;
}

export const SUBSCRIPTION_STATUSES = [
  { value: 'trial', label: 'Free Trial' },
  { value: 'active', label: 'Active' },
  { value: 'grace', label: 'Grace Period' },
  { value: 'suspended', label: 'Suspended' },
] as const;

export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number]['value'];

export const BILLING_CYCLES = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'annual', label: 'Annual' },
] as const;

export type BillingCycle = (typeof BILLING_CYCLES)[number]['value'];

export const INVOICE_STATUSES = [
  { value: 'pending', label: 'Unpaid / Pending' },
  { value: 'recorded_paid', label: 'Paid (Manual)' },
  { value: 'void', label: 'Void' },
] as const;

export type InvoiceStatus = (typeof INVOICE_STATUSES)[number]['value'];

export const ALLOWED_INVOICE_CURRENCIES = [
  'USD',
  'KES',
  'EUR',
  'GBP',
  'UGX',
  'TZS',
  'ZAR',
  'NGN',
  'CAD',
  'AUD',
] as const;

export type InvoiceCurrency = (typeof ALLOWED_INVOICE_CURRENCIES)[number];

export const INVOICE_PAYMENT_METHODS = [
  { value: 'bank_transfer', label: 'Bank Transfer' },
  { value: 'mpesa', label: 'M-Pesa' },
  { value: 'cash', label: 'Cash' },
  { value: 'other', label: 'Other' },
] as const;

export type InvoicePaymentMethod = (typeof INVOICE_PAYMENT_METHODS)[number]['value'];

export function getPaymentMethodLabel(method?: string | null): string {
  return (
    INVOICE_PAYMENT_METHODS.find((m) => m.value === method)?.label ?? 'Bank Transfer'
  );
}

export const UPGRADE_REQUEST_STATUSES = [
  { value: 'pending', label: 'Pending Review' },
  { value: 'approved', label: 'Approved' },
  { value: 'declined', label: 'Declined' },
  { value: 'cancelled', label: 'Cancelled' },
] as const;

export type UpgradeRequestStatus = (typeof UPGRADE_REQUEST_STATUSES)[number]['value'];

export interface SubscriptionPlanFeatures {
  offlineSync: boolean;
  financialReports: boolean;
  assetIntelligence: boolean;
  advancedReports: boolean;
  apiAccess: boolean;
  customExports: boolean;
  prioritySupport: boolean;
}

export type PlanFeatureKey = keyof SubscriptionPlanFeatures;

export const PLAN_FEATURE_LABELS: Record<PlanFeatureKey, string> = {
  offlineSync: 'Offline Sync',
  financialReports: 'Financial Management & Reports',
  assetIntelligence: 'AI Asset Intelligence & Insights',
  advancedReports: 'Advanced Reports',
  apiAccess: 'API Access',
  customExports: 'Custom Exports',
  prioritySupport: 'Priority Support',
};

export interface SubscriptionPlanDefinition {
  code: SubscriptionPlan;
  label: string;
  audience: string;
  description: string;
  monthlyPriceCents: number;
  annualPriceCents: number;
  currency: string;
  maxUsers: number | null;
  maxAssets: number | null;
  maxBranches: number | null;
  maxStorageBytes: number | null;
  trialDays: number;
  graceDays: number;
  features: SubscriptionPlanFeatures;
}

export const SUBSCRIPTION_PLAN_CATALOG: Record<SubscriptionPlan, SubscriptionPlanDefinition> = {
  starter: {
    code: 'starter',
    label: 'Starter',
    audience: 'For single-site teams',
    description: 'Core asset register, QR tagging, and role-based access for small organisations.',
    monthlyPriceCents: 4900,
    annualPriceCents: 49000,
    currency: 'USD',
    maxUsers: 10,
    maxAssets: 500,
    maxBranches: 1,
    maxStorageBytes: 50 * 1024 * 1024, // 50 MB
    trialDays: 14,
    graceDays: 7,
    features: {
      offlineSync: true,
      financialReports: false,
      assetIntelligence: false,
      advancedReports: false,
      apiAccess: false,
      customExports: true,
      prioritySupport: false,
    },
  },
  professional: {
    code: 'professional',
    label: 'Professional',
    audience: 'For multi-branch operations',
    description: 'Multi-branch structure, maintenance workflows, financial tracking, and audit campaigns.',
    monthlyPriceCents: 14900,
    annualPriceCents: 149000,
    currency: 'USD',
    maxUsers: 100,
    maxAssets: 10000,
    maxBranches: 15,
    maxStorageBytes: 500 * 1024 * 1024, // 500 MB
    trialDays: 14,
    graceDays: 7,
    features: {
      offlineSync: true,
      financialReports: true,
      assetIntelligence: true,
      advancedReports: true,
      apiAccess: false,
      customExports: true,
      prioritySupport: false,
    },
  },
  enterprise: {
    code: 'enterprise',
    label: 'Enterprise',
    audience: 'For institutions & national networks',
    description: 'Unlimited branches, assets, and users with institutional reporting and SLA governance.',
    monthlyPriceCents: 39900,
    annualPriceCents: 399000,
    currency: 'USD',
    maxUsers: null,
    maxAssets: null,
    maxBranches: null,
    maxStorageBytes: 5 * 1024 * 1024 * 1024, // 5 GB
    trialDays: 14,
    graceDays: 7,
    features: {
      offlineSync: true,
      financialReports: true,
      assetIntelligence: true,
      advancedReports: true,
      apiAccess: true,
      customExports: true,
      prioritySupport: true,
    },
  },
};

export function getSubscriptionPlanDefinition(planCode?: string | null): SubscriptionPlanDefinition {
  if (planCode === 'professional') return SUBSCRIPTION_PLAN_CATALOG.professional;
  if (planCode === 'enterprise') return SUBSCRIPTION_PLAN_CATALOG.enterprise;
  return SUBSCRIPTION_PLAN_CATALOG.starter;
}

export function mergeSubscriptionPlanFeatures(
  planCode?: string | null,
  featuresJson?: string | null
): SubscriptionPlanFeatures {
  const defaults = getSubscriptionPlanDefinition(planCode).features;
  if (!featuresJson) return { ...defaults };
  try {
    const parsed = JSON.parse(featuresJson);
    if (!parsed || typeof parsed !== 'object') return { ...defaults };
    const record = parsed as Partial<Record<PlanFeatureKey, unknown>>;
    return {
      offlineSync: typeof record.offlineSync === 'boolean' ? record.offlineSync : defaults.offlineSync,
      financialReports:
        typeof record.financialReports === 'boolean' ? record.financialReports : defaults.financialReports,
      assetIntelligence:
        typeof record.assetIntelligence === 'boolean' ? record.assetIntelligence : defaults.assetIntelligence,
      advancedReports:
        typeof record.advancedReports === 'boolean' ? record.advancedReports : defaults.advancedReports,
      apiAccess: typeof record.apiAccess === 'boolean' ? record.apiAccess : defaults.apiAccess,
      customExports: typeof record.customExports === 'boolean' ? record.customExports : defaults.customExports,
      prioritySupport:
        typeof record.prioritySupport === 'boolean' ? record.prioritySupport : defaults.prioritySupport,
    };
  } catch {
    return { ...defaults };
  }
}

export function estimateAttachmentBytes(value?: string | null): number {
  const trimmed = (value || '').trim();
  if (!trimmed) return 0;
  if (trimmed.startsWith('data:')) {
    const commaIdx = trimmed.indexOf(',');
    if (commaIdx !== -1) {
      const base64 = trimmed.slice(commaIdx + 1);
      // Base64 encodes 3 bytes per 4 chars
      const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
      return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
    }
  }
  return Buffer.byteLength ? Buffer.byteLength(trimmed, 'utf8') : trimmed.length;
}

export function formatStorageBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return 'Unlimited';
  if (bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${idx === 0 ? Math.round(val) : val.toFixed(1)} ${units[idx]}`;
}

export function getSubscriptionPlanRank(planCode: string | null | undefined): number {
  switch ((planCode || '').toLowerCase()) {
    case 'enterprise':
      return 2;
    case 'professional':
      return 1;
    case 'starter':
    default:
      return 0;
  }
}

export function getCurrencyDecimals(currency: string | null | undefined): number {
  const upper = (currency || 'USD').trim().toUpperCase();
  if (upper === 'UGX' || upper === 'TZS') {
    return 0;
  }
  return 2;
}

export function convertUsdCentsToCurrencyCents(
  usdCents: number,
  ratePerUsd: number,
  currency: string
): number {
  if (!Number.isFinite(usdCents) || usdCents < 0) {
    throw new RangeError('USD amount must be a finite non-negative number.');
  }
  if (!Number.isFinite(ratePerUsd) || ratePerUsd <= 0) {
    throw new RangeError('Exchange rate must be a finite number greater than zero.');
  }
  const decimals = getCurrencyDecimals(currency);
  const factor = Math.pow(10, decimals);
  const usdMajor = usdCents / 100;
  const convertedMajor = Math.round((usdMajor * ratePerUsd + Number.EPSILON) * factor) / factor;
  return Math.round(convertedMajor * 100);
}

export function formatAmountInputValue(cents: number, currency = 'USD'): string {
  const decimals = getCurrencyDecimals(currency);
  const amount = (Number(cents) || 0) / 100;
  return decimals === 0 ? String(Math.round(amount)) : amount.toFixed(2);
}

export function formatRateDateLabel(value: string | Date | null | undefined): string {
  if (!value) return 'unknown';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatFxBreakdownLine(params: {
  usdCents: number;
  ratePerUsd: number;
  currency: string;
  convertedCents: number;
  rateUpdatedAt?: string | Date | null;
}): string {
  const usdStr = (params.usdCents / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const rateNum = Number(params.ratePerUsd);
  const rateStr = Number.isFinite(rateNum)
    ? rateNum.toLocaleString('en-US', {
        minimumFractionDigits: params.currency.toUpperCase() === 'USD' ? 0 : 2,
        maximumFractionDigits: 6,
      })
    : String(params.ratePerUsd);
  const localStr = formatCentsUsd(params.convertedCents, params.currency);
  const dateSuffix = params.rateUpdatedAt
    ? ` (rate updated ${formatRateDateLabel(params.rateUpdatedAt)})`
    : '';
  return `USD ${usdStr} × ${rateStr} = ${localStr}${dateSuffix}`;
}

export const EXCHANGE_RATE_STALE_DAYS = 30;

export function isExchangeRateStale(
  updatedAt: string | Date | null | undefined,
  now: Date = new Date()
): boolean {
  if (!updatedAt) return true;
  const d = updatedAt instanceof Date ? updatedAt : new Date(updatedAt);
  if (Number.isNaN(d.getTime())) return true;
  const staleMs = EXCHANGE_RATE_STALE_DAYS * 24 * 60 * 60 * 1000;
  return now.getTime() - d.getTime() > staleMs;
}

export function formatCentsUsd(cents: number, currency = 'USD'): string {
  const upper = (currency || 'USD').trim().toUpperCase();
  const decimals = getCurrencyDecimals(upper);
  const amount = (Number(cents) || 0) / 100;
  return `${upper} ${amount.toLocaleString('en-US', {
    minimumFractionDigits: decimals === 0 ? 0 : amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: decimals,
  })}`;
}

