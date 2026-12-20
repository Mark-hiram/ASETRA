import { Router } from 'express';
import type { Response } from 'express';
import { and, count, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  assetCategories,
  assetEvents,
  assetFinancials,
  assets,
  branches,
  departments,
  depreciationEntries,
  faultReports,
  financialTransactions,
  insurancePolicies,
  maintenanceSchedules,
  serviceContracts,
  suppliers,
  warranties,
  warrantyClaims,
  workOrders,
} from '../../db/schema.ts';
import {
  TenantOwnershipError,
  assertAssetInOrg,
  assertBranchInOrg,
  assertCategoryInOrg,
  assertContractInOrg,
  assertDepartmentInOrg,
  assertPolicyInOrg,
  assertSupplierInOrg,
  assertWarrantyInOrg,
  assertWorkOrderInOrg,
  generateNextScopedCode,
  recordAuditLog,
  recordBackgroundJob,
} from '../../db/queries.ts';
import {
  requireAuth,
  requireOrgContext,
  requirePermission,
} from '../../middleware/auth.ts';
import type { AuthRequest } from '../../middleware/auth.ts';
import { requirePlanFeature } from '../billing/subscriptions.ts';
import {
  ACQUISITION_METHODS,
  CONTRACT_STATUSES,
  CONTRACT_TYPES,
  DEPRECIATION_METHODS,
  FINANCIAL_TX_TYPES,
  FUNDING_SOURCES,
  INSURANCE_STATUSES,
  SUPPLIER_TYPES,
  WARRANTY_CLAIM_STATUSES,
  WARRANTY_STATUSES,
  calculateDepreciation,
  evaluateAssetHealth,
  getTodayIsoDate,
  hasPermission,
  isMaintenanceOverdue,
} from '../../shared/asetra.ts';

const safeHttpUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine(
    (val) => {
      if (!val) return true;
      try {
        const parsed = new URL(val);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        return false;
      }
    },
    { message: 'URL must start with http:// or https://' }
  );

const isoDateSchema = z
  .string()
  .trim()
  .refine((val) => !val || /^\d{4}-\d{2}-\d{2}$/.test(val), {
    message: 'Date must use YYYY-MM-DD format',
  });

const nonNegDecimalSchema = z
  .union([z.number(), z.string()])
  .refine(
    (v) => {
      const s = typeof v === 'string' ? v.trim() : v;
      if (s === '') return false;
      const n = Number(s);
      return Number.isFinite(n) && n >= 0;
    },
    { message: 'Must be a non-negative number' }
  )
  .transform((v) => Number(v).toFixed(2));

const fundingValues = FUNDING_SOURCES.map((f) => f.value) as [string, ...string[]];
const acquisitionValues = ACQUISITION_METHODS.map((a) => a.value) as [string, ...string[]];
const depMethodValues = DEPRECIATION_METHODS.map((d) => d.value) as [string, ...string[]];
const txTypeValues = FINANCIAL_TX_TYPES.map((t) => t.value) as [string, ...string[]];
const supplierTypeValues = SUPPLIER_TYPES.map((s) => s.value) as [string, ...string[]];
const warrantyStatusValues = WARRANTY_STATUSES.map((w) => w.value) as [string, ...string[]];
const claimStatusValues = WARRANTY_CLAIM_STATUSES.map((c) => c.value) as [string, ...string[]];
const contractTypeValues = CONTRACT_TYPES.map((c) => c.value) as [string, ...string[]];
const contractStatusValues = CONTRACT_STATUSES.map((c) => c.value) as [string, ...string[]];
const insuranceStatusValues = INSURANCE_STATUSES.map((i) => i.value) as [string, ...string[]];

const upsertAssetFinancialSchema = z
  .object({
    supplierId: z.number().int().positive().nullable().optional(),
    fundingSource: z.enum(fundingValues).default('capex'),
    acquisitionMethod: z.enum(acquisitionValues).default('purchase'),
    purchaseReference: z.string().trim().max(120).default(''),
    invoiceUrl: safeHttpUrlSchema.default(''),
    usefulLifeYears: z.number().int().min(1).max(100).default(5),
    residualValue: nonNegDecimalSchema.default('0.00'),
    depreciationStartDate: isoDateSchema.default(''),
    depreciationMethod: z.enum(depMethodValues).default('straight_line'),
    replacementThresholdPercent: z.number().int().min(10).max(100).default(65),
    notes: z.string().trim().max(1000).default(''),
  })
  .strict();

const approveValuationSchema = z
  .object({
    approvedBookValue: nonNegDecimalSchema,
    approvedBookValueDate: isoDateSchema.default(''),
    lockRecord: z.boolean().default(true),
    notes: z.string().trim().max(600).default(''),
  })
  .strict();

const runDepreciationSchema = z
  .object({
    asOfDate: isoDateSchema.default(''),
    assetId: z.number().int().positive().optional(),
    notes: z.string().trim().max(400).default(''),
  })
  .strict();

const createTransactionSchema = z
  .object({
    assetId: z.number().int().positive().nullable().optional(),
    workOrderId: z.number().int().positive().nullable().optional(),
    supplierId: z.number().int().positive().nullable().optional(),
    branchId: z.number().int().positive().nullable().optional(),
    departmentId: z.number().int().positive().nullable().optional(),
    categoryId: z.number().int().positive().nullable().optional(),
    transactionType: z.enum(txTypeValues),
    amount: nonNegDecimalSchema,
    transactionDate: isoDateSchema.default(''),
    referenceNumber: z.string().trim().max(120).default(''),
    documentUrl: safeHttpUrlSchema.default(''),
    description: z.string().trim().min(2).max(500),
  })
  .strict();

const createSupplierSchema = z
  .object({
    name: z.string().trim().min(2).max(160),
    supplierType: z.enum(supplierTypeValues).default('vendor'),
    contactName: z.string().trim().max(120).default(''),
    email: z.string().trim().email('Invalid supplier email').or(z.literal('')).default(''),
    phone: z.string().trim().max(40).default(''),
    address: z.string().trim().max(240).default(''),
    taxId: z.string().trim().max(80).default(''),
    suppliedProductsServices: z.string().trim().max(400).default(''),
    paymentTerms: z.string().trim().max(80).default('Net 30'),
    status: z.enum(['active', 'inactive']).default('active'),
    notes: z.string().trim().max(600).default(''),
  })
  .strict();

const updateSupplierSchema = createSupplierSchema.partial().strict();

const createWarrantySchema = z
  .object({
    assetId: z.number().int().positive(),
    supplierId: z.number().int().positive().nullable().optional(),
    providerName: z.string().trim().min(2).max(160),
    coverageSummary: z.string().trim().max(600).default(''),
    startDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Start date is required (YYYY-MM-DD)'),
    expiryDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expiry date is required (YYYY-MM-DD)'),
    documentUrl: safeHttpUrlSchema.default(''),
    status: z.enum(warrantyStatusValues).default('active'),
    notes: z.string().trim().max(600).default(''),
  })
  .strict();

const updateWarrantySchema = createWarrantySchema.omit({ assetId: true }).partial().strict();

const createWarrantyClaimSchema = z
  .object({
    workOrderId: z.number().int().positive().nullable().optional(),
    claimDate: isoDateSchema.default(''),
    issueSummary: z.string().trim().min(3).max(600),
    claimAmount: nonNegDecimalSchema.default('0.00'),
    resolutionNotes: z.string().trim().max(600).default(''),
  })
  .strict();

const updateWarrantyClaimSchema = z
  .object({
    status: z.enum(claimStatusValues).optional(),
    approvedAmount: nonNegDecimalSchema.optional(),
    resolutionNotes: z.string().trim().max(600).optional(),
  })
  .strict();

const createContractSchema = z
  .object({
    supplierId: z.number().int().positive().nullable().optional(),
    providerName: z.string().trim().min(2).max(160),
    title: z.string().trim().min(2).max(180),
    contractType: z.enum(contractTypeValues).default('maintenance_sla'),
    coverageScope: z.string().trim().max(600).default(''),
    contractValue: nonNegDecimalSchema.default('0.00'),
    startDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Start date is required (YYYY-MM-DD)'),
    renewalDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Renewal date is required (YYYY-MM-DD)'),
    documentUrl: safeHttpUrlSchema.default(''),
    status: z.enum(contractStatusValues).default('active'),
    notes: z.string().trim().max(600).default(''),
  })
  .strict();

const updateContractSchema = createContractSchema.partial().strict();

const createPolicySchema = z
  .object({
    supplierId: z.number().int().positive().nullable().optional(),
    insurerName: z.string().trim().min(2).max(160),
    policyNumber: z.string().trim().min(2).max(100),
    coverageType: z.string().trim().min(2).max(120).default('All Risk Equipment'),
    insuredValue: nonNegDecimalSchema.default('0.00'),
    premiumAmount: nonNegDecimalSchema.default('0.00'),
    startDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Start date is required (YYYY-MM-DD)'),
    expiryDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expiry date is required (YYYY-MM-DD)'),
    documentUrl: safeHttpUrlSchema.default(''),
    status: z.enum(insuranceStatusValues).default('active'),
    notes: z.string().trim().max(600).default(''),
  })
  .strict();

const updatePolicySchema = createPolicySchema.partial().strict();

const reportAuditSchema = z
  .object({
    reportName: z.string().trim().min(2).max(120),
    format: z.enum(['csv', 'xlsx', 'pdf']),
    rowCount: z.number().int().min(0).max(100000),
  })
  .strict();

function sendZodError(res: Response, parsedError: z.ZodError) {
  const first = parsedError.issues[0];
  res.status(400).json({
    error: first ? `${first.path.join('.') || 'Input'}: ${first.message}` : 'Invalid request payload.',
    issues: parsedError.issues,
  });
}

function handleDomainError(res: Response, error: unknown, fallbackMessage: string) {
  if (error instanceof TenantOwnershipError) {
    res.status(error.statusCode).json({ error: error.message });
    return;
  }
  if ((error as any)?.code === '23505') {
    res.status(409).json({ error: 'A record with this unique identifier already exists.' });
    return;
  }
  console.error(fallbackMessage, error);
  res.status(500).json({ error: fallbackMessage });
}

