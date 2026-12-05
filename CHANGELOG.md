# Changelog & Upgrade Notes

All notable template changes, new shared features, and upgrade steps for downstream projects are documented here.

Follows [Semantic Versioning](https://semver.org/). When syncing a release into a downstream project (`git fetch upstream --tags && git merge vX.Y.Z`), review the **Upgrade Notes** section for that release first.

## [Unreleased]

### Added
- Guarded `POST /api/admin/system/storage-cleanup` endpoint and matching admin System page control for sweeping queued storage deletions. The background sweep processes up to 20 batches per interval and continues after failed batches. Manual runs process one batch. Each S3 delete has a 10-second deadline, and failed deletions are eligible for retry after five minutes.

### Changed
- Moved the Dockerfiles and Compose configuration into `docker/`.
- Split project branding defaults into `packages/shared/src/brand.ts` (`BRAND_CONFIG`, re-exported as `APP_CONFIG` from `packages/shared/src/config.ts`) and updated `bun run setup` to write `brand.ts`.
- Consolidated BullMQ worker registration, listeners, liveness checks, and graceful shutdown in `apps/worker/src/index.ts` around the `activeWorkers` registry.
- Named API Mastra traces using the project's configured default Redis prefix (`starter` in the template).
- Documented the `upstream` clone/sync workflow and Drizzle migration reconciliation steps in `README.md`.

### Upgrade Notes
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
