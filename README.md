# e2e-ai-starter

> **Production Multi-Tenant AI SaaS Monorepo, Guarded for Coding Agents**: Next.js 16 App Router · Hono API on Bun · BullMQ Worker · Mastra AI & Hybrid Postgres RAG · Stripe Credit Ledger · Better Auth Dynamic RBAC · ISO 27001-Aligned Audit & Data Lifecycle

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.0.2-blue.svg)](https://www.typescriptlang.org/)
[![Next.js](https://img.shields.io/badge/Next.js-16-black.svg)](https://nextjs.org/)
[![Bun](https://img.shields.io/badge/Bun-1.4+-fbf0df.svg)](https://bun.sh/)
[![Hono](https://img.shields.io/badge/Hono-API-e36002.svg)](https://hono.dev/)
[![Mastra AI](https://img.shields.io/badge/Mastra-AI%20Agents-purple.svg)](https://mastra.ai/)
[![Better Auth](https://img.shields.io/badge/Better%20Auth-Multi--Tenant-red.svg)](https://better-auth.com/)

A TypeScript Turborepo monorepo built for teams shipping **multi-tenant B2B AI workspaces** — pairing a dedicated **Hono API on Bun**, **BullMQ background workers**, **Mastra AI + Postgres hybrid RAG (`halfvec` HNSW + `tsvector` GIN + RRF + evals)**, **Stripe + credit-wallet ledger billing**, **Better Auth organizations with native Dynamic RBAC**, **isolated `/admin` backoffice**, and **ISO 27001-aligned audit and retention controls** with a pre-wired **coding-agent layer** (rules, skills, MCP servers, seeded solutions, and executable guard hooks).

---

## 🎯 How It Compares

| Dimension | ShipFast | MakerKit / supastarter | Agentic Boilerplate | **`e2e-ai-starter`** |
|---|---|---|---|---|
| **Runtime Architecture** | Single Next.js app | Next.js monolith | Single Next.js app (generated) | **Monorepo: Next.js 16 + Hono API (Bun) + BullMQ Worker** |
| **Coding-Agent Layer** | Minimal | Partial (`AGENTS.md`, MCP) | Strong (rules, safety hooks, MCP, docs) | **Strong + Architectural** (`AGENTS.md`, 4 path-scoped rules, 20 skills, `.mcp.json`, multi-IDE parity, secret/bash guards + **monorepo boundary hook**) |
| **Production AI & RAG** | Basic helper | Add-on / basic | Bring your own | **Mastra multi-provider + Hybrid Postgres RAG (`halfvec` + `tsvector` + RRF + reranker + `bun run eval:rag`)** |
| **AI Billing & Metering** | Subscriptions | Subscriptions | Subscriptions | **Stripe + Credit Wallet Ledger (multi-currency packs, reversals, refund clawbacks, shortfalls)** |
| **Multi-Tenancy & RBAC** | Single-tenant | Strong | Optional / basic | **Better Auth Orgs + Native Dynamic RBAC + 3-Scope Auth + Platform Backoffice (`/admin`)** |
| **Security & Compliance** | Basic | Standard | Agent safety hooks | **PostgreSQL immutable `audit_log` trigger, AES-256-GCM keys, daily retention cron, cascading AI memory erasure, private S3 quotas** |
| **License** | Paid | Paid | Paid ($99) | **MIT Open-Source** |

> **When to pick something else:** If you want a single-tenant weekend B2C MVP or a minimal Next.js CRUD app with swappable providers, **ShipFast**, **Agentic Boilerplate**, or **`nextjs/saas-starter`** will have fewer moving parts. Pick **`e2e-ai-starter`** when you are building a real multi-tenant B2B AI product that needs dedicated API/worker processes, hybrid RAG, credit metering, and enterprise audit controls from day 1.

---

## 🤖 Coding-Agent Layer (Built In)

Every coding agent reads the same architectural truth and hits hard guardrails before breaking package boundaries or leaking secrets:

| Artifact | Location | Purpose |
|---|---|---|
| **Canonical Instructions** | [`AGENTS.md`](AGENTS.md), [`CLAUDE.md`](CLAUDE.md) | Full monorepo architecture, 3-scope auth boundaries, strict TypeScript/Biome standards |
| **Path-Scoped Rules (4)** | [`.agents/rules/`](.agents/rules/) | Scoped rules for `apps/api/**`, `apps/web/**`, `packages/ai-core/**`, and `packages/{db,shared}/**` |
| **Multi-IDE Parity** | `.claude/rules/`, `.cursor/rules/`, `.github/copilot-instructions.md`, `.windsurfrules` | Native rule loading across **Claude Code, Cursor, Windsurf, GitHub Copilot, OpenAI Codex, and Gemini CLI** |
| **Curated Skills (20)** | [`.agents/skills/`](.agents/skills/) | Stack-specific guidance for Mastra, AI SDK, Better Auth, Hono, Next.js 16, Postgres, Turborepo, Security Review, and UI/UX |
| **Executable Guard Hooks (2)** | [`.claude/settings.json`](.claude/settings.json), [`scripts/agent-hooks/`](scripts/agent-hooks/) | `PreToolUse` blocks 8 classes of destructive Bash/Docker/SQL/Drizzle commands and `.env*` secret reads; `PostToolUse` blocks forbidden cross-workspace imports and `next.config` `/api/*` rewrites |
| **Pre-Wired MCP Servers** | [`.mcp.json`](.mcp.json) | Connects **Context7** (live library docs) and **`@mastra/mcp-docs-server`** with zero secrets required |
| **ADRs & Seeded Solutions** | [`docs/DECISIONS.md`](docs/DECISIONS.md), [`docs/solutions/README.md`](docs/solutions/README.md) | Documents major architectural trade-offs and known stack gotchas so agents stop repeating solved bugs |

Example guard hook output when an agent tries to read secrets or cross a workspace boundary:

```text
[agent-guard] Blocked Read on secret env file (.env). Use `.env.example` or `apps/web/.env.example` instead.
[boundary-guard] Package boundary violation: `apps/web/...` imports `@workspace/api`. Only `import type` from `@workspace/api/hc` is allowed.
```

---

## Using as a Template

1. **Create your project repository:**
   - **Recommended (if you want to pull future template features & fixes):** Clone the repository so git history stays connected via an `upstream` remote:
     ```bash
     git clone <template-repo-url> my-app && cd my-app
     git remote rename origin upstream
     git remote add origin <your-project-repo-url>
     ```
   - **One-off copy (no future template merges):** Use GitHub **Use this template** or `bun create <owner>/<repo> my-app`.
2. Initialize project branding, database/bucket defaults, and a fresh `BETTER_AUTH_SECRET`:
   ```bash
   bun run setup --name "My App" --slug my-app
   ```
   Running `bun run setup` updates [package.json](package.json), [packages/shared/src/brand.ts](packages/shared/src/brand.ts) (`BRAND_CONFIG`, re-exported as `APP_CONFIG` from [packages/shared/src/config.ts](packages/shared/src/config.ts)), [apps/web/src/app/icon.svg](apps/web/src/app/icon.svg), [apps/web/public/sw.js](apps/web/public/sw.js), and generates root `.env` (from `.env.example`) plus standalone [apps/web/.env](apps/web/.env) (from `apps/web/.env.example`) when missing (`--force-env` overwrites both).
3. [docker-compose.yml](docker-compose.yml) scopes container names per Compose project directory automatically, preventing collisions when running multiple cloned projects on one machine.
4. For advanced rebranding, edit `BRAND_CONFIG` in [packages/shared/src/brand.ts](packages/shared/src/brand.ts) and replace [apps/web/src/app/icon.svg](apps/web/src/app/icon.svg), [apps/web/src/app/favicon.ico](apps/web/src/app/favicon.ico), and [apps/web/src/components/brand-mark.tsx](apps/web/src/components/brand-mark.tsx). Set `BRAND_CONFIG.repositoryUrl` to show a repository link in the footer.

### Syncing Updates from the Template

When a new tagged release or shared feature lands in the template (see [CHANGELOG.md](CHANGELOG.md)):

```bash
# Fetch template commits and release tags
git fetch upstream --tags

# Merge a release tag (or cherry-pick a single feature commit)
git merge vX.Y.Z
# git cherry-pick <feature-commit-sha>
```

- **Drizzle migrations:** If your project's migrations conflict with upstream, preserve your applied migration history in `packages/db/migrations/`, merge the schema changes in `packages/db/src/schema/`, and generate a new migration with `bun run db:generate`. Carry forward any upstream hand-written SQL, including triggers or indexes, before running `bun run db:check` and `bun run db:migrate`. See [CHANGELOG.md](CHANGELOG.md) for release-specific steps.
- **Environment variables:** Check [CHANGELOG.md](CHANGELOG.md), `.env.example`, and `apps/web/.env.example` for any newly added variables, then run `bun install && bun run check-types && bun run test`.

Set `NEXT_PUBLIC_APP_URL` to the public HTTP(S) origin when building the web app. Pass it as a build argument for `Dockerfile.web`. The build prerenders `/sitemap.xml` with `next-sitemap`. Add public, indexable pages in [the sitemap route](apps/web/src/app/sitemap.xml/route.ts).

The web container connects to `http://api:3001` by default. Set `INTERNAL_API_URL` on the running container if your API has a different internal address. The container health check calls the web app's local `/api/health/live` endpoint. Use the API's `/api/health/ready` endpoint to check API dependencies.

---

## ⚡ Tech Stack

| Domain | Technology |
|---|---|
| **Runtime & Monorepo** | [Bun](https://bun.sh) (workspaces, `isolated` linker, package catalog) & [Turborepo](https://turbo.build) |
| **Shared Leaf Contracts** | `@workspace/shared/{config,crypto,logger,network,permissions,queues,storage}` (branding, AES-256-GCM crypto, Pino logger, SSRF IP checks, Better Auth RBAC `ac`/`roles`, queue schemas, storage allowlists) |
| **Backend API** | [Hono](https://hono.dev) (running natively on Bun at `http://localhost:3001`, exporting type-only `AppType` via `@workspace/api/hc`) |
| **Frontend Web** | [Next.js 16](https://nextjs.org) (App Router, React 19 at `http://localhost:3000`, `src/proxy.ts` & runtime streaming `/api/[...path]` proxy) |
| **Authentication & RBAC** | [Better Auth](https://better-auth.com) (Drizzle adapter, Email/Password, Email OTP, TOTP 2FA, optional Google OAuth, Turnstile, Organizations + native `dynamicAccessControl`) |
| **Billing & Credit Ledger** | [Stripe](https://stripe.com) + provider abstraction (`stripe` / `mock`), multi-currency credit packs, immutable orders, webhooks, refunds, clawbacks, and append-only `workspace_wallet` / `wallet_entry` ledger |
| **Database & Vector ORM** | [PostgreSQL 16 + pgvector](https://github.com/pgvector/pgvector) & [Drizzle ORM](https://orm.drizzle.team) (`schemaFilter: ["public"]`, isolated `mastra` AI schema) |
| **AI Agents & Hybrid RAG** | [Mastra](https://mastra.ai) (`@workspace/ai-core`), multi-provider router (Gemini default, OpenAI, Anthropic, OpenRouter), `halfvec(768)` HNSW + `tsvector` GIN + RRF + pluggable `RagReranker`, `@mastra/pg`, & [AI SDK](https://ai-sdk.dev) |
| **Worker, Storage & Comms** | [BullMQ](https://bullmq.io) & Redis (`QUEUE_DRIVER=redis|inline`) + S3/R2/MinIO (`@aws-sdk/client-s3`) + Resend HTML email + Web Push (`web-push`) |
| **Backoffice & Compliance** | Isolated `/admin` console (`user.role`), PostgreSQL `audit_log_immutability_trigger`, daily `retention-queue` cron, cascading AI memory erasure ([`DATA-LIFECYCLE.md`](docs/compliance/DATA-LIFECYCLE.md)) |
| **Styling, UI & Quality** | [Tailwind CSS v4](https://tailwindcss.com), Lucide React, Sonner Toasts, Radix UI Primitives, [Ultracite](https://github.com/biomejs/biome) / Biome |

---

## 📁 Repository Structure

```
e2e-ai-starter/
├── .agents/                        # Path-scoped workspace rules (4) & curated agent skills (20)
├── .claude/                        # Claude Code hooks (settings.json), skills & symlinked rules
├── .cursor/rules/                  # Cursor .mdc path-scoped rules mirroring .agents/rules/
├── .github/
│   ├── copilot-instructions.md     # GitHub Copilot repository guardrails
│   └── workflows/ci.yml            # CI pipeline (check, check-types, test, build)
├── .mcp.json                       # Pre-wired MCP servers (Context7 & @mastra/mcp-docs-server)
├── .windsurfrules                  # Windsurf workspace guardrails
├── AGENTS.md / CLAUDE.md           # Canonical coding-agent instructions
├── apps/
│   ├── api/                        # Hono backend API (Port 3001)
│   │   ├── src/app.ts              # App composition mounting domain routes, audit logs & CORS
│   │   ├── src/env.ts              # Zod runtime env validation (fail-fast in production)
│   │   ├── src/lib/
│   │   │   ├── audit.ts            # PostgreSQL audit_log writer & sensitive read path helpers
│   │   │   ├── auth/               # Better Auth setup, Turnstile captcha, org lifecycle
│   │   │   ├── hc/                 # Type-only Hono RPC client exporter (`@workspace/api/hc`)
│   │   │   ├── redis/              # Shared IORedis client, BullMQ producer & atomic rate-limit scripts
│   │   │   ├── create-hono-app.ts  # Standard response envelopes, secure headers & CORS
│   │   │   ├── errors.ts           # Typed AppError subclasses
│   │   │   ├── ip.ts               # Trusted proxy matching & client IP resolution
│   │   │   ├── storage.ts          # Safe key generation & shared storage re-exports
│   │   │   └── tenant.ts           # Drizzle tenant query helpers (withOrg, scopedWhere)
│   │   ├── src/middleware/         # Request ID, auth/ban, rate limit, tenant boundary, RBAC, admin, audit
│   │   └── src/modules/
│   │       ├── admin/              # Platform backoffice API (overview, users, orgs, billing, audit, system)
│   │       ├── ai/                 # Mastra /api/ai/* chat stream, agents & tenant thread history
│   │       ├── auth/               # Better Auth handler with per-endpoint rate limiting
│   │       ├── billing/            # Stripe/mock checkout, webhooks, settlement, refunds & clawbacks
│   │       ├── email/              # Typed BullMQ (or dev inline) email producer
│   │       ├── health/             # /api/health, /api/health/live, /api/health/ready
│   │       ├── knowledge/          # Hybrid RAG extraction, two-stage indexing queue, sweeper & reindex
│   │       ├── notification/       # In-app notifications, preferences, Web Push & BullMQ producer
│   │       ├── organization/       # Active org lookup, profile updates, member removal & ownership transfer
│   │       ├── storage/            # Private S3/R2/MinIO presign, commit, stream/URL, quota & delete
│   │       └── wallet/             # Append-only workspace credit ledger & grant/debit/reversal flows
│   ├── web/                        # Next.js 16 App Router web app (Port 3000)
│   │   ├── .env.example            # Strictly web-scoped env template (copied to apps/web/.env)
│   │   ├── public/sw.js            # PWA service worker (Web Push and offline fallback)
│   │   ├── src/app/admin/          # Platform backoffice UI (overview, users, orgs, billing, audit, system)
│   │   ├── src/app/api/[...path]/  # Streaming runtime Route Handler proxying to INTERNAL_API_URL
│   │   ├── src/app/dashboard/      # Workspace overview, /ai chat, /files storage & /settings/* (incl. billing)
│   │   ├── src/app/onboarding/     # New-user workspace creation onboarding flow
│   │   ├── src/app/settings/       # Account-scoped profile & security (2FA) settings
│   │   ├── src/components/         # AppHeader, BrandMark & SiteFooter
│   │   ├── src/env.ts              # Browser-safe publicWebEnv & server env validation
│   │   ├── src/proxy.ts            # Optimistic cookie guard matching /dashboard/:path* and /onboarding
│   │   └── src/lib/                # Hono RPC client, Better Auth client, server session & org hooks
│   └── worker/                     # Dedicated BullMQ worker (email, notification, knowledge-index, retention)
├── docs/
│   ├── compliance/DATA-LIFECYCLE.md # ISO 27001-aligned encryption, retention & cascading deletion matrix
│   ├── solutions/                  # Seeded troubleshooting notes & known stack gotchas
│   ├── specs/                      # Optional design specs for major architectural changes
│   └── DECISIONS.md                # Lightweight ADR log (`D1`, `D2`, ...)
├── packages/
│   ├── ai-core/                    # Mastra agents, tools, hybrid Postgres RAG, workflows & browser contracts
│   ├── db/                         # Drizzle ORM schemas (public), pgvector migrations & seed
│   ├── shared/                     # Leaf shared contracts (`@workspace/shared/*`)
│   └── ui/                         # Tailwind CSS v4 tokens, components, auth flows, brand icons & notifications
├── scripts/
│   ├── agent-hooks/                # Executable PreToolUse & PostToolUse monorepo guard hooks
│   ├── rag-reindex.ts              # Backfill/reindex CLI for workspace knowledge documents
│   └── setup.ts                    # Project branding, secret & env initializer
├── Dockerfile.api / web / worker   # Multi-stage non-root Alpine Dockerfiles using turbo prune
└── docker-compose.yml              # Localhost-bound pgvector/pgvector:pg16, Redis 7 & MinIO services
```

---

## 🚀 Quick Start

### 1. Prerequisites
- **Bun** (`v1.4+`): `curl -fsSL https://bun.sh/install | bash`
- **PostgreSQL 16 with `pgvector`** (`pgvector/pgvector:pg16`), **Redis 7**, and optional **MinIO** (or start locally via `docker compose up -d`)

### 2. Install Dependencies
```bash
bun install
```

### 3. Environment Variables
```bash
cp .env.example .env
cp apps/web/.env.example apps/web/.env
```
- **Root `.env`** holds backend secrets (Postgres, Redis, `BETTER_AUTH_SECRET`, Stripe, S3/MinIO, Resend, VAPID, AI provider keys). Local MinIO defaults match `docker-compose.yml`.
- **`apps/web/.env`** is isolated to web-only configuration (`INTERNAL_API_URL`, `NEXT_PUBLIC_*`) so server secrets are never bundled into Next.js standalone outputs.
- Set an [AI provider key](#-ai-providers) in root `.env` to enable live chat in `/dashboard/ai` and Mastra Studio. Workspace summaries consume workspace credits purchased via `/dashboard/settings/billing` or granted by a platform admin in `/admin/organizations`.

### 4. Apply Migrations & Start Development
```bash
bun run db:migrate
bun run db:seed
bun run dev
```
For a fresh database, migrations install the schema, audit trigger, and retention function. If an existing database was initialized with `db:push`, reconcile its schema with migration history before running migrations against it.

- **Next.js Web**: `http://localhost:3000` (dev seed credentials: `admin@acme.example` / `Password123!`)
- **Hono API**: `http://localhost:3001`
- **BullMQ Worker Probes**: `http://localhost:3002/healthz` and `http://localhost:3002/readyz`

---

## 🛠 Available Scripts

| Command | Action |
|---|---|
| `bun run setup` | Initialize project name, `APP_CONFIG` branding, `.env`, and `apps/web/.env` |
| `bun run dev` | Start Web, API, and Worker via Turborepo |
| `bun run dev:ai` | Launch Mastra Studio (`mastra dev`) for `@workspace/ai-core` |
| `bun run dev:web` | Start only the Next.js frontend |
| `bun run dev:api` | Start only the Hono backend |
| `bun run dev:worker` | Start the BullMQ background worker service |
| `bun run build` | Build all apps and packages |
| `bun run check` | Run Ultracite/Biome checks across all workspaces |
| `bun run fix` | Auto-format and fix linting issues |
| `bun run check-types` | Run TypeScript checks across all workspaces |
| `bun run test` | Run automated Bun test suite |
| `bun run db:push` | Push Drizzle schema to PostgreSQL |
| `bun run db:generate` | Generate Drizzle SQL migrations |
| `bun run db:migrate` | Run pending database migrations |
| `bun run db:seed` | Seed demo user/org (`admin@acme.example`), storage quota & notification preferences |
| `bun run db:studio` | Launch Drizzle Studio GUI |
| `bun run eval:rag` | Run RAG pipeline and scorer unit tests, plus retrieval integration tests when `RAG_TEST_DATABASE_URL` is set |
| `bun run rag:reindex` | Backfill or reindex workspace knowledge documents (`--force`, `--org <id>`) |

---

## 🤖 AI Providers

The Mastra workspace (`packages/ai-core`) uses Mastra's `provider/model` router so you can switch chat models without code changes. Only the API key for the provider(s) you use is required in `.env`:

| Provider | Example `MASTRA_DEFAULT_MODEL` | API Key Env Var(s) | Embeddings (`MASTRA_EMBEDDING_MODEL`) |
|---|---|---|---|
| **Google Gemini** *(default)* | `google/gemini-3.5-flash-lite` | `GOOGLE_GENERATIVE_AI_API_KEY` *(or `GOOGLE_API_KEY`)* | `google/gemini-embedding-001` |
| **OpenAI** | `openai/gpt-5-mini` | `OPENAI_API_KEY` | `openai/text-embedding-3-small`, `openai/text-embedding-3-large` |
| **Anthropic** | `anthropic/claude-sonnet-4-5` | `ANTHROPIC_API_KEY` | Use a `google/*` or `openai/*` embedder *(or omit for thread-only memory)* |
| **OpenRouter** | `openrouter/anthropic/claude-sonnet-4.5` | `OPENROUTER_API_KEY` | Use a `google/*` or `openai/*` embedder *(or omit for thread-only memory)* |

- **Decoupled embeddings:** `MASTRA_EMBEDDING_MODEL` (`google/*` or `openai/*`) is independent of `MASTRA_DEFAULT_MODEL`. If the embedding provider's key is missing, thread history still persists in PostgreSQL and semantic recall is automatically disabled.
- **pgvector dimension limit:** `MASTRA_EMBEDDING_DIMENSIONS` must be `768`, matching the current `halfvec(768)` schema. A dimension change requires a migration and reindex.

---

## 🏛️ Key Architecture Notes

1. **Leaf Shared Contracts (`@workspace/shared/{config,crypto,logger,network,permissions,queues,storage}`)**:
   - Concrete, runtime-neutral modules in `packages/shared/src/` shared by `apps/api`, `apps/web`, `apps/worker`, and `packages/db`. Export paths use `"default"` conditions so both Bun and Node tooling (`drizzle-kit`) resolve cleanly.
2. **3-Scope Auth Boundary, Tenant Isolation & Dynamic RBAC**:
   - **Account** (`/settings/account/*`, `/api/notifications/*` → `authMiddleware`), **Tenant** (`/dashboard/*`, `/api/{organizations,storage,ai,wallet,billing}/*` → `authMiddleware` + `tenantBoundaryMiddleware` + `hasOrgPermission`), and **Backoffice** (`/admin/*`, `/api/admin/*` → `authMiddleware` + `platformAdminMiddleware` checking `user.role`, never `member.role`).
   - `apps/api/src/lib/auth/index.ts` configures Better Auth with Drizzle ORM (`organizationRole`), Redis `secondaryStorage`, encrypted OAuth tokens, TOTP 2FA, hashed Email OTPs (`storeOTP: "hashed"`), `requireEmailVerification: true`, and `organization({ ac, roles, dynamicAccessControl: { enabled: true } })`.
   - `POST /api/organizations/transfer-ownership` transfers ownership atomically from `owner` to an active `admin`.
3. **Stripe & Workspace Credit Wallet Ledger (`apps/api/src/modules/{billing,wallet}/`)**:
   - Multi-currency credit packs (`billing_pack`, `billing_pack_price`), immutable `billing_order` snapshots surviving org/user deletion for accounting disputes, Stripe and mock provider adapters, webhook settlement, refunds, clawbacks, shortfall tracking, and an append-only `wallet_entry` ledger (`grant`, `purchase`, `workspace_brief`, `reversal`, `refund_clawback`).
4. **Private Multi-Tenant Storage (`apps/api/src/modules/storage/`)**:
   - Uses S3/R2/MinIO presigned PUT uploads (`If-None-Match: *`), `HeadObject` size/MIME verification on commit, row-locked per-organization storage quotas, and private file streaming / short-lived signed downloads.
   - Buckets remain private by default; SVG uploads (`image/svg+xml`) are rejected to prevent stored XSS.
5. **Multi-Channel Notifications (`apps/api/src/modules/notification/` & `apps/worker`)**:
   - Supports in-app, Resend HTML email (with console preview in `NODE_ENV=development` when `RESEND_API_KEY` is unset), and generic browser alerts via `web-push` (`apps/web/public/sw.js`). Notification details are available in the signed-in app. Set `QUEUE_DRIVER="inline"` in local dev to run without `apps/worker`.
6. **Web Routing & Next.js Proxy (`apps/web`)**:
   - `apps/web/src/proxy.ts` performs optimistic session cookie checks for `["/dashboard/:path*", "/onboarding"]`; Server Components verify sessions via `getServerSession()`.
   - `apps/web/src/app/api/[...path]/route.ts` streams all `/api/*` requests to runtime `getInternalApiUrl()` preserving multi-`Set-Cookie` headers and SSE streams with no 30s timeout.
7. **Mastra AI, Hybrid Postgres RAG & Tenant Memory (`packages/ai-core`, `/api/ai/*`, `/dashboard/ai`)**:
   - `packages/ai-core` defines `workspace-assistant`, `AI_PROVIDERS`, `workspace-brief` workflow, and read-only Drizzle tools (`workspaceContextTool`, `workspaceMembersTool`, `workspaceFilesTool`, `workspaceKnowledgeTool`, `workspaceDocumentSectionTool`) scoped strictly via `RequestContext`.
   - Workspace RAG uses Drizzle-owned tables (`knowledge_documents` and `knowledge_chunks`) with `halfvec(768)` HNSW + `tsvector` GIN fused via Reciprocal Rank Fusion (RRF), a pluggable `RagReranker`, two-stage async BullMQ/inline indexing with a recovery/backfill sweeper, and transactional search-index removal on file/folder delete.
   - `@mastra/pg` (`PostgresStore` + `PgVector`) persists agent conversation memory inside `MASTRA_DB_SCHEMA` (`mastra`), isolated from Drizzle's `schemaFilter: ["public"]`.
8. **Compliance, Immutable Audit Logs & Automated Retention (`docs/compliance/DATA-LIFECYCLE.md`)**:
   - PostgreSQL `audit_log_immutability_trigger` enforces append-only audit logs with `SECURITY DEFINER` pruning (`AUDIT_RETENTION_DAYS`, 30-day minimum floor).
   - Daily `retention-queue` cron (`0 3 * * *` UTC) prunes expired verifications, invitations, pending uploads, abandoned checkout orders, read notifications, and expired audit logs, while member removal and org deletion trigger `cleanupTenantAiMemory()`.

---

## License

MIT