function daysBetweenToday(targetIsoDate: string, todayIso: string): number {
  const target = new Date(`${targetIsoDate}T00:00:00Z`);
  const today = new Date(`${todayIso}T00:00:00Z`);
  if (Number.isNaN(target.getTime()) || Number.isNaN(today.getTime())) return 9999;
  return Math.ceil((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export interface FinanceDatasetSnapshot {
  assetsList: Array<typeof assets.$inferSelect>;
  categoriesList: Array<typeof assetCategories.$inferSelect>;
  branchesList: Array<typeof branches.$inferSelect>;
  departmentsList: Array<typeof departments.$inferSelect>;
  financialsList: Array<typeof assetFinancials.$inferSelect>;
  transactionsList: Array<typeof financialTransactions.$inferSelect>;
  depreciationList: Array<typeof depreciationEntries.$inferSelect>;
  suppliersList: Array<typeof suppliers.$inferSelect>;
  warrantiesList: Array<typeof warranties.$inferSelect>;
  claimsList: Array<typeof warrantyClaims.$inferSelect>;
  contractsList: Array<typeof serviceContracts.$inferSelect>;
  policiesList: Array<typeof insurancePolicies.$inferSelect>;
  workOrdersList: Array<typeof workOrders.$inferSelect>;
  faultsList: Array<typeof faultReports.$inferSelect>;
  schedulesList: Array<typeof maintenanceSchedules.$inferSelect>;
}

export interface FinanceRouterDeps {
  requireAuthMiddleware: typeof requireAuth;
  requireOrgContextMiddleware: typeof requireOrgContext;
  requirePlanFeatureMiddleware: typeof requirePlanFeature;
  assertAssetInOrg: typeof assertAssetInOrg;
  assertSupplierInOrg: typeof assertSupplierInOrg;
  assertWorkOrderInOrg: typeof assertWorkOrderInOrg;
  assertBranchInOrg: typeof assertBranchInOrg;
  assertDepartmentInOrg: typeof assertDepartmentInOrg;
  assertCategoryInOrg: typeof assertCategoryInOrg;
  assertWarrantyInOrg: typeof assertWarrantyInOrg;
  assertContractInOrg: typeof assertContractInOrg;
  assertPolicyInOrg: typeof assertPolicyInOrg;
  recordAuditLog: typeof recordAuditLog;
  recordBackgroundJob: typeof recordBackgroundJob;

  getFinanceSnapshot: (organisationId: number) => Promise<FinanceDatasetSnapshot>;
  getAssetFinancialByAssetId: (
    organisationId: number,
    assetId: number
  ) => Promise<typeof assetFinancials.$inferSelect | null>;
  upsertAssetFinancial: (input: {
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
    replacementThresholdPercent: number;
    notes: string;
    onAuditInTx?: (tx: any, row: typeof assetFinancials.$inferSelect) => Promise<void>;
  }) => Promise<typeof assetFinancials.$inferSelect>;
  approveAssetValuation: (input: {
    organisationId: number;
    assetId: number;
    approvedBookValue: string;
    approvedBookValueDate: string;
    lockRecord: boolean;
    notes: string;
    actorUserId: number;
    actorName: string;
    defaultMethod: string;
    openingBookValue: string;
    accumulatedDepreciation: string;
    onAuditInTx?: (tx: any, row: typeof assetFinancials.$inferSelect) => Promise<void>;
  }) => Promise<typeof assetFinancials.$inferSelect>;
  unlockAssetFinancial: (
    organisationId: number,
    assetId: number,
    onAuditInTx?: (tx: any, row: typeof assetFinancials.$inferSelect) => Promise<void>
  ) => Promise<typeof assetFinancials.$inferSelect | null>;
  insertDepreciationSnapshots: (
    organisationId: number,
    entries: Array<{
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
      recordedByUserId: number;
      recordedByName: string;
    }>,
    onAuditInTx?: (tx: any, rows: Array<typeof depreciationEntries.$inferSelect>) => Promise<void>
  ) => Promise<Array<typeof depreciationEntries.$inferSelect>>;
  createTransaction: (input: {
    organisationId: number;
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
    actorUserId: number;
    actorName: string;
    onAuditInTx?: (tx: any, row: typeof financialTransactions.$inferSelect) => Promise<void>;
  }) => Promise<typeof financialTransactions.$inferSelect>;
  approveTransaction: (input: {
    organisationId: number;
    transactionId: number;
    actorUserId: number;
    actorName: string;
    onAuditInTx?: (tx: any, row: typeof financialTransactions.$inferSelect) => Promise<void>;
  }) => Promise<typeof financialTransactions.$inferSelect | null>;
  createSupplier: (input: {
    organisationId: number;
    data: z.infer<typeof createSupplierSchema>;
    onAuditInTx?: (tx: any, row: typeof suppliers.$inferSelect) => Promise<void>;
  }) => Promise<typeof suppliers.$inferSelect>;
  updateSupplier: (
    organisationId: number,
    supplierId: number,
    updates: Record<string, unknown>,
    onAuditInTx?: (tx: any, row: typeof suppliers.$inferSelect) => Promise<void>
  ) => Promise<typeof suppliers.$inferSelect | null>;
  createWarranty: (input: {
    organisationId: number;
    data: z.infer<typeof createWarrantySchema>;
    onAuditInTx?: (tx: any, row: typeof warranties.$inferSelect) => Promise<void>;
  }) => Promise<typeof warranties.$inferSelect>;
  updateWarranty: (
    organisationId: number,
    warrantyId: number,
    updates: Record<string, unknown>,
    onAuditInTx?: (tx: any, row: typeof warranties.$inferSelect) => Promise<void>
  ) => Promise<typeof warranties.$inferSelect | null>;
  createWarrantyClaim: (input: {
    organisationId: number;
    warrantyId: number;
    assetId: number;
    workOrderId: number | null;
    claimDate: string;
    issueSummary: string;
    claimAmount: string;
    resolutionNotes: string;
    actorUserId: number;
    actorName: string;
    onAuditInTx?: (tx: any, row: typeof warrantyClaims.$inferSelect) => Promise<void>;
  }) => Promise<typeof warrantyClaims.$inferSelect>;
  updateWarrantyClaim: (
    organisationId: number,
    claimId: number,
    updates: Record<string, unknown>,
    onAuditInTx?: (tx: any, row: typeof warrantyClaims.$inferSelect) => Promise<void>
  ) => Promise<typeof warrantyClaims.$inferSelect | null>;
  createContract: (input: {
    organisationId: number;
    currency: string;
    data: z.infer<typeof createContractSchema>;
    onAuditInTx?: (tx: any, row: typeof serviceContracts.$inferSelect) => Promise<void>;
  }) => Promise<typeof serviceContracts.$inferSelect>;
  updateContract: (
    organisationId: number,
    contractId: number,
    updates: Record<string, unknown>,
    onAuditInTx?: (tx: any, row: typeof serviceContracts.$inferSelect) => Promise<void>
  ) => Promise<typeof serviceContracts.$inferSelect | null>;
  createPolicy: (input: {
    organisationId: number;
    currency: string;
    data: z.infer<typeof createPolicySchema>;
    onAuditInTx?: (tx: any, row: typeof insurancePolicies.$inferSelect) => Promise<void>;
  }) => Promise<typeof insurancePolicies.$inferSelect>;
  updatePolicy: (
    organisationId: number,
    policyId: number,
    updates: Record<string, unknown>,
    onAuditInTx?: (tx: any, row: typeof insurancePolicies.$inferSelect) => Promise<void>
  ) => Promise<typeof insurancePolicies.$inferSelect | null>;
}

const defaultFinanceDeps: FinanceRouterDeps = {
  requireAuthMiddleware: requireAuth,
  requireOrgContextMiddleware: requireOrgContext,
  requirePlanFeatureMiddleware: requirePlanFeature,
  assertAssetInOrg,
  assertSupplierInOrg,
  assertWorkOrderInOrg,
  assertBranchInOrg,
  assertDepartmentInOrg,
  assertCategoryInOrg,
  assertWarrantyInOrg,
  assertContractInOrg,
  assertPolicyInOrg,
  recordAuditLog,
  recordBackgroundJob,

  async getFinanceSnapshot(organisationId) {
    const [
      assetsList,
      categoriesList,
      branchesList,
      departmentsList,
      financialsList,
      transactionsList,
      depreciationList,
      suppliersList,
      warrantiesList,
      claimsList,
      contractsList,
      policiesList,
      workOrdersList,
      faultsList,
      schedulesList,
    ] = await Promise.all([
      db.select().from(assets).where(eq(assets.organisationId, organisationId)),
      db.select().from(assetCategories).where(eq(assetCategories.organisationId, organisationId)),
      db.select().from(branches).where(eq(branches.organisationId, organisationId)),
      db.select().from(departments).where(eq(departments.organisationId, organisationId)),
      db.select().from(assetFinancials).where(eq(assetFinancials.organisationId, organisationId)),
      db
        .select()
        .from(financialTransactions)
        .where(eq(financialTransactions.organisationId, organisationId))
        .orderBy(desc(financialTransactions.transactionDate), desc(financialTransactions.createdAt)),
      db
        .select()
        .from(depreciationEntries)
        .where(eq(depreciationEntries.organisationId, organisationId))
        .orderBy(desc(depreciationEntries.periodDate), desc(depreciationEntries.createdAt)),
      db
        .select()
        .from(suppliers)
        .where(eq(suppliers.organisationId, organisationId))
        .orderBy(suppliers.name),
      db
        .select()
        .from(warranties)
        .where(eq(warranties.organisationId, organisationId))
        .orderBy(warranties.expiryDate),
      db
        .select()
        .from(warrantyClaims)
        .where(eq(warrantyClaims.organisationId, organisationId))
        .orderBy(desc(warrantyClaims.createdAt)),
      db
        .select()
        .from(serviceContracts)
        .where(eq(serviceContracts.organisationId, organisationId))
        .orderBy(serviceContracts.renewalDate),
      db
        .select()
        .from(insurancePolicies)
        .where(eq(insurancePolicies.organisationId, organisationId))
        .orderBy(insurancePolicies.expiryDate),
      db.select().from(workOrders).where(eq(workOrders.organisationId, organisationId)),
      db.select().from(faultReports).where(eq(faultReports.organisationId, organisationId)),
      db
        .select()
        .from(maintenanceSchedules)
        .where(eq(maintenanceSchedules.organisationId, organisationId)),
    ]);

    return {
      assetsList,
      categoriesList,
      branchesList,
      departmentsList,
      financialsList,
      transactionsList,
      depreciationList,
      suppliersList,
      warrantiesList,
      claimsList,
      contractsList,
      policiesList,
      workOrdersList,
      faultsList,
      schedulesList,
    };
  },

  async getAssetFinancialByAssetId(organisationId, assetId) {
    const [row] = await db
      .select()
      .from(assetFinancials)
      .where(
        and(eq(assetFinancials.organisationId, organisationId), eq(assetFinancials.assetId, assetId))
      )
      .limit(1);
    return row ?? null;
  },

  async upsertAssetFinancial(input) {
    return db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(assetFinancials)
        .where(
          and(
            eq(assetFinancials.organisationId, input.organisationId),
            eq(assetFinancials.assetId, input.assetId)
          )
        )
        .for('update')
        .limit(1);

      if (existing?.isLocked) {
        throw new TenantOwnershipError(
          403,
          'Financial record is locked following accounting valuation approval. Unlock it first with finance approval permission.'
        );
      }

      if (existing) {
        const [updated] = await tx
          .update(assetFinancials)
          .set({
            supplierId: input.supplierId,
            fundingSource: input.fundingSource,
            acquisitionMethod: input.acquisitionMethod,
            purchaseReference: input.purchaseReference,
            invoiceUrl: input.invoiceUrl,
            usefulLifeYears: input.usefulLifeYears,
            residualValue: input.residualValue,
            depreciationStartDate: input.depreciationStartDate,
            depreciationMethod: input.depreciationMethod,
            replacementThresholdPercent: input.replacementThresholdPercent,
            notes: input.notes,
            updatedAt: new Date(),
          })
          .where(eq(assetFinancials.id, existing.id))
          .returning();
        if (input.onAuditInTx) {
          await input.onAuditInTx(tx, updated);
        }
        return updated;
      }

      const [created] = await tx
        .insert(assetFinancials)
        .values({
          organisationId: input.organisationId,
          assetId: input.assetId,
          supplierId: input.supplierId,
          fundingSource: input.fundingSource,
          acquisitionMethod: input.acquisitionMethod,
          purchaseReference: input.purchaseReference,
          invoiceUrl: input.invoiceUrl,
          usefulLifeYears: input.usefulLifeYears,
          residualValue: input.residualValue,
          depreciationStartDate: input.depreciationStartDate,
          depreciationMethod: input.depreciationMethod,
          replacementThresholdPercent: input.replacementThresholdPercent,
          notes: input.notes,
        })
        .returning();
      if (input.onAuditInTx) {
        await input.onAuditInTx(tx, created);
      }
      return created;
    });
  },

  async approveAssetValuation(input) {
    return db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(assetFinancials)
        .where(
          and(
            eq(assetFinancials.organisationId, input.organisationId),
            eq(assetFinancials.assetId, input.assetId)
          )
        )
        .for('update')
        .limit(1);

      const effectiveDate = input.approvedBookValueDate || getTodayIsoDate();
      let record: typeof assetFinancials.$inferSelect;

      if (existing) {
        const [updated] = await tx
          .update(assetFinancials)
          .set({
            approvedBookValue: input.approvedBookValue,
            approvedBookValueDate: effectiveDate,
            approvedByUserId: input.actorUserId,
            approvedByName: input.actorName,
            isLocked: input.lockRecord,
            notes: input.notes ? input.notes : existing.notes,
            updatedAt: new Date(),
          })
          .where(eq(assetFinancials.id, existing.id))
          .returning();
        record = updated;
      } else {
        const [created] = await tx
          .insert(assetFinancials)
          .values({
            organisationId: input.organisationId,
            assetId: input.assetId,
            depreciationMethod: input.defaultMethod,
            approvedBookValue: input.approvedBookValue,
            approvedBookValueDate: effectiveDate,
            approvedByUserId: input.actorUserId,
            approvedByName: input.actorName,
            isLocked: input.lockRecord,
            notes: input.notes,
          })
          .returning();
        record = created;
      }

      await tx.insert(depreciationEntries).values({
        organisationId: input.organisationId,
        assetId: input.assetId,
        periodDate: effectiveDate,
        method: record.depreciationMethod,
        openingBookValue: input.openingBookValue,
        depreciationExpense: '0.00',
        accumulatedDepreciation: input.accumulatedDepreciation,
        closingBookValue: input.approvedBookValue,
        basisType: 'approved',
        notes: input.notes || 'Approved accounting valuation snapshot.',
        recordedByUserId: input.actorUserId,
        recordedByName: input.actorName,
      });

      await tx.insert(assetEvents).values({
        organisationId: input.organisationId,
        assetId: input.assetId,
        eventType: 'valuation_approved',
        summary: `Approved book value recorded (${input.approvedBookValue}) by ${input.actorName}${input.lockRecord ? ' [Record Locked]' : ''}.`,
        actorUserId: input.actorUserId,
        actorName: input.actorName,
      });

      if (input.onAuditInTx) {
        await input.onAuditInTx(tx, record);
      }

      return record;
    });
  },

  async unlockAssetFinancial(organisationId, assetId, onAuditInTx) {
    return db.transaction(async (tx) => {
      const [updated] = await tx
        .update(assetFinancials)
        .set({ isLocked: false, updatedAt: new Date() })
        .where(
          and(eq(assetFinancials.organisationId, organisationId), eq(assetFinancials.assetId, assetId))
        )
        .returning();
      if (!updated) return null;
      if (onAuditInTx) {
        await onAuditInTx(tx, updated);
      }
      return updated;
    });
  },

  async insertDepreciationSnapshots(_organisationId, entries, onAuditInTx) {
    return db.transaction(async (tx) => {
      const inserted =
        entries.length === 0 ? [] : await tx.insert(depreciationEntries).values(entries).returning();
      if (onAuditInTx) {
        await onAuditInTx(tx, inserted);
      }
      return inserted;
    });
  },

  async createTransaction(input) {
    return db.transaction(async (tx) => {
      const [{ total }] = await tx
        .select({ total: count() })
        .from(financialTransactions)
        .where(eq(financialTransactions.organisationId, input.organisationId));
      const year = new Date().getFullYear();
      const code = await generateNextScopedCode(tx, {
        organisationId: input.organisationId,
        counterKey: `fin_tx:${year}`,
        prefix: 'FIN',
        includeYear: true,
        padLength: 4,
        seedFloor: Number(total),
      });
      const [row] = await tx
        .insert(financialTransactions)
        .values({
          organisationId: input.organisationId,
          transactionCode: code,
          assetId: input.assetId,
          workOrderId: input.workOrderId,
          supplierId: input.supplierId,
          branchId: input.branchId,
          departmentId: input.departmentId,
          categoryId: input.categoryId,
          transactionType: input.transactionType,
          amount: input.amount,
          currency: input.currency,
          transactionDate: input.transactionDate || getTodayIsoDate(),
          referenceNumber: input.referenceNumber,
          documentUrl: input.documentUrl,
          description: input.description,
          approvalStatus: 'recorded',
          createdByUserId: input.actorUserId,
          createdByName: input.actorName,
        })
        .returning();
      if (input.onAuditInTx) {
        await input.onAuditInTx(tx, row);
      }
      return row;
    });
  },

  async approveTransaction(input) {
    return db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(financialTransactions)
        .where(
          and(
            eq(financialTransactions.id, input.transactionId),
            eq(financialTransactions.organisationId, input.organisationId)
          )
        )
        .for('update')
        .limit(1);
      if (!existing) return null;
      if (existing.approvalStatus === 'approved') {
        throw new TenantOwnershipError(409, 'Financial transaction is already approved.');
      }
      if (existing.createdByUserId !== null && existing.createdByUserId === input.actorUserId) {
        throw new TenantOwnershipError(
          403,
          'Separation of duties: the user who recorded a financial transaction cannot approve it.'
        );
      }
      const [updated] = await tx
        .update(financialTransactions)
        .set({
          approvalStatus: 'approved',
          approvedByUserId: input.actorUserId,
          approvedByName: input.actorName,
          approvedAt: new Date(),
        })
        .where(eq(financialTransactions.id, existing.id))
        .returning();
      if (input.onAuditInTx) {
        await input.onAuditInTx(tx, updated);
      }
      return updated;
    });
  },

  async createSupplier({ organisationId, data, onAuditInTx }) {
    return db.transaction(async (tx) => {
      const [{ total }] = await tx
        .select({ total: count() })
        .from(suppliers)
        .where(eq(suppliers.organisationId, organisationId));
      const year = new Date().getFullYear();
      const code = await generateNextScopedCode(tx, {
        organisationId,
        counterKey: `supplier:${year}`,
        prefix: 'SUP',
        includeYear: true,
        padLength: 4,
        seedFloor: Number(total),
      });
      const [row] = await tx
        .insert(suppliers)
        .values({
          organisationId,
          supplierCode: code,
          name: data.name,
          supplierType: data.supplierType,
          contactName: data.contactName,
          email: data.email,
          phone: data.phone,
          address: data.address,
          taxId: data.taxId,
          suppliedProductsServices: data.suppliedProductsServices,
          paymentTerms: data.paymentTerms,
          status: data.status,
          notes: data.notes,
        })
        .returning();
      if (onAuditInTx) {
        await onAuditInTx(tx, row);
      }
      return row;
    });
  },

  async updateSupplier(organisationId, supplierId, updates, onAuditInTx) {
    return db.transaction(async (tx) => {
      const [updated] = await tx
        .update(suppliers)
        .set({ ...updates, updatedAt: new Date() })
        .where(and(eq(suppliers.id, supplierId), eq(suppliers.organisationId, organisationId)))
        .returning();
      if (!updated) return null;
      if (onAuditInTx) {
        await onAuditInTx(tx, updated);
      }
      return updated;
    });
  },

  async createWarranty({ organisationId, data, onAuditInTx }) {
    return db.transaction(async (tx) => {
      const [{ total }] = await tx
        .select({ total: count() })
        .from(warranties)
        .where(eq(warranties.organisationId, organisationId));
      const year = new Date().getFullYear();
      const code = await generateNextScopedCode(tx, {
        organisationId,
        counterKey: `warranty:${year}`,
        prefix: 'WRN',
        includeYear: true,
        padLength: 4,
        seedFloor: Number(total),
      });
      const [row] = await tx
        .insert(warranties)
        .values({
          organisationId,
          warrantyCode: code,
          assetId: data.assetId,
          supplierId: data.supplierId ?? null,
          providerName: data.providerName,
          coverageSummary: data.coverageSummary,
          startDate: data.startDate,
          expiryDate: data.expiryDate,
          documentUrl: data.documentUrl,
          status: data.status,
          notes: data.notes,
        })
        .returning();
      if (onAuditInTx) {
        await onAuditInTx(tx, row);
      }
      return row;
    });
  },

  async updateWarranty(organisationId, warrantyId, updates, onAuditInTx) {
    return db.transaction(async (tx) => {
      const [updated] = await tx
        .update(warranties)
        .set({ ...updates, updatedAt: new Date() })
        .where(and(eq(warranties.id, warrantyId), eq(warranties.organisationId, organisationId)))
        .returning();
      if (!updated) return null;
      if (onAuditInTx) {
        await onAuditInTx(tx, updated);
      }
      return updated;
    });
  },

  async createWarrantyClaim(input) {
    return db.transaction(async (tx) => {
      const [{ total }] = await tx
        .select({ total: count() })
        .from(warrantyClaims)
        .where(eq(warrantyClaims.organisationId, input.organisationId));
      const year = new Date().getFullYear();
      const code = await generateNextScopedCode(tx, {
        organisationId: input.organisationId,
        counterKey: `warranty_claim:${year}`,
        prefix: 'CLM',
        includeYear: true,
        padLength: 4,
        seedFloor: Number(total),
      });
      const [row] = await tx
        .insert(warrantyClaims)
        .values({
          organisationId: input.organisationId,
          claimCode: code,
          warrantyId: input.warrantyId,
          assetId: input.assetId,
          workOrderId: input.workOrderId,
          claimDate: input.claimDate || getTodayIsoDate(),
          issueSummary: input.issueSummary,
          claimAmount: input.claimAmount,
          status: 'submitted',
          resolutionNotes: input.resolutionNotes,
          submittedByUserId: input.actorUserId,
          submittedByName: input.actorName,
        })
        .returning();
      if (input.onAuditInTx) {
        await input.onAuditInTx(tx, row);
      }
      return row;
    });
  },

  async updateWarrantyClaim(organisationId, claimId, updates, onAuditInTx) {
    return db.transaction(async (tx) => {
      const [updated] = await tx
        .update(warrantyClaims)
        .set({ ...updates, updatedAt: new Date() })
        .where(
          and(eq(warrantyClaims.id, claimId), eq(warrantyClaims.organisationId, organisationId))
        )
        .returning();
      if (!updated) return null;
      if (onAuditInTx) {
        await onAuditInTx(tx, updated);
      }
      return updated;
    });
  },

  async createContract({ organisationId, currency, data, onAuditInTx }) {
    return db.transaction(async (tx) => {
      const [{ total }] = await tx
        .select({ total: count() })
        .from(serviceContracts)
        .where(eq(serviceContracts.organisationId, organisationId));
      const year = new Date().getFullYear();
      const code = await generateNextScopedCode(tx, {
        organisationId,
        counterKey: `contract:${year}`,
        prefix: 'CTR',
        includeYear: true,
        padLength: 4,
        seedFloor: Number(total),
      });
      const [row] = await tx
        .insert(serviceContracts)
        .values({
          organisationId,
          contractCode: code,
          supplierId: data.supplierId ?? null,
          providerName: data.providerName,
          title: data.title,
          contractType: data.contractType,
          coverageScope: data.coverageScope,
          contractValue: data.contractValue,
          currency,
          startDate: data.startDate,
          renewalDate: data.renewalDate,
          documentUrl: data.documentUrl,
          status: data.status,
          notes: data.notes,
        })
        .returning();
      if (onAuditInTx) {
        await onAuditInTx(tx, row);
      }
      return row;
    });
  },

  async updateContract(organisationId, contractId, updates, onAuditInTx) {
    return db.transaction(async (tx) => {
      const [updated] = await tx
        .update(serviceContracts)
        .set({ ...updates, updatedAt: new Date() })
        .where(
          and(
            eq(serviceContracts.id, contractId),
            eq(serviceContracts.organisationId, organisationId)
          )
        )
        .returning();
      if (!updated) return null;
      if (onAuditInTx) {
        await onAuditInTx(tx, updated);
      }
      return updated;
    });
  },

  async createPolicy({ organisationId, currency, data, onAuditInTx }) {
    return db.transaction(async (tx) => {
      const [{ total }] = await tx
        .select({ total: count() })
        .from(insurancePolicies)
        .where(eq(insurancePolicies.organisationId, organisationId));
      const year = new Date().getFullYear();
      const code = await generateNextScopedCode(tx, {
        organisationId,
        counterKey: `policy:${year}`,
        prefix: 'INS',
        includeYear: true,
        padLength: 4,
        seedFloor: Number(total),
      });
      const [row] = await tx
        .insert(insurancePolicies)
        .values({
          organisationId,
          policyCode: code,
          supplierId: data.supplierId ?? null,
          insurerName: data.insurerName,
          policyNumber: data.policyNumber,
          coverageType: data.coverageType,
          insuredValue: data.insuredValue,
          premiumAmount: data.premiumAmount,
          currency,
          startDate: data.startDate,
          expiryDate: data.expiryDate,
          documentUrl: data.documentUrl,
          status: data.status,
          notes: data.notes,
        })
        .returning();
      if (onAuditInTx) {
        await onAuditInTx(tx, row);
      }
      return row;
    });
  },

  async updatePolicy(organisationId, policyId, updates, onAuditInTx) {
    return db.transaction(async (tx) => {
      const [updated] = await tx
        .update(insurancePolicies)
        .set({ ...updates, updatedAt: new Date() })
        .where(
          and(
            eq(insurancePolicies.id, policyId),
            eq(insurancePolicies.organisationId, organisationId)
          )
        )
        .returning();
      if (!updated) return null;
      if (onAuditInTx) {
        await onAuditInTx(tx, updated);
      }
      return updated;
    });
  },
};

