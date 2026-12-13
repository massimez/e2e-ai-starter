import { createApp } from "./lib/create-hono-app";
import { auditMiddleware } from "./middleware/audit";
import { rateLimiter } from "./middleware/rate-limiter";
import { adminRoutes } from "./modules/admin/route";
import { authRoutes } from "./modules/auth/route";
import { billingRoutes } from "./modules/billing/route";
import { healthRoutes } from "./modules/health/route";
import { createNotificationRoutes } from "./modules/notification/route";
import type { notificationService } from "./modules/notification/service";
import { organizationRoutes } from "./modules/organization/route";
import { createStorageRoutes } from "./modules/storage/route";
import type { storageService } from "./modules/storage/service";

export interface CoreServices {
	notifications: typeof notificationService;
	storage: typeof storageService;
}

/**
 * Creates the base SaaS API Hono application with global IP rate limiting,
 * audit middleware, `/api` basePath, and all core platform routes mounted.
 *
 * Downstream apps chain project-specific routes on the returned app:
 * `export const app = createCoreApiApp().route("/my-feature", myFeatureRoutes);`
 */
export function createCoreApiApp(services: Partial<CoreServices> = {}) {
	const globalIpRateLimiter = rateLimiter(60_000, 300, {
		identity: "ip",
		operation: "api:global",
	});

	return (
		createApp()
			// Global per-IP flood shield before auth/audit (exempts liveness probes)
			.use("/api/*", async (c, next) => {
				if (c.req.path === "/api/health" || c.req.path === "/api/health/live") {
					await next();
					return;
				}
				return await globalIpRateLimiter(c, next);
			})
			.use("*", auditMiddleware)
			.basePath("/api")
			.route("/health", healthRoutes)
			.route("/auth", authRoutes)
			.route("/admin", adminRoutes)
			.route("/billing", billingRoutes)
			.route("/organizations", organizationRoutes)
			.route("/storage", createStorageRoutes(services.storage))
			.route("/notifications", createNotificationRoutes(services.notifications))
	);
}

export type CoreApiAppType = ReturnType<typeof createCoreApiApp>;
