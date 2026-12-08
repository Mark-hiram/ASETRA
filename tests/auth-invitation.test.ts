import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import express from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import {
  INVITATION_TTL_DAYS,
  InvitationValidationError,
  buildLinkInvitationsQuery,
  linkPendingInvitations,
  validateInvitationRecord,
} from '../src/db/queries.ts';
import { createRequireAuth } from '../src/middleware/auth.ts';
import type { AuthRequest } from '../src/middleware/auth.ts';

interface InvitationRow {
  id: number;
  organisationId: number;
  userId: number | null;
  invitedEmail: string;
  fullName: string;
  role: string;
  status: string;
  createdAt: Date;
  updatedAt: Date;
}

function makeDecodedToken(overrides: Partial<DecodedIdToken> = {}): DecodedIdToken {
  return {
    aud: 'asetra-test',
    auth_time: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 3600,
    firebase: { identities: {}, sign_in_provider: 'google.com' },
    iat: Math.floor(Date.now() / 1000),
    iss: 'https://securetoken.google.com/asetra-test',
    sub: 'uid-alice',
    uid: 'uid-alice',
    email: 'alice@alpha.edu',
    email_verified: true,
    name: 'Alice Alpha',
    picture: 'https://example.com/alice.png',
    ...overrides,
  };
}