function buildValuationsAndIntelligence(snapshot: FinanceDatasetSnapshot) {
  const today = getTodayIsoDate();
  const catMap = new Map(snapshot.categoriesList.map((c) => [c.id, c]));
  const branchMap = new Map(snapshot.branchesList.map((b) => [b.id, b]));
  const deptMap = new Map(snapshot.departmentsList.map((d) => [d.id, d]));
  const finMap = new Map(snapshot.financialsList.map((f) => [f.assetId, f]));
  const supplierMap = new Map(snapshot.suppliersList.map((s) => [s.id, s]));

  // Aggregate work orders and non-duplicate financial transactions per asset
  const woByAsset = new Map<number, Array<typeof workOrders.$inferSelect>>();
  for (const wo of snapshot.workOrdersList) {
    const arr = woByAsset.get(wo.assetId) || [];
    arr.push(wo);
    woByAsset.set(wo.assetId, arr);
  }

  const txByAsset = new Map<number, Array<typeof financialTransactions.$inferSelect>>();
  for (const tx of snapshot.transactionsList) {
    if (!tx.assetId) continue;
    const arr = txByAsset.get(tx.assetId) || [];
    arr.push(tx);
    txByAsset.set(tx.assetId, arr);
  }

  const faultsByAsset = new Map<number, number>();
  for (const flt of snapshot.faultsList) {
    faultsByAsset.set(flt.assetId, (faultsByAsset.get(flt.assetId) || 0) + 1);
  }

  const overdueSchedsByAsset = new Map<number, number>();
  for (const sch of snapshot.schedulesList) {
    if (sch.assetId && isMaintenanceOverdue(sch.nextDueDate, sch.status, today)) {
      overdueSchedsByAsset.set(sch.assetId, (overdueSchedsByAsset.get(sch.assetId) || 0) + 1);
    }
  }

  const valuations = snapshot.assetsList.map((asset) => {
    const cat = catMap.get(asset.categoryId);
    const fin = finMap.get(asset.id) ?? null;
    const supplier = fin?.supplierId ? supplierMap.get(fin.supplierId) : null;
    const purchaseCost = Number(asset.purchaseCost) || 0;
    const usefulLifeYears = fin?.usefulLifeYears ?? cat?.defaultUsefulLifeYears ?? 5;
    const residualValue = fin ? Number(fin.residualValue) || 0 : 0;
    const startDate = fin?.depreciationStartDate || asset.purchaseDate || '';
    const method = fin?.depreciationMethod || cat?.depreciationMethod || 'straight_line';

    const depreciation = calculateDepreciation({
      purchaseCost,
      residualValue,
      usefulLifeYears,
      startDate,
      asOfDate: today,
      method,
    });

    const assetWos = woByAsset.get(asset.id) || [];
    const assetTxs = txByAsset.get(asset.id) || [];
    const woCostSum = assetWos.reduce((sum, w) => sum + (Number(w.totalCost) || 0), 0);
    // Avoid double-counting transactions that explicitly link to a workOrderId already summed above
    const extraMaintenanceTxs = assetTxs
      .filter(
        (t) =>
          !t.workOrderId &&
          (t.transactionType === 'maintenance' ||
            t.transactionType === 'repair' ||
            t.transactionType === 'spare_parts' ||
            t.transactionType === 'labour')
      )
      .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);

    const contractsAndInsuranceSpend = assetTxs
      .filter(
        (t) =>
          t.transactionType === 'service_contract' ||
          t.transactionType === 'insurance_premium' ||
          t.transactionType === 'other'
      )
      .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);

    const maintenanceSpend = Number((woCostSum + extraMaintenanceTxs).toFixed(2));
    const totalLifecycleCost = Number(
      (purchaseCost + maintenanceSpend + contractsAndInsuranceSpend).toFixed(2)
    );

    const totalDowntimeHours = Number(
      assetWos.reduce((sum, w) => sum + (Number(w.downtimeHours) || 0), 0).toFixed(2)
    );
    const overdueWos = assetWos.filter((w) => isMaintenanceOverdue(w.dueDate, w.status, today)).length;
    const completedWos = assetWos.filter(
      (w) => w.status === 'completed' || w.status === 'closed'
    ).length;

    const health = evaluateAssetHealth({
      condition: asset.condition,
      status: asset.status,
      purchaseCost,
      purchaseDate: asset.purchaseDate || fin?.depreciationStartDate || '',
      usefulLifeYears,
      faultCount: faultsByAsset.get(asset.id) || 0,
      totalRepairCost: maintenanceSpend,
      totalDowntimeHours,
      overdueMaintenanceCount: (overdueSchedsByAsset.get(asset.id) || 0) + overdueWos,
      completedMaintenanceCount: completedWos,
      replacementThresholdPercent: fin?.replacementThresholdPercent ?? 65,
      asOfDate: today,
    });

    const approvedBookValue =
      fin?.approvedBookValue !== null && fin?.approvedBookValue !== undefined
        ? Number(fin.approvedBookValue)
        : null;

    return {
      asset,
      categoryName: cat?.name ?? null,
      branchName: asset.branchId ? branchMap.get(asset.branchId)?.name ?? null : null,
      departmentName: asset.departmentId ? deptMap.get(asset.departmentId)?.name ?? null : null,
      financial: fin,
      supplierName: supplier?.name ?? (asset.supplierName || null),
      depreciation,
      approvedBookValue,
      isLocked: fin?.isLocked ?? false,
      maintenanceSpend,
      contractsAndInsuranceSpend,
      totalLifecycleCost,
      health,
      faultCount: faultsByAsset.get(asset.id) || 0,
      workOrderCount: assetWos.length,
      totalDowntimeHours,
      overdueMaintenanceCount: (overdueSchedsByAsset.get(asset.id) || 0) + overdueWos,
      replacementThresholdPercent: fin?.replacementThresholdPercent ?? 65,
    };
  });

  return valuations;
}

