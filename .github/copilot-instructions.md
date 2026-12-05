# GitHub Copilot Repository Instructions

Read `AGENTS.md` for the full monorepo architecture and coding standards.
Check `docs/DECISIONS.md` for architectural invariants and `docs/solutions/README.md` before debugging recurring issues.

## Path-Scoped Workspace Rules
- `apps/api/**`: follow `.agents/rules/api-security-and-tenancy.md`
- `apps/web/**`: follow `.agents/rules/web-boundaries.md`
- `packages/ai-core/**`: follow `.agents/rules/ai-core-isolation.md`
- `packages/db/**` and `packages/shared/**`: follow `.agents/rules/db-and-shared.md`

## Critical Guardrails
- **Formatting & Types**: Biome/Ultracite (tabs, double quotes), strict TypeScript (`noUncheckedIndexedAccess`, `verbatimModuleSyntax`). Always run `bun run fix`, `bun run check`, `bun run check-types`, and `bun run test`.
- **Isolated Linker**: Declare every imported package explicitly in its workspace `package.json`.
- **Package Boundaries**: Never import runtime code from `@workspace/api` outside `apps/api` (only `import type` from `@workspace/api/hc` in `apps/web`). Keep `@workspace/shared` a pure leaf package.
- **3-Scope Auth Boundary**: Account (`authMiddleware`), Tenant (`authMiddleware` + `tenantBoundaryMiddleware` + `hasOrgPermission`), Backoffice (`authMiddleware` + `platformAdminMiddleware` via `user.role`, never `member.role`).
- **Next.js Proxy**: Keep `/api/*` streaming proxy in `apps/web/src/app/api/[...path]/route.ts`; never add `/api/*` to `next.config.*` `rewrites()`.
- **Secrets**: Never read or print `.env*` files; use `.env.example` and `apps/web/.env.example`.
