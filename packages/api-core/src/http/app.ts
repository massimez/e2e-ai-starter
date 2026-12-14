import { sanitizeRequestPath } from "@workspace/shared/logger";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import { env } from "../env";
import { httpLoggerMiddleware } from "../middleware/http-logger";
import { requestIdMiddleware } from "../middleware/request-id";
import type { AppEnv } from "./context";
import { handleApiError } from "./error-handler";
import { createErrorResponse } from "./responses";

const DEFAULT_API_BODY_LIMIT_BYTES = 2 * 1024 * 1024; // 2 MB for API JSON bodies

function isApiPathPrefix(path: string, prefix: string): boolean {
	return path === prefix || path.startsWith(`${prefix}/`);
}

function isAllowedCorsOrigin(path: string, origin: string): boolean {
	if (isApiPathPrefix(path, "/api/admin")) {
		return env.ADMIN_ORIGINS.includes(origin);
	}
	if (
		isApiPathPrefix(path, "/api/auth") ||
		isApiPathPrefix(path, "/api/health")
	) {
		return (
			env.CORS_ORIGINS.includes(origin) || env.ADMIN_ORIGINS.includes(origin)
		);
	}
	return env.CORS_ORIGINS.includes(origin);
}

export function createApp() {
	const app = new Hono<AppEnv>();

	app.use(requestIdMiddleware());
	app.use(secureHeaders());
	app.use(httpLoggerMiddleware());
	app.use(
		"/api/*",
		cors({
			allowHeaders: [
				"Content-Type",
				"Authorization",
				"Idempotency-Key",
				"x-organization-id",
				"x-request-id",
			],
			allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
			credentials: true,
			exposeHeaders: [
				"Content-Disposition",
				"x-request-id",
				"X-AI-Thread-Id",
				"X-RateLimit-Limit",
				"X-RateLimit-Remaining",
				"X-RateLimit-Reset",
				"Retry-After",
			],
			origin: (origin, c) => {
				if (!origin) {
					return null;
				}
				if (isAllowedCorsOrigin(c.req.path, origin)) {
					return origin;
				}
				return null;
			},
		})
	);
	app.use(
		"/api/*",
		bodyLimit({
			maxSize: DEFAULT_API_BODY_LIMIT_BYTES,
			onError: (ctx) =>
				ctx.json(
					createErrorResponse(
						"PayloadTooLarge",
						"Request body exceeds 2MB limit"
					),
					413
				),
		})
	);

	app.onError(handleApiError);

	app.notFound((c) =>
		c.json(
			createErrorResponse(
				"NotFound",
				`Path ${sanitizeRequestPath(c.req.path)} not found`
			),
			404
		)
	);

	return app;
}
