import crypto from 'node:crypto';
import { Router } from 'express';
import type { Response } from 'express';
import { and, desc, eq, inArray, or } from 'drizzle-orm';
import QRCode from 'qrcode';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  assetCategories,
  assetEvents,
  assets,
  auditLogs,
  branches,
  buildings,
  departments,
  organisationMemberships,
  organisations,
} from '../../db/schema.ts';
import {
  createOrganisationWithAdmin,
  generateNextAssetCode,
  getAssetDetails,
  getUserOrganisations,
  queryAssets,
  recordAuditLog,
} from '../../db/queries.ts';
import {
  requireAuth,
  requireOrgContext,
  requirePermission,
} from '../../middleware/auth.ts';
import type { AuthRequest } from '../../middleware/auth.ts';
import {
  ASSET_CONDITIONS,
  ASSET_STATUSES,
  ORGANISATION_TYPES,
  SUBSCRIPTION_PLANS,
  USER_ROLES,
  hasPermission,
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

const orgTypes = ORGANISATION_TYPES.map((t) => t.value) as [string, ...string[]];
const planTypes = SUBSCRIPTION_PLANS.map((p) => p.value) as [string, ...string[]];
const roleValues = USER_ROLES.map((r) => r.value) as [string, ...string[]];
const assetStatusValues = ASSET_STATUSES.map((s) => s.value) as [string, ...string[]];
const assetConditionValues = ASSET_CONDITIONS.map((c) => c.value) as [string, ...string[]];

const createOrgSchema = z.object({
  name: z.string().trim().min(2, 'Organisation name must be at least 2 characters').max(120),
  type: z.enum(orgTypes),
  registrationNumber: z.string().trim().max(80).default(''),
  email: z.string().trim().email('Invalid email address').or(z.literal('')).default(''),
  phone: z.string().trim().max(40).default(''),
  address: z.string().trim().max(240).default(''),
  country: z.string().trim().max(80).default(''),
  currency: z.string().trim().min(3).max(6).default('USD'),
  assetIdPrefix: z
    .string()
    .trim()
    .min(2)
    .max(6)
    .regex(/^[A-Za-z0-9]+$/, 'Asset ID prefix must be alphanumeric')
    .default('AST'),
  subscriptionPlan: z.enum(planTypes).default('starter'),
  seedStarterStructure: z.boolean().default(true),
});

const updateOrgSchema = createOrgSchema.partial().omit({ seedStarterStructure: true });

const branchSchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().min(1).max(16).regex(/^[A-Za-z0-9-]+$/),
  city: z.string().trim().max(80).default(''),
  address: z.string().trim().max(240).default(''),
  phone: z.string().trim().max(40).default(''),
  isHeadquarters: z.boolean().default(false),
});

const buildingSchema = z.object({
  branchId: z.number().int().positive(),
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().min(1).max(20).regex(/^[A-Za-z0-9-]+$/),
  floorsCount: z.number().int().min(1).max(200).default(1),
  description: z.string().trim().max(300).default(''),
});

const departmentSchema = z.object({
  branchId: z.number().int().positive().nullable().optional(),
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().min(1).max(20).regex(/^[A-Za-z0-9-]+$/),
  costCenter: z.string().trim().max(40).default(''),
  headName: z.string().trim().max(120).default(''),
});

const categorySchema = z.object({
  name: z.string().trim().min(2).max(100),
  code: z.string().trim().min(1).max(16).regex(/^[A-Za-z0-9-]+$/),
  description: z.string().trim().max(300).default(''),
  defaultUsefulLifeYears: z.number().int().min(1).max(100).default(5),
  depreciationMethod: z.enum(['straight_line', 'reducing_balance']).default('straight_line'),
  requiresSerialNumber: z.boolean().default(true),
});

const assetSchema = z.object({
  assetCode: z
    .string()
    .trim()
    .max(32)
    .regex(/^[A-Za-z0-9-]*$/, 'Asset ID may only contain letters, numbers, and hyphens')
    .optional()
    .default(''),
  name: z.string().trim().min(2, 'Asset name is required').max(160),
  categoryId: z.number().int().positive(),
  description: z.string().trim().max(1000).default(''),
  serialNumber: z.string().trim().max(120).default(''),
  manufacturer: z.string().trim().max(120).default(''),
  model: z.string().trim().max(120).default(''),
  purchaseDate: z.string().trim().max(20).default(''),
  purchaseCost: z
    .union([z.number(), z.string()])
    .transform((v) => {
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 ? n.toFixed(2) : '0.00';
    })
    .default('0.00'),
  supplierName: z.string().trim().max(160).default(''),
  warrantyExpiryDate: z.string().trim().max(20).default(''),
  branchId: z.number().int().positive().nullable().optional(),
  buildingId: z.number().int().positive().nullable().optional(),
  departmentId: z.number().int().positive().nullable().optional(),
  floor: z.string().trim().max(40).default(''),
  room: z.string().trim().max(80).default(''),
  custodianName: z.string().trim().max(120).default(''),
  custodianEmail: z.string().trim().email('Invalid custodian email').or(z.literal('')).default(''),
  condition: z.enum(assetConditionValues).default('good'),
  status: z.enum(assetStatusValues).default('active'),
  photoUrl: safeHttpUrlSchema.default(''),
  documentUrl: safeHttpUrlSchema.default(''),
});

