import crypto from 'node:crypto';
import { and, count, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { db } from './index.ts';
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
  users,
} from './schema.ts';

export async function upsertUserByUid(uid: string, email: string, fullName: string, avatarUrl: string) {
  try {
    const normalizedEmail = email.trim().toLowerCase();
    const [user] = await db
      .insert(users)
      .values({
        uid,
        email: normalizedEmail,
        fullName: fullName || normalizedEmail.split('@')[0] || 'User',
        avatarUrl: avatarUrl || '',
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: normalizedEmail,
          fullName: fullName || undefined,
          avatarUrl: avatarUrl || undefined,
          updatedAt: new Date(),
        },
      })
      .returning();

    // Link any pending invitations for this email address
    if (user && normalizedEmail) {
      await db
        .update(organisationMemberships)
        .set({
          userId: user.id,
          fullName: user.fullName || undefined,
          status: 'active',
          updatedAt: new Date(),
        })
        .where(
          and(
            sql`LOWER(${organisationMemberships.invitedEmail}) = ${normalizedEmail}`,
            sql`${organisationMemberships.userId} IS NULL`
          )
        );
    }

    return user;
  } catch (error) {
    console.error('Failed to upsert user:', error);
    throw new Error('Failed to synchronize user account.', { cause: error });
  }
}

export async function getUserOrganisations(userId: number, isSuperAdmin: boolean) {
  try {
    if (isSuperAdmin) {
      const allOrgs = await db.select().from(organisations).orderBy(organisations.name);
      return allOrgs.map((org) => ({
        organisation: org,
        role: 'platform_super_admin',
        membershipId: 0,
        status: 'active',
      }));
    }

    const rows = await db
      .select({
        organisation: organisations,
        role: organisationMemberships.role,
        membershipId: organisationMemberships.id,
        status: organisationMemberships.status,
      })
      .from(organisationMemberships)
      .innerJoin(organisations, eq(organisationMemberships.organisationId, organisations.id))
      .where(and(eq(organisationMemberships.userId, userId), eq(organisationMemberships.status, 'active')))
      .orderBy(organisations.name);

    return rows;
  } catch (error) {
    console.error('Failed to fetch user organisations:', error);
    throw new Error('Failed to load organisations.', { cause: error });
  }
}

export async function getOrganisationMembership(organisationId: number, userId: number) {
  try {
    const [row] = await db
      .select({
        organisation: organisations,
        membership: organisationMemberships,
      })
      .from(organisationMemberships)
      .innerJoin(organisations, eq(organisationMemberships.organisationId, organisations.id))
      .where(
        and(
          eq(organisationMemberships.organisationId, organisationId),
          eq(organisationMemberships.userId, userId),
          eq(organisationMemberships.status, 'active')
        )
      )
      .limit(1);
    return row ?? null;
  } catch (error) {
    console.error('Failed to verify organisation membership:', error);
    throw new Error('Failed to verify organisation access.', { cause: error });
  }
}

export async function getOrganisationById(organisationId: number) {
  try {
    const [org] = await db
      .select()
      .from(organisations)
      .where(eq(organisations.id, organisationId))
      .limit(1);
    return org ?? null;
  } catch (error) {
    console.error('Failed to fetch organisation:', error);
    throw new Error('Failed to load organisation profile.', { cause: error });
  }
}

