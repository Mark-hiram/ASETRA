import 'dotenv/config';
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, describe, it } from 'node:test';
import express from 'express';
import { eq, sql } from 'drizzle-orm';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { db, createPool } from '../src/db/index.ts';
import { organisationMemberships, users } from '../src/db/schema.ts';
import { TenantOwnershipError, getDesignatedBootstrapOwnerEmail } from '../src/db/queries.ts';
import { createRequireOrgContext, requirePlatformSuperAdmin } from '../src/middleware/auth.ts';
import { createApiRouter } from '../src/server/routes/api.ts';
import { createPlatformRouter } from '../src/server/routes/platform.ts';
import { ORG_ASSIGNABLE_ROLES, USER_ROLES } from '../src/shared/asetra.ts';

describe('ASETRA Sole Platform Super Administrator: Database & Authorization Enforcement', () => {
  after(async () => {
    if (process.env.SQL_HOST && global._postgresPool) {
      await global._postgresPool.end();
      global._postgresPool = undefined;
    }
  });

  it('defines PostgreSQL unique partial index on users and check constraint on organisation_memberships in Drizzle schema', () => {
    const usersConfig = getTableConfig(users);
    const membershipsConfig = getTableConfig(organisationMemberships);

    const soleOwnerIdx = usersConfig.indexes.find(
      (idx) => idx.config.name === 'users_single_platform_super_admin_idx'
    );
    assert.ok(soleOwnerIdx, 'users_single_platform_super_admin_idx must be defined in schema');
    assert.equal(soleOwnerIdx.config.unique, true);

    const noPlatformRoleCheck = membershipsConfig.checks.find(
      (c) => c.name === 'memberships_no_platform_super_admin_role'
    );
    assert.ok(
      noPlatformRoleCheck,
      'memberships_no_platform_super_admin_role check constraint must be defined in schema'
    );
  });

  it('separates platform_super_admin from organisation assignable roles and limits bootstrap to a single owner', () => {
    assert.equal(
      USER_ROLES.some((r) => r.value === 'platform_super_admin'),
      true
    );
    assert.equal(
      ORG_ASSIGNABLE_ROLES.some((r) => (r.value as string) === 'platform_super_admin'),
      false
    );

    const prevBootstrap = process.env.PLATFORM_ADMIN_EMAILS;
    const prevRecovery = process.env.PLATFORM_RECOVERY_EMAIL;
    process.env.PLATFORM_ADMIN_EMAILS = 'first@asetra.app,second@asetra.app';
    delete process.env.PLATFORM_RECOVERY_EMAIL;
    try {
      assert.equal(getDesignatedBootstrapOwnerEmail(), 'first@asetra.app');
    } finally {
      if (prevBootstrap === undefined) delete process.env.PLATFORM_ADMIN_EMAILS;
      else process.env.PLATFORM_ADMIN_EMAILS = prevBootstrap;
      if (prevRecovery === undefined) delete process.env.PLATFORM_RECOVERY_EMAIL;
      else process.env.PLATFORM_RECOVERY_EMAIL = prevRecovery;
    }
  });

  it('blocks org-level administrators, auditors, and staff from platform routes or suspending/altering the sole owner', async () => {
    const soleOwner = {
      id: 1,
      uid: 'uid-owner',
      email: 'owner@asetra.app',
      fullName: 'Sole Owner',
      avatarUrl: '',
      isPlatformSuperAdmin: true,
    };
    const orgAdmin = {
      id: 2,
      uid: 'uid-org-admin',
      email: 'admin@org1.com',
      fullName: 'Org Admin',
      avatarUrl: '',
      isPlatformSuperAdmin: false,
    };
    const auditor = {
      id: 3,
      uid: 'uid-auditor',
      email: 'auditor@org1.com',
      fullName: 'Auditor User',
      avatarUrl: '',
      isPlatformSuperAdmin: false,
    };
    const userMap = new Map([
      [1, soleOwner],
      [2, orgAdmin],
      [3, auditor],
    ]);

    const authGuard = async (req: any, res: any, next: any) => {
      const uid = Number(req.headers['x-test-user-id']);
      const u = userMap.get(uid);
      if (!u) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      req.authUser = u;
      next();
    };

    const orgGuard = createRequireOrgContext({
      async getOrganisationById() {
        return {
          id: 1,
          name: 'Org 1',
          slug: 'org-1',
          type: 'company',
          currency: 'USD',
          assetIdPrefix: 'OR1',
          subscriptionPlan: 'starter',
          status: 'active',
          suspensionReason: '',
          maxAssetsLimit: null,
          maxUsersLimit: null,
        } as any;
      },
      async getOrganisationMembership(_orgId, userId) {
        if (userId === 2) {
          return {
            organisation: { id: 1, name: 'Org 1', slug: 'org-1', type: 'company', currency: 'USD', assetIdPrefix: 'OR1', subscriptionPlan: 'starter', status: 'active', suspensionReason: '' },
            membership: { id: 200, organisationId: 1, userId: 2, role: 'organisation_admin', status: 'active' },
          } as any;
        }
        if (userId === 3) {
          return {
            organisation: { id: 1, name: 'Org 1', slug: 'org-1', type: 'company', currency: 'USD', assetIdPrefix: 'OR1', subscriptionPlan: 'starter', status: 'active', suspensionReason: '' },
            membership: { id: 300, organisationId: 1, userId: 3, role: 'auditor', status: 'active' },
          } as any;
        }
        return null;
      },
    });

    const auditEvents: Array<{ action: string; summary: string }> = [];
    const platformRouter = createPlatformRouter({
      requireAuthMiddleware: authGuard,
      requirePlatformSuperAdminMiddleware: requirePlatformSuperAdmin,
      recordAuditLog: async (e) => {
        auditEvents.push({ action: e.action, summary: e.summary });
      },
    });

    const apiRouter = createApiRouter({
      requireAuthMiddleware: authGuard,
      requireOrgContextMiddleware: orgGuard,
      recordAuditLog: async (e) => {
        auditEvents.push({ action: e.action, summary: e.summary });
      },
      async assertMembershipInOrg(_orgId, membershipId) {
        if (membershipId === 100) {
          return {
            id: 100,
            organisationId: 1,
            userId: 1,
            invitedEmail: 'owner@asetra.app',
            fullName: 'Sole Owner',
            role: 'organisation_admin',
            branchId: null,
            departmentId: null,
            status: 'active',
            createdAt: new Date(),
            updatedAt: new Date(),
          } as any;
        }
        return null;
      },
      async updateMemberInOrg(_orgId, membershipId, updates) {
        // Mirror backend protection for sole Platform Super Admin membership
        if (membershipId === 100 && (updates.status === 'suspended' || updates.role !== undefined)) {
          throw new TenantOwnershipError(
            403,
            'The sole Platform Super Administrator cannot be suspended, demoted, or modified by organisation-level controls.'
          );
        }
        return null;
      },
    });

    const app = express();
    app.use(express.json());
    app.use('/api/platform', platformRouter);
    app.use('/api', apiRouter);

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    try {
      const addr = server.address();
      assert.ok(addr && typeof addr === 'object');
      const baseUrl = `http://127.0.0.1:${addr.port}`;

      // Organisation Admin and Auditor must receive 403 on all platform operations
      for (const userId of [2, 3]) {
        const res = await fetch(`${baseUrl}/api/platform/overview`, {
          headers: { 'x-test-user-id': String(userId) },
        });
        assert.equal(res.status, 403);
      }

      // Organisation Admin attempting to promote a user to platform_super_admin fails with 403 & audits
      const escalateRes = await fetch(`${baseUrl}/api/members`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-test-user-id': '2',
          'x-organisation-id': '1',
        },
        body: JSON.stringify({
          email: 'evil@org1.com',
          role: 'platform_super_admin',
        }),
      });
      assert.equal(escalateRes.status, 403);
      assert.ok(auditEvents.some((e) => e.action === 'security.privilege_escalation_blocked'));

      // Organisation Admin attempting to suspend the sole Platform Super Admin's membership fails with 403
      const suspendOwnerRes = await fetch(`${baseUrl}/api/members/100`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-test-user-id': '2',
          'x-organisation-id': '1',
        },
        body: JSON.stringify({ status: 'suspended' }),
      });
      assert.equal(suspendOwnerRes.status, 403);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
    }
  });

  it('enforces single Platform Super Administrator and org-role exclusion in live PostgreSQL (rolled-back check)', async (t) => {
    if (!process.env.SQL_HOST) {
      t.skip('SQL_HOST not configured in environment');
      return;
    }

    const pool = createPool();
    const client = await pool.connect();
    try {
      // Verify current database state preserves strictly one existing designated Platform Super Administrator
      const [{ total }] = await db
        .select({ total: sql<number>`count(*)::int` })
        .from(users)
        .where(eq(users.isPlatformSuperAdmin, true));
      assert.equal(total, 1, 'Database must have exactly one active Platform Super Administrator');

      await client.query('BEGIN');
      try {
        // Attempting to insert a second active Platform Super Administrator MUST fail with SQLSTATE 23505
        await client.query('SAVEPOINT sp_second_super');
        await assert.rejects(
          client.query(
            `INSERT INTO users (uid, email, full_name, is_platform_super_admin)
             VALUES ('test-second-super-uid', 'second-super@example.com', 'Rogue', true)`
          ),
          (err: any) => err?.code === '23505'
        );
        await client.query('ROLLBACK TO SAVEPOINT sp_second_super');

        // Attempting to assign platform_super_admin inside organisation_memberships MUST fail with SQLSTATE 23514
        const orgRes = await client.query('SELECT id FROM organisations ORDER BY id LIMIT 1');
        if (orgRes.rows.length > 0) {
          const orgId = orgRes.rows[0].id;
          await client.query('SAVEPOINT sp_org_super_role');
          await assert.rejects(
            client.query(
              `INSERT INTO organisation_memberships (organisation_id, invited_email, full_name, role, status)
               VALUES ($1, 'org-rogue@example.com', 'Rogue Member', 'platform_super_admin', 'active')`,
              [orgId]
            ),
            (err: any) => err?.code === '23514'
          );
          await client.query('ROLLBACK TO SAVEPOINT sp_org_super_role');
        }
      } finally {
        await client.query('ROLLBACK');
      }
    } finally {
      client.release();
    }
  });
});
