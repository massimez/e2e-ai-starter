import { createMiddleware } from "hono/factory";
import { env } from "../env";
import type { AppEnv } from "../lib/create-hono-app";
import { AppError, AuthError, ForbiddenError } from "../lib/errors";

const JSON_MEDIA_TYPE = /^application\/(?:[\w.-]+\+)?json$/iu;
const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export const requireNonImpersonatedSession = createMiddleware<AppEnv>(
	async (c, next) => {
		const session = c.get("session");
		if (!session) {
			throw new AuthError("Authentication required");
		}
		if (session.impersonatedBy) {
			throw new ForbiddenError("Impersonated sessions cannot run this action");
		}
		await next();
	}
);

export interface TrustedOriginOptions {
	rejectSameSite?: boolean;
	requireOriginWithCookie?: boolean | "mutations";
}

function parseRefererOrigin(referer: string): string | null {
	const parsed = URL.parse(referer);
	if (
		!parsed ||
		(parsed.protocol !== "http:" && parsed.protocol !== "https:")
	) {
		return null;
	}
	return parsed.origin;
}

export function createTrustedOriginMiddleware(
	getAllowedOrigins: () => readonly string[],
	options: TrustedOriginOptions = {}
) {
	return createMiddleware<AppEnv>(async (c, next) => {
		const secFetchSite = c.req.header("Sec-Fetch-Site");
		if (secFetchSite === "cross-site") {
			throw new ForbiddenError("Cross-site requests are not allowed");
		}
		if (
			options.rejectSameSite &&
			secFetchSite !== undefined &&
			secFetchSite !== "same-origin" &&
			secFetchSite !== "none"
		) {
			throw new ForbiddenError("Cross-origin requests are not allowed");
		}

		const allowedOrigins = getAllowedOrigins();
		const origin = c.req.header("Origin");
		const referer = c.req.header("Referer");
		const requestOrigin =
			origin ??
			(referer === undefined ? undefined : parseRefererOrigin(referer));
		if (requestOrigin !== undefined) {
			if (requestOrigin === null || !allowedOrigins.includes(requestOrigin)) {
				throw new ForbiddenError("Untrusted request origin");
			}
			await next();
			return;
		}

		const requireOrigin =
			options.requireOriginWithCookie === true ||
			(options.requireOriginWithCookie === "mutations" &&
				!READ_METHODS.has(c.req.method.toUpperCase()));
		if (requireOrigin && c.req.header("Cookie")) {
			throw new ForbiddenError("Missing request origin");
		}

		await next();
	});
}

export const requireTrustedOrigin = createTrustedOriginMiddleware(
	() => env.CORS_ORIGINS
);

export const requireTrustedAdminOrigin = createTrustedOriginMiddleware(
	() => env.ADMIN_ORIGINS,
	{
		rejectSameSite: true,
		requireOriginWithCookie: "mutations",
	}
);

export const requireJsonContentType = createMiddleware<AppEnv>(
	async (c, next) => {
		const mediaType = c.req.header("Content-Type")?.split(";")[0]?.trim() ?? "";
		if (!JSON_MEDIA_TYPE.test(mediaType)) {
			throw new AppError("This action requires a JSON body", 415);
		}
		await next();
	}
);