export async function createOrganisationWithAdmin(input: {
  name: string;
  type: string;
  registrationNumber: string;
  email: string;
  phone: string;
  address: string;
  country: string;
  currency: string;
  assetIdPrefix: string;
  subscriptionPlan: string;
  creatorUserId: number;
  creatorEmail: string;
  creatorName: string;
  seedStarterStructure: boolean;
}) {
  try {
    const baseSlug = input.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'org';
    const slug = `${baseSlug}-${crypto.randomBytes(3).toString('hex')}`;
    const prefix = (input.assetIdPrefix || 'AST').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'AST';

    const result = await db.transaction(async (tx) => {
      const [org] = await tx
        .insert(organisations)
        .values({
          name: input.name,
          slug,
          type: input.type,
          registrationNumber: input.registrationNumber,
          email: input.email,
          phone: input.phone,
          address: input.address,
          country: input.country,
          currency: input.currency || 'USD',
          assetIdPrefix: prefix,
          subscriptionPlan: input.subscriptionPlan || 'starter',
          createdByUserId: input.creatorUserId,
        })
        .returning();

      const [membership] = await tx
        .insert(organisationMemberships)
        .values({
          organisationId: org.id,
          userId: input.creatorUserId,
          invitedEmail: input.creatorEmail.toLowerCase(),
          fullName: input.creatorName,
          role: 'organisation_admin',
          status: 'active',
        })
        .returning();

      if (input.seedStarterStructure) {
        const [hqBranch] = await tx
          .insert(branches)
          .values({
            organisationId: org.id,
            name: 'Headquarters',
            code: 'HQ',
            city: input.country || 'Main Campus',
            address: input.address || '',
            phone: input.phone || '',
            isHeadquarters: true,
          })
          .returning();

        await tx.insert(buildings).values({
          organisationId: org.id,
          branchId: hqBranch.id,
          name: 'Administration Block',
          code: 'ADM-01',
          floorsCount: 3,
          description: 'Primary administrative and operations building',
        });

        await tx.insert(departments).values([
          {
            organisationId: org.id,
            branchId: hqBranch.id,
            name: 'Operations & Facilities',
            code: 'OPS',
            costCenter: 'CC-100',
            headName: input.creatorName,
          },
          {
            organisationId: org.id,
            branchId: hqBranch.id,
            name: 'Information Technology',
            code: 'ICT',
            costCenter: 'CC-200',
            headName: '',
          },
          {
            organisationId: org.id,
            branchId: hqBranch.id,
            name: 'Finance & Administration',
            code: 'FIN',
            costCenter: 'CC-300',
            headName: '',
          },
        ]);

        await tx.insert(assetCategories).values([
          {
            organisationId: org.id,
            name: 'IT & Computing Equipment',
            code: 'ICT',
            description: 'Laptops, servers, network switches, monitors, and peripherals',
            defaultUsefulLifeYears: 4,
            depreciationMethod: 'straight_line',
            requiresSerialNumber: true,
          },
          {
            organisationId: org.id,
            name: 'Furniture & Fixtures',
            code: 'FRN',
            description: 'Workstations, ergonomic seating, shelving, and conference fixtures',
            defaultUsefulLifeYears: 8,
            depreciationMethod: 'straight_line',
            requiresSerialNumber: false,
          },
          {
            organisationId: org.id,
            name: 'Plant & Machinery',
            code: 'MCH',
            description: 'Generators, HVAC units, laboratory or industrial machinery',
            defaultUsefulLifeYears: 10,
            depreciationMethod: 'straight_line',
            requiresSerialNumber: true,
          },
          {
            organisationId: org.id,
            name: 'Vehicles & Fleet',
            code: 'VEH',
            description: 'Utility vans, transport buses, and field service vehicles',
            defaultUsefulLifeYears: 7,
            depreciationMethod: 'reducing_balance',
            requiresSerialNumber: true,
          },
        ]);
      }

      await tx.insert(auditLogs).values({
        organisationId: org.id,
        actorUserId: input.creatorUserId,
        actorEmail: input.creatorEmail,
        action: 'organisation.created',
        entityType: 'organisation',
        entityId: String(org.id),
        summary: `Registered organisation "${org.name}" (${org.type})`,
      });

      return { organisation: org, membership };
    });

    return result;
  } catch (error) {
    console.error('Failed to create organisation:', error);
    throw new Error('Failed to register organisation.', { cause: error });
  }
}

export async function recordAuditLog(entry: {
  organisationId: number | null;
  actorUserId: number | null;
  actorEmail: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
}) {
  try {
    await db.insert(auditLogs).values(entry);
  } catch (error) {
    console.error('Audit log write failed:', error);
  }
}

