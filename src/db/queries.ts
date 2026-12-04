import crypto from 'node:crypto';
import { and, count, desc, eq, gte, ilike, isNull, or, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  assetCategories,
  assetEvents,
  assets,
  auditLogs,
  backgroundJobs,
  branches,
  buildings,
  departments,
  insurancePolicies,
  organisationMemberships,
  organisations,
  platformSettings,
  serviceContracts,
  suppliers,
  users,
  warranties,
  workOrders,
} from './schema.ts';

export const INVITATION_TTL_DAYS = 7;
export const INVITATION_TTL_MS = INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000;

export class InvitationValidationError extends Error {
  statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = 'InvitationValidationError';
    this.statusCode = statusCode;
  }
}

export class TenantOwnershipError extends Error {
  statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = 'TenantOwnershipError';
    this.statusCode = statusCode;
  }
}

export async function assertAssetInOrg(organisationId: number, assetId: number) {
  try {
    const [asset] = await db
      .select()
      .from(assets)
      .where(eq(assets.id, assetId))
      .limit(1);

    if (!asset) return null;
    if (asset.organisationId !== organisationId) {
      throw new TenantOwnershipError(
        403,
        'Access denied: referenced asset belongs to another organisation.'
      );
    }
    return asset;
  } catch (error) {
    if (error instanceof TenantOwnershipError) throw error;
    console.error('Failed to verify asset ownership:', error);
    throw new Error('Failed to verify asset ownership.', { cause: error });
  }
}

export async function assertCategoryInOrg(organisationId: number, categoryId: number) {
  try {
    const [category] = await db
      .select()
      .from(assetCategories)
      .where(eq(assetCategories.id, categoryId))
      .limit(1);

    if (!category) {
      throw new TenantOwnershipError(400, 'Selected asset category does not exist.');
    }
    if (category.organisationId !== organisationId) {
      throw new TenantOwnershipError(
        403,
        'Access denied: selected asset category belongs to another organisation.'
      );
    }
    return category;
  } catch (error) {
    if (error instanceof TenantOwnershipError) throw error;
    console.error('Failed to verify category ownership:', error);
    throw new Error('Failed to verify asset category.', { cause: error });
  }
}

export async function assertBranchInOrg(organisationId: number, branchId: number) {
  try {
    const [branch] = await db
      .select()
      .from(branches)
      .where(eq(branches.id, branchId))
      .limit(1);

    if (!branch) {
      throw new TenantOwnershipError(400, 'Selected branch does not exist.');
    }
    if (branch.organisationId !== organisationId) {
      throw new TenantOwnershipError(
        403,
        'Access denied: selected branch belongs to another organisation.'
      );
    }
    return branch;
  } catch (error) {
    if (error instanceof TenantOwnershipError) throw error;
    console.error('Failed to verify branch ownership:', error);
    throw new Error('Failed to verify branch.', { cause: error });
  }
}

export async function assertBuildingInOrg(
  organisationId: number,
  buildingId: number,
  expectedBranchId?: number | null
) {
  try {
    const [building] = await db
      .select()
      .from(buildings)
      .where(eq(buildings.id, buildingId))
      .limit(1);

    if (!building) {
      throw new TenantOwnershipError(400, 'Selected building does not exist.');
    }
    if (building.organisationId !== organisationId) {
      throw new TenantOwnershipError(
        403,
        'Access denied: selected building belongs to another organisation.'
      );
    }
    if (
      expectedBranchId !== undefined &&
      expectedBranchId !== null &&
      building.branchId !== expectedBranchId
    ) {
      throw new TenantOwnershipError(
        400,
        'Selected building does not belong to the selected branch.'
      );
    }
    return building;
  } catch (error) {
    if (error instanceof TenantOwnershipError) throw error;
    console.error('Failed to verify building ownership:', error);
    throw new Error('Failed to verify building.', { cause: error });
  }
}