const updateAssetSchema = assetSchema.partial();

const memberInviteSchema = z.object({
  email: z.string().trim().email('Valid email address is required'),
  fullName: z.string().trim().max(120).default(''),
  role: z.enum(roleValues),
  branchId: z.number().int().positive().nullable().optional(),
  departmentId: z.number().int().positive().nullable().optional(),
});

const memberUpdateSchema = z.object({
  role: z.enum(roleValues).optional(),
  branchId: z.number().int().positive().nullable().optional(),
  departmentId: z.number().int().positive().nullable().optional(),
  status: z.enum(['active', 'invited', 'suspended']).optional(),
});

function buildAppUrl(req: AuthRequest): string {
  if (process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL') {
    return process.env.APP_URL.replace(/\/+$/, '');
  }
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
  const host = (req.headers['x-forwarded-host'] as string) || req.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
}

function sendZodError(res: Response, parsedError: z.ZodError) {
  const first = parsedError.issues[0];
  res.status(400).json({
    error: first ? `${first.path.join('.') || 'Input'}: ${first.message}` : 'Invalid request payload.',
    issues: parsedError.issues,
  });
}

export const apiRouter = Router();

// Session bootstrap & user organisations
apiRouter.get('/me', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.authUser!;
    const memberships = await getUserOrganisations(user.id, user.isPlatformSuperAdmin);
    res.json({ user, memberships });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to load profile.' });
  }
});

// Register new organisation (creates isolated tenant + assigns creator as Organisation Administrator)
apiRouter.post('/organisations', requireAuth, async (req: AuthRequest, res: Response) => {
  const parsed = createOrgSchema.safeParse(req.body);
  if (!parsed.success) {
    sendZodError(res, parsed.error);
    return;
  }

  try {
    const user = req.authUser!;
    const created = await createOrganisationWithAdmin({
      ...parsed.data,
      creatorUserId: user.id,
      creatorEmail: user.email,
      creatorName: user.fullName || user.email,
    });
    res.status(201).json(created);
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to register organisation.' });
  }
});

// Active organisation profile
apiRouter.get(
  '/organisation',
  requireAuth,
  requireOrgContext,
  requirePermission('org:read'),
  async (req: AuthRequest, res: Response) => {
    try {
      const [org] = await db
        .select()
        .from(organisations)
        .where(eq(organisations.id, req.orgContext!.organisation.id))
        .limit(1);
      res.json({ organisation: org, role: req.orgContext!.role });
    } catch (error: any) {
      res.status(500).json({ error: 'Failed to load organisation details.' });
    }
  }
);

apiRouter.patch(
  '/organisation',
  requireAuth,
  requireOrgContext,
  requirePermission('org:update'),
  async (req: AuthRequest, res: Response) => {
    const parsed = updateOrgSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }

    try {
      const orgId = req.orgContext!.organisation.id;
      const updatePayload: Record<string, unknown> = {
        ...parsed.data,
        updatedAt: new Date(),
      };
      if (parsed.data.assetIdPrefix) {
        updatePayload.assetIdPrefix = parsed.data.assetIdPrefix.toUpperCase();
      }
      const [updated] = await db
        .update(organisations)
        .set(updatePayload)
        .where(eq(organisations.id, orgId))
        .returning();

      await recordAuditLog({
        organisationId: orgId,
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        action: 'organisation.updated',
        entityType: 'organisation',
        entityId: String(orgId),
        summary: `Updated organisation profile for "${updated.name}"`,
      });

      res.json({ organisation: updated });
    } catch (error: any) {
      res.status(500).json({ error: 'Failed to update organisation profile.' });
    }
  }
);

