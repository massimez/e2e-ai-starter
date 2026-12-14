import { Hono } from "hono";
import {
	accountActorMiddleware,
	tenantActorMiddleware,
} from "../middleware/actor";
import { authMiddleware } from "../middleware/auth";
import { platformAdminMiddleware } from "../middleware/platform-admin";
import { rateLimiter } from "../middleware/rate-limiter";
import {
	requireJsonContentType,
	requireTrustedAdminOrigin,
} from "../middleware/request-guards";
import { tenantBoundaryMiddleware } from "../middleware/tenant-boundary";
import type { AppEnv } from "./context";

export function createRouter() {
	return new Hono<AppEnv>();
}

export { createRouter as createPublicRouter };

export function createAccountRouter() {
	return createRouter().use("*", authMiddleware, accountActorMiddleware);
}

/** Add hasOrgPermission or an explicit ownership check to each endpoint. */
export function createTenantRouter() {
	return createRouter().use(
		"*",
		authMiddleware,
		tenantBoundaryMiddleware,
		tenantActorMiddleware
	);
}

const JSON_MUTATION_METHODS = new Set(["POST", "PUT", "PATCH"]);

export function createAdminRouter() {
	return createRouter().use(
		"*",
		authMiddleware,
		platformAdminMiddleware,
		requireTrustedAdminOrigin,
		async (c, next) => {
			if (JSON_MUTATION_METHODS.has(c.req.method.toUpperCase())) {
				return await requireJsonContentType(c, next);
			}
			await next();
		},
		accountActorMiddleware,
		rateLimiter(60_000, 60, { identity: "user" }),
		async (c, next) => {
			await next();
			c.header("Cache-Control", "no-store");
		}
	);
}
