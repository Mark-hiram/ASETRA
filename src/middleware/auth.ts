import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import {
  InvitationValidationError,
  getOrganisationById,
  getOrganisationMembership,
  upsertUserByUid,
} from '../db/queries.ts';
import { hasPermission } from '../shared/asetra.ts';
import type { Permission } from '../shared/asetra.ts';

export interface AuthenticatedUser {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  avatarUrl: string;
  isPlatformSuperAdmin: boolean;
  authTime?: number;
  signInProvider?: string;
  emailVerified?: boolean;
}

export interface OrganisationContext {
  organisation: {
    id: number;
    name: string;
    slug: string;
    type: string;
    currency: string;
    assetIdPrefix: string;
    subscriptionPlan: string;
    status?: string;
    suspensionReason?: string;
    maxAssetsLimit?: number | null;
    maxUsersLimit?: number | null;
  };
  role: string;
  membershipId: number | null;
}

export interface AuthRequest extends Request {
  authUser?: AuthenticatedUser;
  orgContext?: OrganisationContext;
}

export interface AuthRejectedEvent {
  reasonCode: string;
  actorUserId?: number | null;
  actorEmail?: string;
  uid?: string;
}

export interface AuthMiddlewareDeps {
  verifyIdToken: (token: string, checkRevoked?: boolean) => Promise<DecodedIdToken>;
  upsertUserByUid: typeof upsertUserByUid;
  getOrganisationById: typeof getOrganisationById;
  getOrganisationMembership: typeof getOrganisationMembership;
  checkRevoked?: boolean;
  requireGoogleProvider?: boolean;
  onAuthRejected?: (event: AuthRejectedEvent) => Promise<void> | void;
}

export function isFirebaseRevocationCheckEnabled(): boolean {
  return process.env.FIREBASE_CHECK_REVOKED === 'true';
}

const defaultAuthDeps: AuthMiddlewareDeps = {
  verifyIdToken: (token: string, checkRevoked = false) => adminAuth.verifyIdToken(token, checkRevoked),
  upsertUserByUid,
  getOrganisationById,
  getOrganisationMembership,
};

function parseActiveOrgScope(rawHeader: string | string[] | undefined): {
  organisationId?: number;
  skipInvitationLinking: boolean;
} {
  const headerVal = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  if (headerVal === undefined || String(headerVal).trim() === '') {
    return { organisationId: undefined, skipInvitationLinking: false };
  }
  const parsed = Number(headerVal);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    return { organisationId: undefined, skipInvitationLinking: true };
  }
  return { organisationId: parsed, skipInvitationLinking: false };
}

export function createRequireAuth(overrides: Partial<AuthMiddlewareDeps> = {}) {
  const deps: AuthMiddlewareDeps = { ...defaultAuthDeps, ...overrides };

  const notifyRejected = async (event: AuthRejectedEvent) => {
    if (!deps.onAuthRejected) return;
    try {
      await deps.onAuthRejected(event);
    } catch {
      // Never let rejection audit logging break error responses
    }
  };

  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      await notifyRejected({ reasonCode: 'missing_authorization_header' });
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      await notifyRejected({ reasonCode: 'missing_bearer_token' });
      res.status(401).json({ error: 'Authentication token is missing.' });
      return;
    }

    const checkRevoked =
      overrides.checkRevoked !== undefined
        ? overrides.checkRevoked
        : isFirebaseRevocationCheckEnabled();

    let decoded: DecodedIdToken;
    try {
      decoded = await deps.verifyIdToken(token, checkRevoked);
    } catch (error: unknown) {
      const code =
        typeof (error as { code?: unknown })?.code === 'string'
          ? (error as { code: string }).code
          : 'auth/invalid-token';
      console.warn(`Firebase token verification rejected (${code}).`);

      if (
        code === 'auth/internal-error' ||
        code === 'auth/insufficient-permission' ||
        code === 'auth/network-request-failed'
      ) {
        await notifyRejected({ reasonCode: 'auth_service_unavailable' });
        res.status(503).json({
          error: 'Authentication verification service is temporarily unavailable. Please try again.',
        });
        return;
      }
      if (code === 'auth/id-token-revoked') {
        await notifyRejected({ reasonCode: 'token_revoked' });
        res.status(401).json({
          error: 'Authentication session has been revoked. Please sign in again.',
        });
        return;
      }
      if (code === 'auth/id-token-expired') {
        await notifyRejected({ reasonCode: 'token_expired' });
        res.status(401).json({
          error: 'Authentication session has expired. Please sign in again.',
        });
        return;
      }
      if (code === 'auth/user-disabled') {
        await notifyRejected({ reasonCode: 'user_disabled' });
        res.status(401).json({ error: 'User account has been disabled.' });
        return;
      }
      await notifyRejected({ reasonCode: 'invalid_token' });
      res.status(401).json({ error: 'Invalid or expired authentication session.' });
      return;
    }

    // Never trust client-supplied email headers/bodies; strictly use the verified token email
    const verifiedEmail =
      typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : '';
    if (!verifiedEmail || decoded.email_verified !== true) {
      await notifyRejected({
        reasonCode: 'unverified_email',
        actorEmail: verifiedEmail || undefined,
        uid: decoded.uid,
      });
      res.status(403).json(
        overrides.requireGoogleProvider
          ? { error: 'Access denied' }
          : {
              error: 'Verified email address is required. Please verify your email and sign in again.',
            }
      );
      return;
    }

    const signInProvider =
      typeof decoded.firebase?.sign_in_provider === 'string'
        ? decoded.firebase.sign_in_provider
        : undefined;

    if (overrides.requireGoogleProvider && signInProvider !== 'google.com') {
      await notifyRejected({
        reasonCode: 'non_google_provider',
        actorEmail: verifiedEmail,
        uid: decoded.uid,
      });
      res.status(403).json({ error: 'Access denied' });
      return;
    }

    const fullName = typeof decoded.name === 'string' ? decoded.name : '';
    const avatarUrl = typeof decoded.picture === 'string' ? decoded.picture : '';
    const { organisationId, skipInvitationLinking } = parseActiveOrgScope(
      req.headers['x-organisation-id']
    );

    try {
      const dbUser = await deps.upsertUserByUid(decoded.uid, verifiedEmail, fullName, avatarUrl, {
        emailVerified: true,
        signInProvider,
        organisationId,
        skipInvitationLinking,
      });

      req.authUser = {
        id: dbUser.id,
        uid: dbUser.uid,
        email: dbUser.email,
        fullName: dbUser.fullName,
        avatarUrl: dbUser.avatarUrl,
        isPlatformSuperAdmin: dbUser.isPlatformSuperAdmin,
        authTime: typeof decoded.auth_time === 'number' ? decoded.auth_time : undefined,
        signInProvider,
        emailVerified: decoded.email_verified === true,
      };
      next();
    } catch (error: unknown) {
      if (error instanceof InvitationValidationError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      console.error('Failed to establish authenticated user session.');
      res.status(500).json({ error: 'Unable to establish authenticated session.' });
    }
  };
}

