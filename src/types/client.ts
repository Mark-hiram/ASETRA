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
