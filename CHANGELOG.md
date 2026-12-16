# Changelog & Upgrade Notes

All notable template changes, new shared features, and upgrade steps for downstream projects are documented here.

Follows [Semantic Versioning](https://semver.org/). When syncing a release into a downstream project (`git fetch upstream --tags && git merge vX.Y.Z`), review the **Upgrade Notes** section for that release first.

## [Unreleased]

### Added
- Shared `StatSummary` and `StatCard` components in `@workspace/ui`. The admin overview uses them for compact metrics, storage utilization and security warnings. No environment changes or migrations are required.
- Shared API and worker lifecycle utilities for readiness checks and ordered shutdown. Cleanup failures and shutdown deadlines now produce a nonzero exit status. No new environment settings or migrations are needed.
- Workspace boundary tests, app-local storage and notification services, and an isolated `createTestApp()` in `@workspace/api-core/testing`. No dependency, environment or database changes are required.
- [Scoped Hono routers](docs/starter/api-routing.md), typed session actors, and reusable tenant authorization tests. Permission guards now accept declared `OrgPermission` pairs. Downstream projects should declare custom resources in `packages/shared/src/security/permissions-custom.ts` and narrow string variables passed to guards. No environment changes or migrations are required.
- Workspace logo picker for reusing committed workspace images up to 5 MB. The storage list supports optional `kind=image` and `maxBytes` filters. No new environment variables or database migrations are required.
- Standalone Next.js 16 Platform Backoffice app in `apps/admin` (`@workspace/admin`, dev port `3003`, `docker/Dockerfile.admin`, `bun run dev:admin`) with isolated host-only cookies, dedicated `/sign-in` (email/password + 2FA + forgot-password OTP), and operator `/security` self-service page.
- Shared Next.js frontend core package in `packages/web-core` (`@workspace/web-core`) housing the typed Hono RPC client, Better Auth client/server helpers, prefix-filtered runtime `/api/[...path]` proxy factory, CSP/security header builders, providers, formatters, session-device parser, billing status metadata, and shared shell components (`AppHeader`, `DashboardTile`, `ThemeToggle`).
- Dedicated `ADMIN_ORIGIN` backend environment variable (`packages/api-core/src/env.ts`) enforced by path-scoped CORS and `requireTrustedAdminOrigin` on `/api/admin/*`.
- Guarded `POST /api/admin/system/storage-cleanup` endpoint and matching admin System page control for sweeping queued storage deletions. The background sweep processes up to 20 batches per interval and continues after failed batches. Manual runs process one batch. Each S3 delete has a 10-second deadline, and failed deletions are eligible for retry after five minutes.

### Changed
- Workspace and account settings now open General and Profile directly, with a responsive side menu, compact forms and separate logo controls. Existing settings URLs still work. No environment changes or migrations are required.
- Knowledge extraction now limits each storage download to 60 seconds. Admin queue status reports an unconfigured knowledge queue as unavailable. No environment variables or migrations are required.
- Tests launched inside `apps/api` and `packages/api-core` use the same isolated PostgreSQL and Redis settings as root tests. Keep both workspace `bunfig.toml` files and `scripts/test-env.ts` together when syncing.
- Moved internal HTTP helpers to `packages/api-core/src/http/`. Existing `@workspace/api-core` exports are unchanged. No environment changes or migrations are needed.
- Tenant guards reuse the verified request actor. Callers of `getActiveOrgContext()` must provide the authenticated user alongside the session. A session user ID alone no longer suffices, and conflicting IDs are rejected. Permission guards reject whitespace and extra separators. No environment or database changes are required.
- Removed `/admin` routes, admin hooks, admin navigation/footer links, and `/api/admin` proxy pass-through from `apps/web`.
- Removed user impersonation from the UI (`ImpersonationBanner`, `UserDetailDialog`, workspace notices) and locked down all Better Auth `/api/auth/admin/*` endpoints with `403` in `packages/api-core/src/modules/auth/route.ts`.
- Moved `BrandMark`, `palettes.css`, and `theme-palettes.ts` from `apps/web` into `packages/ui`.
- Moved the Dockerfiles and Compose configuration into `docker/`.
- Split project branding defaults into `packages/shared/src/brand.ts` (`BRAND_CONFIG`, re-exported as `APP_CONFIG` from `packages/shared/src/config.ts`) and updated `bun run setup` to write `brand.ts`.
- Consolidated BullMQ worker registration, listeners, liveness checks, and graceful shutdown in `apps/worker/src/index.ts` around the `activeWorkers` registry.
- Named API Mastra traces using the project's configured default Redis prefix (`starter` in the template).
- Documented the `upstream` clone/sync workflow and Drizzle migration reconciliation steps in `README.md`.

### Upgrade Notes
- **Environment variables (API & Admin):** Configure `ADMIN_ORIGIN` in the API environment. It defaults to `http://localhost:3003` in development and requires an HTTPS origin with a hostname distinct from every `CORS_ORIGIN` hostname in production. Cookies are shared across ports on the same hostname. Copy `apps/admin/.env.example` to `apps/admin/.env` (or run `bun run setup`) and build/deploy `docker/Dockerfile.admin` on its own host/VPN.
- **Environment variables (Web):** Set `NEXT_PUBLIC_STORAGE_ORIGIN` to the browser-facing origin used for remote storage images when building the web app. This setting now supplies the storage image allowlist.
- **Docker:** From the repository root, start local services with `docker compose --project-directory . -f docker/docker-compose.yml up -d` to reuse existing Compose volumes. In image builds, point `-f` to `docker/Dockerfile.<service>` and keep the repository root as the build context.
- **Environment variables:** The API now requires a hostname in `REDIS_URL`. Use `redis://localhost:6379` for a local Redis server.
- **Database migrations:** Apply `0014_enqueue_deleted_upload_objects.sql` before deploying the API. Preserve its upload deletion trigger when reconciling downstream migrations.
- **Manual steps:** If your project already customized `packages/shared/src/config.ts`, move those branding values into `packages/shared/src/brand.ts` (`BRAND_CONFIG`) so `config.ts` stays untouched on future merges.
- **Observability:** Update API trace filters that match the previous `e2e-ai-starter` service name to match the default Redis prefix in `BRAND_CONFIG`.

<!--
## [vX.Y.Z] - YYYY-MM-DD

### Added
- Short summary of the shared feature (`commit-sha` for optional `git cherry-pick`).

### Changed / Fixed
- Notable fixes or refactors.

### Upgrade Notes
- **Environment variables:** List new/changed keys in `.env.example` or `apps/web/.env.example`.
- **Database migrations:** Note new schema files and any custom SQL (triggers, functions, pgvector indexes) that must be preserved when regenerating migrations with `bun run db:generate`.
- **Manual steps:** Any required RBAC, navigation, or seed updates.
-->