export const requireAuth = createRequireAuth();

export function createRequireOrgContext(overrides: Partial<AuthMiddlewareDeps> = {}) {
  const deps: AuthMiddlewareDeps = { ...defaultAuthDeps, ...overrides };

  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const rawOrgId = req.headers['x-organisation-id'];
    const orgIdStr = Array.isArray(rawOrgId) ? rawOrgId[0] : rawOrgId;
    const organisationId = Number(orgIdStr);

    if (!orgIdStr || !Number.isInteger(organisationId) || organisationId <= 0) {
      res.status(400).json({ error: 'Valid X-Organisation-Id header is required.' });
      return;
    }

    try {
      if (req.authUser.isPlatformSuperAdmin) {
        const org = await deps.getOrganisationById(organisationId);
        if (!org) {
          res.status(404).json({ error: 'Organisation not found.' });
          return;
        }
        req.orgContext = {
          organisation: org,
          role: 'platform_super_admin',
          membershipId: null,
        };
        next();
        return;
      }

      const membershipRow = await deps.getOrganisationMembership(organisationId, req.authUser.id);
      if (!membershipRow) {
        res.status(403).json({
          error: 'Access denied: you are not an active member of this organisation.',
        });
        return;
      }

      if (membershipRow.organisation.status === 'suspended') {
        const reason = membershipRow.organisation.suspensionReason
          ? ` Reason: ${membershipRow.organisation.suspensionReason}`
          : '';
        res.status(403).json({
          error: `Organisation access is currently suspended.${reason}`,
        });
        return;
      }

      req.orgContext = {
        organisation: membershipRow.organisation,
        role: membershipRow.membership.role,
        membershipId: membershipRow.membership.id,
      };
      next();
    } catch {
      console.error('Tenant context check failed.');
      res.status(500).json({ error: 'Unable to verify organisation access.' });
    }
  };
}

export const requireOrgContext = createRequireOrgContext();

export const requirePermission = (permission: Permission) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.orgContext) {
      res.status(403).json({ error: 'Organisation context missing.' });
      return;
    }
    if (!hasPermission(req.orgContext.role, permission)) {
      res.status(403).json({
        error: `Permission denied: your role (${req.orgContext.role}) cannot perform "${permission}".`,
      });
      return;
    }
    next();
  };
};

export const requirePlatformSuperAdmin = (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  if (!req.authUser) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (
    !req.authUser.isPlatformSuperAdmin ||
    req.authUser.emailVerified === false ||
    (req.authUser.signInProvider !== undefined && req.authUser.signInProvider !== 'google.com')
  ) {
    res.status(403).json({
      error: 'Access denied',
    });
    return;
  }
  next();
};