// Dashboard metrics
apiRouter.get(
  '/dashboard',
  requireAuth,
  requireOrgContext,
  requirePermission('assets:read'),
  async (req: AuthRequest, res: Response) => {
    try {
      const orgId = req.orgContext!.organisation.id;
      const [allAssets, allCategories, allBranches, allDepartments, recentEvents] = await Promise.all([
        db.select().from(assets).where(eq(assets.organisationId, orgId)),
        db.select().from(assetCategories).where(eq(assetCategories.organisationId, orgId)),
        db.select().from(branches).where(eq(branches.organisationId, orgId)),
        db.select().from(departments).where(eq(departments.organisationId, orgId)),
        db
          .select({
            id: assetEvents.id,
            assetId: assetEvents.assetId,
            eventType: assetEvents.eventType,
            summary: assetEvents.summary,
            actorName: assetEvents.actorName,
            createdAt: assetEvents.createdAt,
            assetCode: assets.assetCode,
            assetName: assets.name,
          })
          .from(assetEvents)
          .innerJoin(assets, eq(assetEvents.assetId, assets.id))
          .where(eq(assetEvents.organisationId, orgId))
          .orderBy(desc(assetEvents.createdAt))
          .limit(10),
      ]);

      let totalValue = 0;
      const statusCounts: Record<string, number> = {};
      const conditionCounts: Record<string, number> = {};
      const categoryMap = new Map<number, { id: number; name: string; code: string; count: number; value: number }>();

      for (const cat of allCategories) {
        categoryMap.set(cat.id, { id: cat.id, name: cat.name, code: cat.code, count: 0, value: 0 });
      }

      const today = new Date();
      const ninetyDaysLater = new Date(today.getTime() + 90 * 24 * 60 * 60 * 1000);
      const expiringWarranties: Array<{
        id: number;
        assetCode: string;
        name: string;
        warrantyExpiryDate: string;
        daysRemaining: number;
      }> = [];

      for (const item of allAssets) {
        const val = Number(item.purchaseCost) || 0;
        totalValue += val;
        statusCounts[item.status] = (statusCounts[item.status] || 0) + 1;
        conditionCounts[item.condition] = (conditionCounts[item.condition] || 0) + 1;

        const catEntry = categoryMap.get(item.categoryId);
        if (catEntry) {
          catEntry.count += 1;
          catEntry.value += val;
        }

        if (item.warrantyExpiryDate) {
          const expDate = new Date(item.warrantyExpiryDate);
          if (!Number.isNaN(expDate.getTime()) && expDate <= ninetyDaysLater) {
            const diffDays = Math.ceil((expDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
            expiringWarranties.push({
              id: item.id,
              assetCode: item.assetCode,
              name: item.name,
              warrantyExpiryDate: item.warrantyExpiryDate,
              daysRemaining: diffDays,
            });
          }
        }
      }

      expiringWarranties.sort((a, b) => a.daysRemaining - b.daysRemaining);

      res.json({
        summary: {
          totalAssets: allAssets.length,
          activeAssets: (statusCounts.active || 0) + (statusCounts.in_use || 0),
          maintenanceOrAttention:
            (statusCounts.in_maintenance || 0) +
            (statusCounts.missing || 0) +
            (conditionCounts.poor || 0) +
            (conditionCounts.damaged || 0),
          totalValue,
          branchesCount: allBranches.length,
          departmentsCount: allDepartments.length,
          categoriesCount: allCategories.length,
        },
        statusBreakdown: statusCounts,
        conditionBreakdown: conditionCounts,
        categoryBreakdown: Array.from(categoryMap.values()).sort((a, b) => b.count - a.count),
        expiringWarranties: expiringWarranties.slice(0, 6),
        recentEvents,
      });
    } catch (error) {
      console.error('Dashboard aggregation failed:', error);
      res.status(500).json({ error: 'Failed to load dashboard summary.' });
    }
  }
);

// Branches, Buildings, Departments
apiRouter.get(
  '/structure',
  requireAuth,
  requireOrgContext,
  requirePermission('org:read'),
  async (req: AuthRequest, res: Response) => {
    try {
      const orgId = req.orgContext!.organisation.id;
      const [branchRows, buildingRows, departmentRows] = await Promise.all([
        db.select().from(branches).where(eq(branches.organisationId, orgId)).orderBy(branches.name),
        db.select().from(buildings).where(eq(buildings.organisationId, orgId)).orderBy(buildings.name),
        db.select().from(departments).where(eq(departments.organisationId, orgId)).orderBy(departments.name),
      ]);
      res.json({ branches: branchRows, buildings: buildingRows, departments: departmentRows });
    } catch (error) {
      res.status(500).json({ error: 'Failed to load organisation structure.' });
    }
  }
);

apiRouter.post(
  '/branches',
  requireAuth,
  requireOrgContext,
  requirePermission('structure:manage'),
  async (req: AuthRequest, res: Response) => {
    const parsed = branchSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }

    try {
      const orgId = req.orgContext!.organisation.id;
      const [created] = await db
        .insert(branches)
        .values({
          ...parsed.data,
          code: parsed.data.code.toUpperCase(),
          organisationId: orgId,
        })
        .returning();

      await recordAuditLog({
        organisationId: orgId,
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        action: 'branch.created',
        entityType: 'branch',
        entityId: String(created.id),
        summary: `Added branch "${created.name}" (${created.code})`,
      });

      res.status(201).json({ branch: created });
    } catch (error: any) {
      if (error?.code === '23505') {
        res.status(409).json({ error: 'A branch with this code already exists in this organisation.' });
        return;
      }
      res.status(500).json({ error: 'Failed to create branch.' });
    }
  }
);

apiRouter.delete(
  '/branches/:id',
  requireAuth,
  requireOrgContext,
  requirePermission('structure:manage'),
  async (req: AuthRequest, res: Response) => {
    const branchId = Number(req.params.id);
    if (!Number.isInteger(branchId) || branchId <= 0) {
      res.status(400).json({ error: 'Invalid branch ID.' });
      return;
    }

    try {
      const orgId = req.orgContext!.organisation.id;
      const [deleted] = await db
        .delete(branches)
        .where(and(eq(branches.id, branchId), eq(branches.organisationId, orgId)))
        .returning();

      if (!deleted) {
        res.status(404).json({ error: 'Branch not found.' });
        return;
      }

      await recordAuditLog({
        organisationId: orgId,
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        action: 'branch.deleted',
        entityType: 'branch',
        entityId: String(branchId),
        summary: `Removed branch "${deleted.name}"`,
      });

      res.json({ deleted: true });
    } catch {
      res.status(500).json({ error: 'Failed to delete branch.' });
    }
  }
);

apiRouter.post(
  '/buildings',
  requireAuth,
  requireOrgContext,
  requirePermission('structure:manage'),
  async (req: AuthRequest, res: Response) => {
    const parsed = buildingSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }

    try {
      const orgId = req.orgContext!.organisation.id;
      const [branch] = await db
        .select()
        .from(branches)
        .where(and(eq(branches.id, parsed.data.branchId), eq(branches.organisationId, orgId)))
        .limit(1);
      if (!branch) {
        res.status(404).json({ error: 'Selected branch not found in this organisation.' });
        return;
      }

      const [created] = await db
        .insert(buildings)
        .values({
          ...parsed.data,
          code: parsed.data.code.toUpperCase(),
          organisationId: orgId,
        })
        .returning();

      await recordAuditLog({
        organisationId: orgId,
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        action: 'building.created',
        entityType: 'building',
        entityId: String(created.id),
        summary: `Added building "${created.name}" (${created.code}) under ${branch.name}`,
      });

      res.status(201).json({ building: created });
    } catch (error: any) {
      if (error?.code === '23505') {
        res.status(409).json({ error: 'A building with this code already exists.' });
        return;
      }
      res.status(500).json({ error: 'Failed to add building.' });
    }
  }
);

