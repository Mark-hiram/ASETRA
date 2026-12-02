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
  | 'audit_logs:read';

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
  ],
  maintenance_manager: [
    'org:read',
    'users:read',
    'categories:read',
    'assets:read',
    'assets:update',
    'assets:verify',
  ],
  technician: ['org:read', 'categories:read', 'assets:read', 'assets:update', 'assets:verify'],
  department_head: ['org:read', 'users:read', 'categories:read', 'assets:read', 'assets:verify'],
  staff_member: ['org:read', 'categories:read', 'assets:read', 'assets:verify'],
  auditor: ['org:read', 'users:read', 'categories:read', 'assets:read', 'assets:verify', 'audit_logs:read'],
  management: ['org:read', 'users:read', 'categories:read', 'assets:read', 'audit_logs:read'],
};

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
    id: 'maintenance',
    title: 'Maintenance & Repairs',
    phase: 'Phase 2',
    summary: 'Preventive maintenance schedules, technician work orders, repair costs, and downtime tracking.',
    capabilities: [
      'Recurring preventive maintenance plans by category or asset',
      'Corrective work order assignment and SLA tracking',
      'Labor, spare-part cost attribution, and downtime logs',
    ],
    dataEntities: ['maintenance_schedules', 'work_orders', 'maintenance_logs'],
  },
  {
    id: 'helpdesk',
    title: 'Fault Reporting & Helpdesk',
    phase: 'Phase 2',
    summary: 'QR-triggered fault reporting with photo attachments, triage queues, and live ticket updates.',
    capabilities: [
      'Scan asset QR code to submit a fault ticket in under 30 seconds',
      'Severity triage, technician routing, and resolution notes',
      'Real-time status notifications for reporting staff',
    ],
    dataEntities: ['fault_tickets', 'ticket_comments', 'ticket_attachments'],
  },
  {
    id: 'transfers',
    title: 'Custodian Handovers & Transfers',
    phase: 'Phase 2',
    summary: 'Controlled inter-branch transfers, department reassignments, and electronic custodian sign-off.',
    capabilities: [
      'Multi-step transfer requests with Department Head & Asset Manager approval',
      'Electronic custodian acknowledgement and handover receipts',
      'Automated location and custodian history updates',
    ],
    dataEntities: ['asset_transfers', 'custodian_acknowledgements'],
  },
  {
    id: 'audits',
    title: 'Audit Campaigns & Verification',
    phase: 'Phase 3',
    summary: 'Scheduled physical verification campaigns, QR scan checklists, and discrepancy reporting.',
    capabilities: [
      'Branch or department-scoped audit campaigns',
      'Mobile QR verification and physical condition re-grading',
      'Missing asset escalation and signed audit reports',
    ],
    dataEntities: ['audit_campaigns', 'audit_scan_items', 'discrepancy_reports'],
  },
  {
    id: 'inventory',
    title: 'Suppliers, Warranties & Spare Parts',
    phase: 'Phase 3',
    summary: 'Supplier directory, service contracts, warranty expiry alerts, and spare parts stock control.',
    capabilities: [
      'Vendor contracts, SLA terms, and automated expiry reminders',
      'Consumable and spare-part stock ledger with low-stock alerts',
      'Direct parts consumption linked to repair work orders',
    ],
    dataEntities: ['suppliers', 'service_contracts', 'spare_parts', 'stock_movements'],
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
