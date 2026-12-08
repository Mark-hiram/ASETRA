# ASETRA — Walkthrough & Security Architecture Summary

## Application Overview

ASETRA is a multi-tenant Asset Management, Maintenance, Accountability, Financial Intelligence, Offline Field Operations, and Platform Governance platform built on React 19, TypeScript, Vite, Express, Drizzle ORM, Cloud SQL PostgreSQL, and Firebase Authentication.

---

# Security Summary

## 1. Authentication, Token Revocation & Invitation Linking
- **Fail-Closed Token Verification & Opt-In Revocation Check (`src/middleware/auth.ts`)**: Firebase ID tokens are verified cryptographically against Google's official Firebase project public keys (`aud`, `iss`, `exp`, `iat`, `auth_time`, `uid`, and `email_verified === true`). By default (`FIREBASE_CHECK_REVOKED !== 'true'`), `verifyIdToken(token, false)` runs without Identity Toolkit IAM calls so Starter Tier and AI Studio preview runtimes verify tokens cleanly. When `FIREBASE_CHECK_REVOKED=true` is enabled (requiring `roles/firebaseauth.viewer`), `verifyIdToken(token, true)` runs strictly with no silent downgrade—transient revocation check outages (`auth/internal-error`, `auth/insufficient-permission`, `auth/network-request-failed`) fail closed with HTTP `503`, while revoked, expired, disabled, or invalid tokens fail closed with HTTP `401`.
- **Email Verification & Invitation Binding (`src/db/queries.ts`)**: Invitations are only linked when `decoded.email_verified === true` and exclusively against the token's verified email address (never trusting client-supplied email fields). Only memberships in `organisation_memberships` with `status === 'invited'` and matching the target organisation can be claimed.

## 2. Role-Based Access Control & Privilege Protection
- **10-Role Permission Matrix (`src/shared/asetra.ts`, `src/server/routes/api.ts`)**: Permissions are enforced server-side across every route using `requirePermission(...)`. Client state or headers claiming roles are never trusted.
- **Technician Field Allowlists (`src/shared/asetra.ts`, `src/server/routes/api.ts`, `src/server/routes/maintenance.ts`, `src/server/routes/offline.ts`)**: `TECHNICIAN_UPDATABLE_ASSET_FIELDS` (`condition`, `description`, `photoUrl`) excludes `status`. `PATCH /api/assets/:id`, `PATCH /api/maintenance/work-orders/:id`, and offline `work_order_update` payloads strictly validate keys against technician allowlists and return HTTP `403` (or `rejected` in offline batch sync) when restricted administrative, status, financial, ownership, or managerial closure fields are supplied.
- **Last Active Administrator Protection (`src/server/routes/api.ts`)**: `PATCH /api/members/:id` and member removal workflows lock the organisation's memberships inside a transactional lock (`FOR UPDATE`), preventing demotion, suspension, or removal of the final active `organisation_admin`.
- **Sole Platform Super Administrator Enforcement (`src/db/schema.ts`, `src/server/routes/platform.ts`)**: Enforced at both the PostgreSQL schema level (partial unique index `users_single_platform_super_admin_idx` on `users(is_platform_super_admin) WHERE is_platform_super_admin = true`, plus check constraint `memberships_no_platform_super_admin_role` on `organisation_memberships`) and backend route handlers (atomic handover and audited recovery procedures; no public sign-up, self-deletion, or multi-owner escalation).

## 3. Multi-Tenant Organisation Isolation & Suspended Tenant Enforcement
- **Context & SQL Join Scoping (`src/middleware/auth.ts`, `src/db/queries.ts`)**: `requireOrgContext` verifies active membership for `X-Organisation-Id` and blocks suspended organisations (`status !== 'active'`) with HTTP `403` for non-super-admins. Joined asset queries scope `organisation_id` inside both `JOIN` predicates and `WHERE` clauses.
- **Cross-Organisation Reference Validation**: Asset, category, branch, building, department, maintenance, custody, audit, financial, and offline sync routes validate referenced entities belong to the active organisation before reading state or persisting mutations.
- **QR Verification Guard**: `GET /api/assets/verify/:codeOrToken` rejects assets belonging to suspended organisations with HTTP `403` for non-super-admins.

