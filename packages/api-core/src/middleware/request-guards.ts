import { createMiddleware } from "hono/factory";
import { env } from "../env";
import type { AppEnv } from "../lib/create-hono-app";
import { AppError, AuthError, ForbiddenError } from "../lib/errors";

const JSON_MEDIA_TYPE = /^application\/(?:[\w.-]+\+)?json$/iu;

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
	requireOriginWithCookie?: boolean;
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
		if (origin !== undefined) {
			if (!allowedOrigins.includes(origin)) {
				throw new ForbiddenError("Untrusted request origin");
			}
			await next();
			return;
		}

		const referer = c.req.header("Referer");
		if (referer !== undefined) {
			const refererOrigin = parseRefererOrigin(referer);
			if (!(refererOrigin && allowedOrigins.includes(refererOrigin))) {
				throw new ForbiddenError("Untrusted request origin");
			}
			await next();
			return;
		}

		if (options.requireOriginWithCookie && c.req.header("Cookie")) {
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
		requireOriginWithCookie: true,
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