apiRouter.delete(
  '/buildings/:id',
  requireAuth,
  requireOrgContext,
  requirePermission('structure:manage'),
  async (req: AuthRequest, res: Response) => {
    const buildingId = Number(req.params.id);
    if (!Number.isInteger(buildingId) || buildingId <= 0) {
      res.status(400).json({ error: 'Invalid building ID.' });
      return;
    }

    try {
      const orgId = req.orgContext!.organisation.id;
      const [deleted] = await db
        .delete(buildings)
        .where(and(eq(buildings.id, buildingId), eq(buildings.organisationId, orgId)))
        .returning();
      if (!deleted) {
        res.status(404).json({ error: 'Building not found.' });
        return;
      }
      res.json({ deleted: true });
    } catch {
      res.status(500).json({ error: 'Failed to delete building.' });
    }
  }
);

apiRouter.post(
  '/departments',
  requireAuth,
  requireOrgContext,
  requirePermission('structure:manage'),
  async (req: AuthRequest, res: Response) => {
    const parsed = departmentSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }

    try {
      const orgId = req.orgContext!.organisation.id;
      if (parsed.data.branchId) {
        const [branch] = await db
          .select({ id: branches.id })
          .from(branches)
          .where(and(eq(branches.id, parsed.data.branchId), eq(branches.organisationId, orgId)))
          .limit(1);
        if (!branch) {
          res.status(404).json({ error: 'Selected branch not found in this organisation.' });
          return;
        }
      }

      const [created] = await db
        .insert(departments)
        .values({
          ...parsed.data,
          branchId: parsed.data.branchId ?? null,
          code: parsed.data.code.toUpperCase(),
          organisationId: orgId,
        })
        .returning();

      await recordAuditLog({
        organisationId: orgId,
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        action: 'department.created',
        entityType: 'department',
        entityId: String(created.id),
        summary: `Created department "${created.name}" (${created.code})`,
      });

      res.status(201).json({ department: created });
    } catch (error: any) {
      if (error?.code === '23505') {
        res.status(409).json({ error: 'A department with this code already exists.' });
        return;
      }
      res.status(500).json({ error: 'Failed to create department.' });
    }
  }
);

apiRouter.delete(
  '/departments/:id',
  requireAuth,
  requireOrgContext,
  requirePermission('structure:manage'),
  async (req: AuthRequest, res: Response) => {
    const deptId = Number(req.params.id);
    if (!Number.isInteger(deptId) || deptId <= 0) {
      res.status(400).json({ error: 'Invalid department ID.' });
      return;
    }

    try {
      const orgId = req.orgContext!.organisation.id;
      const [deleted] = await db
        .delete(departments)
        .where(and(eq(departments.id, deptId), eq(departments.organisationId, orgId)))
        .returning();
      if (!deleted) {
        res.status(404).json({ error: 'Department not found.' });
        return;
      }
      res.json({ deleted: true });
    } catch {
      res.status(500).json({ error: 'Failed to delete department.' });
    }
  }
);

