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

## 2026-11-29 — Enterprise Postgres-Native Hybrid RAG

### D2. Drizzle-Owned Hybrid RAG Index, Async Two-Stage Ingestion & Pluggable LLM Reranker
- **Context:** Workspace document search previously ran synchronously during HTTP requests (256 KB / 48-chunk cap), stored dense-only embeddings inside Mastra's opaque `mastra.workspace_knowledge` `PgVector` table without relational FKs or lexical search, risked orphaned vectors on delete, went stale on file renames, and lacked reranking or retrieval evals. Meanwhile, the Gemini Developer API (`GOOGLE_GENERATIVE_AI_API_KEY`) does not expose a native cross-encoder reranker (Google's `semantic-ranker-*` models live on Vertex AI / GCP).
- **Decision:**
  - Move workspace document RAG out of Mastra `PgVector` into Drizzle-owned tables in `public` (`knowledge_documents`, `knowledge_chunks` in `packages/db/src/schema/knowledge.ts`, migration `0012_enterprise_rag.sql`) with `halfvec(768)` HNSW (`m=16, ef_construction=64`), generated `tsvector` GIN (`simple` config with stop-word-stripped OR term matching for natural questions + exact identifiers), and `ON DELETE CASCADE` FKs to `uploads` and `organization`. Neighbor context expansion reads surrounding chunks (`chunkIndex ± N`) directly from `knowledge_chunks` instead of duplicating full text in a third sections table. Keep `@mastra/pg` `PgVector` strictly for Mastra conversation memory (`mastra` schema).
  - Run hybrid dense (`RETRIEVAL_QUERY` / `RETRIEVAL_DOCUMENT` task types) + lexical `tsvector` search fused via Reciprocal Rank Fusion (RRF) in a single parameterized SQL CTE (`packages/ai-core/src/mastra/rag/retrieve.ts`), pre-filtering tenant, `committed`, `deleted_at IS NULL`, folder, and file IDs in SQL.
  - Split ingestion into two stages (`apps/api/src/modules/knowledge/{extract,queue,sweeper,reindex}.ts` + `apps/worker/src/processors/knowledge-index/`): post-response S3 extraction in `apps/api` (storing `extracted_text` for S3-free reindexes) followed by BullMQ/inline chunking, optional Contextual Retrieval (`RAG_CONFIG.contextualChunks`), and batched embedding in `apps/worker`. Soft-deleting a file or folder hard-deletes `knowledge_documents` in the same transaction (`packages/api-core/src/modules/storage/repository.ts`).
  - Move `unpdf` into `@workspace/ai-core` (`packages/ai-core/src/mastra/rag/parsers.ts`) as an approved parsing dependency alongside Mastra/Zod/Drizzle.
  - Use `@mastra/rag` (`MDocument` for structure-aware markdown/JSON/recursive chunking and optional `SummaryExtractor` contextualization, plus `@mastra/rag`'s `rerank()`) behind a thin `RagReranker` interface (`packages/ai-core/src/mastra/rag/rerank.ts`). Default `RAG_CONFIG.rerankDriver` to `none` (pure hybrid dense+lexical RRF).
  - Apply Mastra context-engineering controls on RAG tools: `toModelOutput` formats passages into compact XML-delimited `<document>` / `<document_section>` blocks for the model while keeping structured JSON intact for UI citations, and Mastra's native `ToolCallFilter` (`packages/ai-core/src/mastra/processors/guardrails.ts`) strips prior-turn RAG tool payloads from model prompts without mutating stored memory or UI history.
- **Why:** Preserves single-database portability across Docker Compose, Neon, Supabase, RDS, and Cloud SQL with ACID tenant erasure, leverages first-party `@mastra/rag` primitives, and requires zero extra vendor API keys to boot. Do not move workspace RAG back into Mastra `PgVector`.

## 2026-12-04 — Template Reusability & Backend Core Boundary

### D3. Extract Reusable SaaS Platform Modules to `@workspace/api-core`
- **Context:** This starter is intended to back multiple downstream projects via Git upstream merges. Keeping commodity SaaS foundation modules (`auth`, `organization`, `storage`, `email`, `notification`, `wallet`, `billing`, `admin`, `health`, middleware, Redis/audit plumbing) mixed directly in `apps/api` alongside project-specific routes and AI runtime code made upstream template updates harder to isolate and coupled core storage/org lifecycle code directly to `modules/ai/runtime.ts`.
- **Decision:**
  - Extract reusable SaaS foundation modules, middleware, core env validation (`parseCoreApiEnv` in `packages/api-core/src/env.ts`), and `createCoreApiApp()` (`packages/api-core/src/core-app.ts`) into `packages/api-core` (`@workspace/api-core`).
  - Decouple `@workspace/api-core` from `@workspace/ai-core` via idempotent hook registries in `packages/api-core/src/lib/hooks.ts` (`registerTenantCleanupHook`, `registerKnowledgeIndexer`), wired at startup by `apps/api/src/modules/ai/register.ts`.
  - Keep `apps/api` thin and project-owned: `apps/api/src/app.ts` chains project/AI routes onto `createCoreApiApp()` and exports the full `AppType` via `@workspace/api/hc`; `apps/api/src/env.ts` extends `parseCoreApiEnv()` with AI/Mastra settings.
- **Why:** Downstream projects can treat `packages/api-core` as read-only upstream starter code and add custom modules/env vars in `apps/api`, minimizing Git merge conflicts while keeping `@workspace/api-core` free of AI dependencies and reusable by future services (such as `apps/worker`). Never import `@workspace/api-core` runtime code into `apps/web`, and never import `@workspace/ai-core` into `packages/api-core`.

## 2026-12-06 — Standalone Backoffice & Shared Frontend Core

### D4. Extract Standalone `apps/admin`, Shared `@workspace/web-core`, Dedicated `ADMIN_ORIGIN`, & Drop Impersonation
- **Context:** Mounting the platform backoffice inside `apps/web/src/app/admin` coupled operator UI and hooks to the public customer-facing web app, shared a single origin and cookie jar between customer sessions and platform administrator sessions, proxied `/api/admin/*` through `apps/web`, and forced admin deployment alongside public marketing/tenant routes.
- **Decision:**
  - Extract the platform backoffice into a standalone Next.js 16 app at `apps/admin` (`@workspace/admin`, port `3003`, `docker/Dockerfile.admin`, English-only LTR, `noindex, nofollow`) with its own origin, host-only cookies (no `crossSubDomainCookies`), standalone `/sign-in` (email/password + 2FA + forgot-password OTP; no sign-up or Google OAuth), and operator `/security` self-service page.
  - Extract shared Next.js/Hono/Better Auth/React Query plumbing, filtered runtime API proxy (`createApiProxyHandler`), CSP/security headers, formatters, session-device parser, billing status metadata, and shared shell chrome into `packages/web-core` (`@workspace/web-core`), keeping `@workspace/ui` purely visual (adding `BrandMark`, `palettes.css`, `theme-palettes.ts`) and `@workspace/shared` pure/Node-safe.
  - Enforce the `/api/admin/*` boundary in-app: `apps/web/src/app/api/[...path]/route.ts` blocks `/api/admin`, `apps/admin/src/app/api/[...path]/route.ts` allowlists only `/api/{admin,auth,health}`, and `packages/api-core` adds `ADMIN_ORIGIN` (`env.ADMIN_ORIGINS`) enforced by path-scoped CORS in `packages/api-core/src/http/app.ts` and by `requireTrustedAdminOrigin` on `createAdminRouter()` in `packages/api-core/src/http/routers.ts`.
  - Remove user impersonation completely from the UI (`UserDetailDialog`, `ImpersonationBanner`, AI/billing notices) and block all Better Auth `/api/auth/admin/*` endpoints with `403` in `packages/api-core/src/modules/auth/route.ts`, while keeping Better Auth's `admin()` plugin and lightweight in-memory `session.impersonatedBy` guards as defense-in-depth.
- **Why:** Establishes clean frontend package boundaries mirroring `D3`, prevents an `apps/web` compromise or public exposure from touching admin cookies or `/api/admin/*`, lets `apps/admin` sit behind a VPN/Zero Trust gate independently, and eliminates cross-origin cookie/impersonation complexity. Do not re-introduce `/admin` routes/links or `/api/admin` proxying into `apps/web`, do not enable `crossSubDomainCookies`, and do not import Next.js/Hono/Better Auth into `@workspace/ui`.