export function createFinanceRouter(overrides: Partial<FinanceRouterDeps> = {}) {
  const deps: FinanceRouterDeps = { ...defaultFinanceDeps, ...overrides };
  const authGuard = deps.requireAuthMiddleware;
  const orgGuard = deps.requireOrgContextMiddleware;
  const featureGuard = deps.requirePlanFeatureMiddleware;
  const router = Router();

  // 1. Financial Overview & Asset Valuations
  router.get(
    '/overview',
    authGuard,
    orgGuard,
    requirePermission('finance:read'),
    featureGuard('financialReports'),
    async (req: AuthRequest, res: Response) => {
      try {
        const org = req.orgContext!.organisation;
        const snapshot = await deps.getFinanceSnapshot(org.id);
        const rows = buildValuationsAndIntelligence(snapshot);
        const today = getTodayIsoDate();

        let totalAcquisitionValue = 0;
        let totalEstimatedBookValue = 0;
        let totalApprovedBookValue = 0;
        let approvedValuationCount = 0;
        let totalAccumulatedDepreciation = 0;
        let totalMaintenanceExpenditure = 0;
        let totalLifecycleCost = 0;
        let replacementCandidateCount = 0;

        const categoryAgg = new Map<
          number,
          { id: number; name: string; acquisitionValue: number; maintenanceSpend: number; assetCount: number }
        >();
        const branchAgg = new Map<
          number,
          { id: number; name: string; acquisitionValue: number; maintenanceSpend: number; assetCount: number }
        >();
        const deptAgg = new Map<
          number,
          { id: number; name: string; acquisitionValue: number; maintenanceSpend: number; assetCount: number }
        >();

        for (const r of rows) {
          totalAcquisitionValue += r.depreciation.purchaseCost;
          totalEstimatedBookValue += r.depreciation.estimatedBookValue;
          totalAccumulatedDepreciation += r.depreciation.accumulatedDepreciation;
          totalMaintenanceExpenditure += r.maintenanceSpend;
          totalLifecycleCost += r.totalLifecycleCost;

          if (r.approvedBookValue !== null) {
            totalApprovedBookValue += r.approvedBookValue;
            approvedValuationCount += 1;
          }
          if (r.health.recommendation === 'review_for_replacement') {
            replacementCandidateCount += 1;
          }

          const catEntry = categoryAgg.get(r.asset.categoryId) || {
            id: r.asset.categoryId,
            name: r.categoryName || 'Uncategorised',
            acquisitionValue: 0,
            maintenanceSpend: 0,
            assetCount: 0,
          };
          catEntry.acquisitionValue += r.depreciation.purchaseCost;
          catEntry.maintenanceSpend += r.maintenanceSpend;
          catEntry.assetCount += 1;
          categoryAgg.set(r.asset.categoryId, catEntry);

          if (r.asset.branchId) {
            const brEntry = branchAgg.get(r.asset.branchId) || {
              id: r.asset.branchId,
              name: r.branchName || 'Branch',
              acquisitionValue: 0,
              maintenanceSpend: 0,
              assetCount: 0,
            };
            brEntry.acquisitionValue += r.depreciation.purchaseCost;
            brEntry.maintenanceSpend += r.maintenanceSpend;
            brEntry.assetCount += 1;
            branchAgg.set(r.asset.branchId, brEntry);
          }

          if (r.asset.departmentId) {
            const dpEntry = deptAgg.get(r.asset.departmentId) || {
              id: r.asset.departmentId,
              name: r.departmentName || 'Department',
              acquisitionValue: 0,
              maintenanceSpend: 0,
              assetCount: 0,
            };
            dpEntry.acquisitionValue += r.depreciation.purchaseCost;
            dpEntry.maintenanceSpend += r.maintenanceSpend;
            dpEntry.assetCount += 1;
            deptAgg.set(r.asset.departmentId, dpEntry);
          }
        }

        const activeWarranties = snapshot.warrantiesList.filter(
          (w) => w.status === 'active' && daysBetweenToday(w.expiryDate, today) >= 0
        );
        const expiringWarranties = activeWarranties.filter(
          (w) => daysBetweenToday(w.expiryDate, today) <= 45
        );
        const expiredWarranties = snapshot.warrantiesList.filter(
          (w) => w.status === 'expired' || daysBetweenToday(w.expiryDate, today) < 0
        );

        const activeContracts = snapshot.contractsList.filter(
          (c) => c.status !== 'terminated' && daysBetweenToday(c.renewalDate, today) >= 0
        );
        const expiringContracts = activeContracts.filter(
          (c) => daysBetweenToday(c.renewalDate, today) <= 45
        );

        const activePolicies = snapshot.policiesList.filter(
          (p) => p.status === 'active' && daysBetweenToday(p.expiryDate, today) >= 0
        );
        const expiringPolicies = activePolicies.filter(
          (p) => daysBetweenToday(p.expiryDate, today) <= 45
        );

        const monthlyTrendMap = new Map<string, { month: string; amount: number; count: number }>();
        for (const tx of snapshot.transactionsList) {
          const month = (tx.transactionDate || '').slice(0, 7) || 'Unknown';
          const entry = monthlyTrendMap.get(month) || { month, amount: 0, count: 0 };
          entry.amount += Number(tx.amount) || 0;
          entry.count += 1;
          monthlyTrendMap.set(month, entry);
        }

        const totalFinancialLedgerSpend = snapshot.transactionsList.reduce(
          (sum, t) => sum + (Number(t.amount) || 0),
          0
        );

        res.json({
          currency: org.currency,
          summary: {
            totalAcquisitionValue: Number(totalAcquisitionValue.toFixed(2)),
            totalEstimatedBookValue: Number(totalEstimatedBookValue.toFixed(2)),
            totalApprovedBookValue: Number(totalApprovedBookValue.toFixed(2)),
            approvedValuationCount,
            totalAccumulatedDepreciation: Number(totalAccumulatedDepreciation.toFixed(2)),
            totalMaintenanceExpenditure: Number(totalMaintenanceExpenditure.toFixed(2)),
            totalFinancialLedgerSpend: Number(totalFinancialLedgerSpend.toFixed(2)),
            totalLifecycleCost: Number(totalLifecycleCost.toFixed(2)),
            activeWarrantiesCount: activeWarranties.length,
            expiringWarrantiesCount: expiringWarranties.length,
            expiredWarrantiesCount: expiredWarranties.length,
            activeContractsCount: activeContracts.length,
            expiringContractsCount: expiringContracts.length,
            activePoliciesCount: activePolicies.length,
            expiringPoliciesCount: expiringPolicies.length,
            replacementCandidateCount,
            suppliersCount: snapshot.suppliersList.length,
          },
          spendByCategory: Array.from(categoryAgg.values()).sort(
            (a, b) => b.acquisitionValue - a.acquisitionValue
          ),
          spendByBranch: Array.from(branchAgg.values()).sort(
            (a, b) => b.acquisitionValue - a.acquisitionValue
          ),
          spendByDepartment: Array.from(deptAgg.values()).sort(
            (a, b) => b.acquisitionValue - a.acquisitionValue
          ),
          monthlyCostTrend: Array.from(monthlyTrendMap.values()).sort((a, b) =>
            a.month.localeCompare(b.month)
          ),
          valuations: rows.map((r) => ({
            asset: r.asset,
            categoryName: r.categoryName,
            branchName: r.branchName,
            departmentName: r.departmentName,
            financial: r.financial,
            supplierName: r.supplierName,
            depreciation: r.depreciation,
            approvedBookValue: r.approvedBookValue,
            isLocked: r.isLocked,
            maintenanceSpend: r.maintenanceSpend,
            contractsAndInsuranceSpend: r.contractsAndInsuranceSpend,
            totalLifecycleCost: r.totalLifecycleCost,
          })),
        });
      } catch (error) {
        handleDomainError(res, error, 'Failed to load financial overview.');
      }
    }
  );

  // 2. Asset Financial Profile & Valuation Approval / Lock
  router.get(
    '/assets/:assetId',
    authGuard,
    orgGuard,
    requirePermission('finance:read'),
    featureGuard('financialReports'),
    async (req: AuthRequest, res: Response) => {
      const assetId = Number(req.params.assetId);
      if (!Number.isInteger(assetId) || assetId <= 0) {
        res.status(400).json({ error: 'Invalid asset ID.' });
        return;
      }
      try {
        const orgId = req.orgContext!.organisation.id;
        const owned = await deps.assertAssetInOrg(orgId, assetId);
        if (!owned) {
          res.status(404).json({ error: 'Asset not found.' });
          return;
        }
        const snapshot = await deps.getFinanceSnapshot(orgId);
        const rows = buildValuationsAndIntelligence(snapshot);
        const row = rows.find((r) => r.asset.id === assetId);
        const entries = snapshot.depreciationList.filter((d) => d.assetId === assetId);
        const txs = snapshot.transactionsList.filter((t) => t.assetId === assetId);
        const assetWarranties = snapshot.warrantiesList.filter((w) => w.assetId === assetId);
        res.json({
          valuation: row ?? null,
          depreciationHistory: entries,
          transactions: txs,
          warranties: assetWarranties,
        });
      } catch (error) {
        handleDomainError(res, error, 'Failed to load asset financial profile.');
      }
    }
  );

  router.put(
    '/assets/:assetId',
    authGuard,
    orgGuard,
    requirePermission('finance:manage'),
    featureGuard('financialReports'),
    async (req: AuthRequest, res: Response) => {
      const assetId = Number(req.params.assetId);
      if (!Number.isInteger(assetId) || assetId <= 0) {
        res.status(400).json({ error: 'Invalid asset ID.' });
        return;
      }
      const parsed = upsertAssetFinancialSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }

      try {
        const orgId = req.orgContext!.organisation.id;
        const asset = await deps.assertAssetInOrg(orgId, assetId);
        if (!asset) {
          res.status(404).json({ error: 'Asset not found.' });
          return;
        }

        if (parsed.data.supplierId) {
          await deps.assertSupplierInOrg(orgId, parsed.data.supplierId);
        }

        const existing = await deps.getAssetFinancialByAssetId(orgId, assetId);
        if (existing?.isLocked) {
          res.status(403).json({
            error:
              'Financial record is locked following accounting valuation approval. Unlock it first with finance approval permission.',
          });
          return;
        }

        let auditedInTx = false;
        const financial = await deps.upsertAssetFinancial({
          organisationId: orgId,
          assetId,
          supplierId: parsed.data.supplierId ?? null,
          fundingSource: parsed.data.fundingSource,
          acquisitionMethod: parsed.data.acquisitionMethod,
          purchaseReference: parsed.data.purchaseReference,
          invoiceUrl: parsed.data.invoiceUrl,
          usefulLifeYears: parsed.data.usefulLifeYears,
          residualValue: parsed.data.residualValue,
          depreciationStartDate: parsed.data.depreciationStartDate,
          depreciationMethod: parsed.data.depreciationMethod,
          replacementThresholdPercent: parsed.data.replacementThresholdPercent,
          notes: parsed.data.notes,
          onAuditInTx: async (tx, row) => {
            auditedInTx = true;
            await deps.recordAuditLog(
              {
                organisationId: orgId,
                actorUserId: req.authUser!.id,
                actorEmail: req.authUser!.email,
                action: 'finance.profile_updated',
                entityType: 'asset_financial',
                entityId: String(assetId),
                summary: `Updated financial metadata for ${asset.assetCode} (${row.depreciationMethod}, ${row.usefulLifeYears}y life).`,
              },
              tx
            );
          },
        });

        if (!auditedInTx) {
          await deps.recordAuditLog({
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'finance.profile_updated',
            entityType: 'asset_financial',
            entityId: String(assetId),
            summary: `Updated financial metadata for ${asset.assetCode} (${financial.depreciationMethod}, ${financial.usefulLifeYears}y life).`,
          });
        }

        res.json({ financial });
      } catch (error) {
        handleDomainError(res, error, 'Failed to save asset financial metadata.');
      }
    }
  );

  router.post(
    '/assets/:assetId/approve-valuation',
    authGuard,
    orgGuard,
    requirePermission('finance:approve'),
    featureGuard('financialReports'),
    async (req: AuthRequest, res: Response) => {
      const assetId = Number(req.params.assetId);
      if (!Number.isInteger(assetId) || assetId <= 0) {
        res.status(400).json({ error: 'Invalid asset ID.' });
        return;
      }
      const parsed = approveValuationSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }
      try {
        const orgId = req.orgContext!.organisation.id;
        const asset = await deps.assertAssetInOrg(orgId, assetId);
        if (!asset) {
          res.status(404).json({ error: 'Asset not found.' });
          return;
        }
        const existing = await deps.getAssetFinancialByAssetId(orgId, assetId);
        const calc = calculateDepreciation({
          purchaseCost: Number(asset.purchaseCost) || 0,
          residualValue: existing ? Number(existing.residualValue) || 0 : 0,
          usefulLifeYears: existing?.usefulLifeYears ?? 5,
          startDate: existing?.depreciationStartDate || asset.purchaseDate || '',
          method: existing?.depreciationMethod || 'straight_line',
        });

        let auditedInTx = false;
        const financial = await deps.approveAssetValuation({
          organisationId: orgId,
          assetId,
          approvedBookValue: parsed.data.approvedBookValue,
          approvedBookValueDate: parsed.data.approvedBookValueDate,
          lockRecord: parsed.data.lockRecord,
          notes: parsed.data.notes,
          actorUserId: req.authUser!.id,
          actorName: req.authUser!.fullName || req.authUser!.email,
          defaultMethod: calc.method,
          openingBookValue: calc.estimatedBookValue.toFixed(2),
          accumulatedDepreciation: calc.accumulatedDepreciation.toFixed(2),
          onAuditInTx: async (tx) => {
            auditedInTx = true;
            await deps.recordAuditLog(
              {
                organisationId: orgId,
                actorUserId: req.authUser!.id,
                actorEmail: req.authUser!.email,
                action: 'finance.valuation_approved',
                entityType: 'asset_financial',
                entityId: String(assetId),
                summary: `Approved accounting book value (${parsed.data.approvedBookValue}) for ${asset.assetCode}.`,
              },
              tx
            );
          },
        });

        if (!auditedInTx) {
          await deps.recordAuditLog({
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'finance.valuation_approved',
            entityType: 'asset_financial',
            entityId: String(assetId),
            summary: `Approved accounting book value (${parsed.data.approvedBookValue}) for ${asset.assetCode}.`,
          });
        }

        res.json({ financial });
      } catch (error) {
        handleDomainError(res, error, 'Failed to approve asset valuation.');
      }
    }
  );

  router.post(
    '/assets/:assetId/unlock',
    authGuard,
    orgGuard,
    requirePermission('finance:approve'),
    featureGuard('financialReports'),
    async (req: AuthRequest, res: Response) => {
      const assetId = Number(req.params.assetId);
      if (!Number.isInteger(assetId) || assetId <= 0) {
        res.status(400).json({ error: 'Invalid asset ID.' });
        return;
      }
      try {
        const orgId = req.orgContext!.organisation.id;
        const asset = await deps.assertAssetInOrg(orgId, assetId);
        if (!asset) {
          res.status(404).json({ error: 'Asset not found.' });
          return;
        }
        let auditedInTx = false;
        const unlocked = await deps.unlockAssetFinancial(orgId, assetId, async (tx) => {
          auditedInTx = true;
          await deps.recordAuditLog(
            {
              organisationId: orgId,
              actorUserId: req.authUser!.id,
              actorEmail: req.authUser!.email,
              action: 'finance.valuation_unlocked',
              entityType: 'asset_financial',
              entityId: String(assetId),
              summary: `Unlocked financial profile for ${asset.assetCode} for revision.`,
            },
            tx
          );
        });
        if (!unlocked) {
          res.status(404).json({ error: 'Asset financial profile not found.' });
          return;
        }

        if (!auditedInTx) {
          await deps.recordAuditLog({
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'finance.valuation_unlocked',
            entityType: 'asset_financial',
            entityId: String(assetId),
            summary: `Unlocked financial profile for ${asset.assetCode} for revision.`,
          });
        }

        res.json({ financial: unlocked });
      } catch (error) {
        handleDomainError(res, error, 'Failed to unlock financial record.');
      }
    }
  );

  // 3. Depreciation Register & Snapshot Runner
  router.get(
    '/depreciation',
    authGuard,
    orgGuard,
    requirePermission('finance:read'),
    featureGuard('financialReports'),
    async (req: AuthRequest, res: Response) => {
      try {
        const orgId = req.orgContext!.organisation.id;
        const snapshot = await deps.getFinanceSnapshot(orgId);
        const assetMap = new Map(snapshot.assetsList.map((a) => [a.id, a]));
        const valuations = buildValuationsAndIntelligence(snapshot);
        res.json({
          currency: req.orgContext!.organisation.currency,
          valuations,
          entries: snapshot.depreciationList.map((entry) => ({
            entry,
            assetCode: assetMap.get(entry.assetId)?.assetCode ?? null,
            assetName: assetMap.get(entry.assetId)?.name ?? null,
          })),
        });
      } catch (error) {
        handleDomainError(res, error, 'Failed to load depreciation register.');
      }
    }
  );

  router.post(
    '/depreciation/run',
    authGuard,
    orgGuard,
    requirePermission('finance:manage'),
    featureGuard('financialReports'),
    async (req: AuthRequest, res: Response) => {
      const parsed = runDepreciationSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }
      const started = Date.now();
      try {
        const orgId = req.orgContext!.organisation.id;
        const snapshot = await deps.getFinanceSnapshot(orgId);
        const asOfDate = parsed.data.asOfDate || getTodayIsoDate();

        if (parsed.data.assetId) {
          const owned = await deps.assertAssetInOrg(orgId, parsed.data.assetId);
          if (!owned) {
            res.status(404).json({ error: 'Asset not found.' });
            return;
          }
        }

        const catMap = new Map(snapshot.categoriesList.map((c) => [c.id, c]));
        const finMap = new Map(snapshot.financialsList.map((f) => [f.assetId, f]));

        const targetAssets = parsed.data.assetId
          ? snapshot.assetsList.filter((a) => a.id === parsed.data.assetId)
          : snapshot.assetsList.filter((a) => (Number(a.purchaseCost) || 0) > 0);

        const entriesToInsert = targetAssets.map((asset) => {
          const fin = finMap.get(asset.id);
          const cat = catMap.get(asset.categoryId);
          const purchaseCost = Number(asset.purchaseCost) || 0;
          const residualValue = fin ? Number(fin.residualValue) || 0 : 0;
          const usefulLifeYears = fin?.usefulLifeYears ?? cat?.defaultUsefulLifeYears ?? 5;
          const startDate = fin?.depreciationStartDate || asset.purchaseDate || '';
          const method = fin?.depreciationMethod || cat?.depreciationMethod || 'straight_line';

          const calc = calculateDepreciation({
            purchaseCost,
            residualValue,
            usefulLifeYears,
            startDate,
            asOfDate,
            method,
          });

          const previousEntry = snapshot.depreciationList.find((d) => d.assetId === asset.id);
          const openingBook = previousEntry
            ? Number(previousEntry.closingBookValue)
            : purchaseCost;
          const periodExpense = Math.max(0, Number((openingBook - calc.estimatedBookValue).toFixed(2)));

          return {
            organisationId: orgId,
            assetId: asset.id,
            periodDate: asOfDate,
            method: calc.method,
            openingBookValue: openingBook.toFixed(2),
            depreciationExpense: periodExpense.toFixed(2),
            accumulatedDepreciation: calc.accumulatedDepreciation.toFixed(2),
            closingBookValue: calc.estimatedBookValue.toFixed(2),
            basisType: 'estimated',
            notes:
              parsed.data.notes ||
              `Estimated depreciation calculation as of ${asOfDate}.`,
            recordedByUserId: req.authUser!.id,
            recordedByName: req.authUser!.fullName || req.authUser!.email,
          };
        });

        let auditedInTx = false;
        const inserted = await deps.insertDepreciationSnapshots(orgId, entriesToInsert, async (tx, rows) => {
          auditedInTx = true;
          await deps.recordAuditLog(
            {
              organisationId: orgId,
              actorUserId: req.authUser!.id,
              actorEmail: req.authUser!.email,
              action: 'finance.depreciation_run',
              entityType: 'depreciation_entry',
              entityId: asOfDate,
              summary: `Recorded ${rows.length} estimated depreciation snapshot(s) as of ${asOfDate}.`,
            },
            tx
          );
        });

        if (!auditedInTx) {
          await deps.recordAuditLog({
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'finance.depreciation_run',
            entityType: 'depreciation_entry',
            entityId: asOfDate,
            summary: `Recorded ${inserted.length} estimated depreciation snapshot(s) as of ${asOfDate}.`,
          });
        }

        await deps.recordBackgroundJob({
          organisationId: orgId,
          jobType: 'depreciation_batch',
          status: 'completed',
          itemsProcessed: inserted.length,
          summary: `Generated ${inserted.length} estimated depreciation entries for ${asOfDate}.`,
          triggeredByUserId: req.authUser!.id,
          triggeredByName: req.authUser!.fullName || req.authUser!.email,
          durationMs: Date.now() - started,
        });

        res.status(201).json({ createdCount: inserted.length, entries: inserted });
      } catch (error) {
        handleDomainError(res, error, 'Failed to run depreciation calculation.');
      }
    }
  );

  // 4. Financial Expenditure Ledger
  router.get(
    '/transactions',
    authGuard,
    orgGuard,
    requirePermission('finance:read'),
    featureGuard('financialReports'),
    async (req: AuthRequest, res: Response) => {
      try {
        const orgId = req.orgContext!.organisation.id;
        const snapshot = await deps.getFinanceSnapshot(orgId);
        const assetMap = new Map(snapshot.assetsList.map((a) => [a.id, a]));
        const supMap = new Map(snapshot.suppliersList.map((s) => [s.id, s]));
        const woMap = new Map(snapshot.workOrdersList.map((w) => [w.id, w]));
        const brMap = new Map(snapshot.branchesList.map((b) => [b.id, b]));
        const dpMap = new Map(snapshot.departmentsList.map((d) => [d.id, d]));
        const catMap = new Map(snapshot.categoriesList.map((c) => [c.id, c]));

        const rows = snapshot.transactionsList.map((tx) => ({
          transaction: tx,
          assetCode: tx.assetId ? assetMap.get(tx.assetId)?.assetCode ?? null : null,
          assetName: tx.assetId ? assetMap.get(tx.assetId)?.name ?? null : null,
          supplierName: tx.supplierId ? supMap.get(tx.supplierId)?.name ?? null : null,
          workOrderCode: tx.workOrderId ? woMap.get(tx.workOrderId)?.workOrderCode ?? null : null,
          branchName: tx.branchId ? brMap.get(tx.branchId)?.name ?? null : null,
          departmentName: tx.departmentId ? dpMap.get(tx.departmentId)?.name ?? null : null,
          categoryName: tx.categoryId ? catMap.get(tx.categoryId)?.name ?? null : null,
        }));
        res.json({ transactions: rows });
      } catch (error) {
        handleDomainError(res, error, 'Failed to load financial transactions.');
      }
    }
  );

  router.post(
    '/transactions',
    authGuard,
    orgGuard,
    requirePermission('finance:manage'),
    featureGuard('financialReports'),
    async (req: AuthRequest, res: Response) => {
      const parsed = createTransactionSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }
      try {
        const org = req.orgContext!.organisation;
        const orgId = org.id;
        const d = parsed.data;

        let assetBranchId = d.branchId ?? null;
        let assetDeptId = d.departmentId ?? null;
        let assetCatId = d.categoryId ?? null;

        if (d.assetId) {
          const asset = await deps.assertAssetInOrg(orgId, d.assetId);
          if (!asset) {
            res.status(400).json({ error: 'Selected asset does not exist.' });
            return;
          }
          assetBranchId = assetBranchId ?? asset.branchId;
          assetDeptId = assetDeptId ?? asset.departmentId;
          assetCatId = assetCatId ?? asset.categoryId;
        }
        if (d.workOrderId) await deps.assertWorkOrderInOrg(orgId, d.workOrderId);
        if (d.supplierId) await deps.assertSupplierInOrg(orgId, d.supplierId);
        if (assetBranchId) await deps.assertBranchInOrg(orgId, assetBranchId);
        if (assetDeptId) await deps.assertDepartmentInOrg(orgId, assetDeptId, assetBranchId ?? undefined);
        if (assetCatId) await deps.assertCategoryInOrg(orgId, assetCatId);

        let auditedInTx = false;
        const created = await deps.createTransaction({
          organisationId: orgId,
          assetId: d.assetId ?? null,
          workOrderId: d.workOrderId ?? null,
          supplierId: d.supplierId ?? null,
          branchId: assetBranchId,
          departmentId: assetDeptId,
          categoryId: assetCatId,
          transactionType: d.transactionType,
          amount: d.amount,
          currency: org.currency,
          transactionDate: d.transactionDate,
          referenceNumber: d.referenceNumber,
          documentUrl: d.documentUrl,
          description: d.description,
          actorUserId: req.authUser!.id,
          actorName: req.authUser!.fullName || req.authUser!.email,
          onAuditInTx: async (tx, row) => {
            auditedInTx = true;
            await deps.recordAuditLog(
              {
                organisationId: orgId,
                actorUserId: req.authUser!.id,
                actorEmail: req.authUser!.email,
                action: 'finance.transaction_created',
                entityType: 'financial_transaction',
                entityId: String(row.id),
                summary: `Recorded ${row.transactionCode} (${row.transactionType}): ${row.amount} ${row.currency}.`,
              },
              tx
            );
          },
        });

        if (!auditedInTx) {
          await deps.recordAuditLog({
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'finance.transaction_created',
            entityType: 'financial_transaction',
            entityId: String(created.id),
            summary: `Recorded ${created.transactionCode} (${created.transactionType}): ${created.amount} ${created.currency}.`,
          });
        }

        res.status(201).json({ transaction: created });
      } catch (error) {
        handleDomainError(res, error, 'Failed to record financial transaction.');
      }
    }
  );

  router.post(
    '/transactions/:id/approve',
    authGuard,
    orgGuard,
    requirePermission('finance:approve'),
    featureGuard('financialReports'),
    async (req: AuthRequest, res: Response) => {
      const txId = Number(req.params.id);
      if (!Number.isInteger(txId) || txId <= 0) {
        res.status(400).json({ error: 'Invalid transaction ID.' });
        return;
      }
      try {
        const orgId = req.orgContext!.organisation.id;
        let auditedInTx = false;
        const updated = await deps.approveTransaction({
          organisationId: orgId,
          transactionId: txId,
          actorUserId: req.authUser!.id,
          actorName: req.authUser!.fullName || req.authUser!.email,
          onAuditInTx: async (tx, row) => {
            auditedInTx = true;
            await deps.recordAuditLog(
              {
                organisationId: orgId,
                actorUserId: req.authUser!.id,
                actorEmail: req.authUser!.email,
                action: 'finance.transaction_approved',
                entityType: 'financial_transaction',
                entityId: String(txId),
                summary: `Approved financial transaction ${row.transactionCode} (${row.amount} ${row.currency}).`,
              },
              tx
            );
          },
        });
        if (!updated) {
          res.status(404).json({ error: 'Financial transaction not found.' });
          return;
        }
        if (!auditedInTx) {
          await deps.recordAuditLog({
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'finance.transaction_approved',
            entityType: 'financial_transaction',
            entityId: String(txId),
            summary: `Approved financial transaction ${updated.transactionCode} (${updated.amount} ${updated.currency}).`,
          });
        }
        res.json({ transaction: updated });
      } catch (error) {
        handleDomainError(res, error, 'Failed to approve financial transaction.');
      }
    }
  );

  // 5. Suppliers Directory
  router.get(
    '/suppliers',
    authGuard,
    orgGuard,
    requirePermission('finance:read'),
    featureGuard('financialReports'),
    async (req: AuthRequest, res: Response) => {
      try {
        const orgId = req.orgContext!.organisation.id;
        const snapshot = await deps.getFinanceSnapshot(orgId);
        const rows = snapshot.suppliersList.map((supplier) => {
          const txs = snapshot.transactionsList.filter((t) => t.supplierId === supplier.id);
          const totalSpend = txs.reduce((s, t) => s + (Number(t.amount) || 0), 0);
          return {
            supplier,
            totalSpend: Number(totalSpend.toFixed(2)),
            transactionsCount: txs.length,
            warrantiesCount: snapshot.warrantiesList.filter((w) => w.supplierId === supplier.id).length,
            contractsCount: snapshot.contractsList.filter((c) => c.supplierId === supplier.id).length,
            policiesCount: snapshot.policiesList.filter((p) => p.supplierId === supplier.id).length,
          };
        });
        res.json({ suppliers: rows });
      } catch (error) {
        handleDomainError(res, error, 'Failed to load suppliers directory.');
      }
    }
  );

  router.post(
    '/suppliers',
    authGuard,
    orgGuard,
    requirePermission('finance:manage'),
    featureGuard('financialReports'),
    async (req: AuthRequest, res: Response) => {
      const parsed = createSupplierSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }
      try {
        const orgId = req.orgContext!.organisation.id;
        let auditedInTx = false;
        const created = await deps.createSupplier({
          organisationId: orgId,
          data: parsed.data,
          onAuditInTx: async (tx, row) => {
            auditedInTx = true;
            await deps.recordAuditLog(
              {
                organisationId: orgId,
                actorUserId: req.authUser!.id,
                actorEmail: req.authUser!.email,
                action: 'supplier.created',
                entityType: 'supplier',
                entityId: String(row.id),
                summary: `Added supplier ${row.supplierCode} ("${row.name}").`,
              },
              tx
            );
          },
        });
        if (!auditedInTx) {
          await deps.recordAuditLog({
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'supplier.created',
            entityType: 'supplier',
            entityId: String(created.id),
            summary: `Added supplier ${created.supplierCode} ("${created.name}").`,
          });
        }
        res.status(201).json({ supplier: created });
      } catch (error) {
        handleDomainError(res, error, 'Failed to add supplier.');
      }
    }
  );

  router.patch(
    '/suppliers/:id',
    authGuard,
    orgGuard,
    requirePermission('finance:manage'),
    featureGuard('financialReports'),
    async (req: AuthRequest, res: Response) => {
      const supplierId = Number(req.params.id);
      if (!Number.isInteger(supplierId) || supplierId <= 0) {
        res.status(400).json({ error: 'Invalid supplier ID.' });
        return;
      }
      const parsed = updateSupplierSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }
      try {
        const orgId = req.orgContext!.organisation.id;
        await deps.assertSupplierInOrg(orgId, supplierId);
        let auditedInTx = false;
        const updated = await deps.updateSupplier(orgId, supplierId, parsed.data, async (tx, row) => {
          auditedInTx = true;
          await deps.recordAuditLog(
            {
              organisationId: orgId,
              actorUserId: req.authUser!.id,
              actorEmail: req.authUser!.email,
              action: 'supplier.updated',
              entityType: 'supplier',
              entityId: String(supplierId),
              summary: `Updated supplier ${row.supplierCode} ("${row.name}").`,
            },
            tx
          );
        });
        if (!updated) {
          res.status(404).json({ error: 'Supplier not found.' });
          return;
        }
        if (!auditedInTx) {
          await deps.recordAuditLog({
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'supplier.updated',
            entityType: 'supplier',
            entityId: String(supplierId),
            summary: `Updated supplier ${updated.supplierCode} ("${updated.name}").`,
          });
        }
        res.json({ supplier: updated });
      } catch (error) {
        handleDomainError(res, error, 'Failed to update supplier.');
      }
    }
  );

  // 6. Warranties & Claims
  router.get(
    '/warranties',
    authGuard,
    orgGuard,
    requirePermission('finance:read'),
    featureGuard('financialReports'),
    async (req: AuthRequest, res: Response) => {
      try {
        const orgId = req.orgContext!.organisation.id;
        const snapshot = await deps.getFinanceSnapshot(orgId);
        const today = getTodayIsoDate();
        const assetMap = new Map(snapshot.assetsList.map((a) => [a.id, a]));
        const supMap = new Map(snapshot.suppliersList.map((s) => [s.id, s]));

        const rows = snapshot.warrantiesList.map((warranty) => {
          const daysRemaining = daysBetweenToday(warranty.expiryDate, today);
          return {
            warranty,
            assetCode: assetMap.get(warranty.assetId)?.assetCode ?? null,
            assetName: assetMap.get(warranty.assetId)?.name ?? null,
            supplierName: warranty.supplierId ? supMap.get(warranty.supplierId)?.name ?? null : null,
            daysRemaining,
            isExpiringSoon: warranty.status === 'active' && daysRemaining >= 0 && daysRemaining <= 45,
            isExpired: warranty.status === 'expired' || daysRemaining < 0,
            claims: snapshot.claimsList.filter((c) => c.warrantyId === warranty.id),
          };
        });
        res.json({ warranties: rows });
      } catch (error) {
        handleDomainError(res, error, 'Failed to load warranties.');
      }
    }
  );

  router.post(
    '/warranties',
    authGuard,
    orgGuard,
    requirePermission('finance:manage'),
    featureGuard('financialReports'),
    async (req: AuthRequest, res: Response) => {
      const parsed = createWarrantySchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }
      try {
        const orgId = req.orgContext!.organisation.id;
        const asset = await deps.assertAssetInOrg(orgId, parsed.data.assetId);
        if (!asset) {
          res.status(400).json({ error: 'Selected asset does not exist.' });
          return;
        }
        if (parsed.data.supplierId) {
          await deps.assertSupplierInOrg(orgId, parsed.data.supplierId);
        }
        let auditedInTx = false;
        const created = await deps.createWarranty({
          organisationId: orgId,
          data: parsed.data,
          onAuditInTx: async (tx, row) => {
            auditedInTx = true;
            await deps.recordAuditLog(
              {
                organisationId: orgId,
                actorUserId: req.authUser!.id,
                actorEmail: req.authUser!.email,
                action: 'warranty.created',
                entityType: 'warranty',
                entityId: String(row.id),
                summary: `Recorded warranty ${row.warrantyCode} for ${asset.assetCode} (expires ${row.expiryDate}).`,
              },
              tx
            );
          },
        });
        if (!auditedInTx) {
          await deps.recordAuditLog({
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'warranty.created',
            entityType: 'warranty',
            entityId: String(created.id),
            summary: `Recorded warranty ${created.warrantyCode} for ${asset.assetCode} (expires ${created.expiryDate}).`,
          });
        }
        res.status(201).json({ warranty: created });
      } catch (error) {
        handleDomainError(res, error, 'Failed to create warranty record.');
      }
    }
  );

  router.patch(
    '/warranties/:id',
    authGuard,
    orgGuard,
    requirePermission('finance:manage'),
    featureGuard('financialReports'),
    async (req: AuthRequest, res: Response) => {
      const warrantyId = Number(req.params.id);
      if (!Number.isInteger(warrantyId) || warrantyId <= 0) {
        res.status(400).json({ error: 'Invalid warranty ID.' });
        return;
      }
      const parsed = updateWarrantySchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }
      try {
        const orgId = req.orgContext!.organisation.id;
        const existing = await deps.assertWarrantyInOrg(orgId, warrantyId);
        if (!existing) {
          res.status(404).json({ error: 'Warranty not found.' });
          return;
        }
        if (parsed.data.supplierId) {
          await deps.assertSupplierInOrg(orgId, parsed.data.supplierId);
        }
        let auditedInTx = false;
        const updated = await deps.updateWarranty(orgId, warrantyId, parsed.data, async (tx, row) => {
          auditedInTx = true;
          await deps.recordAuditLog(
            {
              organisationId: orgId,
              actorUserId: req.authUser!.id,
              actorEmail: req.authUser!.email,
              action: 'warranty.updated',
              entityType: 'warranty',
              entityId: String(warrantyId),
              summary: `Updated warranty ${row.warrantyCode} (${row.status}).`,
            },
            tx
          );
        });
        if (!updated) {
          res.status(404).json({ error: 'Warranty not found.' });
          return;
        }
        if (!auditedInTx) {
          await deps.recordAuditLog({
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'warranty.updated',
            entityType: 'warranty',
            entityId: String(warrantyId),
            summary: `Updated warranty ${updated.warrantyCode} (${updated.status}).`,
          });
        }
        res.json({ warranty: updated });
      } catch (error) {
        handleDomainError(res, error, 'Failed to update warranty.');
      }
    }
  );

  router.post(
    '/warranties/:id/claims',
    authGuard,
    orgGuard,
    requirePermission('finance:manage'),
    featureGuard('financialReports'),
    async (req: AuthRequest, res: Response) => {
      const warrantyId = Number(req.params.id);
      if (!Number.isInteger(warrantyId) || warrantyId <= 0) {
        res.status(400).json({ error: 'Invalid warranty ID.' });
        return;
      }
      const parsed = createWarrantyClaimSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }
      try {
        const orgId = req.orgContext!.organisation.id;
        const warranty = await deps.assertWarrantyInOrg(orgId, warrantyId);
        if (!warranty) {
          res.status(404).json({ error: 'Warranty not found.' });
          return;
        }
        if (parsed.data.workOrderId) {
          await deps.assertWorkOrderInOrg(orgId, parsed.data.workOrderId);
        }
        let auditedInTx = false;
        const claim = await deps.createWarrantyClaim({
          organisationId: orgId,
          warrantyId,
          assetId: warranty.assetId,
          workOrderId: parsed.data.workOrderId ?? null,
          claimDate: parsed.data.claimDate,
          issueSummary: parsed.data.issueSummary,
          claimAmount: parsed.data.claimAmount,
          resolutionNotes: parsed.data.resolutionNotes,
          actorUserId: req.authUser!.id,
          actorName: req.authUser!.fullName || req.authUser!.email,
          onAuditInTx: async (tx, row) => {
            auditedInTx = true;
            await deps.recordAuditLog(
              {
                organisationId: orgId,
                actorUserId: req.authUser!.id,
                actorEmail: req.authUser!.email,
                action: 'warranty_claim.created',
                entityType: 'warranty_claim',
                entityId: String(row.id),
                summary: `Submitted warranty claim ${row.claimCode} on ${warranty.warrantyCode}.`,
              },
              tx
            );
          },
        });
        if (!auditedInTx) {
          await deps.recordAuditLog({
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'warranty_claim.created',
            entityType: 'warranty_claim',
            entityId: String(claim.id),
            summary: `Submitted warranty claim ${claim.claimCode} on ${warranty.warrantyCode}.`,
          });
        }
        res.status(201).json({ claim });
      } catch (error) {
        handleDomainError(res, error, 'Failed to file warranty claim.');
      }
    }
  );

  router.patch(
    '/claims/:id',
    authGuard,
    orgGuard,
    requirePermission('finance:manage'),
    featureGuard('financialReports'),
    async (req: AuthRequest, res: Response) => {
      const claimId = Number(req.params.id);
      if (!Number.isInteger(claimId) || claimId <= 0) {
        res.status(400).json({ error: 'Invalid claim ID.' });
        return;
      }
      const parsed = updateWarrantyClaimSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }
      try {
        const orgId = req.orgContext!.organisation.id;
        let auditedInTx = false;
        const updated = await deps.updateWarrantyClaim(orgId, claimId, parsed.data, async (tx, row) => {
          auditedInTx = true;
          await deps.recordAuditLog(
            {
              organisationId: orgId,
              actorUserId: req.authUser!.id,
              actorEmail: req.authUser!.email,
              action: 'warranty_claim.updated',
              entityType: 'warranty_claim',
              entityId: String(claimId),
              summary: `Updated claim ${row.claimCode} status to "${row.status}".`,
            },
            tx
          );
        });
        if (!updated) {
          res.status(404).json({ error: 'Warranty claim not found.' });
          return;
        }
        if (!auditedInTx) {
          await deps.recordAuditLog({
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'warranty_claim.updated',
            entityType: 'warranty_claim',
            entityId: String(claimId),
            summary: `Updated claim ${updated.claimCode} status to "${updated.status}".`,
          });
        }
        res.json({ claim: updated });
      } catch (error) {
        handleDomainError(res, error, 'Failed to update warranty claim.');
      }
    }
  );

  // 7. Service Contracts
  router.get(
    '/contracts',
    authGuard,
    orgGuard,
    requirePermission('finance:read'),
    featureGuard('financialReports'),
    async (req: AuthRequest, res: Response) => {
      try {
        const orgId = req.orgContext!.organisation.id;
        const snapshot = await deps.getFinanceSnapshot(orgId);
        const today = getTodayIsoDate();
        const supMap = new Map(snapshot.suppliersList.map((s) => [s.id, s]));

        const rows = snapshot.contractsList.map((contract) => {
          const daysToRenewal = daysBetweenToday(contract.renewalDate, today);
          return {
            contract,
            supplierName: contract.supplierId ? supMap.get(contract.supplierId)?.name ?? null : null,
            daysToRenewal,
            isExpiringSoon:
              contract.status !== 'terminated' && daysToRenewal >= 0 && daysToRenewal <= 45,
            isExpired: contract.status === 'expired' || daysToRenewal < 0,
          };
        });
        res.json({ contracts: rows });
      } catch (error) {
        handleDomainError(res, error, 'Failed to load service contracts.');
      }
    }
  );

  router.post(
    '/contracts',
    authGuard,
    orgGuard,
    requirePermission('finance:manage'),
    featureGuard('financialReports'),
    async (req: AuthRequest, res: Response) => {
      const parsed = createContractSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }
      try {
        const org = req.orgContext!.organisation;
        if (parsed.data.supplierId) {
          await deps.assertSupplierInOrg(org.id, parsed.data.supplierId);
        }
        let auditedInTx = false;
        const created = await deps.createContract({
          organisationId: org.id,
          currency: org.currency,
          data: parsed.data,
          onAuditInTx: async (tx, row) => {
            auditedInTx = true;
            await deps.recordAuditLog(
              {
                organisationId: org.id,
                actorUserId: req.authUser!.id,
                actorEmail: req.authUser!.email,
                action: 'service_contract.created',
                entityType: 'service_contract',
                entityId: String(row.id),
                summary: `Added service contract ${row.contractCode} ("${row.title}").`,
              },
              tx
            );
          },
        });
        if (!auditedInTx) {
          await deps.recordAuditLog({
            organisationId: org.id,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'service_contract.created',
            entityType: 'service_contract',
            entityId: String(created.id),
            summary: `Added service contract ${created.contractCode} ("${created.title}").`,
          });
        }
        res.status(201).json({ contract: created });
      } catch (error) {
        handleDomainError(res, error, 'Failed to create service contract.');
      }
    }
  );

  router.patch(
    '/contracts/:id',
    authGuard,
    orgGuard,
    requirePermission('finance:manage'),
    featureGuard('financialReports'),
    async (req: AuthRequest, res: Response) => {
      const contractId = Number(req.params.id);
      if (!Number.isInteger(contractId) || contractId <= 0) {
        res.status(400).json({ error: 'Invalid contract ID.' });
        return;
      }
      const parsed = updateContractSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }
      try {
        const orgId = req.orgContext!.organisation.id;
        const existing = await deps.assertContractInOrg(orgId, contractId);
        if (!existing) {
          res.status(404).json({ error: 'Service contract not found.' });
          return;
        }
        if (parsed.data.supplierId) {
          await deps.assertSupplierInOrg(orgId, parsed.data.supplierId);
        }
        let auditedInTx = false;
        const updated = await deps.updateContract(orgId, contractId, parsed.data, async (tx, row) => {
          auditedInTx = true;
          await deps.recordAuditLog(
            {
              organisationId: orgId,
              actorUserId: req.authUser!.id,
              actorEmail: req.authUser!.email,
              action: 'service_contract.updated',
              entityType: 'service_contract',
              entityId: String(contractId),
              summary: `Updated service contract ${row.contractCode} (${row.status}).`,
            },
            tx
          );
        });
        if (!updated) {
          res.status(404).json({ error: 'Service contract not found.' });
          return;
        }
        if (!auditedInTx) {
          await deps.recordAuditLog({
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'service_contract.updated',
            entityType: 'service_contract',
            entityId: String(contractId),
            summary: `Updated service contract ${updated.contractCode} (${updated.status}).`,
          });
        }
        res.json({ contract: updated });
      } catch (error) {
        handleDomainError(res, error, 'Failed to update service contract.');
      }
    }
  );

  // 8. Insurance Policies
  router.get(
    '/insurance',
    authGuard,
    orgGuard,
    requirePermission('finance:read'),
    featureGuard('financialReports'),
    async (req: AuthRequest, res: Response) => {
      try {
        const orgId = req.orgContext!.organisation.id;
        const snapshot = await deps.getFinanceSnapshot(orgId);
        const today = getTodayIsoDate();
        const supMap = new Map(snapshot.suppliersList.map((s) => [s.id, s]));

        const rows = snapshot.policiesList.map((policy) => {
          const daysRemaining = daysBetweenToday(policy.expiryDate, today);
          return {
            policy,
            supplierName: policy.supplierId ? supMap.get(policy.supplierId)?.name ?? null : null,
            daysRemaining,
            isExpiringSoon: policy.status === 'active' && daysRemaining >= 0 && daysRemaining <= 45,
            isExpired: policy.status === 'expired' || daysRemaining < 0,
          };
        });
        res.json({ policies: rows });
      } catch (error) {
        handleDomainError(res, error, 'Failed to load insurance policies.');
      }
    }
  );

  router.post(
    '/insurance',
    authGuard,
    orgGuard,
    requirePermission('finance:manage'),
    featureGuard('financialReports'),
    async (req: AuthRequest, res: Response) => {
      const parsed = createPolicySchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }
      try {
        const org = req.orgContext!.organisation;
        if (parsed.data.supplierId) {
          await deps.assertSupplierInOrg(org.id, parsed.data.supplierId);
        }
        let auditedInTx = false;
        const created = await deps.createPolicy({
          organisationId: org.id,
          currency: org.currency,
          data: parsed.data,
          onAuditInTx: async (tx, row) => {
            auditedInTx = true;
            await deps.recordAuditLog(
              {
                organisationId: org.id,
                actorUserId: req.authUser!.id,
                actorEmail: req.authUser!.email,
                action: 'insurance_policy.created',
                entityType: 'insurance_policy',
                entityId: String(row.id),
                summary: `Added insurance policy ${row.policyCode} (#${row.policyNumber}).`,
              },
              tx
            );
          },
        });
        if (!auditedInTx) {
          await deps.recordAuditLog({
            organisationId: org.id,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'insurance_policy.created',
            entityType: 'insurance_policy',
            entityId: String(created.id),
            summary: `Added insurance policy ${created.policyCode} (#${created.policyNumber}).`,
          });
        }
        res.status(201).json({ policy: created });
      } catch (error) {
        handleDomainError(res, error, 'Failed to create insurance policy.');
      }
    }
  );

  router.patch(
    '/insurance/:id',
    authGuard,
    orgGuard,
    requirePermission('finance:manage'),
    featureGuard('financialReports'),
    async (req: AuthRequest, res: Response) => {
      const policyId = Number(req.params.id);
      if (!Number.isInteger(policyId) || policyId <= 0) {
        res.status(400).json({ error: 'Invalid policy ID.' });
        return;
      }
      const parsed = updatePolicySchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }
      try {
        const orgId = req.orgContext!.organisation.id;
        const existing = await deps.assertPolicyInOrg(orgId, policyId);
        if (!existing) {
          res.status(404).json({ error: 'Insurance policy not found.' });
          return;
        }
        if (parsed.data.supplierId) {
          await deps.assertSupplierInOrg(orgId, parsed.data.supplierId);
        }
        let auditedInTx = false;
        const updated = await deps.updatePolicy(orgId, policyId, parsed.data, async (tx, row) => {
          auditedInTx = true;
          await deps.recordAuditLog(
            {
              organisationId: orgId,
              actorUserId: req.authUser!.id,
              actorEmail: req.authUser!.email,
              action: 'insurance_policy.updated',
              entityType: 'insurance_policy',
              entityId: String(policyId),
              summary: `Updated insurance policy ${row.policyCode} (${row.status}).`,
            },
            tx
          );
        });
        if (!updated) {
          res.status(404).json({ error: 'Insurance policy not found.' });
          return;
        }
        if (!auditedInTx) {
          await deps.recordAuditLog({
            organisationId: orgId,
            actorUserId: req.authUser!.id,
            actorEmail: req.authUser!.email,
            action: 'insurance_policy.updated',
            entityType: 'insurance_policy',
            entityId: String(policyId),
            summary: `Updated insurance policy ${updated.policyCode} (${updated.status}).`,
          });
        }
        res.json({ policy: updated });
      } catch (error) {
        handleDomainError(res, error, 'Failed to update insurance policy.');
      }
    }
  );

  // 9. Explainable Asset Health & Lifecycle Intelligence
  router.get(
    '/intelligence',
    authGuard,
    orgGuard,
    requirePermission('finance:read'),
    featureGuard('assetIntelligence'),
    async (req: AuthRequest, res: Response) => {
      try {
        const org = req.orgContext!.organisation;
        const snapshot = await deps.getFinanceSnapshot(org.id);
        const rows = buildValuationsAndIntelligence(snapshot);

        const items = rows
          .map((r) => ({
            assetId: r.asset.id,
            assetCode: r.asset.assetCode,
            assetName: r.asset.name,
            categoryName: r.categoryName,
            branchName: r.branchName,
            departmentName: r.departmentName,
            status: r.asset.status,
            condition: r.asset.condition,
            purchaseCost: r.depreciation.purchaseCost,
            estimatedBookValue: r.depreciation.estimatedBookValue,
            totalMaintenanceCost: r.maintenanceSpend,
            totalLifecycleCost: r.totalLifecycleCost,
            faultCount: r.faultCount,
            workOrderCount: r.workOrderCount,
            totalDowntimeHours: r.totalDowntimeHours,
            overdueMaintenanceCount: r.overdueMaintenanceCount,
            replacementThresholdPercent: r.replacementThresholdPercent,
            health: r.health,
          }))
          .sort((a, b) => a.health.healthScore - b.health.healthScore);

        const avgScore =
          items.length > 0
            ? Math.round(items.reduce((s, i) => s + i.health.healthScore, 0) / items.length)
            : 0;

        res.json({
          currency: org.currency,
          summary: {
            totalEvaluated: items.length,
            healthyCount: items.filter((i) => i.health.statusBand === 'healthy').length,
            monitorCount: items.filter((i) => i.health.statusBand === 'monitor').length,
            atRiskCount: items.filter((i) => i.health.statusBand === 'at_risk').length,
            criticalCount: items.filter((i) => i.health.statusBand === 'critical').length,
            replacementReviewCount: items.filter(
              (i) => i.health.recommendation === 'review_for_replacement'
            ).length,
            averageHealthScore: avgScore,
          },
          items,
        });
      } catch (error) {
        handleDomainError(res, error, 'Failed to evaluate asset intelligence.');
      }
    }
  );

  // 10. Financial Reports & Export Audit Logging
  router.get(
    '/reports',
    authGuard,
    orgGuard,
    requirePermission('reports:financial'),
    featureGuard('financialReports'),
    featureGuard('advancedReports'),
    async (req: AuthRequest, res: Response) => {
      try {
        const org = req.orgContext!.organisation;
        const snapshot = await deps.getFinanceSnapshot(org.id);
        const rows = buildValuationsAndIntelligence(snapshot);
        const today = getTodayIsoDate();

        const suppliersSummary = snapshot.suppliersList.map((s) => {
          const txs = snapshot.transactionsList.filter((t) => t.supplierId === s.id);
          return {
            supplierCode: s.supplierCode,
            name: s.name,
            supplierType: s.supplierType,
            status: s.status,
            transactionsCount: txs.length,
            totalSpend: Number(txs.reduce((sum, t) => sum + (Number(t.amount) || 0), 0).toFixed(2)),
            warrantiesCount: snapshot.warrantiesList.filter((w) => w.supplierId === s.id).length,
            contractsCount: snapshot.contractsList.filter((c) => c.supplierId === s.id).length,
          };
        });

        res.json({
          currency: org.currency,
          generatedAt: new Date().toISOString(),
          valuationReport: rows.map((r) => ({
            assetCode: r.asset.assetCode,
            assetName: r.asset.name,
            categoryName: r.categoryName || '',
            branchName: r.branchName || '',
            purchaseDate: r.asset.purchaseDate || '',
            purchaseCost: r.depreciation.purchaseCost,
            estimatedBookValue: r.depreciation.estimatedBookValue,
            approvedBookValue: r.approvedBookValue,
            isLocked: r.isLocked,
            fundingSource: r.financial?.fundingSource || 'capex',
          })),
          depreciationReport: rows.map((r) => ({
            assetCode: r.asset.assetCode,
            assetName: r.asset.name,
            method: r.depreciation.method,
            usefulLifeYears: r.depreciation.usefulLifeYears,
            elapsedMonths: r.depreciation.elapsedMonths,
            annualDepreciation: r.depreciation.annualDepreciation,
            accumulatedDepreciation: r.depreciation.accumulatedDepreciation,
            estimatedBookValue: r.depreciation.estimatedBookValue,
            residualValue: r.depreciation.residualValue,
          })),
          maintenanceCostReport: rows.map((r) => ({
            assetCode: r.asset.assetCode,
            assetName: r.asset.name,
            categoryName: r.categoryName || '',
            departmentName: r.departmentName || '',
            workOrderCount: r.workOrderCount,
            downtimeHours: r.totalDowntimeHours,
            maintenanceSpend: r.maintenanceSpend,
            purchaseCost: r.depreciation.purchaseCost,
          })),
          warrantyReport: snapshot.warrantiesList.map((w) => ({
            warrantyCode: w.warrantyCode,
            assetId: w.assetId,
            providerName: w.providerName,
            startDate: w.startDate,
            expiryDate: w.expiryDate,
            daysRemaining: daysBetweenToday(w.expiryDate, today),
            status: w.status,
          })),
          suppliersSummary,
          contractsAndInsurance: [
            ...snapshot.contractsList.map((c) => ({
              kind: 'Service Contract',
              code: c.contractCode,
              provider: c.providerName,
              title: c.title,
              value: Number(c.contractValue) || 0,
              renewalOrExpiryDate: c.renewalDate,
              status: c.status,
            })),
            ...snapshot.policiesList.map((p) => ({
              kind: 'Insurance Policy',
              code: p.policyCode,
              provider: p.insurerName,
              title: `${p.coverageType} (#${p.policyNumber})`,
              value: Number(p.premiumAmount) || 0,
              renewalOrExpiryDate: p.expiryDate,
              status: p.status,
            })),
          ],
          lifecycleCostReport: rows.map((r) => ({
            assetCode: r.asset.assetCode,
            assetName: r.asset.name,
            purchaseCost: r.depreciation.purchaseCost,
            maintenanceSpend: r.maintenanceSpend,
            contractsAndInsuranceSpend: r.contractsAndInsuranceSpend,
            totalLifecycleCost: r.totalLifecycleCost,
            estimatedBookValue: r.depreciation.estimatedBookValue,
          })),
          replacementReport: rows
            .filter(
              (r) =>
                r.health.recommendation === 'review_for_replacement' ||
                r.health.statusBand === 'critical' ||
                r.health.statusBand === 'at_risk'
            )
            .map((r) => ({
              assetCode: r.asset.assetCode,
              assetName: r.asset.name,
              healthScore: r.health.healthScore,
              statusBand: r.health.statusBand,
              recommendation: r.health.recommendation,
              repairToCostPercent: r.health.repairToCostPercent,
              ageUsedPercent: r.health.ageUsedPercent,
              reasons: r.health.reasons.join(' | '),
            })),
        });
      } catch (error) {
        handleDomainError(res, error, 'Failed to compile financial reports.');
      }
    }
  );

  router.post(
    '/reports/audit-export',
    authGuard,
    orgGuard,
    requirePermission('reports:financial'),
    featureGuard('financialReports'),
    featureGuard('advancedReports'),
    async (req: AuthRequest, res: Response) => {
      const parsed = reportAuditSchema.safeParse(req.body);
      if (!parsed.success) {
        sendZodError(res, parsed.error);
        return;
      }
      try {
        const orgId = req.orgContext!.organisation.id;
        await deps.recordAuditLog({
          organisationId: orgId,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          action: 'finance.report_exported',
          entityType: 'financial_report',
          entityId: parsed.data.format,
          summary: `Exported "${parsed.data.reportName}" as ${parsed.data.format.toUpperCase()} (${parsed.data.rowCount} rows).`,
        });
        res.json({ logged: true });
      } catch (error) {
        handleDomainError(res, error, 'Failed to record report export audit.');
      }
    }
  );

  return router;
}

export const financeRouter = createFinanceRouter();
