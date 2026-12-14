---
paths:
  - "apps/api/**"
  - "packages/api-core/**"
---

# API Security, Tenancy & Architecture Rules

## 3-Scope Auth Boundary
Every route in `apps/api/src/modules/` must match exactly one scope:
- **Account** (`/api/notifications/*`, user-owned account endpoints): `authMiddleware` only. Never trust a client-supplied `userId`.
- **Tenant** (`/api/{organizations,storage,ai,wallet,billing}/*`): `authMiddleware` + `tenantBoundaryMiddleware` + `hasOrgPermission(...)`.
- **Backoffice** (`/api/admin/*`): `authMiddleware` + `platformAdminMiddleware`. Always check `user.role`, **never** `member.role`.

## Route Composition & Sub-Routers
- Build every top-level feature module router with a scoped factory (`createPublicRouter`, `createAccountRouter`, `createTenantRouter`, `createAdminRouter`) from `@workspace/api-core`.
- When splitting a module into multiple route groups, create **file-private** `new Hono<ActorEnv<AccountActor>>()` or `new Hono<ActorEnv<TenantActor>>()` sub-routers and mount them via `.route(prefix, subRouter)` under the module's scoped parent router.
- **Never export** an `ActorEnv` sub-router — it assumes the parent router's middleware populated `c.var.actor` at runtime.
- **Do not** use router-chaining helper functions (e.g. `addXxxRoutes(router, ...)`) to split routes.

## Tenant Data Isolation
- Read the active organization strictly from the verified server session via `requireActiveOrgId(c)` or `getActiveOrgContext(c)` (`apps/api/src/lib/tenant.ts`).
- Scope every tenant Drizzle query with `scopedWhere(table, orgId)`, `withOrg(table, orgId, ...)`, or `withActiveOrg(table, orgId, ...)` for soft-deletable tables.
- Never trust `organizationId` from request params, query strings, or headers without `tenantBoundaryMiddleware` verifying it against the session's `activeOrganizationId`.

## RBAC & Auditing
- Delegate workspace permission checks to Better Auth via `hasOrgPermission` (`apps/api/src/middleware/org-permission.ts`), which calls `auth.api.hasPermission` with per-request Hono context caching.
- Define new resources/actions in `packages/shared/src/permissions.ts` (`statements`, `ac`, `roles`) — never build parallel role tables.
- Mount `auditMiddleware` (`apps/api/src/middleware/audit.ts`) for sensitive mutations and backoffice reads.

## Storage, Queues & Errors
- Keep object storage private. Reject `image/svg+xml` uploads to prevent stored XSS. Browser presigned PUTs require `If-None-Match: *` and commit-time `HeadObject` size/MIME verification.
- Respect `QUEUE_DRIVER=redis|inline` when enqueueing BullMQ jobs so local dev works without `apps/worker` when set to `inline`.
- Validate all untrusted inputs with Zod and throw typed `AppError` subclasses (`apps/api/src/lib/errors.ts`). Never swallow errors silently.
- Export only type-only RPC contracts via `@workspace/api/hc` (`AppType`). Never add runtime subpath exports to `apps/api/package.json`.