// Asset Categories
apiRouter.get(
  '/categories',
  requireAuth,
  requireOrgContext,
  requirePermission('categories:read'),
  async (req: AuthRequest, res: Response) => {
    try {
      const rows = await db
        .select()
        .from(assetCategories)
        .where(eq(assetCategories.organisationId, req.orgContext!.organisation.id))
        .orderBy(assetCategories.name);
      res.json({ categories: rows });
    } catch {
      res.status(500).json({ error: 'Failed to load asset categories.' });
    }
  }
);

apiRouter.post(
  '/categories',
  requireAuth,
  requireOrgContext,
  requirePermission('categories:manage'),
  async (req: AuthRequest, res: Response) => {
    const parsed = categorySchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }

    try {
      const orgId = req.orgContext!.organisation.id;
      const [created] = await db
        .insert(assetCategories)
        .values({
          ...parsed.data,
          code: parsed.data.code.toUpperCase(),
          organisationId: orgId,
        })
        .returning();

      await recordAuditLog({
        organisationId: orgId,
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        action: 'category.created',
        entityType: 'asset_category',
        entityId: String(created.id),
        summary: `Added asset category "${created.name}" (${created.code})`,
      });

      res.status(201).json({ category: created });
    } catch (error: any) {
      if (error?.code === '23505') {
        res.status(409).json({ error: 'An asset category with this code already exists.' });
        return;
      }
      res.status(500).json({ error: 'Failed to create asset category.' });
    }
  }
);

apiRouter.delete(
  '/categories/:id',
  requireAuth,
  requireOrgContext,
  requirePermission('categories:manage'),
  async (req: AuthRequest, res: Response) => {
    const categoryId = Number(req.params.id);
    if (!Number.isInteger(categoryId) || categoryId <= 0) {
      res.status(400).json({ error: 'Invalid category ID.' });
      return;
    }

    try {
      const orgId = req.orgContext!.organisation.id;
      const [inUse] = await db
        .select({ id: assets.id })
        .from(assets)
        .where(and(eq(assets.organisationId, orgId), eq(assets.categoryId, categoryId)))
        .limit(1);
      if (inUse) {
        res.status(409).json({
          error: 'Cannot delete this category while assets are assigned to it.',
        });
        return;
      }

      const [deleted] = await db
        .delete(assetCategories)
        .where(and(eq(assetCategories.id, categoryId), eq(assetCategories.organisationId, orgId)))
        .returning();
      if (!deleted) {
        res.status(404).json({ error: 'Category not found.' });
        return;
      }
      res.json({ deleted: true });
    } catch {
      res.status(500).json({ error: 'Failed to delete category.' });
    }
  }
);

// Assets: list, create, detail, update, QR label, verify
apiRouter.get(
  '/assets',
  requireAuth,
  requireOrgContext,
  requirePermission('assets:read'),
  async (req: AuthRequest, res: Response) => {
    try {
      const orgId = req.orgContext!.organisation.id;
      const rows = await queryAssets(orgId, {
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        categoryId: req.query.categoryId ? Number(req.query.categoryId) : undefined,
        branchId: req.query.branchId ? Number(req.query.branchId) : undefined,
        departmentId: req.query.departmentId ? Number(req.query.departmentId) : undefined,
        status: typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined,
        condition:
          typeof req.query.condition === 'string' && req.query.condition ? req.query.condition : undefined,
      });

      res.json({ assets: rows });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to list assets.' });
    }
  }
);

