# Starter Kit Documentation (`docs/starter/`)

This directory contains **upstream starter-kit documentation** for `e2e-ai-starter` (architecture decisions, starter design specs, compliance baselines, and the starter roadmap).

Keeping starter-kit docs under `docs/starter/` prevents merge conflicts when child projects maintain their own documentation in `docs/specs/`, `docs/DECISIONS.md`, `TODO.md`, and `README.md`.

## Contents

- [API routing](./api-routing.md) — Router scopes, actor types, permission guards, and authorization tests.
- [DECISIONS.md](./DECISIONS.md) — Core starter-kit architecture decisions (`D1`, `D2`, ...).
- [TODO.md](./TODO.md) — Starter-kit roadmap and maintenance checklist.
- [compliance/DATA-LIFECYCLE.md](./compliance/DATA-LIFECYCLE.md) — ISO/IEC 27001:2022 data asset inventory, encryption, and retention baseline.
- [specs/](./specs/) — Design specs for starter-kit platform capabilities.

## Starter vs. Child Project Boundary

| Area | Upstream Starter-Owned (Avoid Direct Edits) | Child Project-Owned (Customize Freely) |
|---|---|---|
| **Documentation** | `docs/starter/`, root `AGENTS.md` | `docs/specs/`, `docs/DECISIONS.md`, `docs/AGENTS.md`, `TODO.md`, `README.md` |
| **API & Backend** | `packages/api-core/` | `apps/api/` (custom routes, env extensions, AI hooks) |
| **Database Schema & Seed** | `packages/db/src/schema/core/`, `packages/db/src/seed.ts` | `packages/db/src/schema/custom/`, `packages/db/src/seed-custom.ts` |
| **Branding & Env** | `.env.example`, `apps/web/.env.example`, `apps/admin/.env.example` | `packages/shared/src/config/brand.ts` (`BRAND_CONFIG` via `bun run setup`), `.env`, `apps/web/.env`, `apps/admin/.env` |
| **Shared Contracts** | `packages/shared/src/`, `packages/web-core/` | `packages/shared/src/security/permissions-custom.ts`, `packages/shared/src/queues/queues-custom.ts` |
| **Frontend & Worker** | `apps/web/src/proxy.ts`, `apps/web/src/app/api/[...path]/route.ts`, `apps/admin/`, `apps/worker/src/index.ts`, `packages/ai-core/src/runtime.ts` | `apps/web/src/app/` routes, `packages/ai-core/src/mastra/custom.ts`, `apps/worker/src/processors/custom.ts` |

Use distinct hostnames for the customer web app and backoffice when testing session isolation. Browsers share host-only cookies across ports on the same hostname, including the default localhost ports. Set `ADMIN_ORIGIN` and the admin app's `NEXT_PUBLIC_APP_URL` to the backoffice origin.