## 4. Accountability, Transfers, Audits & Maintenance Workflows
- **Assignment & Transfer Guards (`src/server/routes/accountability.ts`)**:
  - `POST /api/accountability/assignments` rejects `expectedReturnDate < assignedDate` (`400`) and ineligible asset statuses (`disposed`, `retired`, `missing`, `stolen`, `in_maintenance`, `in_transit` -> `409`).
  - `POST /api/accountability/assignments/:id/return` requires `status === 'active'` (`409`) and `returnedDate >= assignedDate` (`400`).
  - `POST /api/accountability/transfers` rejects assets in ineligible statuses (`disposed`, `retired`, `missing`, `stolen`, `in_transit` -> `409`) and rejects same-location transfers (`400`).
  - `POST /api/accountability/transfers/:id/cancel` lets the requester (`requestedByUserId`) or a `transfers:approve` manager cancel `pending` or `approved` transfers (`409` on already-dispatched/received/cancelled/rejected transfers).
  - `POST /api/accountability/transfers/:id/receive` preserves existing asset `branchId`, `buildingId`, `departmentId`, `floor`, and `room` values whenever destination transfer fields are empty or `null`.
- **Audit Campaign & Finding Transitions (`src/server/routes/accountability.ts`, `src/shared/asetra.ts`)**:
  - `POST /api/accountability/verifications` restricts campaign verification to assigned auditors or `audits:manage` managers (`403`), blocks `approved` or `closed` campaigns (`409`), enforces strict campaign asset scope (`409` if asset is outside `audit_campaign_items`), and prevents `staff_member`/`technician` roles from setting `assets.status = 'missing'` (recording an `audit_findings` review entry instead).
  - `PATCH /api/accountability/campaigns/:id` excludes `status` from `updateCampaignSchema` (returning `400` if supplied), blocks edits to `approved`/`closed` campaigns (`409`), validates `dueDate >= startDate` (`400`), and leaves workflow transitions to dedicated endpoints. `POST /api/accountability/campaigns/:id/submit` enforces `AUDIT_CAMPAIGN_ALLOWED_TRANSITIONS` (`canTransitionAuditCampaignStatus`) and requires `verifiedAssetsCount > 0`.
  - `POST /api/accountability/campaigns/:id/approve` requires `status === 'pending_approval'` and `verifiedAssetsCount > 0` (`409`), locking against duplicate approval (`409`).
  - `PATCH /api/accountability/findings/:id` requires `audits:manage` or `audits:approve` (no longer `audits:verify`), enforces valid finding status transitions (`open -> in_progress | resolved -> approved_closed`), blocks direct skips to `approved_closed` without passing through `resolved` (`409`), locks closed findings against subsequent edits (`409`), and records rows in `audit_finding_history`.
  - `POST /api/accountability/findings` verifies `verificationId` ownership inside the active organisation (`404` otherwise). `POST /api/accountability/campaigns` clears location/category scope IDs that do not match `scopeType`.
- **Maintenance Validation & Work-Order State Machine (`src/server/routes/maintenance.ts`, `src/shared/asetra.ts`)**:
  - Negative, empty, or non-finite numeric/decimal inputs (`estimatedHours`, `downtimeHours`, `totalCost`, `labourHours`, `labourCost`, `unitCost`, etc.) are rejected with HTTP `400` rather than clamped to `0.00`.
  - `POST /api/maintenance/schedules/:id/complete` requires schedule `status === 'active'` (`409`), blocks completing the same cycle twice (`lastCompletedCycleDueDate` -> `409`), and restricts non-managers to schedules assigned to their membership (`403`).
  - `PATCH /api/maintenance/faults/:id` locks `closed` faults (`409`) and requires `status === 'resolved'` before transitioning to `closed` (`409`).
  - `PATCH /api/maintenance/work-orders/:id` blocks `status: 'closed'` for all roles (`403`—requiring supervisor verification via `/verify`), locks `closed`/`cancelled` work orders (`409`), scopes non-manager technicians to their assigned work orders (`403`), and enforces `WORK_ORDER_ALLOWED_TRANSITIONS` (`canTransitionWorkOrderStatus`).
  - `POST /api/maintenance/work-orders/:id/parts` checks work-order org scope (`404` in DB / `403` in mock), technician assignment (`403`), `completed`/`closed`/`cancelled` work-order blocks (`409`), and spare-part org ownership (`404` in DB / `403` in mock), locking rows inside a transaction.
  - `POST /api/maintenance/work-orders/:id/verify` locks `closed`/`cancelled` work orders (`409`), enforces `canTransitionWorkOrderStatus(..., 'closed')` (`pending_verification` or `completed` -> `409` otherwise), and records verifier metadata.
