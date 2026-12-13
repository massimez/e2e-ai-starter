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
