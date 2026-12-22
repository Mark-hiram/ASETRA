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
  status?: string;
  suspensionReason?: string;
  maxAssetsLimit?: number | null;
  maxUsersLimit?: number | null;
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
  requestedByUserId?: number | null;
  requestedByName: string;
  approvedByName: string;
  approvedAt: string | null;
  rejectionReason: string;
  dispatchedByName: string;
  dispatchedAt: string | null;
  receivedByName: string;
  receivedAt: string | null;
  requestNotes?: string;
  approvalNotes?: string;
  dispatchNotes?: string;
  receiptNotes?: string;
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

// ========================
// Phase 4: Financial Management & Asset Intelligence
// ========================
export interface SupplierRecord {
  id: number;
  organisationId: number;
  supplierCode: string;
  name: string;
  supplierType: string;
  contactName: string;
  email: string;
  phone: string;
  address: string;
  taxId: string;
  suppliedProductsServices: string;
  paymentTerms: string;
  status: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface SupplierDirectoryRow {
  supplier: SupplierRecord;
  totalSpend: number;
  transactionsCount: number;
  warrantiesCount: number;
  contractsCount: number;
  policiesCount: number;
}

export interface AssetFinancialRecord {
  id: number;
  organisationId: number;
  assetId: number;
  supplierId: number | null;
  fundingSource: string;
  acquisitionMethod: string;
  purchaseReference: string;
  invoiceUrl: string;
  usefulLifeYears: number;
  residualValue: string;
  depreciationStartDate: string;
  depreciationMethod: string;
  approvedBookValue: string | null;
  approvedBookValueDate: string;
  approvedByName: string;
  isLocked: boolean;
  replacementThresholdPercent: number;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface FinancialTransactionRecord {
  id: number;
  organisationId: number;
  transactionCode: string;
  assetId: number | null;
  workOrderId: number | null;
  supplierId: number | null;
  branchId: number | null;
  departmentId: number | null;
  categoryId: number | null;
  transactionType: string;
  amount: string;
  currency: string;
  transactionDate: string;
  referenceNumber: string;
  documentUrl: string;
  description: string;
  approvalStatus: string;
  approvedByName: string;
  approvedAt: string | null;
  createdByName: string;
  createdAt: string;
}

export interface FinancialTransactionRow {
  transaction: FinancialTransactionRecord;
  assetCode: string | null;
  assetName: string | null;
  supplierName: string | null;
  workOrderCode: string | null;
  branchName: string | null;
  departmentName: string | null;
  categoryName: string | null;
}

export interface DepreciationEntryRecord {
  id: number;
  organisationId: number;
  assetId: number;
  periodDate: string;
  method: string;
  openingBookValue: string;
  depreciationExpense: string;
  accumulatedDepreciation: string;
  closingBookValue: string;
  basisType: string;
  notes: string;
  recordedByName: string;
  createdAt: string;
}

export interface AssetValuationSummary {
  asset: AssetRecord;
  categoryName: string | null;
  branchName: string | null;
  departmentName: string | null;
  financial: AssetFinancialRecord | null;
  supplierName: string | null;
  depreciation: {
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
  };
  approvedBookValue: number | null;
  isLocked: boolean;
  maintenanceSpend: number;
  contractsAndInsuranceSpend: number;
  totalLifecycleCost: number;
}

export interface FinanceOverviewPayload {
  currency: string;
  summary: {
    totalAcquisitionValue: number;
    totalEstimatedBookValue: number;
    totalApprovedBookValue: number;
    approvedValuationCount: number;
    totalAccumulatedDepreciation: number;
    totalMaintenanceExpenditure: number;
    totalFinancialLedgerSpend: number;
    totalLifecycleCost: number;
    activeWarrantiesCount: number;
    expiringWarrantiesCount: number;
    expiredWarrantiesCount: number;
    activeContractsCount: number;
    expiringContractsCount: number;
    activePoliciesCount: number;
    expiringPoliciesCount: number;
    replacementCandidateCount: number;
    suppliersCount: number;
  };
  spendByCategory: Array<{ id: number; name: string; acquisitionValue: number; maintenanceSpend: number; assetCount: number }>;
  spendByBranch: Array<{ id: number; name: string; acquisitionValue: number; maintenanceSpend: number; assetCount: number }>;
  spendByDepartment: Array<{ id: number; name: string; acquisitionValue: number; maintenanceSpend: number; assetCount: number }>;
  monthlyCostTrend: Array<{ month: string; amount: number; count: number }>;
  valuations: AssetValuationSummary[];
}

export interface WarrantyRecord {
  id: number;
  organisationId: number;
  warrantyCode: string;
  assetId: number;
  supplierId: number | null;
  providerName: string;
  coverageSummary: string;
  startDate: string;
  expiryDate: string;
  documentUrl: string;
  status: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface WarrantyClaimRecord {
  id: number;
  organisationId: number;
  claimCode: string;
  warrantyId: number;
  assetId: number;
  workOrderId: number | null;
  claimDate: string;
  issueSummary: string;
  claimAmount: string;
  approvedAmount: string;
  status: string;
  resolutionNotes: string;
  submittedByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface WarrantyRow {
  warranty: WarrantyRecord;
  assetCode: string | null;
  assetName: string | null;
  supplierName: string | null;
  daysRemaining: number;
  isExpiringSoon: boolean;
  isExpired: boolean;
  claims: WarrantyClaimRecord[];
}

export interface ServiceContractRecord {
  id: number;
  organisationId: number;
  contractCode: string;
  supplierId: number | null;
  providerName: string;
  title: string;
  contractType: string;
  coverageScope: string;
  contractValue: string;
  currency: string;
  startDate: string;
  renewalDate: string;
  documentUrl: string;
  status: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceContractRow {
  contract: ServiceContractRecord;
  supplierName: string | null;
  daysToRenewal: number;
  isExpiringSoon: boolean;
  isExpired: boolean;
}

export interface InsurancePolicyRecord {
  id: number;
  organisationId: number;
  policyCode: string;
  supplierId: number | null;
  insurerName: string;
  policyNumber: string;
  coverageType: string;
  insuredValue: string;
  premiumAmount: string;
  currency: string;
  startDate: string;
  expiryDate: string;
  documentUrl: string;
  status: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface InsurancePolicyRow {
  policy: InsurancePolicyRecord;
  supplierName: string | null;
  daysRemaining: number;
  isExpiringSoon: boolean;
  isExpired: boolean;
}

export interface AssetIntelligenceItem {
  assetId: number;
  assetCode: string;
  assetName: string;
  categoryName: string | null;
  branchName: string | null;
  departmentName: string | null;
  status: string;
  condition: string;
  purchaseCost: number;
  estimatedBookValue: number;
  totalMaintenanceCost: number;
  totalLifecycleCost: number;
  faultCount: number;
  workOrderCount: number;
  totalDowntimeHours: number;
  overdueMaintenanceCount: number;
  replacementThresholdPercent: number;
  health: {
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
  };
}

export interface AssetIntelligencePayload {
  currency: string;
  summary: {
    totalEvaluated: number;
    healthyCount: number;
    monitorCount: number;
    atRiskCount: number;
    criticalCount: number;
    replacementReviewCount: number;
    averageHealthScore: number;
  };
  items: AssetIntelligenceItem[];
}

// ========================
// Phase 5: Offline Sync Types
// ========================
export type OfflineOperationType =
  | 'qr_verification'
  | 'fault_report'
  | 'work_order_update'
  | 'transfer_draft';

export interface OfflineSyncOperationInput {
  operationId: string;
  operationType: OfflineOperationType;
  clientBaseUpdatedAt?: string;
  createdAt: string;
  payload: Record<string, unknown>;
}

export interface OfflineSyncResultItem {
  operationId: string;
  status: 'applied' | 'duplicate' | 'conflict' | 'rejected';
  message: string;
  entityType?: string;
  entityId?: string;
  serverRecord?: Record<string, unknown>;
}

export interface OfflineBundleAuditCampaign {
  campaign: AuditCampaignRecord;
  items: Array<{
    id: number;
    campaignId: number;
    assetId: number;
    verificationStatus: string;
    notes: string;
    assetCode: string;
    assetName: string;
    room: string;
  }>;
}

export interface OfflineBundlePayload {
  organisationId: number;
  organisationName: string;
  currency: string;
  syncedAt: string;
  assets: AssetListRow[];
  workOrders: WorkOrderRow[];
  faults?: FaultReportRow[];
  assignments?: AssetAssignmentRow[];
  spareParts?: SparePartRecord[];
  auditCampaigns?: OfflineBundleAuditCampaign[];
  structure: {
    branches: Branch[];
    buildings: Building[];
    departments: Department[];
  };
  categories: AssetCategory[];
}

// ========================
// Phase 6: Enterprise Platform Administration
// ========================
export type PlatformCommandSection =
  | 'overview'
  | 'organisations'
  | 'subscriptions'
  | 'users'
  | 'audit_logs'
  | 'security'
  | 'infrastructure'
  | 'jobs'
  | 'integrations'
  | 'notifications'
  | 'settings';

export interface PlatformOrganisationSummary {
  organisation: Organisation;
  assetsCount: number;
  membersCount: number;
  branchesCount: number;
  openWorkOrdersCount: number;
  totalAssetValue: number;
  adminCount?: number;
  activeMembersCount?: number;
  invitedMembersCount?: number;
  suspendedMembersCount?: number;
  lastActivityAt?: string | null;
  healthIndicator?: 'healthy' | 'attention' | 'suspended';
}

export interface PlatformSettingsRecord {
  id: number;
  settingKey: string;
  maintenanceMode: boolean;
  allowPublicOrgRegistration: boolean;
  defaultSubscriptionPlan: string;
  supportEmail: string;
  platformNotice: string;
  webhookUrl: string;
  updatedAt: string;
}

export interface BackgroundJobRecord {
  id: number;
  organisationId: number | null;
  jobType: string;
  status: string;
  itemsProcessed: number;
  summary: string;
  triggeredByName: string;
  durationMs: number;
  createdAt: string;
}

export interface PlatformGrowthPoint {
  month: string;
  organisations: number;
  users: number;
  assets: number;
}

export interface PlatformActivityFeedItem {
  id: string;
  source: 'audit' | 'job';
  action: string;
  summary: string;
  actor: string;
  organisationId: number | null;
  organisationName: string | null;
  severity: 'info' | 'warning' | 'critical';
  createdAt: string;
}

export interface PlatformCriticalAlert {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  category: string;
  title: string;
  detail: string;
  targetSection:
    | 'organisations'
    | 'security'
    | 'infrastructure'
    | 'jobs'
    | 'notifications'
    | 'settings';
}

export interface PlatformApiTelemetry {
  startedAt: string;
  uptimeSeconds: number;
  totalRequests: number;
  status2xx: number;
  status4xx: number;
  status5xx: number;
  avgLatencyMs: number;
  maxLatencyMs: number;
  availabilityPercent: number | null;
  recentErrors: Array<{
    id: string;
    timestamp: string;
    method: string;
    path: string;
    statusCode: number;
    durationMs: number;
    summary: string;
  }>;
}

export interface PlatformOverviewPayload {
  stats: {
    totalOrganisations: number;
    activeOrganisations: number;
    suspendedOrganisations: number;
    onboardingOrganisations: number;
    totalUsers: number;
    totalAssets: number;
    assetsAddedThisMonth?: number;
    totalWorkOrders: number;
    totalOfflineSyncOps: number;
    pendingUpgradeRequests?: number;
    planBreakdown: Record<string, number>;
  };
  health: {
    databaseStatus: 'healthy' | 'degraded';
    databaseLatencyMs: number;
    firebaseAdminConfigured: boolean;
    firebaseTokenRevocationChecked?: boolean;
    revocationCheckWarningInProduction?: boolean;
    environment?: string;
    backups?: {
      configured: boolean;
      statusLabel: string;
      lastBackupAt: string | null;
    };
    serverTimestamp: string;
    nodeVersion: string;
  };
  apiTelemetry?: PlatformApiTelemetry;
  settings: PlatformSettingsRecord;
  recentJobs: BackgroundJobRecord[];
  growthTrend?: PlatformGrowthPoint[];
  activityFeed?: PlatformActivityFeedItem[];
  criticalAlerts?: PlatformCriticalAlert[];
  recoveryStatus?: {
    recoveryEmailConfigured: boolean;
    recoveryCodeConfigured: boolean;
    bootstrapEmailConfigured: boolean;
  };
}

export interface PlatformAuditLogRecord {
  id: number;
  actorUserId: number | null;
  actorEmail: string;
  action: string;
  targetOrganisationId: number | null;
  targetEntityType: string;
  targetEntityId: string;
  reason: string;
  summary: string;
  createdAt: string;
}

export interface PlatformSupportSessionRecord {
  id: number;
  organisationId: number;
  adminUserId: number;
  adminEmail: string;
  reason: string;
  status: 'active' | 'ended' | 'expired' | string;
  expiresAt: string;
  endedAt: string | null;
  createdAt: string;
}

export interface PlatformSupportInspectionPayload {
  status: 'ok';
  session: PlatformSupportSessionRecord;
  organisation: Organisation;
  metrics: {
    assetsCount: number;
    membersCount: number;
    openWorkOrdersCount: number;
  };
  recentAssets: Array<{
    id: number;
    assetCode: string;
    name: string;
    status: string;
    condition: string;
  }>;
  memberSummary: Array<{
    id: number;
    role: string;
    status: string;
  }>;
}

export interface PlatformUserMembershipItem {
  membershipId: number;
  organisationId: number;
  organisationName: string;
  organisationStatus: string;
  role: string;
  status: string;
  invitedEmail: string;
  createdAt: string;
}

export interface PlatformUserRecord {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  avatarUrl: string;
  isPlatformSuperAdmin: boolean;
  createdAt: string;
  updatedAt: string;
  memberships: PlatformUserMembershipItem[];
}

export interface PlatformUsersPayload {
  users: PlatformUserRecord[];
  summary: {
    totalUsers: number;
    superAdminCount: number;
    orgAdminCount: number;
    activeMemberships: number;
    invitedMemberships: number;
    suspendedMemberships: number;
    unassignedUsersCount: number;
    roleDistribution: Record<string, number>;
    singleOwnerEnforced?: boolean;
    recoveryStatus?: {
      recoveryEmailConfigured: boolean;
      recoveryCodeConfigured: boolean;
      bootstrapEmailConfigured: boolean;
    };
  };
}

export interface PlatformSecurityPayload {
  auditLogs: Array<{
    id: number;
    organisationId: number | null;
    organisationName: string | null;
    actorUserId: number | null;
    actorEmail: string;
    action: string;
    entityType: string;
    entityId: string;
    summary: string;
    createdAt: string;
  }>;
  syncAnomalies: Array<{
    id: number;
    organisationId: number;
    organisationName: string | null;
    userId: number;
    operationId: string;
    operationType: string;
    status: string;
    summary: string;
    createdAt: string;
  }>;
  orgSecurityPosture: Array<{
    organisationId: number;
    organisationName: string;
    status: string;
    activeMembers: number;
    invitedMembers: number;
    suspendedMembers: number;
    adminCount: number;
    rejectedSyncOps: number;
    lastAuditAt: string | null;
    flags: string[];
  }>;
  controls: {
    firebaseTokenRevocationChecked: boolean;
    verifiedEmailRequiredForInvites: boolean;
    ssrfWebhookGuardEnabled: boolean;
    orgIsolationEnforced: boolean;
    platformAdminEmailsConfigured: boolean;
    singleOwnerEnforced?: boolean;
    soleOwnerCount?: number;
    revocationCheckWarningInProduction?: boolean;
  };
}

export interface PlatformInfrastructurePayload {
  database: {
    status: 'healthy' | 'degraded';
    latencyMs: number;
    engine: string;
    version: string | null;
    databaseSizeBytes: number | null;
    activeConnections: number | null;
    tableCounts: Array<{ table: string; count: number }>;
  };
  api: PlatformApiTelemetry;
  runtime: {
    nodeVersion: string;
    platform: string;
    arch: string;
    pid: number;
    memoryRssMb: number;
    heapUsedMb: number;
    heapTotalMb: number;
    serverTimestamp: string;
  };
  backups: {
    configured: boolean;
    provider: string;
    statusLabel: string;
    note: string;
  };
  security?: {
    environment: string;
    firebaseTokenRevocationChecked: boolean;
    revocationCheckWarningInProduction: boolean;
  };
  recentJobs: BackgroundJobRecord[];
}

export interface PlatformIntegrationsPayload {
  firebase: {
    configured: boolean;
    projectId: string | null;
    checkRevokedEnabled: boolean;
  };
  webhook: {
    url: string;
    configured: boolean;
    ssrfGuardActive: boolean;
    allowedProtocols: string[];
  };
  offlineSync: {
    totalOps: number;
    appliedOps: number;
    conflictOps: number;
    rejectedOps: number;
    recentOps: Array<{
      id: number;
      organisationId: number;
      organisationName: string | null;
      operationId: string;
      operationType: string;
      status: string;
      summary: string;
      createdAt: string;
    }>;
  };
  endpoints: Array<{
    path: string;
    scope: string;
    description: string;
    status: 'mounted';
  }>;
}

export interface PlatformNotificationsPayload {
  settings: PlatformSettingsRecord;
  recentNotifications: Array<{
    id: number;
    organisationId: number;
    organisationName: string | null;
    recipientRole: string;
    category: string;
    title: string;
    message: string;
    entityType: string;
    entityId: string;
    isRead: boolean;
    createdAt: string;
  }>;
  summary: {
    total: number;
    unread: number;
    byCategory: Record<string, number>;
  };
}

// ========================
// Subscriptions & Manual Billing
// ========================
export type SubscriptionStatusType = 'trial' | 'active' | 'grace' | 'suspended';
export type BillingCycleType = 'monthly' | 'annual';
export type InvoiceStatusType = 'pending' | 'recorded_paid' | 'void';
export type UpgradeRequestStatusType = 'pending' | 'approved' | 'declined' | 'cancelled';

export interface SubscriptionPlanFeatures {
  qrVerification: boolean;
  offlineSync: boolean;
  maintenanceWorkflow: boolean;
  accountabilityAudits: boolean;
  financialIntelligence: boolean;
  customOverridesAllowed: boolean;
}

export interface SubscriptionPlanItem {
  id: number;
  code: 'starter' | 'professional' | 'enterprise';
  name: string;
  audience?: string;
  description: string;
  monthlyPriceCents: number;
  annualPriceCents: number;
  currency: string;
  maxUsers: number | null;
  maxAssets: number | null;
  maxBranches: number | null;
  maxStorageBytes: number | null;
  features?: SubscriptionPlanFeatures;
  isActive?: boolean;
}

export interface EvaluatedSubscriptionStatus {
  planCode: 'starter' | 'professional' | 'enterprise';
  planName: string;
  status: SubscriptionStatusType;
  billingCycle: BillingCycleType;
  trialEndsAt: string | null;
  currentPeriodStart: string;
  currentPeriodEnd: string | null;
  graceEndsAt: string | null;
  daysUntilTrialEnds: number | null;
  daysUntilGraceEnds: number | null;
  isTrialExpired: boolean;
  isGraceExpired: boolean;
  isWriteLocked: boolean;
  writeLockReason: string | null;
  overLimitResources: Array<'users' | 'assets' | 'branches' | 'storage'>;
  nearLimitResources: Array<'users' | 'assets' | 'branches' | 'storage'>;
  limits: {
    maxUsers: number | null;
    maxAssets: number | null;
    maxBranches: number | null;
    maxStorageBytes: number | null;
  };
  customOverrides: {
    maxUsers: number | null;
    maxAssets: number | null;
    maxBranches: number | null;
    maxStorageBytes: number | null;
  };
  usage: {
    usersCount: number;
    activeUsersCount: number;
    invitedUsersCount: number;
    assetsCount: number;
    branchesCount: number;
    storageBytes: number;
  };
  percentages: {
    users: number | null;
    assets: number | null;
    branches: number | null;
    storage: number | null;
  };
  onlinePaymentsConnected: false;
  paymentStatusLabel: string;
}

export interface SubscriptionHistoryItem {
  id: number;
  organisationId: number;
  organisationName?: string;
  eventType: string;
  previousPlanCode: string;
  newPlanCode: string;
  previousStatus: string;
  newStatus: string;
  reason: string;
  actorUserId: number | null;
  actorEmail: string;
  metadataJson: string;
  createdAt: string;
}

export interface SubscriptionUpgradeRequestItem {
  id: number;
  organisationId: number;
  organisationName?: string;
  requestedByUserId: number | null;
  requestedByEmail: string;
  currentPlanCode: string;
  requestedPlanCode: string;
  billingCycle: BillingCycleType;
  notes: string;
  status: UpgradeRequestStatusType;
  resolutionReason: string;
  resolvedByUserId: number | null;
  resolvedByEmail: string;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PlatformExchangeRateItem {
  id: number;
  currency: string;
  ratePerUsd: string;
  needsReview: boolean;
  updatedAt: string;
  updatedByEmail: string;
}

export interface PlatformExchangeRateHistoryItem {
  id: number;
  currency: string;
  oldRatePerUsd: string;
  newRatePerUsd: string;
  actorUserId: number | null;
  actorEmail: string;
  reason: string;
  createdAt: string;
}

export interface SubscriptionInvoiceItem {
  id: number;
  organisationId: number;
  organisationName?: string;
  invoiceNumber: string;
  planCode: string;
  billingCycle: BillingCycleType;
  amountCents: number;
  currency: string;
  baseUsdAmount?: string | null;
  fxRateUsed?: string | null;
  fxRateDate?: string | null;
  amountOverridden?: boolean;
  periodStart: string;
  periodEnd: string;
  dueDate?: string;
  status: InvoiceStatusType;
  recordedManually: boolean;
  paymentMethod?: 'bank_transfer' | 'mpesa' | 'cash' | 'other';
  paymentMethodNote: string;
  paymentReference?: string;
  notes?: string;
  voidReason?: string;
  replacedByInvoiceId?: number | null;
  replacesInvoiceId?: number | null;
  version?: number;
  revisionCount?: number;
  lastEditedAt?: string | null;
  lastEditedByEmail?: string;
  issuedDate: string;
  paidDate: string;
  recordedByUserId?: number | null;
  recordedByEmail: string;
  createdAt: string;
  updatedAt: string;
}

export interface InvoiceRevisionItem {
  id: number;
  invoiceId: number;
  organisationId: number;
  revisionNumber: number;
  oldValues: Record<string, unknown>;
  newValues: Record<string, unknown>;
  changedFields: string[];
  actorUserId: number | null;
  actorEmail: string;
  reason: string;
  createdAt: string;
}

export interface EditManualInvoiceInput {
  planCode?: 'starter' | 'professional' | 'enterprise';
  billingCycle?: BillingCycleType;
  amountCents?: number;
  currency?: string;
  amountOverridden?: boolean;
  periodStart?: string;
  periodEnd?: string;
  dueDate?: string;
  status?: InvoiceStatusType;
  paymentMethod?: 'bank_transfer' | 'mpesa' | 'cash' | 'other';
  paymentMethodNote?: string;
  paymentReference?: string;
  paidDate?: string;
  notes?: string;
  voidReason?: string;
  reason: string;
  expectedVersion?: number;
}

export interface BillingSummaryResponse {
  subscription: EvaluatedSubscriptionStatus;
  organisationCurrency?: string;
  organisationExchangeRate?: {
    currency: string;
    ratePerUsd: string;
    needsReview: boolean;
    updatedAt: string;
  } | null;
  plans: SubscriptionPlanItem[];
  history: SubscriptionHistoryItem[];
  upgradeRequests: SubscriptionUpgradeRequestItem[];
  invoices: SubscriptionInvoiceItem[];
}

export interface PlatformBillingTenantRow {
  organisationId: number;
  organisationName: string;
  organisationSlug: string;
  organisationStatus: string;
  subscription: EvaluatedSubscriptionStatus;
}

export interface PlatformBillingOverviewPayload {
  summary: {
    totalOrganisations: number;
    activeSubscriptions: number;
    trialSubscriptions: number;
    graceSubscriptions: number;
    suspendedSubscriptions: number;
    nearLimitOrganisations: number;
    overLimitOrganisations: number;
    pendingUpgradeRequests: number;
    estimatedManualMrrCents: number;
    totalRecordedPaidInvoicesCents: number;
    totalPendingInvoicesCents?: number;
    voidedInvoicesCount?: number;
    onlinePaymentsConnected: false;
    billingModeLabel: string;
  };
  plans: SubscriptionPlanItem[];
  tenants: PlatformBillingTenantRow[];
  upgradeRequests: SubscriptionUpgradeRequestItem[];
  invoices: SubscriptionInvoiceItem[];
  history: SubscriptionHistoryItem[];
  exchangeRates?: PlatformExchangeRateItem[];
  exchangeRateHistory?: PlatformExchangeRateHistoryItem[];
}