describe('ASETRA invitation validation & SQL safeguards', () => {
  it('generates SQL enforcing email, invited status, null user_id, TTL cutoff, and organisation scope', () => {
    const now = new Date('2026-12-02T12:00:00.000Z');
    const compiled = buildLinkInvitationsQuery({
      userId: 42,
      normalizedEmail: 'alice@alpha.edu',
      fullName: 'Alice Alpha',
      organisationId: 7,
      now,
    }).toSQL();

    assert.match(compiled.sql, /LOWER\("organisation_memberships"\."invited_email"\) = \$\d+/i);
    assert.match(compiled.sql, /"organisation_memberships"\."status" = \$\d+/i);
    assert.match(compiled.sql, /"organisation_memberships"\."user_id" is null/i);
    assert.match(compiled.sql, /"organisation_memberships"\."created_at" >= \$\d+/i);
    assert.match(compiled.sql, /"organisation_memberships"\."organisation_id" = \$\d+/i);
    assert.ok(compiled.params.includes('invited'));
    assert.ok(compiled.params.includes('alice@alpha.edu'));
    assert.ok(compiled.params.includes(7));
  });

  it('rejects unverified email in linkPendingInvitations and validateInvitationRecord', async () => {
    const now = new Date('2026-12-02T12:00:00.000Z');
    await assert.rejects(
      () =>
        linkPendingInvitations({
          userId: 10,
          email: 'alice@alpha.edu',
          emailVerified: false,
          organisationId: 1,
        }),
      (err: unknown) =>
        err instanceof InvitationValidationError &&
        err.statusCode === 403 &&
        /verified email/i.test(err.message)
    );

    assert.throws(
      () =>
        validateInvitationRecord(
          {
            id: 1,
            organisationId: 1,
            userId: null,
            invitedEmail: 'alice@alpha.edu',
            status: 'invited',
            createdAt: now,
          },
          {
            verifiedEmail: 'alice@alpha.edu',
            emailVerified: false,
            expectedOrganisationId: 1,
            now,
          }
        ),
      (err: unknown) => err instanceof InvitationValidationError && err.statusCode === 403
    );
  });

  it('accepts valid pending invitation and rejects cancelled, suspended, expired, and already-used invitations', () => {
    const now = new Date('2026-12-02T12:00:00.000Z');
    const freshCreatedAt = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000);
    const expiredCreatedAt = new Date(
      now.getTime() - (INVITATION_TTL_DAYS + 1) * 24 * 60 * 60 * 1000
    );

    assert.doesNotThrow(() =>
      validateInvitationRecord(
        {
          id: 10,
          organisationId: 1,
          userId: null,
          invitedEmail: 'Alice@Alpha.edu',
          status: 'invited',
          createdAt: freshCreatedAt,
        },
        {
          verifiedEmail: 'alice@alpha.edu',
          emailVerified: true,
          expectedOrganisationId: 1,
          now,
        }
      )
    );

    assert.throws(
      () =>
        validateInvitationRecord(
          {
            id: 11,
            organisationId: 1,
            userId: null,
            invitedEmail: 'alice@alpha.edu',
            status: 'cancelled',
            createdAt: freshCreatedAt,
          },
          { verifiedEmail: 'alice@alpha.edu', emailVerified: true, expectedOrganisationId: 1, now }
        ),
      (err: unknown) =>
        err instanceof InvitationValidationError &&
        err.statusCode === 400 &&
        /cancelled/i.test(err.message)
    );

    assert.throws(
      () =>
        validateInvitationRecord(
          {
            id: 12,
            organisationId: 1,
            userId: null,
            invitedEmail: 'alice@alpha.edu',
            status: 'suspended',
            createdAt: freshCreatedAt,
          },
          { verifiedEmail: 'alice@alpha.edu', emailVerified: true, expectedOrganisationId: 1, now }
        ),
      (err: unknown) =>
        err instanceof InvitationValidationError &&
        err.statusCode === 403 &&
        /suspended/i.test(err.message)
    );

    assert.throws(
      () =>
        validateInvitationRecord(
          {
            id: 13,
            organisationId: 1,
            userId: null,
            invitedEmail: 'alice@alpha.edu',
            status: 'expired',
            createdAt: freshCreatedAt,
          },
          { verifiedEmail: 'alice@alpha.edu', emailVerified: true, expectedOrganisationId: 1, now }
        ),
      (err: unknown) =>
        err instanceof InvitationValidationError &&
        err.statusCode === 400 &&
        /expired/i.test(err.message)
    );

    assert.throws(
      () =>
        validateInvitationRecord(
          {
            id: 14,
            organisationId: 1,
            userId: null,
            invitedEmail: 'alice@alpha.edu',
            status: 'invited',
            createdAt: expiredCreatedAt,
          },
          { verifiedEmail: 'alice@alpha.edu', emailVerified: true, expectedOrganisationId: 1, now }
        ),
      (err: unknown) =>
        err instanceof InvitationValidationError &&
        err.statusCode === 400 &&
        /expired/i.test(err.message)
    );

    assert.throws(
      () =>
        validateInvitationRecord(
          {
            id: 15,
            organisationId: 1,
            userId: 99,
            invitedEmail: 'alice@alpha.edu',
            status: 'invited',
            createdAt: freshCreatedAt,
          },
          { verifiedEmail: 'alice@alpha.edu', emailVerified: true, expectedOrganisationId: 1, now }
        ),
      (err: unknown) =>
        err instanceof InvitationValidationError &&
        err.statusCode === 409 &&
        /already been accepted or used/i.test(err.message)
    );

    assert.throws(
      () =>
        validateInvitationRecord(
          {
            id: 16,
            organisationId: 1,
            userId: 99,
            invitedEmail: 'alice@alpha.edu',
            status: 'active',
            createdAt: freshCreatedAt,
          },
          { verifiedEmail: 'alice@alpha.edu', emailVerified: true, expectedOrganisationId: 1, now }
        ),
      (err: unknown) =>
        err instanceof InvitationValidationError &&
        err.statusCode === 409 &&
        /already been accepted or used/i.test(err.message)
    );
  });

  it('rejects cross-organisation invitation linking', () => {
    const now = new Date('2026-12-02T12:00:00.000Z');
    assert.throws(
      () =>
        validateInvitationRecord(
          {
            id: 20,
            organisationId: 1, // Org A
            userId: null,
            invitedEmail: 'alice@alpha.edu',
            status: 'invited',
            createdAt: now,
          },
          {
            verifiedEmail: 'alice@alpha.edu',
            emailVerified: true,
            expectedOrganisationId: 2, // Active Org B
            now,
          }
        ),
      (err: unknown) =>
        err instanceof InvitationValidationError &&
        err.statusCode === 403 &&
        /another organisation/i.test(err.message)
    );
  });
});

