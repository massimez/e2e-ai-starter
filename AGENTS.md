# Repository & Engineering Guidelines

## Project Structure & Module Organization

This is a Bun workspaces monorepo using Turborepo:
- `packages/shared`: Leaf shared package (`@workspace/shared`) with pure subpath exports (`config`, `logger`, `network`, `permissions`, `queues`, `storage`) using `"default"` export conditions for both Bun and Node tooling (`drizzle-kit`). Contains `APP_CONFIG`, Pino logger/redaction, SSRF IP checks, Better Auth RBAC `ac`/`roles`/`statements`, BullMQ queue schemas, and storage allowlists.
- `packages/api-core`: Reusable SaaS backend core (`@workspace/api-core`) containing Better Auth configuration (`organization` + native `dynamicAccessControl`), `hasOrgPermission` (`auth.api.hasPermission`), tenant isolation middleware (`query`, `param`, `x-organization-id`), `auditMiddleware` (`audit_log`), core Hono app factory (`createCoreApiApp`), composable core env validation (`@workspace/api-core/env`), hook seams (`@workspace/api-core/hooks`), and platform modules (`health`, `auth`, `organization`, `storage`, `email`, `notification`, `wallet`, `billing`, `admin`). Zero dependency on `@workspace/ai-core`.
- `apps/api`: Thin project-owned Hono API service running natively on Bun (Port 3001). Composes `createCoreApiApp()` from `@workspace/api-core`, wires AI lifecycle/RAG hooks (`registerAiCoreHooks()`), extends core env with AI/Mastra settings, mounts project/AI routes (`/api/ai/*`), and exposes type-only RPC via `@workspace/api/hc`.
- `apps/web`: Next.js 16 App Router customer web application (Port 3000) with Tailwind CSS v4, React 19, `src/proxy.ts` optimistic session routing guard (`["/dashboard/:path*", "/settings/:path*", "/onboarding"]`), runtime streaming `/api/[...path]` proxy (blocking `/api/admin`), isolated `apps/web/.env` configuration (no backend secrets), React Query organization hooks in `src/lib/`, `SiteFooter`, and `/dashboard/ai` streaming chat UI using `@ai-sdk/react`. Zero platform admin routes or links.
- `apps/admin`: Standalone Next.js 16 App Router Platform Backoffice application (Port 3003, English-only LTR, `noindex, nofollow`, `docker/Dockerfile.admin`) with isolated host-only cookies, dedicated `/sign-in` (email/password + 2FA + forgot-password OTP; no sign-up or Google OAuth), operator `/security` page, server-enforced `isActivePlatformAdmin()` guard, and runtime `/api/[...path]` proxy restricted to `/api/{admin,auth,health}`.
- `packages/web-core`: Shared Next.js frontend core (`@workspace/web-core`) consumed by `apps/web` and `apps/admin`, containing the typed Hono RPC client (`api-client`), Better Auth browser/server helpers (`auth-client`, `auth-server`), filtered runtime `/api/[...path]` proxy factory (`api-proxy`), CSP/security headers (`security`), `QueryProvider`/`ThemeProvider` (`providers`), formatters, session-device parser, billing status metadata, and shared shell chrome (`AppHeader`, `DashboardTile`, `ThemeToggle`).
- `apps/worker`: Standalone BullMQ worker process (Port 3002 health probe server) processing `email` and `notification` queues (in-app, Resend/dev-preview email, Web Push via `web-push`).
- `packages/ai-core`: Mastra AI core workspace (`@workspace/ai-core`) containing `workspace-assistant` (`AI_PROVIDERS` registry), tenant-scoped `RequestContext` tools backed by `@workspace/db`, Drizzle-owned Postgres hybrid RAG (`knowledge_documents`, `knowledge_chunks` with `halfvec` HNSW + `tsvector` GIN + RRF + pluggable `RagReranker` + structure-aware/contextual chunking), `@mastra/pg` (`PostgresStore` + `PgVector`) isolated in `MASTRA_DB_SCHEMA` (`mastra`) for agent memory, `workspace-brief` workflow, and browser-safe contracts (`@workspace/ai-core/contracts`).
- `packages/db`: Drizzle ORM schema (`schemaFilter: ["public"]`) split into `src/schema/core/` (starter tables), `src/schema/custom/` (project-owned tables), `src/schema/knowledge.ts`, and `src/schema/helpers/`, plus SQL migrations (with `pgvector`), connection pool with HMR caching and graceful shutdown, and seed script (`seed.ts` + `seed-custom.ts`).
- `packages/ui`: Shared React components, auth modal/form flows, notification center, organization switcher, and brand icons.
- `.agents/rules`: Path-scoped workspace rules (symlinked into `.claude/rules`) for `apps/api`, `apps/web`, `packages/ai-core`, `packages/db`, and `packages/shared`.
- `.agents/skills`: Specialized agent skills for architecture, security, design, and Next.js best practices.
- `docs/starter`: Upstream starter-kit documentation (starter ADRs in `docs/starter/DECISIONS.md`, starter specs, compliance baseline, and starter `TODO.md`), kept separate from child-project docs.
- `docs/solutions`: Seeded troubleshooting notes and known gotchas (`docs/solutions/README.md`) — check before debugging recurring stack issues.
- `docs/specs`: Optional short design specs (`YYYY-MM-DD-<feature>-design.md`) for major or radical project changes.
- `docs/DECISIONS.md`: Lightweight log of project-specific major architectural changes and replaced core tools (`P1`, `P2`, ...).

