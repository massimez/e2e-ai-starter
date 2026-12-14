# API routing

Keep project routes in `apps/api/src/modules/<feature>/route.ts`. Chain the router into `apps/api/src/app.ts` to preserve Hono RPC inference. Keep validation in `schema.ts`, business logic in `service.ts`, and database access in `repository.ts`.

Choose a factory from `@workspace/api-core` for each group of routes.

| Factory | Access | `c.var.actor` |
| --- | --- | --- |
| `createPublicRouter()` | No session required. Verify provider signatures on webhooks. | Unavailable |
| `createAccountRouter()` | Signed-in user | `userId` |
| `createTenantRouter()` | Signed-in user with an active organization and matching tenant identifiers | `userId`, `organizationId` |
| `createAdminRouter()` | Platform admin with trusted origin and no impersonation | `userId` |

The admin factory also applies the backoffice JSON, rate limit, and cache policies. Keep feature-specific limits and mutation guards on the routes that need them. When splitting a module into multiple route groups, create file-private `new Hono<ActorEnv<AccountActor>>()` or `new Hono<ActorEnv<TenantActor>>()` sub-routers (never exported) and mount them via `.route(prefix, subRouter)` under the module's scoped parent router rather than router-chaining helpers.

## HTTP infrastructure

Applications import helpers from `@workspace/api-core`. Inside the core package, import directly from the module that owns the behavior in `packages/api-core/src/http/`.

| Module | Responsibility |
| --- | --- |
| `app.ts` | Global middleware order, CORS policy, body limits and 404 responses |
| `context.ts` | Request variables, actor types, provider contracts and authenticated user lookup |
| `error-handler.ts` | Error mapping, safe client messages and request-aware logging |
| `responses.ts` | Success and error envelopes, including validation issues |
| `routers.ts` | Public, account, tenant and admin router factories |
| `validators.ts` | Parameter, query and JSON validation with typed RPC inputs and outputs |

`src/core-app.ts` mounts platform features and applies global rate limiting and auditing. Project routes stay in `apps/api/src/app.ts`.

## Tenant endpoints

Attach `hasOrgPermission`, `hasAnyOrgPermission`, or `requireOrgOwner()` directly to each endpoint. The router checks the session and tenant boundary. Endpoint guards check the matched path parameters and authorize the operation. Use the actor's organization ID for database queries, including when the request supplies an ID.

```ts
import { createSuccessResponse, createTenantRouter } from "@workspace/api-core";
import { hasOrgPermission } from "@workspace/api-core/middleware";
import { storageService } from "./service";

export const storageRoutes = createTenantRouter().get(
	"/usage",
	hasOrgPermission("storage:read"),
	async (c) => {
		const usage = await storageService.getStorageUsage(c.var.actor.organizationId);
		return c.json(createSuccessResponse(usage));
	}
);
```

`OrgPermission` in `@workspace/shared/permissions` derives valid pairs from the statements registry. Add project resources to `packages/shared/src/security/permissions-custom.ts` with `as const`. Better Auth evaluates role grants at request time.

## Authorization tests

Use `describeTenantRoute` in a Bun test file to exercise the real tenant and permission middleware. The helper stubs session and permission lookups. This example uses a handler with no external dependencies. For existing routes, stub any service, rate limit and audit calls before each test.

```ts
import { createApp, createTenantRouter } from "@workspace/api-core";
import { hasOrgPermission } from "@workspace/api-core/middleware";
import { describeTenantRoute } from "@workspace/api-core/testing";

const routes = createTenantRouter().get(
	"/usage",
	hasOrgPermission("storage:read"),
	(c) => c.json(c.var.actor)
);
const app = createApp().route("/api/storage", routes);

describeTenantRoute({
	path: "/api/storage/usage",
	permission: "storage:read",
	request: (path, headers) => app.request(path, { headers }),
});
```

The suite covers missing sessions, missing active organizations, mismatched workspace headers, denied permissions, and successful authorization. Set `successStatus` for endpoints returning a status other than 200.

## App-local service overrides

Use `createApiApp()` in `apps/api/src/app.ts` to build the project API. The server entry point in `apps/api/src/index.ts` registers the process-wide AI hooks once before creating the production app. Creating a test app leaves those hooks alone.

Pass `createApiApp({ ai, aiWallet, core })` to override services per app. The default AI service uses `aiWallet` for workspace brief charges and reversals. The operations route uses it for charge status. If you supply your own `ai` service, it owns its billing behavior.

Production uses the default storage and notification services. Pass a complete replacement to `createCoreApiApp({ storage, notifications })` for either service. The existing repository factories supply the persistence layer.

For isolated route tests, import `createTestApp` from `@workspace/api-core/testing`. The factory mounts storage and notifications under `/api`. Chain project routers with `.route()`. Omit the actor for anonymous requests. Permissions default to an empty set.

```ts
import { createTestApp } from "@workspace/api-core/testing";

const app = createTestApp({
	actor: { userId: "alice", organizationId: "org_a" },
	permissions: ["storage:read"],
	services: {
		storage: { listStorageFolders: async () => [] },
	},
});

const response = await app.request("/api/storage/folders");
```

Each app uses its own session, permission and ownership checks, a passing rate limit result, and a no-op audit writer unless you supply `writeAuditLog`. Unconfigured storage and notification methods fail with HTTP 500. Project routes still need their own service stubs. Use the production app for tests of real authentication, rate limiting, webhooks, or backoffice behavior.

## Architecture checks

The architecture tests run with `bun run test`. They check package imports, workspace dependency cycles, and the scoped router convention for top-level feature modules. The convention test inspects exported router declarations and factory returns. New features default to tenant scope. Billing exports a public router for signed webhooks and mounts `tenantBillingRoutes` for customer endpoints. Record core exceptions in `scripts/architecture.test.ts`. Verify the actual endpoint guards in route tests, including any nested routes.

`scripts/api-architecture.test.ts` checks direct runtime imports in both API workspaces. Keep database and repository access out of route files. The health route queries the database directly for readiness. Only the server entry point imports the AI hook registration module. Keep Bun test helpers and test files out of production imports. The `@workspace/api/hc` entry point must emit no JavaScript.

In `apps/api/src/modules/ai/`, `route.ts` receives its services through `createAiRoutes()`. The factory in `service.ts` connects `chat.ts`, `threads.ts` and `workspace-brief.ts` to their dependencies. Keep provider initialization in `runtime.ts` and build the server-side tenant context in `tenant-context.ts`.

When adding an AI endpoint, add its method, path and expected permission to `apps/api/src/modules/ai/route.test.ts`. These tests send requests with a valid tenant session and denied permissions to verify that authorization runs before validation and service calls.

## Test isolation

Run `bun run test` from the repository root for the complete suite. For a focused run, use `bun test` from `apps/api` or `packages/api-core`. All three directories have a `bunfig.toml` pointing to the same preload. The preload in `scripts/test-env.ts` replaces the application PostgreSQL and Redis URLs with loopback addresses on port 1. The integration suites still opt in independently through `RAG_TEST_DATABASE_URL`, `WALLET_TEST_DATABASE_URL` and `DB_MIGRATION_TEST_DATABASE_URL`.

For route tests, use `createTestApp` with explicit permissions and pass `stubService(service, overrides)` to project route factories. Any method missing from the overrides throws before the real implementation can run. Set `actor.impersonatedBy` to exercise impersonation guards. Use `apps/api/src/app.test.ts` for full application wiring tests and drain pending audit writes before restoring mocks.
