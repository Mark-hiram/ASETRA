export interface AuthUser {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  avatarUrl: string;
  isPlatformSuperAdmin: boolean;
}

export interface Organisation {
  id: number;
  name: string;
  slug: string;
  type: string;
  registrationNumber: string;
  email: string;
  phone: string;
  address: string;
  country: string;
  currency: string;
  assetIdPrefix: string;
  subscriptionPlan: string;
  createdAt: string;
  updatedAt: string;
}

export interface OrgMembershipSummary {
  organisation: Organisation;
  role: string;
  membershipId: number;
  status: string;
}

export interface Branch {
  id: number;
  organisationId: number;
  name: string;
  code: string;
  city: string;
  address: string;
  phone: string;
  isHeadquarters: boolean;
  createdAt: string;
}

export interface Building {
  id: number;
  organisationId: number;
  branchId: number;
  name: string;
  code: string;
  floorsCount: number;
  description: string;
  createdAt: string;
}

export interface Department {
  id: number;
  organisationId: number;
  branchId: number | null;
  name: string;
  code: string;
  costCenter: string;
  headName: string;
  createdAt: string;
}

export interface AssetCategory {
  id: number;
  organisationId: number;
  name: string;
  code: string;
  description: string;
  defaultUsefulLifeYears: number;
  depreciationMethod: string;
  requiresSerialNumber: boolean;
  createdAt: string;
}

export interface AssetRecord {
  id: number;
  organisationId: number;
  assetCode: string;
  qrToken: string;
  name: string;
  categoryId: number;
  description: string;
  serialNumber: string;
  manufacturer: string;
  model: string;
  purchaseDate: string;
  purchaseCost: string;
  supplierName: string;
  warrantyExpiryDate: string;
  branchId: number | null;
  buildingId: number | null;
  departmentId: number | null;
  floor: string;
  room: string;
  custodianName: string;
  custodianEmail: string;
  condition: string;
  status: string;
  photoUrl: string;
  documentUrl: string;
  createdAt: string;
  updatedAt: string;
}

export interface AssetListRow {
  asset: AssetRecord;
  categoryName: string | null;
  categoryCode: string | null;
  branchName: string | null;
  branchCode: string | null;
  buildingName: string | null;
  departmentName: string | null;
}

export interface AssetEventItem {
  id: number;
  organisationId: number;
  assetId: number;
  eventType: string;
  summary: string;
  actorName: string;
  createdAt: string;
}

export interface OrgMember {
  id: number;
  organisationId: number;
  userId: number | null;
  invitedEmail: string;
  fullName: string;
  role: string;
  branchId: number | null;
  departmentId: number | null;
  status: string;
  createdAt: string;
}

export interface AuditLogEntry {
  id: number;
  organisationId: number | null;
  actorEmail: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  createdAt: string;
}

export interface DashboardPayload {
  summary: {
    totalAssets: number;
    activeAssets: number;
    maintenanceOrAttention: number;
    totalValue: number;
    branchesCount: number;
    departmentsCount: number;
    categoriesCount: number;
  };
  statusBreakdown: Record<string, number>;
  conditionBreakdown: Record<string, number>;
  categoryBreakdown: Array<{
    id: number;
    name: string;
    code: string;
    count: number;
    value: number;
  }>;
  expiringWarranties: Array<{
    id: number;
    assetCode: string;
    name: string;
    warrantyExpiryDate: string;
    daysRemaining: number;
  }>;
  recentEvents: Array<{
    id: number;
    assetId: number;
    eventType: string;
    summary: string;
    actorName: string;
    createdAt: string;
    assetCode: string;
    assetName: string;
  }>;
}

