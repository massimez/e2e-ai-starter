# API routing

Keep project routes in `apps/api/src/modules/<feature>/route.ts`. Chain the router into `apps/api/src/app.ts` to preserve Hono RPC inference. Keep validation in `schema.ts`, business logic in `service.ts`, and database access in `repository.ts`.

Choose a factory from `@workspace/api-core` for each group of routes.

| Factory | Access | `c.var.actor` |
| --- | --- | --- |
| `createPublicRouter()` | No session required. Verify provider signatures on webhooks. | Unavailable |
| `createAccountRouter()` | Signed-in user | `userId` |
| `createTenantRouter()` | Signed-in user with an active organization and matching tenant identifiers | `userId`, `organizationId` |
| `createAdminRouter()` | Platform admin with trusted origin and no impersonation | `userId` |

The admin factory also applies the backoffice JSON, rate limit, and cache policies. Keep feature-specific limits and mutation guards on the routes that need them. Use the original `createRouter()` for nested groups that inherit protection from their parent.

## Tenant endpoints

Attach `hasOrgPermission`, `hasAnyOrgPermission`, or `requireOrgOwner()` directly to each endpoint. The router checks the session and tenant boundary. Endpoint guards check the matched path parameters and authorize the operation. Use the actor's organization ID for database queries, including when the request supplies an ID.

```ts
import { createSuccessResponse, createTenantRouter } from "@workspace/api-core";
import { hasOrgPermission } from "@workspace/api-core/middleware";
import { getStorageUsage } from "./service";

export const storageRoutes = createTenantRouter().get(
	"/usage",
	hasOrgPermission("storage:read"),
	async (c) => {
		const usage = await getStorageUsage(c.var.actor.organizationId);
		return c.json(createSuccessResponse(usage));
	}
);
```

`OrgPermission` in `@workspace/shared/permissions` derives valid pairs from the statements registry. Add project resources to `packages/shared/src/security/permissions-custom.ts` with `as const`. Better Auth evaluates role grants at request time.

## Authorization tests

Import the Bun test helper only from test files. Stub external side effects in the enclosing suite and pass a valid request, forwarding the supplied headers.

```ts
import { describeTenantRoute } from "@workspace/api-core/testing";
import { app } from "../../app";

describeTenantRoute({
	path: "/api/ai/agents",
	permission: "ai:read",
	request: (path, headers) => app.request(path, { headers }),
});
```

The suite covers missing sessions, missing active organizations, mismatched workspace headers, denied permissions, and successful authorization. Set `successStatus` for endpoints returning a status other than 200.

## App-local service overrides

Production uses the default storage and notification services. Pass a complete replacement to `createCoreApiApp({ storage, notifications })` for either service. The existing repository factories supply the persistence layer.

For isolated route tests, import `createTestApp` from `@workspace/api-core/testing`. The factory mounts storage and notifications under `/api`. Chain project routers with `.route()`. Omit the actor for anonymous requests. Permissions default to an empty set.

```ts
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

The architecture tests run with `bun run test`. They check package imports, workspace dependency cycles, and the scoped router convention for top-level feature modules. New features default to tenant scope in the convention test. Record exceptions in `scripts/architecture.test.ts` and exercise the actual endpoint guards in route tests.