- **Separation of Duties Checks**:
  - **Custody Acknowledgement (`src/server/routes/accountability.ts`)**: `POST /api/accountability/assignments/:id/acknowledge` compares the acting user (`req.authUser.id`) against `assignment.issuingOfficerUserId` so the issuing officer cannot acknowledge handover for another user (`403`); when a separate authorised custody officer records handover on behalf of a custodian, it records `acknowledgementStatus = 'recorded_by_officer'` rather than `'acknowledged'`.
  - **Custody Return (`src/server/routes/accountability.ts`)**: `POST /api/accountability/assignments/:id/return` compares the acting user/membership/email against the assignment's designated custodian (`custodianUserId`, `custodianMembershipId`, `custodianEmail`) so the custodian cannot self-receive their own return (`403`).
  - **Transfer Approval (`src/server/routes/accountability.ts`)**: `POST /api/accountability/transfers/:id/approve` compares `req.authUser.id` against `transfer.requestedByUserId` so the requester cannot approve or reject their own transfer (`403`).
  - **Audit Campaign Approval (`src/server/routes/accountability.ts`)**: `POST /api/accountability/campaigns/:id/approve` compares the acting user/membership against both `campaign.createdByUserId` and `campaign.assignedAuditorMembershipId` so neither the campaign creator nor the assigned auditor can approve/close the campaign (`403`).
  - **Audit Finding Closure (`src/server/routes/accountability.ts`)**: `PATCH /api/accountability/findings/:id` compares `req.authUser.id` against `finding.reportedByUserId` and `finding.resolvedByUserId` so neither the reporter nor the resolver can formally `approved_closed` the finding (`403`).
  - **Fault Report Closure (`src/server/routes/maintenance.ts`)**: `PATCH /api/maintenance/faults/:id` compares `req.authUser.id` against `fault.reportedByUserId` so the reporter cannot self-close their own fault report (`403`).
  - **Work Order Verification (`src/server/routes/maintenance.ts`)**: `POST /api/maintenance/work-orders/:id/verify` compares the acting membership/user against `workOrder.assignedTechnicianMembershipId` (and its linked user) so the assigned technician cannot verify/close their own work order (`403`).
  - **Financial Transaction Approval (`src/server/routes/finance.ts`)**: `defaultFinanceDeps.approveTransaction` compares `actorUserId` against `existing.createdByUserId` so a transaction creator cannot self-approve in PostgreSQL transactions (`403`).
- **Notification Recipient Isolation & Privacy (`src/server/routes/maintenance.ts`, `src/server/routes/accountability.ts`)**:
  - Persisted notifications filter by `organisationId` and either managerial privileges or explicit `recipientUserId` / `recipientRole` match; `PATCH /api/maintenance/notifications/:id/read` prevents cross-role or cross-org read/modify attempts (`404`).
  - User-targeted assignment notifications (`createSchedule`, `updateFault`, `convertFaultToWorkOrder`, `createWorkOrder`, `updateWorkOrder`, assignment/finding notifications) set `recipientRole = null` when a target `recipientUserId` is present rather than broadcasting to the whole role.