## Build, Test, and Development Commands

- `bun install`: Install workspace dependencies.
- `bun run dev`: Run Web, Admin, API, and Worker concurrently via Turborepo.
- `bun run dev:ai`: Run Mastra Studio (`mastra dev`) for `@workspace/ai-core`.
- `bun run dev:web` / `dev:admin` / `dev:api` / `dev:worker`: Run individual services.
- `bun run build`: Build all workspaces.
- `bun run check`: Run Ultracite/Biome quality checks across all files.
- `bun run fix`: Apply automatic Ultracite/Biome code and formatting fixes.
- `bun run check-types`: Run TypeScript checks across workspaces.
- `bun run test`: Run Bun test suite.
- `bun run db:push` / `db:generate` / `db:migrate` / `db:seed` / `db:studio`: Manage PostgreSQL schema & seed data.

## Coding Standards (Ultracite / Biome & TypeScript)

- **Formatting & Linting**: Biome via Ultracite with **tabs** and **double quotes**. Always run `bun run fix`, `bun run check`, and `bun run check-types` before finishing tasks.
- **TypeScript Strictness**: Strict mode enabled (`noUncheckedIndexedAccess`, `verbatimModuleSyntax`). Prefer `unknown` over `any`, const assertions (`as const`) for literal tables, and type narrowing over assertions.
- **Code Style**: Use `const` by default, `let` only when reassigned, never `var`. Prefer `for...of` over `.forEach()`, template literals, optional chaining (`?.`), nullish coalescing (`??`), and early returns to keep nesting shallow.
- **React & Next.js**: Keep Server and Client boundaries clear. Pass `ref` directly in React 19 (no `forwardRef`). Call hooks unconditionally at the top level with exhaustive dependencies. Use semantic HTML (`<button type="button">`, `<dialog>`), explicit labels, keyboard navigation, and ARIA attributes.
- In `apps/web` and `packages/ui`, use Tailwind logical utilities (`ms-*`, `me-*`, `ps-*`, `pe-*`, `inset-s-*`, `inset-e-*`, `text-start`, `text-end`) for styles that follow reading direction. Use physical left/right utilities for intentionally fixed positions. Use `rtl:` to mirror direction-dependent icons such as back arrows, and pass the active `dir` to components with direction-aware keyboard navigation.
- **Error Handling**: Never swallow errors silently. Catch, log with context, and rethrow or return typed error responses.
- **Naming Conventions**: Prefer kebab-case filenames (`auth-client.ts`, `sign-in.tsx`), PascalCase React components, and `useXxx` hooks.
- **Security & Data Rules**:
  - Enforce a 3-scope auth boundary: **Account** (`/settings/account/*`, `/api/notifications/*` → `authMiddleware`), **Tenant** (`/dashboard/*`, `/settings/workspace/*`, `/api/{organizations,storage,ai}/*` → `authMiddleware` + `tenantBoundaryMiddleware` + `hasOrgPermission`), and **Backoffice** (standalone `apps/admin` on its own origin with `ADMIN_ORIGIN` + `/api/admin/*` → `authMiddleware` + `platformAdminMiddleware` + `requireTrustedAdminOrigin` via `user.role`, never `member.role`). Direct Better Auth `/api/auth/admin/*` routes (including impersonation) are disabled (`403`). Validate all untrusted inputs and env schemas with Zod.
  - Keep object storage private (no SVG uploads), infer Drizzle row types via `typeof table.$inferSelect`, and populate Mastra `RequestContext` + `${organizationId}:${userId}` memory `resourceId` strictly server-side.
  - Declare every package dependency explicitly in its workspace `package.json` (`bunfig.toml` uses `linker = "isolated"`).
