# Architecture Decisions Log (`DECISIONS.md`)

Lightweight ADR log for **major architectural or stack changes only** — so future engineers and AI sessions know *why* a core pattern exists and what was deliberately rejected.

**Log here only when:**
- Replacing or dropping a core framework, database, queue, auth, or AI orchestration pattern
- Introducing a non-obvious architectural boundary or "do not undo" constraint
- Recording major AI evaluation or cost baselines

**Skip** routine features, UI changes, refactors, and normal bug fixes (use git commits for those).

```markdown
## YYYY-MM-DD — <Area>

### D1. <Short title>
- **Context:** Why the default or earlier approach didn't fit.
- **Decision:** What was chosen or replaced (cite key paths/symbols).
- **Why:** Trade-off and what not to re-introduce.
```

## 2026-11-19 — Architecture Simplification & Starter Portability

### D1. Leaf `@workspace/shared`, Native Better Auth RBAC, Progressive Drivers & Web Env Isolation
- **Context:** `apps/web`, `apps/worker`, and `packages/db` imported runtime modules via `@workspace/api/*` subpaths; Better Auth's built-in `dynamicAccessControl` was disabled and reimplemented in `apps/api/src/modules/roles/` alongside phantom RBAC resources; Next.js `rewrites()` baked `INTERNAL_API_URL` at build time with a 30s proxy timeout; `apps/web/.env` symlinked to root `.env`; and local uploads failed when MinIO/S3 creds were absent.
- **Decision:**
  - Extract pure contracts to `packages/shared` (`@workspace/shared/{config,logger,network,permissions,queues,storage}` with `"default"` exports for Node `drizzle-kit` compatibility), leaving `@workspace/api/hc` as type-only `AppType`.
  - Use Better Auth native `organization({ ac, roles, dynamicAccessControl: { enabled: true } })`, Drizzle `organizationRole` (`packages/db/src/schema/organization.ts`), `auth.api.hasPermission` (`apps/api/src/middleware/org-permission.ts`), and `authClient.organization.*` (`apps/web/src/lib/organization-hooks.ts`), removing `apps/api/src/modules/roles/` while keeping `audit_log` + `auditMiddleware` for backoffice auditing.
  - Replace build-time `rewrites()` with a runtime streaming handler at `apps/web/src/app/api/[...path]/route.ts`, isolate web env vars into standalone `apps/web/.env`, and add `QUEUE_DRIVER=redis|inline` (`apps/api/src/modules/email/queue.ts`).
- **Why:** Eliminates circular/server-secret leaks into `.next/standalone`, removes duplicated custom RBAC glue, keeps SSR/SSE streaming resilient, and lets developers boot Web + API without MinIO. Do not re-introduce `@workspace/api/*` runtime subpaths, `apps/web/.env` root symlinks, or Next.js config `rewrites()` for `/api/*`.

## 2026-12-04 — Template Reusability & Backend Core Boundary

### D2. Extract Reusable SaaS Platform Modules to `@workspace/api-core`
- **Context:** This starter is intended to back multiple downstream projects via Git upstream merges. Keeping commodity SaaS foundation modules (`auth`, `organization`, `storage`, `email`, `notification`, `wallet`, `billing`, `admin`, `health`, middleware, Redis/audit plumbing) mixed directly in `apps/api` alongside project-specific routes and AI runtime code made upstream template updates harder to isolate and coupled core storage/org lifecycle code directly to `modules/ai/runtime.ts`.
- **Decision:**
  - Extract reusable SaaS foundation modules, middleware, core env validation (`parseCoreApiEnv` in `packages/api-core/src/env.ts`), and `createCoreApiApp()` (`packages/api-core/src/core-app.ts`) into `packages/api-core` (`@workspace/api-core`).
  - Decouple `@workspace/api-core` from `@workspace/ai-core` via idempotent hook registries in `packages/api-core/src/lib/hooks.ts` (`registerTenantCleanupHook`, `registerKnowledgeIndexer`), wired at startup by `apps/api/src/modules/ai/register.ts`.
  - Keep `apps/api` thin and project-owned: `apps/api/src/app.ts` chains project/AI routes onto `createCoreApiApp()` and exports the full `AppType` via `@workspace/api/hc`; `apps/api/src/env.ts` extends `parseCoreApiEnv()` with AI/Mastra settings.
- **Why:** Downstream projects can treat `packages/api-core` as read-only upstream starter code and add custom modules/env vars in `apps/api`, minimizing Git merge conflicts while keeping `@workspace/api-core` free of AI dependencies and reusable by future services (such as `apps/worker`). Never import `@workspace/api-core` runtime code into `apps/web`, and never import `@workspace/ai-core` into `packages/api-core`.

