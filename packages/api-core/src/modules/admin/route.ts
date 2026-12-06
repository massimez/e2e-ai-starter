import { env } from "../../env";
import { createRouter } from "../../lib/create-hono-app";
import { ForbiddenError } from "../../lib/errors";
import { authMiddleware } from "../../middleware/auth";
import { platformAdminMiddleware } from "../../middleware/platform-admin";
import { rateLimiter } from "../../middleware/rate-limiter";
import {
	requireJsonContentType,
	requireTrustedAdminOrigin,
} from "../../middleware/request-guards";
import { adminAuditRoutes } from "./audit/route";
import { adminBillingRoutes } from "./billing/route";
import { adminOrganizationsRoutes } from "./organizations/route";
import { adminOverviewRoutes } from "./overview/route";
import { adminSystemRoutes } from "./system/route";
import { adminUsersRoutes } from "./users/route";

const JSON_MUTATION_METHODS = new Set(["POST", "PUT", "PATCH"]);

function parseHttpOrigin(rawUrl: string): string | null {
	const parsed = URL.parse(rawUrl);
	if (
		!parsed ||
		(parsed.protocol !== "http:" && parsed.protocol !== "https:")
	) {
		return null;
	}
	return parsed.origin;
}

/**
 * Platform Backoffice router mounted at `/api/admin`.
 * Enforces authentication, `platformAdminMiddleware` (`user.role === "admin"`),
 * trusted `ADMIN_ORIGINS` (including `Origin` / `Referer` / `Sec-Fetch-Site` checks on reads),
 * JSON content-type on `POST`/`PUT`/`PATCH` mutations, per-user rate limiting,
 * and `Cache-Control: no-store` once at the boundary.
 */
export const adminRoutes = createRouter()
	.use(
		"*",
		authMiddleware,
		platformAdminMiddleware,
		async (c, next) => {
			const method = c.req.method.toUpperCase();
			if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
				return await requireTrustedAdminOrigin(c, next);
			}
			const origin = c.req.header("Origin");
			if (origin !== undefined && !env.ADMIN_ORIGINS.includes(origin)) {
				throw new ForbiddenError("Untrusted request origin");
			}
			const referer = c.req.header("Referer");
			if (origin === undefined && referer !== undefined) {
				const refererOrigin = parseHttpOrigin(referer);
				if (!(refererOrigin && env.ADMIN_ORIGINS.includes(refererOrigin))) {
					throw new ForbiddenError("Untrusted request origin");
				}
			}
			const secFetchSite = c.req.header("Sec-Fetch-Site");
			if (
				secFetchSite !== undefined &&
				secFetchSite !== "same-origin" &&
				secFetchSite !== "none"
			) {
				throw new ForbiddenError("Cross-origin requests are not allowed");
			}
			await next();
		},
		async (c, next) => {
			if (JSON_MUTATION_METHODS.has(c.req.method.toUpperCase())) {
				return await requireJsonContentType(c, next);
			}
			await next();
		},
		rateLimiter(60_000, 60, { identity: "user" }),
		async (c, next) => {
			await next();
			c.header("Cache-Control", "no-store");
		}
	)
	.route("/overview", adminOverviewRoutes)
	.route("/users", adminUsersRoutes)
	.route("/organizations", adminOrganizationsRoutes)
	.route("/billing", adminBillingRoutes)
	.route("/audit", adminAuditRoutes)
	.route("/system", adminSystemRoutes);
