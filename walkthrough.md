# ASETRA — Walkthrough & Security Architecture Summary

## Application Overview

ASETRA is a multi-tenant Asset Management, Maintenance, Accountability, Financial Intelligence, Offline Field Operations, and Platform Governance platform built on React 19, TypeScript, Vite, Express, Drizzle ORM, Cloud SQL PostgreSQL, and Firebase Authentication.

---

# Security Summary

## 1. Authentication, Token Revocation & Invitation Linking
- **Verified Token Enforcement (`src/middleware/auth.ts`)**: Firebase ID tokens are verified with `checkRevoked = true`, safely rejecting revoked, expired, or malformed tokens with HTTP `401`.
- **Email Verification & Invitation Binding (`src/db/queries.ts`)**: Invitations are only linked when `decoded.email_verified === true` and exclusively against the token's verified email address (never trusting client-supplied email fields). Only memberships with `status === 'invited'` and belonging to the target organisation can be claimed.

## 2. Role-Based Access Control & Privilege Protection
- **10-Role Permission Matrix (`src/shared/asetra.ts`, `src/server/routes/api.ts`)**: Permissions are enforced server-side across every route using `requirePermission(...)`. Client state or headers claiming roles are never trusted.
- **Technician Field Allowlists**: `PATCH /api/assets/:id` and `PATCH /api/maintenance/work-orders/:id` strictly validate payload keys against technician allowlists and return HTTP `403` when restricted administrative, financial, ownership, or managerial closure fields are supplied.
- **Last Active Administrator Protection**: `PATCH /api/members/:id` and member removal workflows lock the organisation's memberships inside a serializable/transactional lock (`FOR UPDATE`), preventing demotion, suspension, or concurrent removal of the final active `organisation_admin`.

## 3. Multi-Tenant Organisation Isolation & Suspended Tenant Enforcement
- **Context & SQL Join Scoping (`src/middleware/auth.ts`, `src/db/queries.ts`)**: `requireOrgContext` verifies active membership for `X-Organisation-Id` and blocks suspended organisations (`status !== 'active'`) with HTTP `403` for non-super-admins. Every joined query scopes `organisation_id` inside both `JOIN` predicates and `WHERE` clauses.
- **Cross-Organisation Reference Validation**: Asset, category, branch, building, department, maintenance, custody, audit, financial, and offline sync routes validate foreign keys belong to the acting organisation before persisting.
- **QR Verification Guard**: `GET /api/assets/verify/:codeOrToken` rejects assets belonging to suspended organisations with HTTP `403` for non-super-admins.

## 4. Phase 3 & Maintenance Notification Scoping
- **Notification Recipient Isolation (`src/server/routes/maintenance.ts`)**: Persisted notifications are filtered by `organisationId` and either managerial privileges or explicit `recipientUserId` / `recipientRole` match. `PATCH /api/maintenance/notifications/:id/read` prevents users from enumerating or modifying alerts addressed to other roles or organisations.
- **Custody, Transfers & Audits**: Assignments, returns, inter-branch transfers, and audit sessions preserve immutable historical snapshots (`assetEvents`, `assetCustodyHistory`, `auditLogs`).

## 5. Phase 4: Financial Integrity & Safe Exports
- **Valuation Lock Enforcement (`src/server/routes/finance.ts`)**: Official book value approval requires `finance:approve`. Once `isLocked === true`, subsequent edits to `asset_financials` are rejected with HTTP `403` until explicitly unlocked by an authorised approver.
- **Pure OOXML `.xlsx` Generation (`src/lib/exports.ts`)**: Spreadsheets are constructed directly in TypeScript via UTF-8 XML and CRC-32 ZIP assembly (`buildXlsxBytes`) alongside CSV (`toCsvString`) and PDF (`jspdf` + `jspdf-autotable`), avoiding vulnerable external spreadsheet template parsers.

## 6. Phase 5: Offline Field Storage & Idempotent Batch Sync
- **Token-Free Scoped IndexedDB (`src/lib/offlineDb.ts`)**: Browser IndexedDB stores (`asetra-offline-v1`) isolate cached assets, schedules, faults, and queued actions per `userId:orgId` key and never persist Firebase ID tokens or PII credentials.
- **Idempotency, Conflict Detection & Safe Offline Transfers (`src/server/routes/offline.ts`)**:
  - `POST /api/offline/sync` tracks `clientMutationId` per organisation (`offline_sync_mutations`) to prevent duplicate execution on retries.
  - Concurrent updates check `baseUpdatedAt` / current entity state and return structured `conflict` records rather than silently overwriting newer server records.
  - Offline `transfer_draft` submissions are strictly forced to `'pending'` status and require online authorised approval (`transfers:approve`) before any custody or location mutation occurs.

## 7. Phase 6: Platform Super Admin Governance & SSRF Protection
- **Strict Platform Gating (`src/server/routes/platform.ts`)**: All `/api/platform/*` endpoints enforce both `requireAuth` and `requirePlatformSuperAdmin` (`req.authUser.isPlatformSuperAdmin === true`), returning HTTP `403` to standard users and organisation admins.
- **SSRF-Validated Webhook Delivery**: `isSafePublicWebhookUrl` restricts platform webhook URLs to public `http:`/`https:` targets and rejects embedded credentials, loopback addresses, private IPv4/IPv6 ranges, link-local metadata endpoints (`169.254.169.254`), and `.local`/`.internal` hostnames.
- **Quotas & Public Registration Toggle**: Organisation creation honours `allowPublicOrgRegistration`, and `POST /api/assets` / `POST /api/members` enforce configured `maxAssetsLimit` and `maxUsersLimit`.

---

## PoC Verification

All security and functional assertions are backed by automated integration and unit test suites under `/tests`:
- **Total Suites / Tests**: 10 suites, 45 passing tests (`npm test`).
- **Auth & Tenant Isolation**: `tests/security-suite.test.ts`, `tests/org-isolation.test.ts`, `tests/queries-isolation.test.ts` — verifies 10-role RBAC matrix, technician asset patch restrictions (`403`), concurrent last-admin lock protection, header spoofing rejection (`403`), and cross-org FK rejection.
- **Maintenance & Notifications IDOR**: `tests/maintenance.test.ts` — verifies schedule completion, technician work-order restrictions (`403`), spare-part stock concurrency (`409`), and recipient-scoped notification read isolation (`404` on cross-role/cross-org mark-read attempts).
- **Accountability & Audits**: `tests/accountability.test.ts` — verifies custody assignment, transfer approval separation of duties, overdue return status calculation, and audit reconciliation findings.
- **Finance & Exports**: `tests/finance.test.ts` — verifies straight-line & 200% declining balance depreciation, deterministic health scoring, CSV & XLSX binary header generation (`PK\x03\x04`), valuation approval locks (`403`), and cross-org isolation.
- **Offline Sync**: `tests/offline-sync.test.ts` — verifies scoped bundle isolation, duplicate `clientMutationId` idempotency, conflict flagging, RBAC rejection, and forced `'pending'` status on `transfer_draft`.
- **Platform Admin & SSRF**: `tests/platform-admin.test.ts` — verifies `isSafePublicWebhookUrl` SSRF rejection across loopback/private/metadata targets, strict `403` enforcement across `/api/platform/*`, quota limit blocking, registration toggle enforcement, suspended-org context rejection, and expiry scan job execution.