apiRouter.post(
  '/assets',
  requireAuth,
  requireOrgContext,
  requirePermission('assets:create'),
  async (req: AuthRequest, res: Response) => {
    const parsed = assetSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }

    try {
      const org = req.orgContext!.organisation;
      const orgId = org.id;

      // Verify category belongs to org
      const [category] = await db
        .select()
        .from(assetCategories)
        .where(and(eq(assetCategories.id, parsed.data.categoryId), eq(assetCategories.organisationId, orgId)))
        .limit(1);
      if (!category) {
        res.status(404).json({ error: 'Selected asset category not found in this organisation.' });
        return;
      }

      if (category.requiresSerialNumber && !parsed.data.serialNumber.trim()) {
        res.status(400).json({
          error: `Serial number is required for category "${category.name}".`,
        });
        return;
      }

      let branchCode = 'HQ';
      if (parsed.data.branchId) {
        const [branch] = await db
          .select()
          .from(branches)
          .where(and(eq(branches.id, parsed.data.branchId), eq(branches.organisationId, orgId)))
          .limit(1);
        if (!branch) {
          res.status(404).json({ error: 'Selected branch not found in this organisation.' });
          return;
        }
        branchCode = branch.code;
      }

      if (parsed.data.buildingId) {
        const [building] = await db
          .select({ id: buildings.id })
          .from(buildings)
          .where(and(eq(buildings.id, parsed.data.buildingId), eq(buildings.organisationId, orgId)))
          .limit(1);
        if (!building) {
          res.status(404).json({ error: 'Selected building not found in this organisation.' });
          return;
        }
      }

      if (parsed.data.departmentId) {
        const [dept] = await db
          .select({ id: departments.id })
          .from(departments)
          .where(and(eq(departments.id, parsed.data.departmentId), eq(departments.organisationId, orgId)))
          .limit(1);
        if (!dept) {
          res.status(404).json({ error: 'Selected department not found in this organisation.' });
          return;
        }
      }

      const assetCode = parsed.data.assetCode
        ? parsed.data.assetCode.toUpperCase()
        : await generateNextAssetCode(orgId, org.assetIdPrefix, branchCode);
      const qrToken = crypto.randomUUID();

      const created = await db.transaction(async (tx) => {
        const [asset] = await tx
          .insert(assets)
          .values({
            organisationId: orgId,
            assetCode,
            qrToken,
            name: parsed.data.name,
            categoryId: parsed.data.categoryId,
            description: parsed.data.description,
            serialNumber: parsed.data.serialNumber,
            manufacturer: parsed.data.manufacturer,
            model: parsed.data.model,
            purchaseDate: parsed.data.purchaseDate,
            purchaseCost: parsed.data.purchaseCost,
            supplierName: parsed.data.supplierName,
            warrantyExpiryDate: parsed.data.warrantyExpiryDate,
            branchId: parsed.data.branchId ?? null,
            buildingId: parsed.data.buildingId ?? null,
            departmentId: parsed.data.departmentId ?? null,
            floor: parsed.data.floor,
            room: parsed.data.room,
            custodianName: parsed.data.custodianName,
            custodianEmail: parsed.data.custodianEmail,
            condition: parsed.data.condition,
            status: parsed.data.status,
            photoUrl: parsed.data.photoUrl,
            documentUrl: parsed.data.documentUrl,
            registeredByUserId: req.authUser!.id,
          })
          .returning();

        await tx.insert(assetEvents).values({
          organisationId: orgId,
          assetId: asset.id,
          eventType: 'registered',
          summary: `Asset registered with ID ${asset.assetCode}${asset.custodianName ? ` and assigned to ${asset.custodianName}` : ''}.`,
          actorUserId: req.authUser!.id,
          actorName: req.authUser!.fullName || req.authUser!.email,
        });

        return asset;
      });

      await recordAuditLog({
        organisationId: orgId,
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        action: 'asset.registered',
        entityType: 'asset',
        entityId: String(created.id),
        summary: `Registered asset ${created.assetCode} ("${created.name}")`,
      });

      res.status(201).json({ asset: created });
    } catch (error: any) {
      if (error?.code === '23505') {
        res.status(409).json({ error: 'An asset with this Asset ID already exists in this organisation.' });
        return;
      }
      console.error('Asset creation error:', error);
      res.status(500).json({ error: 'Failed to register asset.' });
    }
  }
);

// Cross-authorised-org QR or Asset Code Verification lookup
apiRouter.get('/assets/verify/:codeOrToken', requireAuth, async (req: AuthRequest, res: Response) => {
  const codeOrToken = String(req.params.codeOrToken || '').trim();
  if (!codeOrToken) {
    res.status(400).json({ error: 'Verification code or QR token is required.' });
    return;
  }

  try {
    const userOrgs = await getUserOrganisations(req.authUser!.id, req.authUser!.isPlatformSuperAdmin);
    const allowedOrgIds = userOrgs.map((o) => o.organisation.id);
    if (allowedOrgIds.length === 0) {
      res.status(403).json({ error: 'You do not belong to any registered organisation.' });
      return;
    }

    const matches = await db
      .select({
        asset: assets,
        organisationName: organisations.name,
        organisationCurrency: organisations.currency,
        categoryName: assetCategories.name,
        branchName: branches.name,
        buildingName: buildings.name,
        departmentName: departments.name,
      })
      .from(assets)
      .innerJoin(organisations, eq(assets.organisationId, organisations.id))
      .leftJoin(assetCategories, eq(assets.categoryId, assetCategories.id))
      .leftJoin(branches, eq(assets.branchId, branches.id))
      .leftJoin(buildings, eq(assets.buildingId, buildings.id))
      .leftJoin(departments, eq(assets.departmentId, departments.id))
      .where(
        and(
          inArray(assets.organisationId, allowedOrgIds),
          or(eq(assets.qrToken, codeOrToken), eq(assets.assetCode, codeOrToken.toUpperCase()))!
        )
      )
      .limit(1);

    if (!matches.length) {
      res.status(404).json({
        error: 'No matching asset found within your authorised organisations.',
      });
      return;
    }

    const match = matches[0];
    const orgMembership = userOrgs.find((o) => o.organisation.id === match.asset.organisationId);
    const role = orgMembership?.role;

    if (!hasPermission(role, 'assets:verify')) {
      res.status(403).json({ error: 'Your role does not allow asset verification.' });
      return;
    }

    await db.insert(assetEvents).values({
      organisationId: match.asset.organisationId,
      assetId: match.asset.id,
      eventType: 'qr_verified',
      summary: `QR / Asset ID verified by ${req.authUser!.fullName || req.authUser!.email}.`,
      actorUserId: req.authUser!.id,
      actorName: req.authUser!.fullName || req.authUser!.email,
    });

    res.json({
      verification: match,
      role,
    });
  } catch (error) {
    console.error('QR verification failed:', error);
    res.status(500).json({ error: 'Failed to verify asset.' });
  }
});