export async function assertDepartmentInOrg(
  organisationId: number,
  departmentId: number,
  expectedBranchId?: number | null
) {
  try {
    const [department] = await db
      .select()
      .from(departments)
      .where(eq(departments.id, departmentId))
      .limit(1);

    if (!department) {
      throw new TenantOwnershipError(400, 'Selected department does not exist.');
    }
    if (department.organisationId !== organisationId) {
      throw new TenantOwnershipError(
        403,
        'Access denied: selected department belongs to another organisation.'
      );
    }
    if (
      expectedBranchId !== undefined &&
      expectedBranchId !== null &&
      department.branchId !== null &&
      department.branchId !== expectedBranchId
    ) {
      throw new TenantOwnershipError(
        400,
        'Selected department does not belong to the selected branch.'
      );
    }
    return department;
  } catch (error) {
    if (error instanceof TenantOwnershipError) throw error;
    console.error('Failed to verify department ownership:', error);
    throw new Error('Failed to verify department.', { cause: error });
  }
}

export async function assertMembershipInOrg(organisationId: number, membershipId: number) {
  try {
    const [membership] = await db
      .select()
      .from(organisationMemberships)
      .where(eq(organisationMemberships.id, membershipId))
      .limit(1);

    if (!membership) return null;
    if (membership.organisationId !== organisationId) {
      throw new TenantOwnershipError(
        403,
        'Access denied: target membership belongs to another organisation.'
      );
    }
    return membership;
  } catch (error) {
    if (error instanceof TenantOwnershipError) throw error;
    console.error('Failed to verify membership ownership:', error);
    throw new Error('Failed to verify membership.', { cause: error });
  }
}

export async function assertSupplierInOrg(organisationId: number, supplierId: number) {
  const [supplier] = await db.select().from(suppliers).where(eq(suppliers.id, supplierId)).limit(1);
  if (!supplier) {
    throw new TenantOwnershipError(400, 'Selected supplier does not exist.');
  }
  if (supplier.organisationId !== organisationId) {
    throw new TenantOwnershipError(
      403,
      'Access denied: selected supplier belongs to another organisation.'
    );
  }
  return supplier;
}

export async function assertWorkOrderInOrg(organisationId: number, workOrderId: number) {
  const [wo] = await db.select().from(workOrders).where(eq(workOrders.id, workOrderId)).limit(1);
  if (!wo) {
    throw new TenantOwnershipError(400, 'Selected work order does not exist.');
  }
  if (wo.organisationId !== organisationId) {
    throw new TenantOwnershipError(
      403,
      'Access denied: selected work order belongs to another organisation.'
    );
  }
  return wo;
}

export async function assertWarrantyInOrg(organisationId: number, warrantyId: number) {
  const [warranty] = await db.select().from(warranties).where(eq(warranties.id, warrantyId)).limit(1);
  if (!warranty) return null;
  if (warranty.organisationId !== organisationId) {
    throw new TenantOwnershipError(
      403,
      'Access denied: selected warranty belongs to another organisation.'
    );
  }
  return warranty;
}

export async function assertContractInOrg(organisationId: number, contractId: number) {
  const [contract] = await db
    .select()
    .from(serviceContracts)
    .where(eq(serviceContracts.id, contractId))
    .limit(1);
  if (!contract) return null;
  if (contract.organisationId !== organisationId) {
    throw new TenantOwnershipError(
      403,
      'Access denied: selected service contract belongs to another organisation.'
    );
  }
  return contract;
}

export async function assertPolicyInOrg(organisationId: number, policyId: number) {
  const [policy] = await db
    .select()
    .from(insurancePolicies)
    .where(eq(insurancePolicies.id, policyId))
    .limit(1);
  if (!policy) return null;
  if (policy.organisationId !== organisationId) {
    throw new TenantOwnershipError(
      403,
      'Access denied: selected insurance policy belongs to another organisation.'
    );
  }
  return policy;
}

export async function getPlatformSettings() {
  const [existing] = await db
    .select()
    .from(platformSettings)
    .where(eq(platformSettings.settingKey, 'default'))
    .limit(1);
  if (existing) return existing;

  const [created] = await db
    .insert(platformSettings)
    .values({ settingKey: 'default' })
    .onConflictDoNothing()
    .returning();
  if (created) return created;

  const [fallback] = await db
    .select()
    .from(platformSettings)
    .where(eq(platformSettings.settingKey, 'default'))
    .limit(1);
  return fallback;
}