- **Package Boundaries**:
  - `packages/api-core` owns reusable SaaS persistence, Better Auth configuration, object storage, wallet/billing, admin backoffice, middleware, and BullMQ job enqueueing; `apps/api` composes `@workspace/api-core` with project-specific routes, env extensions, and AI runtime wiring.
  - `apps/web` and `apps/admin` read only app-scoped variables from their own `.env` files and forward `/api/*` via `@workspace/web-core/api-proxy` (`apps/web` blocks `/api/admin`; `apps/admin` allowlists `/api/{admin,auth,health}`).
  - Shared pure contracts live in `@workspace/shared/*`, pure visual primitives live in `@workspace/ui/*`, and shared Next.js/API/Auth plumbing lives in `@workspace/web-core/*` — never import runtime code from `@workspace/api` or `@workspace/api-core` into frontend packages/apps.
  - `@workspace/ai-core` depends only on Mastra, AI SDK, Zod, Drizzle, `unpdf`, and `@workspace/db` — never `@workspace/api` or `@workspace/api-core`.
- **Template & Downstream Sync**:
  - Keep project branding in `packages/shared/src/config/brand.ts` (`BRAND_CONFIG`) so `packages/shared/src/config/config.ts` stays clean across upstream merges.
  - In child projects derived from this template, place product-specific features in new module/schema/processor files (`apps/api/src/modules/<feature>/`, `packages/db/src/schema/custom/<feature>.ts`, `packages/db/src/seed-custom.ts`, `packages/shared/src/security/permissions-custom.ts`, `packages/shared/src/queues/queues-custom.ts`, `apps/worker/src/processors/custom.ts`) and keep project docs in `docs/` (`docs/starter/` is upstream starter-owned).
  - When shipping a shareable feature in the template, keep it self-contained, update `CHANGELOG.md` with env/migration upgrade notes, and avoid repo-wide renames in child projects.

## Architecture Decisions Rule (Major Changes Only)

Skip `docs/DECISIONS.md` (and `docs/starter/DECISIONS.md` when maintaining the starter) for routine features, UI edits, and normal bug fixes. Append a short entry **only** for major architectural pivots, replaced core tools/abstractions, non-obvious "do not undo" constraints, or major AI eval baselines — with **Context**, **Decision**, and **Why** citing exact file paths and symbol names.

## Project-Specific Guidelines

Keep child-project rules and domain-specific agent instructions in `docs/AGENTS.md` rather than editing this file directly.