apiRouter.get(
  '/assets/:id',
  requireAuth,
  requireOrgContext,
  requirePermission('assets:read'),
  async (req: AuthRequest, res: Response) => {
    const assetId = Number(req.params.id);
    if (!Number.isInteger(assetId) || assetId <= 0) {
      res.status(400).json({ error: 'Invalid asset ID.' });
      return;
    }

    try {
      const details = await getAssetDetails(req.orgContext!.organisation.id, assetId);
      if (!details) {
        res.status(404).json({ error: 'Asset not found.' });
        return;
      }
      res.json(details);
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to load asset.' });
    }
  }
);

apiRouter.patch(
  '/assets/:id',
  requireAuth,
  requireOrgContext,
  requirePermission('assets:update'),
  async (req: AuthRequest, res: Response) => {
    const assetId = Number(req.params.id);
    if (!Number.isInteger(assetId) || assetId <= 0) {
      res.status(400).json({ error: 'Invalid asset ID.' });
      return;
    }

    const parsed = updateAssetSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }

    try {
      const orgId = req.orgContext!.organisation.id;
      const [existing] = await db
        .select()
        .from(assets)
        .where(and(eq(assets.id, assetId), eq(assets.organisationId, orgId)))
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'Asset not found.' });
        return;
      }

      const updates: Record<string, unknown> = {
        ...parsed.data,
        updatedAt: new Date(),
      };
      if (parsed.data.assetCode) {
        updates.assetCode = parsed.data.assetCode.toUpperCase();
      }

      const updated = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(assets)
          .set(updates)
          .where(and(eq(assets.id, assetId), eq(assets.organisationId, orgId)))
          .returning();

        const changes: string[] = [];
        if (parsed.data.status && parsed.data.status !== existing.status) {
          changes.push(`status changed from "${existing.status}" to "${parsed.data.status}"`);
        }
        if (parsed.data.condition && parsed.data.condition !== existing.condition) {
          changes.push(`condition changed from "${existing.condition}" to "${parsed.data.condition}"`);
        }
        if (
          parsed.data.custodianName !== undefined &&
          parsed.data.custodianName !== existing.custodianName
        ) {
          changes.push(
            parsed.data.custodianName
              ? `custodian assigned to ${parsed.data.custodianName}`
              : 'custodian unassigned'
          );
        }

        await tx.insert(assetEvents).values({
          organisationId: orgId,
          assetId,
          eventType: parsed.data.status && parsed.data.status !== existing.status ? 'status_changed' : 'updated',
          summary:
            changes.length > 0
              ? `Updated ${row.assetCode}: ${changes.join('; ')}.`
              : `Updated asset record ${row.assetCode}.`,
          actorUserId: req.authUser!.id,
          actorName: req.authUser!.fullName || req.authUser!.email,
        });

        return row;
      });

      await recordAuditLog({
        organisationId: orgId,
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        action: 'asset.updated',
        entityType: 'asset',
        entityId: String(assetId),
        summary: `Updated asset ${updated.assetCode} ("${updated.name}")`,
      });

      res.json({ asset: updated });
    } catch (error: any) {
      if (error?.code === '23505') {
        res.status(409).json({ error: 'Asset ID already exists in this organisation.' });
        return;
      }
      res.status(500).json({ error: 'Failed to update asset.' });
    }
  }
);

