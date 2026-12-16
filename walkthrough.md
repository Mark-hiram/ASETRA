# ASETRA Subscription, Quota & Manual Billing Architecture

## Overview

ASETRA implements multi-tenant subscription governance, hard resource quota enforcement, photo/attachment storage metering, lifecycle grace/read-only protection, and manual billing/invoicing without any third-party online payment gateway connected yet.

---

## 1. Subscription Plans & Default Quotas

Plan definitions live centrally in `src/shared/asetra.ts` (`SUBSCRIPTION_PLAN_CATALOG`) and are seeded automatically into the `subscription_plans` PostgreSQL table:

| Plan | Monthly Price | Annual Price | Users | Assets | Branches | Attachment Storage |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| **Starter** | $49 / mo | $490 / yr | 10 | 500 | 1 | 50 MB |
| **Professional** | $149 / mo | $1,490 / yr | 100 | 10,000 | 15 | 500 MB |
| **Enterprise** | $399 / mo | $3,990 / yr | Unlimited | Unlimited | Unlimited | 5 GB |

Platform Super Admins can also apply custom per-organisation limit overrides (`custom_max_users`, `custom_max_assets`, `custom_max_branches`, `custom_max_storage_bytes`) in `organisation_subscriptions`.

---

## 2. Hard Quota Enforcement & Storage Metering

All quota checks execute inside database transactions using row-level `FOR UPDATE` locking on the organisation subscription row so concurrent requests cannot race past limits:

- **Users (`src/server/routes/api.ts`)**: Counts both active and pending invited memberships (`status IN ('active', 'invited')`) before issuing invitations or activating new members.
- **Branches (`src/server/routes/api.ts`)**: Enforced atomically on `POST /api/branches`.
- **Assets (`src/server/routes/api.ts`)**: Enforced atomically on `POST /api/assets`.
- **Attachment Storage (`src/server/billing/subscriptions.ts`)**:
  - Measures live data URLs and stored attachment payload bytes across assets, fault reports, work orders, physical verifications, audit findings, and offline sync photo payloads.
  - Enforced via `assertSubscriptionAttachmentQuotaInTx` across asset creation/updates, fault reports, work orders, verification uploads, findings, and offline batch sync (`POST /api/offline/sync`).
  - Returns HTTP `403` with `code: 'SUBSCRIPTION_LIMIT_REACHED'` and detailed usage/limit metadata.

---

## 3. Non-Destructive Downgrade Grace & Read-Only Mode

ASETRA never deletes tenant data when a trial expires, a subscription is downgraded below current usage, or grace expires:

- **Trial -> Grace (`grace`)**: When a trial period lapses (`trial_ends_at`), the lifecycle job transitions the subscription into a **7-day grace window** (`grace_ends_at`). Writes remain temporarily permitted while warning banners and admin notifications highlight the countdown.
- **Over-Limit Downgrade**: If an organisation switches to a lower tier while already above that tier's asset/user/branch/storage limits, existing records remain intact and visible, while **new creations** of the over-limit resource are blocked (`SUBSCRIPTION_LIMIT_REACHED`) until usage is reduced or the plan is upgraded.
- **Grace Expired / Subscription Suspended (`suspended`)**:
  - Transitions the workspace into **Read-Only Mode** (`SUBSCRIPTION_WRITE_LOCKED`, HTTP `403`).
  - All `GET` endpoints (dashboards, asset register, maintenance history, financial depreciation, CSV/report exports, and `/api/billing/*`) remain fully accessible.
  - Submitting a plan upgrade request (`POST /api/billing/upgrade-requests`) remains permitted even while read-only so Organisation Admins can request reactivation.

---

## 4. Manual Billing & Approval Workflow (No Online Payment Gateway)

Because no online payment provider is connected yet:

1. **Organisation Admin (`org:update`)**:
   - Opens **Subscription & Billing** (`/api/billing/summary`) to inspect real-time Users, Assets, Branches, and Attachment Storage meters, plan tiers, upgrade request history, manual invoices, and printable offline receipts.
   - Submits a plan change/upgrade request via `POST /api/billing/upgrade-requests` (notes & billing cycle only — zero card, mobile money, or payment secret fields).
2. **Platform Super Admin (`/api/platform/billing/*`)**:
   - Reviews pending upgrade requests in **Subscription & Plan Management** -> **Upgrade Requests Inbox** (`POST /api/platform/billing/upgrade-requests/:id/resolve`) and must supply a written reason with recent Google re-authentication (`requireRecentPlatformAuth`).
   - Can override plan tier, status (`trial | active | grace | suspended`), billing cycle, trial/period/grace dates, and custom quotas (`PATCH /api/platform/billing/organisations/:id`).
   - Issues sequential manual invoices (`INV-YYYY-XXXX`) via `POST /api/platform/billing/invoices` and marks them `recorded_paid` or `void` via `PATCH /api/platform/billing/invoices/:id`.

---

## 5. Notifications & Lifecycle Job

- **Automated Checks (`runSubscriptionLifecycleJob` in `src/server/billing/subscriptions.ts`)**:
  - Sends deduplicated notifications to `organisation_admin` users when:
    - Trial has **7 days**, **3 days**, or **1 day** remaining.
    - Trial expires and **grace period** begins.
    - Grace period expires and **read-only suspension** takes effect.
    - Any resource reaches **80%** or **100%** of its limit.
  - Platform Super Admin actions (plan updates, upgrade approval/decline, manual invoice creation) also emit organisation admin notifications linked (`entityType: 'subscription'`) directly to **Subscription & Billing**.
- **Execution**:
  - Runs automatically on a safe non-blocking 6-hour timer in `server.ts`.
  - Can also be triggered on demand from **Platform Console -> Background Jobs -> Run Subscription Lifecycle Check** (`POST /api/platform/jobs/run` with `jobType: 'subscription_lifecycle'`).

---

## 6. Connecting a Payment Provider Later

`src/server/billing/paymentProvider.ts` defines the `BillingPaymentProvider` interface (`createCheckoutSession`, `verifyWebhookEvent`, `isOnlineProviderConnected`) currently implemented by `ManualOfflinePaymentProvider`.

To enable automated online billing in the future:
1. Create a new class implementing `BillingPaymentProvider` (e.g., for your chosen gateway SDK stored securely via server-side environment variables).
2. Return it from `getActiveBillingPaymentProvider()`.
3. Mount a verified server-side webhook route that delegates signature verification to `verifyWebhookEvent()` and calls `updatePlatformOrganisationSubscription` + `createManualSubscriptionInvoice` inside a single DB transaction.

No quota enforcement, lifecycle job, read-only guard, or invoice schema changes are required when upgrading from manual billing to an online provider.