export async function generateNextAssetCode(organisationId: number, prefix: string, branchCode?: string) {
  try {
    const [{ total }] = await db
      .select({ total: count() })
      .from(assets)
      .where(eq(assets.organisationId, organisationId));
    const year = new Date().getFullYear();
    const cleanPrefix = (prefix || 'AST').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'AST';
    const cleanBranch = (branchCode || 'HQ').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4) || 'HQ';
    let seq = Number(total) + 1;

    for (let attempt = 0; attempt < 20; attempt++) {
      const candidate = `${cleanPrefix}-${cleanBranch}-${year}-${String(seq + attempt).padStart(4, '0')}`;
      const [existing] = await db
        .select({ id: assets.id })
        .from(assets)
        .where(and(eq(assets.organisationId, organisationId), eq(assets.assetCode, candidate)))
        .limit(1);
      if (!existing) {
        return candidate;
      }
    }
    return `${cleanPrefix}-${cleanBranch}-${year}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  } catch (error) {
    console.error('Failed to generate asset code:', error);
    throw new Error('Failed to generate unique asset ID.', { cause: error });
  }
}

export async function queryAssets(
  organisationId: number,
  filters: {
    search?: string;
    categoryId?: number;
    branchId?: number;
    departmentId?: number;
    status?: string;
    condition?: string;
  }
) {
  try {
    const conditions = [eq(assets.organisationId, organisationId)];

    if (filters.categoryId) conditions.push(eq(assets.categoryId, filters.categoryId));
    if (filters.branchId) conditions.push(eq(assets.branchId, filters.branchId));
    if (filters.departmentId) conditions.push(eq(assets.departmentId, filters.departmentId));
    if (filters.status) conditions.push(eq(assets.status, filters.status));
    if (filters.condition) conditions.push(eq(assets.condition, filters.condition));

    if (filters.search && filters.search.trim()) {
      const pattern = `%${filters.search.trim()}%`;
      conditions.push(
        or(
          ilike(assets.assetCode, pattern),
          ilike(assets.name, pattern),
          ilike(assets.serialNumber, pattern),
          ilike(assets.manufacturer, pattern),
          ilike(assets.model, pattern),
          ilike(assets.custodianName, pattern),
          ilike(assets.room, pattern)
        )!
      );
    }

    const rows = await db
      .select({
        asset: assets,
        categoryName: assetCategories.name,
        categoryCode: assetCategories.code,
        branchName: branches.name,
        branchCode: branches.code,
        buildingName: buildings.name,
        departmentName: departments.name,
      })
      .from(assets)
      .leftJoin(assetCategories, eq(assets.categoryId, assetCategories.id))
      .leftJoin(branches, eq(assets.branchId, branches.id))
      .leftJoin(buildings, eq(assets.buildingId, buildings.id))
      .leftJoin(departments, eq(assets.departmentId, departments.id))
      .where(and(...conditions))
      .orderBy(desc(assets.createdAt));

    return rows;
  } catch (error) {
    console.error('Failed to query assets:', error);
    throw new Error('Failed to fetch asset register.', { cause: error });
  }
}

export async function getAssetDetails(organisationId: number, assetId: number) {
  try {
    const [row] = await db
      .select({
        asset: assets,
        categoryName: assetCategories.name,
        categoryCode: assetCategories.code,
        branchName: branches.name,
        branchCode: branches.code,
        buildingName: buildings.name,
        departmentName: departments.name,
      })
      .from(assets)
      .leftJoin(assetCategories, eq(assets.categoryId, assetCategories.id))
      .leftJoin(branches, eq(assets.branchId, branches.id))
      .leftJoin(buildings, eq(assets.buildingId, buildings.id))
      .leftJoin(departments, eq(assets.departmentId, departments.id))
      .where(and(eq(assets.organisationId, organisationId), eq(assets.id, assetId)))
      .limit(1);

    if (!row) return null;

    const events = await db
      .select()
      .from(assetEvents)
      .where(and(eq(assetEvents.organisationId, organisationId), eq(assetEvents.assetId, assetId)))
      .orderBy(desc(assetEvents.createdAt));

    return { ...row, events };
  } catch (error) {
    console.error('Failed to fetch asset details:', error);
    throw new Error('Failed to load asset details.', { cause: error });
  }
}