apiRouter.get(
  '/assets/:id/qr',
  requireAuth,
  requireOrgContext,
  requirePermission('assets:read'),
  async (req: AuthRequest, res: Response) => {
    const assetId = Number(req.params.id);
    if (!Number.isInteger(assetId) || assetId <= 0) {
      res.status(400).json({ error: 'Invalid asset ID.' });
      return;
    }

    try {
      const orgId = req.orgContext!.organisation.id;
      const [asset] = await db
        .select()
        .from(assets)
        .where(and(eq(assets.id, assetId), eq(assets.organisationId, orgId)))
        .limit(1);

      if (!asset) {
        res.status(404).json({ error: 'Asset not found.' });
        return;
      }

      const baseUrl = buildAppUrl(req);
      const verifyUrl = `${baseUrl}/?verify=${encodeURIComponent(asset.qrToken)}`;
      const [qrSvg, qrDataUrl] = await Promise.all([
        QRCode.toString(verifyUrl, {
          type: 'svg',
          margin: 1,
          color: { dark: '#0f1e36', light: '#ffffff' },
        }),
        QRCode.toDataURL(verifyUrl, {
          width: 480,
          margin: 2,
          color: { dark: '#0f1e36', light: '#ffffff' },
        }),
      ]);

      res.json({
        assetId: asset.id,
        assetCode: asset.assetCode,
        assetName: asset.name,
        qrToken: asset.qrToken,
        verifyUrl,
        qrSvg,
        qrDataUrl,
      });
    } catch (error) {
      console.error('QR generation failed:', error);
      res.status(500).json({ error: 'Failed to generate QR label.' });
    }
  }
);

// Organisation members & role assignments
apiRouter.get(
  '/members',
  requireAuth,
  requireOrgContext,
  requirePermission('users:read'),
  async (req: AuthRequest, res: Response) => {
    try {
      const orgId = req.orgContext!.organisation.id;
      const rows = await db
        .select()
        .from(organisationMemberships)
        .where(eq(organisationMemberships.organisationId, orgId))
        .orderBy(organisationMemberships.createdAt);
      res.json({ members: rows });
    } catch {
      res.status(500).json({ error: 'Failed to load organisation members.' });
    }
  }
);

apiRouter.post(
  '/members',
  requireAuth,
  requireOrgContext,
  requirePermission('users:manage'),
  async (req: AuthRequest, res: Response) => {
    const parsed = memberInviteSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }

    if (parsed.data.role === 'platform_super_admin' && !req.authUser!.isPlatformSuperAdmin) {
      res.status(403).json({ error: 'Only a Platform Super Administrator can assign that role.' });
      return;
    }

    try {
      const orgId = req.orgContext!.organisation.id;
      const normalizedEmail = parsed.data.email.toLowerCase();

      const [member] = await db
        .insert(organisationMemberships)
        .values({
          organisationId: orgId,
          invitedEmail: normalizedEmail,
          fullName: parsed.data.fullName,
          role: parsed.data.role,
          branchId: parsed.data.branchId ?? null,
          departmentId: parsed.data.departmentId ?? null,
          status: 'invited',
        })
        .returning();

      await recordAuditLog({
        organisationId: orgId,
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        action: 'member.invited',
        entityType: 'membership',
        entityId: String(member.id),
        summary: `Provisioned access for ${normalizedEmail} with role "${parsed.data.role}"`,
      });

      res.status(201).json({ member });
    } catch (error: any) {
      if (error?.code === '23505') {
        res.status(409).json({ error: 'This email is already registered in this organisation.' });
        return;
      }
      res.status(500).json({ error: 'Failed to add member.' });
    }
  }
);

apiRouter.patch(
  '/members/:id',
  requireAuth,
  requireOrgContext,
  requirePermission('users:manage'),
  async (req: AuthRequest, res: Response) => {
    const membershipId = Number(req.params.id);
    if (!Number.isInteger(membershipId) || membershipId <= 0) {
      res.status(400).json({ error: 'Invalid membership ID.' });
      return;
    }

    const parsed = memberUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodError(res, parsed.error);
      return;
    }

    if (parsed.data.role === 'platform_super_admin' && !req.authUser!.isPlatformSuperAdmin) {
      res.status(403).json({ error: 'Cannot assign Platform Super Administrator role.' });
      return;
    }

    try {
      const orgId = req.orgContext!.organisation.id;
      const [updated] = await db
        .update(organisationMemberships)
        .set({
          ...parsed.data,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(organisationMemberships.id, membershipId),
            eq(organisationMemberships.organisationId, orgId)
          )
        )
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Member not found.' });
        return;
      }

      await recordAuditLog({
        organisationId: orgId,
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        action: 'member.updated',
        entityType: 'membership',
        entityId: String(membershipId),
        summary: `Updated role/status for ${updated.invitedEmail} (${updated.role}, ${updated.status})`,
      });

      res.json({ member: updated });
    } catch {
      res.status(500).json({ error: 'Failed to update member.' });
    }
  }
);

// Audit logs
apiRouter.get(
  '/audit-logs',
  requireAuth,
  requireOrgContext,
  requirePermission('audit_logs:read'),
  async (req: AuthRequest, res: Response) => {
    try {
      const orgId = req.orgContext!.organisation.id;
      const rows = await db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.organisationId, orgId))
        .orderBy(desc(auditLogs.createdAt))
        .limit(50);
      res.json({ logs: rows });
    } catch {
      res.status(500).json({ error: 'Failed to load audit logs.' });
    }
  }
);