- **Actual Database Tables for Custody, Events & Audits (`src/db/schema.ts`)**: Assignment custody history queries `asset_assignments` directly (there is no `assetCustodyHistory` table), alongside `asset_transfers`, `physical_verifications`, `audit_campaigns`, `audit_campaign_items`, `audit_findings`, `asset_events`, and `audit_logs`.

## 5. Financial Integrity & Safe Exports
- **Valuation Lock Enforcement (`src/server/routes/finance.ts`)**: Official book value approval requires `finance:approve`. Once `isLocked === true`, subsequent edits to `asset_financials` are rejected with HTTP `403` until explicitly unlocked. Negative/invalid monetary or numeric inputs are rejected with HTTP `400`.
- **Pure OOXML `.xlsx` Generation (`src/lib/exports.ts`)**: Spreadsheets are constructed directly in TypeScript via UTF-8 XML and CRC-32 ZIP assembly (`buildXlsxBytes`) alongside CSV (`toCsvString`) and PDF (`jspdf` + `jspdf-autotable`), avoiding vulnerable external spreadsheet template parsers.

## 6. Offline Field Storage & Idempotent Batch Sync
- **Token-Free Scoped IndexedDB (`src/lib/offlineDb.ts`)**: Browser IndexedDB stores (`asetra-offline-v1`) isolate cached assets, work orders, structure, and queued operations per `${userId}:${organisationId}` key and never persist Firebase ID tokens or PII credentials.
- **Idempotency, Conflict Detection & Safe Offline Transfers (`src/server/routes/offline.ts`)**:
  - `POST /api/offline/sync` records `operation_id` and `client_base_updated_at` per `organisation_id` in the `offline_sync_operations` table (unique index `offline_sync_org_op_idx`) to return `duplicate` rather than re-applying retried operations, and writes per-operation audit logs inside the same database transaction via `recordAuditLogFn`.
  - Concurrent `work_order_update` syncs compare `clientBaseUpdatedAt` against `work_orders.updated_at` and return `conflict` with the server record rather than silently overwriting newer changes.
  - Offline `work_order_update` rejects `closed`/`cancelled` work orders, blocks `status: 'closed'`, enforces valid state transitions, and rejects negative decimal inputs.
  - Offline `transfer_draft` rejects assets in ineligible statuses (`disposed`, `retired`, `missing`, `stolen`, `in_transit`), rejects same-location drafts, and strictly forces `status = 'pending'`.

## 7. Independent Platform Console, Governance & SSRF Protection
- **Isolated Console & Strict Platform Gating (`src/App.tsx`, `src/components/PlatformConsoleApp.tsx`, `src/server/routes/platform.ts`)**: `/platform`, `/admin`, and `/platform/login` load a dedicated `PlatformConsoleApp` bundle decoupled from `WorkspaceShell`. All `/api/platform/*` endpoints reject `X-Organisation-Id` headers (`403`), enforce `requireAuth`, `requirePlatformSuperAdmin`, and sliding-window rate limits, verify entry through `POST /api/platform/auth/login` (returning generic `403 { error: 'Access denied' }` to non-super-admins), enforce 15-minute `auth_time` re-authentication (`REAUTH_REQUIRED`) on sensitive mutations, and auto-sign-out after 30 minutes of UI inactivity.
- **Organisation Lifecycle, Platform Audit Log & Support Access Mode**: Super admins can create organisations (inviting initial org admins without joining as org members), permanently delete organisations (`DELETE /api/platform/organisations/:id` requiring exact name/slug match and written justification), and must supply a written reason (`>= 5` chars) for suspensions and reactivations. Immutable platform governance records are stored in `platform_audit_logs` (`GET /api/platform/audit-logs`), while **Support Access Mode** (`platform_support_sessions`) provides read-only diagnostic snapshots logged in tenant `audit_logs` as `"Platform support"`.
- **SSRF-Validated Webhook Delivery**: `isSafePublicWebhookUrl` restricts platform webhook URLs to public `http:`/`https:` targets and rejects embedded credentials, loopback addresses, private IPv4/IPv6 ranges, link-local metadata endpoints (`169.254.169.254`), and `.local`/`.internal` hostnames.
- **Quotas & Public Registration Toggle**: Organisation creation honours `allowPublicOrgRegistration`, and `POST /api/assets` / `POST /api/members` enforce configured `maxAssetsLimit` and `maxUsersLimit`.