export async function recordBackgroundJob(entry: {
  organisationId: number | null;
  jobType: string;
  status: 'completed' | 'warning' | 'failed';
  itemsProcessed: number;
  summary: string;
  triggeredByUserId: number | null;
  triggeredByName: string;
  durationMs: number;
}) {
  try {
    const [row] = await db.insert(backgroundJobs).values(entry).returning();
    return row;
  } catch (error) {
    console.error('Background job record failed:', error);
    return null;
  }
}

export function isInvitationExpired(createdAt: Date | string, now: Date = new Date()): boolean {
  const createdMs = createdAt instanceof Date ? createdAt.getTime() : new Date(createdAt).getTime();
  if (!Number.isFinite(createdMs)) return true;
  return now.getTime() - createdMs > INVITATION_TTL_MS;
}

export function validateInvitationRecord(
  invitation: {
    id: number;
    organisationId: number;
    userId: number | null;
    invitedEmail: string;
    status: string;
    createdAt: Date | string;
  },
  options: {
    verifiedEmail: string;
    emailVerified: boolean;
    expectedOrganisationId?: number;
    now?: Date;
  }
): void {
  if (options.emailVerified !== true) {
    throw new InvitationValidationError(
      403,
      'Verified email address is required before accepting an invitation.'
    );
  }

  const normalizedEmail = options.verifiedEmail.trim().toLowerCase();
  if (!normalizedEmail || !normalizedEmail.includes('@') || normalizedEmail.endsWith('.asetra.local')) {
    throw new InvitationValidationError(403, 'A verified email address is required.');
  }

  if (
    options.expectedOrganisationId !== undefined &&
    invitation.organisationId !== options.expectedOrganisationId
  ) {
    throw new InvitationValidationError(
      403,
      'Access denied: invitation belongs to another organisation.'
    );
  }

  if (invitation.invitedEmail.trim().toLowerCase() !== normalizedEmail) {
    throw new InvitationValidationError(
      403,
      'Access denied: invitation email does not match your verified account email.'
    );
  }

  if (invitation.userId !== null || invitation.status === 'active') {
    throw new InvitationValidationError(409, 'Invitation has already been accepted or used.');
  }

  if (invitation.status === 'cancelled') {
    throw new InvitationValidationError(400, 'Invitation has been cancelled.');
  }

  if (invitation.status === 'suspended') {
    throw new InvitationValidationError(403, 'Invitation has been suspended.');
  }

  if (invitation.status === 'expired') {
    throw new InvitationValidationError(400, 'Invitation has expired.');
  }

  if (invitation.status !== 'invited') {
    throw new InvitationValidationError(400, 'Invitation is no longer valid.');
  }

  if (isInvitationExpired(invitation.createdAt, options.now ?? new Date())) {
    throw new InvitationValidationError(400, 'Invitation has expired.');
  }
}

