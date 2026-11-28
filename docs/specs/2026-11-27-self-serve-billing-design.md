# Self-Serve Billing Design (One-Time Workspace Credit Packs)

## Context

The starter kit includes a concurrency-safe PostgreSQL workspace credit ledger (`workspace_wallet` / `wallet_entry`), initially funded only via platform admin grants in `/admin/organizations`. This design adds extensible, multi-provider and multi-currency self-serve one-time credit pack purchases without breaking zero-config local development.

## Key Decisions

1. **Multi-Provider Registry (`BILLING_PROVIDERS="" | "mock" | "stripe" | "stripe,..."`)**:
   - Empty / `disabled` (default): Graceful disabled notice in workspace UI; zero secrets required for local boot.
   - `BillingProvider` contract in `apps/api/src/modules/billing/provider.ts` with 1-file adapters in `providers/stripe.ts` and `providers/mock.ts`, registered in `providers/index.ts`.
   - `stripe`: Direct Stripe Checkout Sessions API + constant-time `Stripe-Signature` (`v1` HMAC-SHA256, 300s replay window) verification, `BILLING_STRIPE_CURRENCIES` routing (default `usd,eur`), and provider-side fulfillment integrity verification.
   - `mock`: **Forbidden in `NODE_ENV=production`** (`parseApiEnv`). Supports all currencies (`supportedCurrencies: "*"`) so local dev can test USD, EUR, RUB, etc. through the exact same fulfillment/clawback pipeline.
   - **Adding a regional provider (e.g. YooKassa for RUB):** create `apps/api/src/modules/billing/providers/yookassa.ts` implementing `BillingProvider` (`supportedCurrencies: ["rub"]`, `verifyWebhook({ headers, rawBody })`), add `"yookassa"` to `KNOWN_BILLING_PROVIDERS` in `apps/api/src/env.ts`, and register its factory in `providers/index.ts`. Dynamic webhooks (`POST /api/billing/webhooks/:provider`), catalog filtering, redirect host validation, and checkout routing work automatically.
2. **Database-Backed Multi-Currency Packs & Durable Orders (`0011_billing_packs_and_orders.sql`)**:
   - `billing_pack`: Credit bundle definition (`slug`, `name`, `description`, `credits`, `active`, `sort_order`), managed by platform admins in `/admin/billing` (3 starter packs seeded idempotently in `packages/db/src/seed.ts`).
   - `billing_pack_price`: Per-currency local pricing (`pack_id`, `currency`, `amount_minor`, `provider_price_ids` JSONB), unique per `(pack_id, currency)` with `amount_minor > 0`. Avoids fragile FX conversion and works seamlessly with 0-, 2-, and 3-decimal currencies.
   - `billing_order`: Immutable snapshots of pack pricing (`amount_minor`, `currency`), `provider` (plain `text`, no DB enum lock-in), and workspace name, surviving org/user deletion (`ON DELETE SET NULL`) for accounting & dispute evidence. Enforces `clawed_back_credits + unrecovered_shortfall_credits = refunded_credits` via PostgreSQL `CHECK` constraint.
3. **RBAC & Security Boundaries**:
   - Added `billing: ["read", "manage"]` to `@workspace/shared/permissions` (`owner` and `admin` by default; assignable in custom dynamic roles).
   - `POST /api/billing/checkout` enforces `billing:manage`, `requireNonImpersonatedSession`, `requireTrustedOrigin`, `requireJsonContentType`, and UUID `Idempotency-Key`.
   - `POST /api/billing/webhooks/:provider` authenticates strictly via each provider's raw-body cryptographic signature check and IP rate limiting.
4. **Atomic Fulfillment, Refund/Dispute Clawbacks & Notifications**:
   - Fulfillment credits `workspace_wallet` (`kind: "purchase"`, `operation_key: "purchase:<orderId>"`) inside the same `FOR UPDATE` transaction as updating `billing_order`, writes an immutable `audit_log` entry, and enqueues a receipt notification via the existing `notification` queue.
   - Refunds and disputes deduct `min(wallet.balance, deltaCredits)` (`kind: "refund_clawback"`, keeping `balance >= 0`), record any gap in `unrecovered_shortfall_credits`, and write an `audit_log` alert visible in `/admin/billing`.
5. **Progressive Workspace Checkout UX**:
   - Single-currency / single-provider setups render a clean pack grid with zero extra controls; when multiple currencies or providers are active, `/settings/workspace/billing` automatically shows currency and payment-method toggles.
   - Returning to `/settings/workspace/billing?checkout=success&orderId=...` polls `GET /api/billing/orders/:orderId` every 2s for up to 20s until the webhook settles the order, automatically runs a one-shot provider-backed fallback sync (`POST /api/billing/orders/:orderId/sync`) after 3s if still `pending`, wires manual refresh / pending history checks to provider sync, and invalidates wallet and order caches on any terminal state change.