export interface MaintenanceScheduleRecord {
  id: number;
  organisationId: number;
  scheduleCode: string;
  title: string;
  assetId: number | null;
  categoryId: number | null;
  frequency: string;
  intervalDays: number;
  nextDueDate: string;
  lastCompletedDate: string;
  assignedTechnicianMembershipId: number | null;
  assignedTechnicianName: string;
  estimatedHours: string;
  instructions: string;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface MaintenanceScheduleRow {
  schedule: MaintenanceScheduleRecord;
  assetCode: string | null;
  assetName: string | null;
  categoryName: string | null;
  isOverdue: boolean;
  isUpcoming: boolean;
}

export interface FaultReportRecord {
  id: number;
  organisationId: number;
  faultCode: string;
  assetId: number;
  title: string;
  description: string;
  severity: string;
  reportedDate: string;
  locationSummary: string;
  photoUrl: string;
  status: string;
  reportedByName: string;
  reviewedByName: string;
  assignedTechnicianMembershipId: number | null;
  assignedTechnicianName: string;
  resolutionNotes: string;
  resolvedAt: string | null;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FaultReportRow {
  fault: FaultReportRecord;
  assetCode: string | null;
  assetName: string | null;
  assetStatus: string | null;
  branchName: string | null;
  buildingName: string | null;
  departmentName: string | null;
}

export interface WorkOrderRecord {
  id: number;
  organisationId: number;
  workOrderCode: string;
  assetId: number;
  faultReportId: number | null;
  scheduleId: number | null;
  maintenanceType: string;
  title: string;
  diagnosis: string;
  repairInstructions: string;
  priority: string;
  dueDate: string;
  status: string;
  assignedTechnicianMembershipId: number | null;
  assignedTechnicianName: string;
  maintenanceManagerMembershipId: number | null;
  maintenanceManagerName: string;
  labourHours: string;
  labourCost: string;
  partsCost: string;
  totalCost: string;
  downtimeHours: string;
  completionNotes: string;
  verifiedByName: string;
  verifiedAt: string | null;
  completedAt: string | null;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkOrderRow {
  workOrder: WorkOrderRecord;
  assetCode: string | null;
  assetName: string | null;
  faultCode: string | null;
  scheduleCode: string | null;
  isOverdue: boolean;
}

export interface SparePartRecord {
  id: number;
  organisationId: number;
  partCode: string;
  name: string;
  description: string;
  category: string;
  supplierName: string;
  unit: string;
  unitCost: string;
  quantityOnHand: number;
  minimumStockLevel: number;
  storageLocation: string;
  isLowStock?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SparePartTransactionRecord {
  id: number;
  organisationId: number;
  sparePartId: number;
  workOrderId: number | null;
  transactionType: string;
  quantityDelta: number;
  quantityBefore: number;
  quantityAfter: number;
  unitCost: string;
  totalCost: string;
  referenceNote: string;
  performedByName: string;
  createdAt: string;
  partCode?: string;
  partName?: string;
  unit?: string;
}

export interface WorkOrderDetailPayload {
  workOrder: WorkOrderRecord;
  assetCode: string | null;
  assetName: string | null;
  faultCode: string | null;
  partsUsed: SparePartTransactionRecord[];
}

export interface TechnicianWorkloadRow {
  membership: OrgMember;
  metrics: {
    assignedCount: number;
    pendingCount: number;
    overdueCount: number;
    completedCount: number;
    activeSchedulesCount: number;
    totalLabourHours: number;
  };
  workOrders: WorkOrderRecord[];
  schedules: MaintenanceScheduleRecord[];
}

export interface AssetMaintenanceHistoryEntry {
  id: number;
  organisationId: number;
  assetId: number;
  workOrderId: number | null;
  faultReportId: number | null;
  scheduleId: number | null;
  maintenanceType: string;
  summary: string;
  reportedByName: string;
  assignedByName: string;
  performedByName: string;
  approvedByName: string;
  downtimeHours: string;
  totalCost: string;
  statusAtEvent: string;
  occurredAt: string;
}

export interface AssetMaintenanceHistoryPayload {
  history: AssetMaintenanceHistoryEntry[];
  faults: FaultReportRecord[];
  workOrders: WorkOrderRecord[];
  schedules: MaintenanceScheduleRecord[];
  totals: {
    totalMaintenanceCost: number;
    totalDowntimeHours: number;
    workOrderCount: number;
    faultCount: number;
  };
}

export interface MaintenanceReportPayload {
  summary: {
    openFaultsCount: number;
    criticalOpenFaultsCount: number;
    openWorkOrdersCount: number;
    overdueWorkOrdersCount: number;
    completedWorkOrdersCount: number;
    completionRatePercent: number;
    upcomingSchedulesCount: number;
    overdueSchedulesCount: number;
    totalMaintenanceCost: number;
    totalLabourCost: number;
    totalPartsCost: number;
    totalDowntimeHours: number;
    lowStockPartsCount: number;
    totalInventoryValue: number;
  };
  calendarItems: Array<{
    kind: 'schedule' | 'work_order';
    id: number;
    code: string;
    title: string;
    dueDate: string;
    status: string;
    assetCode: string | null;
    assetName: string | null;
    assigneeName: string;
    isOverdue: boolean;
  }>;
  technicianWorkload: Array<{
    membershipId: number;
    name: string;
    role: string;
    assignedCount: number;
    openCount: number;
    overdueCount: number;
    completedCount: number;
    labourHours: number;
  }>;
  expenditureByAsset: Array<{
    assetId: number;
    assetCode: string;
    assetName: string;
    totalCost: number;
    downtimeHours: number;
    workOrdersCount: number;
  }>;
  lowStockParts: SparePartRecord[];
}

export interface MaintenanceNotificationsPayload {
  notifications: Array<{
    id: number;
    category: string;
    title: string;
    message: string;
    entityType: string;
    entityId: string;
    isRead: boolean;
    createdAt: string;
  }>;
  alerts: Array<{
    id: string;
    category: string;
    title: string;
    message: string;
    entityType: string;
    entityId: string;
    severity: 'warning' | 'critical' | 'info';
  }>;
  unreadCount: number;
}

export interface AssetAssignmentRecord {
  id: number;
  organisationId: number;
  assignmentCode: string;
  assetId: number;
  assignmentType: string;
  custodianType: string;
  custodianMembershipId: number | null;
  custodianDepartmentId: number | null;
  custodianName: string;
  custodianEmail: string;
  previousCustodianName: string;
  issuingOfficerName: string;
  receivingOfficerName: string;
  assignedDate: string;
  expectedReturnDate: string;
  returnedDate: string;
  conditionOnIssue: string;
  conditionOnReturn: string;
  handoverNotes: string;
  returnNotes: string;
  handoverPhotoUrl: string;
  returnPhotoUrl: string;
  acknowledgementStatus: string;
  acknowledgedByName: string;
  acknowledgedSignature: string;
  acknowledgedAt: string | null;
  returnReceivedByName: string;
  returnedAt: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface AssetAssignmentRow {
  assignment: AssetAssignmentRecord;
  assetCode: string | null;
  assetName: string | null;
  assetStatus: string | null;
  departmentName: string | null;
  isOverdueReturn: boolean;
}

export interface AssetTransferRecord {
  id: number;
  organisationId: number;
  transferCode: string;
  assetId: number;
  fromBranchId: number | null;
  fromBuildingId: number | null;
  fromDepartmentId: number | null;
  fromLocationSummary: string;
  toBranchId: number | null;
  toBuildingId: number | null;
  toDepartmentId: number | null;
  toFloor: string;
  toRoom: string;
  toLocationSummary: string;
  reason: string;
  status: string;
  requestedByName: string;
  approvedByName: string;
  approvedAt: string | null;
  rejectionReason: string;
  dispatchedByName: string;
  dispatchedAt: string | null;
  receivedByName: string;
  receivedAt: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface AssetTransferRow {
  transfer: AssetTransferRecord;
  assetCode: string | null;
  assetName: string | null;
  assetStatus: string | null;
}

export interface PhysicalVerificationRecord {
  id: number;
  organisationId: number;
  verificationCode: string;
  assetId: number | null;
  auditCampaignId: number | null;
  verificationMethod: string;
  verificationOutcome: string;
  expectedLocationSummary: string;
  observedBranchId: number | null;
  observedBuildingId: number | null;
  observedDepartmentId: number | null;
  observedRoom: string;
  observedLocationSummary: string;
  expectedCustodianName: string;
  observedCustodianName: string;
  expectedCondition: string;
  observedCondition: string;
  unregisteredAssetLabel: string;
  findingsNotes: string;
  photoUrl: string;
  verifiedByName: string;
  verifiedDate: string;
  createdAt: string;
}

export interface PhysicalVerificationRow {
  verification: PhysicalVerificationRecord;
  assetCode: string | null;
  assetName: string | null;
  campaignCode: string | null;
  campaignTitle: string | null;
}

export interface AuditCampaignRecord {
  id: number;
  organisationId: number;
  campaignCode: string;
  title: string;
  description: string;
  scopeType: string;
  branchId: number | null;
  departmentId: number | null;
  categoryId: number | null;
  assignedAuditorMembershipId: number | null;
  assignedAuditorName: string;
  startDate: string;
  dueDate: string;
  status: string;
  totalTargetAssets: number;
  verifiedAssetsCount: number;
  discrepancyCount: number;
  createdByName: string;
  approvedByName: string;
  approvalNotes: string;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuditCampaignRow {
  campaign: AuditCampaignRecord;
  branchName: string | null;
  departmentName: string | null;
  categoryName: string | null;
}

export interface AuditCampaignDetailPayload {
  campaign: AuditCampaignRecord;
  items: Array<{
    item: {
      id: number;
      campaignId: number;
      assetId: number;
      verificationStatus: string;
      lastVerificationId: number | null;
      verifiedByName: string;
      verifiedAt: string | null;
      notes: string;
    };
    assetCode: string;
    assetName: string;
    assetStatus: string;
    assetCondition: string;
    custodianName: string;
    branchName: string | null;
    departmentName: string | null;
    room: string;
  }>;
  verifications: PhysicalVerificationRecord[];
  findings: AuditFindingRecord[];
}

export interface AuditFindingRecord {
  id: number;
  organisationId: number;
  findingCode: string;
  auditCampaignId: number | null;
  verificationId: number | null;
  assetId: number | null;
  findingType: string;
  severity: string;
  title: string;
  description: string;
  evidenceUrl: string;
  photoUrl: string;
  correctiveAction: string;
  assignedToMembershipId: number | null;
  assignedToName: string;
  dueDate: string;
  status: string;
  reportedByName: string;
  resolutionNotes: string;
  resolvedByName: string;
  resolvedAt: string | null;
  approvedByName: string;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuditFindingRow {
  finding: AuditFindingRecord;
  assetCode: string | null;
  assetName: string | null;
  campaignCode: string | null;
  campaignTitle: string | null;
}

export interface AssetAccountabilityHistoryPayload {
  assignments: AssetAssignmentRecord[];
  transfers: AssetTransferRecord[];
  verifications: PhysicalVerificationRecord[];
  findings: AuditFindingRecord[];
}

export interface AccountabilityDashboardPayload {
  summary: {
    totalAssets: number;
    assignedAssetsCount: number;
    unassignedAssetsCount: number;
    activeAssignmentsCount: number;
    pendingHandoversCount: number;
    overdueReturnsCount: number;
    pendingTransfersCount: number;
    inTransitTransfersCount: number;
    missingAssetsCount: number;
    openAuditCampaignsCount: number;
    averageAuditCompletionPercent: number;
    outstandingFindingsCount: number;
    criticalFindingsCount: number;
    verificationsRecordedCount: number;
  };
  assetsByCustodian: Array<{
    custodianName: string;
    custodianEmail: string;
    assetCount: number;
    totalValue: number;
    overdueReturnsCount: number;
    unacknowledgedCount: number;
  }>;
  unassignedAssets: AssetRecord[];
  pendingHandovers: Array<AssetAssignmentRecord & { assetCode: string; assetName: string }>;
  overdueReturns: Array<AssetAssignmentRecord & { assetCode: string; assetName: string }>;
  pendingTransfers: Array<AssetTransferRecord & { assetCode: string; assetName: string }>;
  missingAssets: AssetRecord[];
  auditProgress: Array<{
    id: number;
    campaignCode: string;
    title: string;
    status: string;
    dueDate: string;
    assignedAuditorName: string;
    totalTargetAssets: number;
    verifiedAssetsCount: number;
    discrepancyCount: number;
    completionPercent: number;
  }>;
  outstandingFindings: Array<AuditFindingRecord & { assetCode: string; assetName: string }>;
}