export function buildLinkInvitationsQuery(input: {
  userId: number;
  normalizedEmail: string;
  fullName?: string;
  organisationId?: number;
  invitationId?: number;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  const cutoffDate = new Date(now.getTime() - INVITATION_TTL_MS);

  const conditions = [
    sql`LOWER(${organisationMemberships.invitedEmail}) = ${input.normalizedEmail}`,
    eq(organisationMemberships.status, 'invited'),
    isNull(organisationMemberships.userId),
    gte(organisationMemberships.createdAt, cutoffDate),
  ];

  if (input.organisationId !== undefined) {
    conditions.push(eq(organisationMemberships.organisationId, input.organisationId));
  }

  if (input.invitationId !== undefined) {
    conditions.push(eq(organisationMemberships.id, input.invitationId));
  }

  return db
    .update(organisationMemberships)
    .set({
      userId: input.userId,
      fullName: input.fullName || undefined,
      status: 'active',
      updatedAt: now,
    })
    .where(and(...conditions))
    .returning();
}

export async function linkPendingInvitations(input: {
  userId: number;
  email: string;
  emailVerified: boolean;
  fullName?: string;
  organisationId?: number;
  invitationId?: number;
  now?: Date;
}) {
  if (input.emailVerified !== true) {
    throw new InvitationValidationError(
      403,
      'Verified email address is required before accepting an invitation.'
    );
  }

  const normalizedEmail = input.email.trim().toLowerCase();
  if (!normalizedEmail || !normalizedEmail.includes('@') || normalizedEmail.endsWith('.asetra.local')) {
    throw new InvitationValidationError(403, 'A verified email address is required.');
  }

  const now = input.now ?? new Date();

  if (input.invitationId !== undefined) {
    const [invitation] = await db
      .select()
      .from(organisationMemberships)
      .where(eq(organisationMemberships.id, input.invitationId))
      .limit(1);

    if (!invitation) {
      throw new InvitationValidationError(404, 'Invitation not found.');
    }

    validateInvitationRecord(invitation, {
      verifiedEmail: normalizedEmail,
      emailVerified: input.emailVerified,
      expectedOrganisationId: input.organisationId,
      now,
    });

    const linked = await buildLinkInvitationsQuery({
      userId: input.userId,
      normalizedEmail,
      fullName: input.fullName,
      organisationId: input.organisationId,
      invitationId: input.invitationId,
      now,
    });

    if (linked.length === 0) {
      throw new InvitationValidationError(409, 'Invitation could not be linked.');
    }

    return linked;
  }

  return await buildLinkInvitationsQuery({
    userId: input.userId,
    normalizedEmail,
    fullName: input.fullName,
    organisationId: input.organisationId,
    now,
  });
}

function timingSafeStringMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function getDesignatedBootstrapOwnerEmail(): string | null {
  const primaryFromList = String(process.env.PLATFORM_ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .find((e) => e.includes('@'));
  if (primaryFromList) return primaryFromList;

  const recoveryEmail = String(process.env.PLATFORM_RECOVERY_EMAIL || '')
    .trim()
    .toLowerCase();
  return recoveryEmail.includes('@') ? recoveryEmail : null;
}

export function getRecoveryConfigurationStatus() {
  const recoveryEmail = String(process.env.PLATFORM_RECOVERY_EMAIL || '')
    .trim()
    .toLowerCase();
  const hasRecoveryEmail = recoveryEmail.includes('@');
  const hasRecoveryCode = Boolean(String(process.env.PLATFORM_RECOVERY_CODE || '').trim());
  const hasBootstrapEmail = Boolean(getDesignatedBootstrapOwnerEmail());
  return {
    recoveryEmailConfigured: hasRecoveryEmail,
    recoveryCodeConfigured: hasRecoveryCode,
    bootstrapEmailConfigured: hasBootstrapEmail,
  };
}

export async function transferPlatformOwnership(input: {
  actorUserId: number;
  targetUserId: number;
  confirmTargetEmail: string;
  reason: string;
}) {
  return await db.transaction(async (tx) => {
    const activeOwners = await tx
      .select()
      .from(users)
      .where(eq(users.isPlatformSuperAdmin, true))
      .for('update');

    const currentOwner = activeOwners.find((o) => o.id === input.actorUserId);

    if (!currentOwner) {
      const [actorRow] = await tx
        .select({ id: users.id, email: users.email })
        .from(users)
        .where(eq(users.id, input.actorUserId))
        .limit(1);
      await tx.insert(auditLogs).values({
        organisationId: null,
        actorUserId: actorRow?.id ?? null,
        actorEmail: actorRow?.email ?? `user#${input.actorUserId}`,
        action: 'platform.ownership_transfer_denied',
        entityType: 'user',
        entityId: String(input.targetUserId),
        summary: `Blocked unauthorized platform ownership transfer attempt by ${actorRow?.email ?? `user#${input.actorUserId}`}.`,
      });
      return { status: 'not_owner' as const };
    }

    if (input.targetUserId === input.actorUserId) {
      return { status: 'same_user' as const };
    }

    const [targetUser] = await tx
      .select()
      .from(users)
      .where(eq(users.id, input.targetUserId))
      .for('update')
      .limit(1);

    if (!targetUser) {
      return { status: 'target_not_found' as const };
    }

    if (targetUser.email.trim().toLowerCase() !== input.confirmTargetEmail.trim().toLowerCase()) {
      await tx.insert(auditLogs).values({
        organisationId: null,
        actorUserId: currentOwner.id,
        actorEmail: currentOwner.email,
        action: 'platform.ownership_transfer_denied',
        entityType: 'user',
        entityId: String(targetUser.id),
        summary: `Platform ownership transfer aborted due to confirmation email mismatch for target user #${targetUser.id}.`,
      });
      return { status: 'email_mismatch' as const };
    }

    // Demote current sole owner FIRST so the DB partial unique index never sees two active owners
    await tx
      .update(users)
      .set({ isPlatformSuperAdmin: false, updatedAt: new Date() })
      .where(eq(users.isPlatformSuperAdmin, true));

    const [promotedOwner] = await tx
      .update(users)
      .set({ isPlatformSuperAdmin: true, updatedAt: new Date() })
      .where(eq(users.id, targetUser.id))
      .returning();

    const [{ activeCount }] = await tx
      .select({ activeCount: count() })
      .from(users)
      .where(eq(users.isPlatformSuperAdmin, true));
    if (Number(activeCount) !== 1) {
      throw new Error('Sole Platform Super Administrator invariant violated during ownership handover.');
    }

    await tx.insert(auditLogs).values({
      organisationId: null,
      actorUserId: currentOwner.id,
      actorEmail: currentOwner.email,
      action: 'platform.ownership_transferred',
      entityType: 'user',
      entityId: String(promotedOwner.id),
      summary: `Sole Platform Super Administrator ownership atomically transferred from ${currentOwner.email} to ${promotedOwner.email}. Reason: ${input.reason}`,
    });

    return {
      status: 'ok' as const,
      previousOwnerId: currentOwner.id,
      newOwner: promotedOwner,
    };
  });
}

export async function recoverPlatformOwnership(input: {
  actorUserId: number;
  actorEmail: string;
  emailVerified: boolean;
  recoveryCode?: string;
  reason: string;
}) {
  const normalizedActor = input.actorEmail.trim().toLowerCase();

  if (!input.emailVerified) {
    await recordAuditLog({
      organisationId: null,
      actorUserId: input.actorUserId,
      actorEmail: normalizedActor || `user#${input.actorUserId}`,
      action: 'platform.ownership_recovery_denied',
      entityType: 'user',
      entityId: String(input.actorUserId),
      summary: 'Platform owner recovery denied: verified email address is required.',
    });
    return { status: 'forbidden' as const, message: 'Verified email address is required.' };
  }

  const configuredRecoveryEmail = String(
    process.env.PLATFORM_RECOVERY_EMAIL || getDesignatedBootstrapOwnerEmail() || ''
  )
    .trim()
    .toLowerCase();

  if (!configuredRecoveryEmail || !configuredRecoveryEmail.includes('@')) {
    await recordAuditLog({
      organisationId: null,
      actorUserId: input.actorUserId,
      actorEmail: normalizedActor,
      action: 'platform.ownership_recovery_denied',
      entityType: 'user',
      entityId: String(input.actorUserId),
      summary: `Platform owner recovery denied for ${normalizedActor}: server recovery identity is not configured.`,
    });
    return {
      status: 'not_configured' as const,
      message: 'No server-side platform recovery email is configured.',
    };
  }

  if (!timingSafeStringMatch(normalizedActor, configuredRecoveryEmail)) {
    await recordAuditLog({
      organisationId: null,
      actorUserId: input.actorUserId,
      actorEmail: normalizedActor,
      action: 'platform.ownership_recovery_denied',
      entityType: 'user',
      entityId: String(input.actorUserId),
      summary: `Blocked unauthorized platform owner recovery attempt by ${normalizedActor}.`,
    });
    return {
      status: 'forbidden' as const,
      message: 'Your verified account does not match the designated server recovery identity.',
    };
  }

  const configuredRecoveryCode = String(process.env.PLATFORM_RECOVERY_CODE || '').trim();
  if (configuredRecoveryCode) {
    const providedCode = String(input.recoveryCode || '').trim();
    if (!providedCode || !timingSafeStringMatch(providedCode, configuredRecoveryCode)) {
      await recordAuditLog({
        organisationId: null,
        actorUserId: input.actorUserId,
        actorEmail: normalizedActor,
        action: 'platform.ownership_recovery_denied',
        entityType: 'user',
        entityId: String(input.actorUserId),
        summary: `Blocked platform owner recovery attempt by ${normalizedActor}: invalid recovery verification code.`,
      });
      return {
        status: 'forbidden' as const,
        message: 'Invalid platform recovery verification code.',
      };
    }
  }

  return await db.transaction(async (tx) => {
    const [targetUser] = await tx
      .select()
      .from(users)
      .where(eq(users.id, input.actorUserId))
      .for('update')
      .limit(1);

    if (!targetUser) {
      await tx.insert(auditLogs).values({
        organisationId: null,
        actorUserId: null,
        actorEmail: normalizedActor,
        action: 'platform.ownership_recovery_denied',
        entityType: 'user',
        entityId: String(input.actorUserId),
        summary: `Platform owner recovery denied: user #${input.actorUserId} not found.`,
      });
      return { status: 'forbidden' as const, message: 'User record not found.' };
    }

    const existingOwners = await tx
      .select()
      .from(users)
      .where(eq(users.isPlatformSuperAdmin, true))
      .for('update');

    const previousOwnerEmails = existingOwners
      .filter((o) => o.id !== targetUser.id)
      .map((o) => o.email);

    if (previousOwnerEmails.length > 0) {
      await tx
        .update(users)
        .set({ isPlatformSuperAdmin: false, updatedAt: new Date() })
        .where(eq(users.isPlatformSuperAdmin, true));
    }

    const [recoveredOwner] = await tx
      .update(users)
      .set({ isPlatformSuperAdmin: true, updatedAt: new Date() })
      .where(eq(users.id, targetUser.id))
      .returning();

    const [{ activeCount }] = await tx
      .select({ activeCount: count() })
      .from(users)
      .where(eq(users.isPlatformSuperAdmin, true));
    if (Number(activeCount) !== 1) {
      throw new Error('Sole Platform Super Administrator invariant violated during owner recovery.');
    }

    await tx.insert(auditLogs).values({
      organisationId: null,
      actorUserId: recoveredOwner.id,
      actorEmail: recoveredOwner.email,
      action: 'platform.ownership_recovered',
      entityType: 'user',
      entityId: String(recoveredOwner.id),
      summary: `Executed platform owner recovery to ${recoveredOwner.email}${
        previousOwnerEmails.length > 0
          ? ` (replaced ${previousOwnerEmails.join(', ')})`
          : ''
      }. Reason: ${input.reason}`,
    });

    return {
      status: 'ok' as const,
      owner: recoveredOwner,
    };
  });
}

export async function upsertUserByUid(
  uid: string,
  email: string,
  fullName: string,
  avatarUrl: string,
  options: {
    emailVerified?: boolean;
    organisationId?: number;
    skipInvitationLinking?: boolean;
  } = {}
) {
  try {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !normalizedEmail.includes('@') || normalizedEmail.endsWith('.asetra.local')) {
      throw new InvitationValidationError(403, 'A verified email address is required.');
    }

    const bootstrapOwnerEmail = getDesignatedBootstrapOwnerEmail();
    const matchesBootstrapEmail =
      options.emailVerified === true &&
      bootstrapOwnerEmail !== null &&
      normalizedEmail === bootstrapOwnerEmail;

    let grantSoleOwner = false;
    let newlyBootstrappedOwner = false;
    if (matchesBootstrapEmail) {
      const [existingSoleOwner] = await db
        .select({ id: users.id, uid: users.uid })
        .from(users)
        .where(eq(users.isPlatformSuperAdmin, true))
        .limit(1);
      // Only bootstrap if no sole Platform Super Administrator exists yet (never overwrite or duplicate an existing owner)
      grantSoleOwner = !existingSoleOwner || existingSoleOwner.uid === uid;
      newlyBootstrappedOwner = !existingSoleOwner;
    }

    let user: typeof users.$inferSelect;
    try {
      const [upserted] = await db
        .insert(users)
        .values({
          uid,
          email: normalizedEmail,
          fullName: fullName || normalizedEmail.split('@')[0] || 'User',
          avatarUrl: avatarUrl || '',
          ...(grantSoleOwner ? { isPlatformSuperAdmin: true } : { isPlatformSuperAdmin: false }),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: users.uid,
          set: {
            email: normalizedEmail,
            fullName: fullName || undefined,
            avatarUrl: avatarUrl || undefined,
            ...(grantSoleOwner ? { isPlatformSuperAdmin: true } : {}),
            updatedAt: new Date(),
          },
        })
        .returning();
      user = upserted;

      if (newlyBootstrappedOwner && user.isPlatformSuperAdmin) {
        await recordAuditLog({
          organisationId: null,
          actorUserId: user.id,
          actorEmail: user.email,
          action: 'platform.sole_owner_bootstrapped',
          entityType: 'user',
          entityId: String(user.id),
          summary: `Designated initial sole Platform Super Administrator account (${user.email}).`,
        });
      }
    } catch (insertError: any) {
      // If a concurrent bootstrap hit the single super-admin unique index, safely upsert without elevating
      if (insertError?.code === '23505' && grantSoleOwner) {
        const [upserted] = await db
          .insert(users)
          .values({
            uid,
            email: normalizedEmail,
            fullName: fullName || normalizedEmail.split('@')[0] || 'User',
            avatarUrl: avatarUrl || '',
            isPlatformSuperAdmin: false,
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
        user = upserted;
      } else {
        throw insertError;
      }
    }

    // Only link pending invitations when Firebase verified the email and status is strictly 'invited'
    if (user && options.emailVerified === true && !options.skipInvitationLinking) {
      await linkPendingInvitations({
        userId: user.id,
        email: normalizedEmail,
        emailVerified: true,
        fullName: user.fullName || undefined,
        organisationId: options.organisationId,
      });
    }

    return user;
  } catch (error) {
    if (error instanceof InvitationValidationError) throw error;
    const code = typeof (error as { code?: unknown })?.code === 'string'
      ? (error as { code: string }).code
      : 'unknown';
    console.error(`Failed to upsert user (${code}).`);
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

export function buildAssetsQuery(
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

  return db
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
    .leftJoin(
      assetCategories,
      and(eq(assets.categoryId, assetCategories.id), eq(assetCategories.organisationId, organisationId))
    )
    .leftJoin(
      branches,
      and(eq(assets.branchId, branches.id), eq(branches.organisationId, organisationId))
    )
    .leftJoin(
      buildings,
      and(eq(assets.buildingId, buildings.id), eq(buildings.organisationId, organisationId))
    )
    .leftJoin(
      departments,
      and(eq(assets.departmentId, departments.id), eq(departments.organisationId, organisationId))
    )
    .where(and(...conditions))
    .orderBy(desc(assets.createdAt));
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
    return await buildAssetsQuery(organisationId, filters);
  } catch (error) {
    console.error('Failed to query assets:', error);
    throw new Error('Failed to fetch asset register.', { cause: error });
  }
}

export function buildAssetDetailQuery(organisationId: number, assetId: number) {
  return db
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
    .leftJoin(
      assetCategories,
      and(eq(assets.categoryId, assetCategories.id), eq(assetCategories.organisationId, organisationId))
    )
    .leftJoin(
      branches,
      and(eq(assets.branchId, branches.id), eq(branches.organisationId, organisationId))
    )
    .leftJoin(
      buildings,
      and(eq(assets.buildingId, buildings.id), eq(buildings.organisationId, organisationId))
    )
    .leftJoin(
      departments,
      and(eq(assets.departmentId, departments.id), eq(departments.organisationId, organisationId))
    )
    .where(and(eq(assets.organisationId, organisationId), eq(assets.id, assetId)))
    .limit(1);
}

export async function getAssetDetails(organisationId: number, assetId: number) {
  try {
    const [row] = await buildAssetDetailQuery(organisationId, assetId);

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
