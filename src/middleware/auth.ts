import type { NextFunction, Request, Response } from 'express';
import { adminAuth } from '../lib/firebase-admin.ts';
import { getOrganisationById, getOrganisationMembership, upsertUserByUid } from '../db/queries.ts';
import { hasPermission } from '../shared/asetra.ts';
import type { Permission } from '../shared/asetra.ts';

export interface AuthenticatedUser {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  avatarUrl: string;
  isPlatformSuperAdmin: boolean;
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
  };
  role: string;
  membershipId: number | null;
}

export interface AuthRequest extends Request {
  authUser?: AuthenticatedUser;
  orgContext?: OrganisationContext;
}

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication token is missing.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = decoded.email || `${decoded.uid}@users.asetra.local`;
    const fullName = typeof decoded.name === 'string' ? decoded.name : '';
    const avatarUrl = typeof decoded.picture === 'string' ? decoded.picture : '';

    const dbUser = await upsertUserByUid(decoded.uid, email, fullName, avatarUrl);
    req.authUser = {
      id: dbUser.id,
      uid: dbUser.uid,
      email: dbUser.email,
      fullName: dbUser.fullName,
      avatarUrl: dbUser.avatarUrl,
      isPlatformSuperAdmin: dbUser.isPlatformSuperAdmin,
    };
    next();
  } catch (error) {
    console.error('Firebase token verification failed:', error);
    res.status(401).json({ error: 'Invalid or expired authentication session.' });
  }
};

export const requireOrgContext = async (req: AuthRequest, res: Response, next: NextFunction) => {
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
      const org = await getOrganisationById(organisationId);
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

    const membershipRow = await getOrganisationMembership(organisationId, req.authUser.id);
    if (!membershipRow) {
      res.status(403).json({
        error: 'Access denied: you are not an active member of this organisation.',
      });
      return;
    }

    req.orgContext = {
      organisation: membershipRow.organisation,
      role: membershipRow.membership.role,
      membershipId: membershipRow.membership.id,
    };
    next();
  } catch (error) {
    console.error('Tenant context check failed:', error);
    res.status(500).json({ error: 'Unable to verify organisation access.' });
  }
};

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