---

## Automated Test & Schema Verification

The PostgreSQL schema in `src/db/schema.ts` is backed by Drizzle migrations `drizzle/0000_natural_anita_blake.sql` and non-destructive `drizzle/0001_phase35_hardening_and_console.sql` (including `organisation_counters`, `audit_finding_history`, `audit_campaign_item_history`, `platform_audit_logs`, `platform_support_sessions`, check constraints, and partial unique indexes).

All 11 test files under `/tests` pass cleanly (`npm run test`):
- `tests/accountability.test.ts` (`ASETRA Phase 3 Asset Accountability & Audit Management`) — custody assignments, acknowledgements, returns, transfer workflow, audit campaigns, physical verifications, findings, `verificationId` org scoping, scope parameter hygiene, date/status validation, and separation-of-duties checks.
- `tests/auth-invitation.test.ts` (`ASETRA invitation validation & SQL safeguards`, `ASETRA authentication & invitation linking middleware`) — strict fail-closed `checkRevoked = true` token verification (`503` on revocation outages, `401` on expired/revoked/invalid tokens), verified-email binding, and org-scoped invitation claiming.
- `tests/finance.test.ts` (`ASETRA Phase 4: Financial Calculation, Exports & API Security`) — depreciation math, asset health evaluation, CSV/OOXML XLSX export generation, valuation lock `403`, negative decimal `400`, and tenant isolation.
- `tests/maintenance.test.ts` (`ASETRA Phase 2 Maintenance & Repairs Module`) — preventive schedule intervals, schedule/fault/work-order state machines, technician ownership & field guards, spare-part stock concurrency, negative decimal `400`, separation of duties, and notification IDOR isolation.
- `tests/navigation-back.test.ts` (`ASETRA Back Navigation & Role-Safe History Resolution`) — role-safe back history and fallback resolution.
- `tests/offline-sync.test.ts` (`ASETRA Phase 5: Offline Bundle, Idempotent Sync & Conflict Detection`) — tenant-scoped offline bundle, idempotency, conflict flagging, RBAC, and `pending` transfer draft enforcement.
- `tests/org-isolation.test.ts` (`ASETRA SQL join tenant isolation`, `ASETRA multi-organisation API isolation`) — SQL `JOIN`/`WHERE` tenant scoping and cross-organisation FK/header spoofing rejection.
- `tests/phase35-hardening.test.ts` (`ASETRA Phase 3.5 Security, Workflow & Database Hardening`) — technician asset/WO/schedule ownership & allowlists, state transition maps, separation of duties & RBAC, transfer cancellation & location preservation, branch/building/department dependency deletion blocks, atomic org counters, transactional audit rollback across routers (`maintenance`, `api`, `finance`, `offline`), `503` revocation outage, and live PostgreSQL DB constraints.
- `tests/platform-admin.test.ts` (`ASETRA Phase 6: Platform Super Admin, SSRF Guards & Quotas`) — SSRF webhook validation, `/api/platform/*` `403` gating, quotas, suspended-org blocks, atomic sole-owner handover, audited recovery, independent Platform Console login/reauth/rate-limiting, org lifecycle safeguards, `platform_audit_logs`, and read-only Support Access Mode.
- `tests/security-suite.test.ts` (`ASETRA Security Suite: RBAC, Technician Field Guards & Last-Admin Protection`) — 10-role permission baseline, technician asset field allowlists, and concurrent last-admin lock protection.
- `tests/sole-platform-admin-db.test.ts` (`ASETRA Sole Platform Super Administrator: Database & Authorization Enforcement`) — schema constraints, single-owner bootstrap, privilege escalation blocks, and live PostgreSQL constraint verification.

Verbatim `npm run test` summary:
```text
# tests 67
# suites 13
# pass 67
# fail 0
# cancelled 0
# skipped 0
# todo 0
```
