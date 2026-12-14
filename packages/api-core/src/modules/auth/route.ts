import type { MiddlewareHandler } from "hono";
import { env } from "../../env";
import type { AppEnv } from "../../http/context";
import { createErrorResponse } from "../../http/responses";
import { createPublicRouter } from "../../http/routers";
import { auth } from "../../lib/auth/index";
import { extractClientIp } from "../../lib/ip";
import { rateLimiter } from "../../middleware/rate-limiter";

const ALLOWED_IMPERSONATED_ORG_POST_PATHS = new Set([
	"/has-permission",
	"/set-active",
]);

const TRAILING_SLASHES_PATTERN = /\/+$/u;

function extractAuthSubpath(path: string, prefix: string): string | null {
	const marker = `${prefix}/`;
	const idx = path.lastIndexOf(marker);
	if (idx === -1) {
		return null;
	}
	return path.slice(idx + prefix.length);
}

function parseRefererOrigin(referer: string | undefined): string | undefined {
	if (!referer) {
		return undefined;
	}
	const parsed = URL.parse(referer);
	if (
		!parsed ||
		(parsed.protocol !== "http:" && parsed.protocol !== "https:")
	) {
		return undefined;
	}
	return parsed.origin;
}

function isAdminOnlyOrigin(origin: string | undefined): boolean {
	if (!origin) {
		return false;
	}
	return (
		env.ADMIN_ORIGINS.includes(origin) && !env.CORS_ORIGINS.includes(origin)
	);
}

const blockAdminOnlyOrigin: MiddlewareHandler<AppEnv> = async (c, next) => {
	const requestOrigin =
		c.req.header("Origin") ?? parseRefererOrigin(c.req.header("Referer"));
	if (isAdminOnlyOrigin(requestOrigin)) {
		return c.json(
			createErrorResponse(
				"ForbiddenError",
				"This authentication endpoint is not enabled for the platform backoffice origin."
			),
			403
		);
	}
	await next();
};

export const authRoutes = createPublicRouter()
	.use(
		"/list-sessions",
		async (c, next) => {
			await next();
			c.header("Cache-Control", "no-store");
		},
		rateLimiter(60_000, 20)
	)
	// Passwordless email-OTP sign-in is disabled so password + TOTP 2FA cannot be bypassed.
	.use("/sign-in/email-otp", (c) =>
		Promise.resolve(
			c.json(
				createErrorResponse(
					"ForbiddenError",
					"Passwordless email OTP sign-in is disabled."
				),
				403
			)
		)
	)
	// Backoffice origin is password + 2FA only: block sign-up, OAuth, and org endpoints.
	.use("/sign-up/*", blockAdminOnlyOrigin)
	.use("/sign-in/social", blockAdminOnlyOrigin)
	.use("/callback/*", blockAdminOnlyOrigin)
	.use("/organization/*", blockAdminOnlyOrigin)
	// Stricter rate limits for login/signup attempts (10 per minute)
	.use("/sign-in/*", rateLimiter(60_000, 10))
	.use("/sign-up/*", rateLimiter(60_000, 10))
	// Stricter rate limits for OTP and password operations (5 per minute)
	.use("/email-otp/*", rateLimiter(60_000, 5))
	.use("/forget-password/*", rateLimiter(60_000, 5))
	.use("/request-password-reset/*", rateLimiter(60_000, 5))
	.use("/reset-password/*", rateLimiter(60_000, 5))
	.use("/send-verification-email", rateLimiter(60_000, 5))
	.use("/change-password", rateLimiter(60_000, 5))
	.use(
		"/two-factor/*",
		async (c, next) => {
			await next();
			c.header("Cache-Control", "no-store");
		},
		rateLimiter(60_000, 10)
	)
	// Lock down all Better Auth built-in admin plugin routes (including impersonation);
	// all platform backoffice operations must go through `/api/admin/*`.
	.use("/admin/*", (c) =>
		Promise.resolve(
			c.json(
				createErrorResponse(
					"ForbiddenError",
					"Direct Better Auth admin endpoints are disabled. Use /api/admin/* instead."
				),
				403
			)
		)
	)
	// Organization management / invitation abuse protection (20 per minute)
	.use("/organization/*", rateLimiter(60_000, 20), async (c, next) => {
		const subPath = extractAuthSubpath(c.req.path, "/organization")?.replace(
			TRAILING_SLASHES_PATTERN,
			""
		);
		if (
			c.req.method.toUpperCase() === "POST" &&
			!(subPath && ALLOWED_IMPERSONATED_ORG_POST_PATHS.has(subPath))
		) {
			const currentSession = await auth.api.getSession({
				headers: c.req.raw.headers,
				query: { disableCookieCache: true, disableRefresh: true },
			});
			if (currentSession?.session?.impersonatedBy) {
				return c.json(
					createErrorResponse(
						"ForbiddenError",
						"Impersonated sessions cannot run organization mutations"
					),
					403
				);
			}
		}
		await next();
	})
	.all("/*", (c) => {
		const clientIp = extractClientIp(c);
		const headers = new Headers(c.req.raw.headers);
		headers.delete("x-resolved-client-ip");
		if (clientIp) {
			headers.set("x-resolved-client-ip", clientIp);
		}
		return auth.handler(new Request(c.req.raw, { headers }));
	});
