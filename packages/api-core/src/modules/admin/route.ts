import { createRouter } from "../../lib/create-hono-app";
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
		requireTrustedAdminOrigin,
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