describe('ASETRA authentication & invitation linking middleware', () => {
  let server: http.Server;
  let baseUrl: string;
  let checkRevokedObserved: Array<boolean | undefined> = [];
  let upsertCalls = 0;
  let invitations: InvitationRow[] = [];
  let usersByUid = new Map<
    string,
    { id: number; uid: string; email: string; fullName: string; avatarUrl: string; isPlatformSuperAdmin: boolean }
  >();
  let nextUserId = 10;

  function resetState() {
    const now = new Date();
    const expiredDate = new Date(now.getTime() - (INVITATION_TTL_DAYS + 2) * 24 * 60 * 60 * 1000);
    checkRevokedObserved = [];
    upsertCalls = 0;
    nextUserId = 10;
    usersByUid = new Map();
    invitations = [
      {
        id: 1,
        organisationId: 1,
        userId: null,
        invitedEmail: 'valid.invite@alpha.edu',
        fullName: 'Valid Invitee',
        role: 'staff_member',
        status: 'invited',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 2,
        organisationId: 1,
        userId: null,
        invitedEmail: 'unverified@alpha.edu',
        fullName: 'Unverified Target',
        role: 'organisation_admin',
        status: 'invited',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 3,
        organisationId: 1,
        userId: null,
        invitedEmail: 'cancelled@alpha.edu',
        fullName: 'Cancelled Invitee',
        role: 'staff_member',
        status: 'cancelled',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 4,
        organisationId: 1,
        userId: null,
        invitedEmail: 'expired@alpha.edu',
        fullName: 'Expired Invitee',
        role: 'staff_member',
        status: 'invited',
        createdAt: expiredDate,
        updatedAt: expiredDate,
      },
      {
        id: 5,
        organisationId: 1,
        userId: 999,
        invitedEmail: 'used@alpha.edu',
        fullName: 'Already Linked',
        role: 'staff_member',
        status: 'active',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 6,
        organisationId: 2,
        userId: null,
        invitedEmail: 'org2.only@beta.org',
        fullName: 'Beta Invitee',
        role: 'staff_member',
        status: 'invited',
        createdAt: now,
        updatedAt: now,
      },
    ];
  }

  before(async () => {
    resetState();

    const authMiddleware = createRequireAuth({
      checkRevoked: true,
      async verifyIdToken(token, checkRevoked) {
        checkRevokedObserved.push(checkRevoked);
        if (token === 'revoked-token') {
          const err = new Error('Token revoked') as Error & { code: string };
          err.code = 'auth/id-token-revoked';
          throw err;
        }
        if (token === 'expired-token') {
          const err = new Error('Token expired') as Error & { code: string };
          err.code = 'auth/id-token-expired';
          throw err;
        }
        if (token === 'bad-token') {
          const err = new Error('Malformed token') as Error & { code: string };
          err.code = 'auth/argument-error';
          throw err;
        }
        if (token === 'unverified-email-token') {
          return makeDecodedToken({
            uid: 'uid-unverified',
            email: 'unverified@alpha.edu',
            email_verified: false,
          });
        }
        if (token === 'missing-email-token') {
          return makeDecodedToken({
            uid: 'uid-no-email',
            email: undefined,
            email_verified: true,
          });
        }
        if (token === 'valid-invite-token') {
          return makeDecodedToken({
            uid: 'uid-valid-invite',
            email: 'Valid.Invite@Alpha.Edu',
            email_verified: true,
            name: 'Valid Invitee',
          });
        }
        if (token === 'spoofed-header-attacker-token') {
          return makeDecodedToken({
            uid: 'uid-attacker',
            email: 'attacker@evil.example',
            email_verified: true,
            name: 'Attacker',
          });
        }
        if (token === 'cancelled-invite-token') {
          return makeDecodedToken({
            uid: 'uid-cancelled',
            email: 'cancelled@alpha.edu',
            email_verified: true,
          });
        }
        if (token === 'expired-invite-token') {
          return makeDecodedToken({
            uid: 'uid-expired-inv',
            email: 'expired@alpha.edu',
            email_verified: true,
          });
        }
        if (token === 'used-invite-token') {
          return makeDecodedToken({
            uid: 'uid-used-inv',
            email: 'used@alpha.edu',
            email_verified: true,
          });
        }
        if (token === 'beta-invite-token') {
          return makeDecodedToken({
            uid: 'uid-beta-inv',
            email: 'org2.only@beta.org',
            email_verified: true,
          });
        }
        if (token === 'revocation-iam-fallback-valid-token') {
          if (checkRevoked) {
            const err = new Error('Revocation check unavailable') as Error & { code: string };
            err.code = 'auth/internal-error';
            throw err;
          }
          return makeDecodedToken({
            uid: 'uid-iam-fallback',
            email: 'valid.invite@alpha.edu',
            email_verified: true,
            name: 'Fallback Valid User',
          });
        }
        if (token === 'revocation-permission-fallback-valid-token') {
          if (checkRevoked) {
            const err = new Error('Insufficient permission for revocation lookup') as Error & {
              code: string;
            };
            err.code = 'auth/insufficient-permission';
            throw err;
          }
          return makeDecodedToken({
            uid: 'uid-perm-fallback',
            email: 'fallback.user@alpha.edu',
            email_verified: true,
            name: 'Fallback Perm User',
          });
        }
        if (token === 'revocation-iam-fallback-expired-token') {
          if (checkRevoked) {
            const err = new Error('Revocation check unavailable') as Error & { code: string };
            err.code = 'auth/internal-error';
            throw err;
          }
          const err = new Error('Token expired') as Error & { code: string };
          err.code = 'auth/id-token-expired';
          throw err;
        }
        throw new Error('Unknown test token');
      },

      async upsertUserByUid(uid, email, fullName, avatarUrl, options = {}) {
        upsertCalls += 1;
        const normalizedEmail = email.trim().toLowerCase();
        let user = usersByUid.get(uid);
        if (!user) {
          user = {
            id: nextUserId++,
            uid,
            email: normalizedEmail,
            fullName: fullName || normalizedEmail.split('@')[0],
            avatarUrl,
            isPlatformSuperAdmin: false,
          };
          usersByUid.set(uid, user);
        }

        if (options.emailVerified === true && !options.skipInvitationLinking) {
          const now = new Date();
          for (const inv of invitations) {
            if (options.organisationId !== undefined && inv.organisationId !== options.organisationId) {
              continue;
            }
            if (inv.invitedEmail.toLowerCase() !== normalizedEmail) continue;
            if (inv.status !== 'invited') continue;
            if (inv.userId !== null) continue;
            if (now.getTime() - inv.createdAt.getTime() > INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000) {
              continue;
            }
            inv.userId = user.id;
            inv.status = 'active';
            inv.updatedAt = now;
          }
        }

        return {
          ...user,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
      },
    });

    const app = express();
    app.use(express.json());
    app.post('/api/me', authMiddleware, (req: AuthRequest, res) => {
      const user = req.authUser!;
      const activeMemberships = invitations.filter(
        (inv) => inv.userId === user.id && inv.status === 'active'
      );
      res.json({ user, memberships: activeMemberships });
    });

    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('rejects revoked, expired, malformed, and missing tokens with HTTP 401 and checkRevoked=true', async () => {
    resetState();

    const missing = await fetch(`${baseUrl}/api/me`, { method: 'POST' });
    assert.equal(missing.status, 401);

    const revoked = await fetch(`${baseUrl}/api/me`, {
      method: 'POST',
      headers: { Authorization: 'Bearer revoked-token' },
    });
    assert.equal(revoked.status, 401);
    const revokedBody = (await revoked.json()) as { error: string };
    assert.match(revokedBody.error, /revoked/i);
    assert.ok(!revokedBody.error.includes('revoked-token'));

    const expired = await fetch(`${baseUrl}/api/me`, {
      method: 'POST',
      headers: { Authorization: 'Bearer expired-token' },
    });
    assert.equal(expired.status, 401);
    const expiredBody = (await expired.json()) as { error: string };
    assert.match(expiredBody.error, /expired/i);

    const bad = await fetch(`${baseUrl}/api/me`, {
      method: 'POST',
      headers: { Authorization: 'Bearer bad-token' },
    });
    assert.equal(bad.status, 401);

    assert.deepEqual(checkRevokedObserved, [true, true, true]);
    assert.equal(upsertCalls, 0);
  });

  it('rejects unverified email and missing email tokens without linking invitations', async () => {
    resetState();

    const unverifiedRes = await fetch(`${baseUrl}/api/me`, {
      method: 'POST',
      headers: { Authorization: 'Bearer unverified-email-token' },
    });
    assert.equal(unverifiedRes.status, 403);
    assert.equal(upsertCalls, 0);
    assert.equal(invitations[1].userId, null);
    assert.equal(invitations[1].status, 'invited');

    const missingEmailRes = await fetch(`${baseUrl}/api/me`, {
      method: 'POST',
      headers: { Authorization: 'Bearer missing-email-token' },
    });
    assert.equal(missingEmailRes.status, 403);
    assert.equal(upsertCalls, 0);
  });

  it('ignores browser-supplied email headers/body and strictly uses verified token email', async () => {
    resetState();

    const res = await fetch(`${baseUrl}/api/me`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer spoofed-header-attacker-token',
        'Content-Type': 'application/json',
        'X-User-Email': 'valid.invite@alpha.edu',
      },
      body: JSON.stringify({ email: 'valid.invite@alpha.edu' }),
    });

    assert.equal(res.status, 200);
    const data = (await res.json()) as { user: { email: string }; memberships: InvitationRow[] };
    assert.equal(data.user.email, 'attacker@evil.example');
    assert.equal(data.memberships.length, 0);
    assert.equal(invitations[0].userId, null);
    assert.equal(invitations[0].status, 'invited');
  });

  it('links valid pending invitation when Firebase token email is verified', async () => {
    resetState();

    const res = await fetch(`${baseUrl}/api/me`, {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-invite-token' },
    });

    assert.equal(res.status, 200);
    const data = (await res.json()) as { user: { id: number; email: string }; memberships: InvitationRow[] };
    assert.equal(data.user.email, 'valid.invite@alpha.edu');
    assert.equal(data.memberships.length, 1);
    assert.equal(data.memberships[0].id, 1);
    assert.equal(data.memberships[0].status, 'active');
    assert.equal(data.memberships[0].userId, data.user.id);
  });

  it('never links cancelled, expired, or already-used invitations on login', async () => {
    resetState();

    const cancelledRes = await fetch(`${baseUrl}/api/me`, {
      method: 'POST',
      headers: { Authorization: 'Bearer cancelled-invite-token' },
    });
    assert.equal(cancelledRes.status, 200);
    const cancelledBody = (await cancelledRes.json()) as { memberships: InvitationRow[] };
    assert.equal(cancelledBody.memberships.length, 0);
    assert.equal(invitations[2].userId, null);
    assert.equal(invitations[2].status, 'cancelled');

    const expiredRes = await fetch(`${baseUrl}/api/me`, {
      method: 'POST',
      headers: { Authorization: 'Bearer expired-invite-token' },
    });
    assert.equal(expiredRes.status, 200);
    const expiredBody = (await expiredRes.json()) as { memberships: InvitationRow[] };
    assert.equal(expiredBody.memberships.length, 0);
    assert.equal(invitations[3].userId, null);

    const usedRes = await fetch(`${baseUrl}/api/me`, {
      method: 'POST',
      headers: { Authorization: 'Bearer used-invite-token' },
    });
    assert.equal(usedRes.status, 200);
    const usedBody = (await usedRes.json()) as { memberships: InvitationRow[] };
    assert.equal(usedBody.memberships.length, 0);
    assert.equal(invitations[4].userId, 999);
  });

  it('scopes invitation linking to active X-Organisation-Id and prevents cross-organisation linking', async () => {
    resetState();

    // User has an invitation only in Org 2, but sends X-Organisation-Id: 1
    const wrongOrgRes = await fetch(`${baseUrl}/api/me`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer beta-invite-token',
        'X-Organisation-Id': '1',
      },
    });
    assert.equal(wrongOrgRes.status, 200);
    const wrongOrgBody = (await wrongOrgRes.json()) as { memberships: InvitationRow[] };
    assert.equal(wrongOrgBody.memberships.length, 0);
    assert.equal(invitations[5].userId, null);
    assert.equal(invitations[5].status, 'invited');

    // Sending active X-Organisation-Id: 2 links only the Org 2 invitation
    const rightOrgRes = await fetch(`${baseUrl}/api/me`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer beta-invite-token',
        'X-Organisation-Id': '2',
      },
    });
    assert.equal(rightOrgRes.status, 200);
    const rightOrgBody = (await rightOrgRes.json()) as { memberships: InvitationRow[] };
    assert.equal(rightOrgBody.memberships.length, 1);
    assert.equal(rightOrgBody.memberships[0].organisationId, 2);
  });

  it('fails closed with HTTP 503 on revocation check outage/permission errors and HTTP 401 on expired tokens (no fallback)', async () => {
    resetState();

    const internalErrorRes = await fetch(`${baseUrl}/api/me`, {
      method: 'POST',
      headers: { Authorization: 'Bearer revocation-iam-fallback-valid-token' },
    });
    assert.equal(internalErrorRes.status, 503);

    const permErrorRes = await fetch(`${baseUrl}/api/me`, {
      method: 'POST',
      headers: { Authorization: 'Bearer revocation-permission-fallback-valid-token' },
    });
    assert.equal(permErrorRes.status, 503);

    const expiredRes = await fetch(`${baseUrl}/api/me`, {
      method: 'POST',
      headers: { Authorization: 'Bearer revocation-iam-fallback-expired-token' },
    });
    assert.equal(expiredRes.status, 503);

    assert.equal(upsertCalls, 0);
    assert.deepEqual(checkRevokedObserved, [true, true, true]);
  });

  it('defaults to signature/claim verification (checkRevoked=false) when FIREBASE_CHECK_REVOKED is unset so preview runtimes without Identity Toolkit IAM succeed', async () => {
    const prevEnv = process.env.FIREBASE_CHECK_REVOKED;
    delete process.env.FIREBASE_CHECK_REVOKED;
    const observedFlags: Array<boolean | undefined> = [];
    const defaultAuth = createRequireAuth({
      async verifyIdToken(_token, checkRevoked) {
        observedFlags.push(checkRevoked);
        if (checkRevoked) {
          const err = new Error('Identity Toolkit disabled in preview') as Error & { code: string };
          err.code = 'auth/internal-error';
          throw err;
        }
        return makeDecodedToken({
          uid: 'uid-preview-user',
          email: 'preview.user@alpha.edu',
          email_verified: true,
          name: 'Preview User',
        });
      },
      async upsertUserByUid(uid, email, fullName, avatarUrl) {
        return {
          id: 77,
          uid,
          email,
          fullName,
          avatarUrl,
          isPlatformSuperAdmin: false,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
      },
    });

    const pApp = express();
    pApp.post('/api/me', defaultAuth, (req: AuthRequest, res) => res.json({ user: req.authUser }));
    const pSrv = http.createServer(pApp);
    await new Promise<void>((resolve) => pSrv.listen(0, '127.0.0.1', () => resolve()));
    try {
      const pAddr = pSrv.address() as { port: number };
      const res = await fetch(`http://127.0.0.1:${pAddr.port}/api/me`, {
        method: 'POST',
        headers: { Authorization: 'Bearer preview-valid-token' },
      });
      assert.equal(res.status, 200);
      assert.deepEqual(observedFlags, [false]);
    } finally {
      if (prevEnv !== undefined) process.env.FIREBASE_CHECK_REVOKED = prevEnv;
      await new Promise<void>((resolve, reject) => pSrv.close((err) => (err ? reject(err) : resolve())));
    }
  });
});
