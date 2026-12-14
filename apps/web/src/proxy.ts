import {
	buildContentSecurityPolicy,
	hasSessionCookie,
} from "@workspace/web-core/security";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { DEFAULT_LOCALE, LOCALE_COOKIE } from "./i18n/locales";
import {
	buildLocalizedPath,
	getLocaleFromPathname,
	isPublicLocalizedPath,
	resolvePreferredLocale,
	URL_LOCALE_HEADER,
} from "./i18n/routing";

const DEFAULT_LOCALE_LEADING_SLASHES_PATTERN = /^\/+/u;

function isProtectedRoute(pathname: string): boolean {
	return (
		pathname === "/dashboard" ||
		pathname.startsWith("/dashboard/") ||
		pathname === "/settings" ||
		pathname.startsWith("/settings/") ||
		pathname === "/onboarding" ||
		pathname.startsWith("/onboarding/")
	);
}

function buildDefaultLocaleCanonicalRedirect(
	request: NextRequest,
	pathname: string,
	cspHeader: string
): NextResponse {
	const rawStrippedPath = pathname.slice(DEFAULT_LOCALE.length + 1) || "/";
	const safePath = rawStrippedPath.includes("\\")
		? "/"
		: rawStrippedPath.replace(DEFAULT_LOCALE_LEADING_SLASHES_PATTERN, "/");
	const canonicalUrl = request.nextUrl.clone();
	canonicalUrl.pathname = safePath;
	const response = NextResponse.redirect(canonicalUrl, 308);
	response.headers.set("Content-Security-Policy", cspHeader);
	return response;
}

/**
 * Optimistic Next.js 16 proxy check for protected routes + per-request nonce CSP.
 * Full cryptographic session verification still runs in server layouts/pages.
 */
export function proxy(request: NextRequest) {
	const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
	const extraOrigins = [
		process.env.NEXT_PUBLIC_API_URL,
		process.env.NEXT_PUBLIC_STORAGE_ORIGIN,
	];
	const cspHeader = buildContentSecurityPolicy({
		allowDevMinio: true,
		extraConnectOrigins: extraOrigins,
		extraImageOrigins: extraOrigins,
		isProduction: process.env.NODE_ENV === "production",
		nonce,
		turnstileEnabled: Boolean(
			process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim()
		),
	});
	const preferredLocale = resolvePreferredLocale({
		acceptLanguage: request.headers.get("accept-language"),
		cookieLocale: request.cookies.get(LOCALE_COOKIE)?.value,
	});

	const { pathname, search } = request.nextUrl;

	if (
		pathname === `/${DEFAULT_LOCALE}` ||
		pathname.startsWith(`/${DEFAULT_LOCALE}/`)
	) {
		return buildDefaultLocaleCanonicalRedirect(request, pathname, cspHeader);
	}

	if (isPublicLocalizedPath(pathname)) {
		const pathSuffix = pathname === "/" ? "" : pathname;
		if (preferredLocale !== DEFAULT_LOCALE) {
			const localizedUrl = new URL(
				`/${preferredLocale}${pathSuffix}${search}`,
				request.url
			);
			const response = NextResponse.redirect(localizedUrl);
			response.headers.set("Content-Security-Policy", cspHeader);
			response.headers.set("Vary", "Accept-Language, Cookie");
			return response;
		}

		const requestHeaders = new Headers(request.headers);
		requestHeaders.set("x-nonce", nonce);
		requestHeaders.set("Content-Security-Policy", cspHeader);
		requestHeaders.set(URL_LOCALE_HEADER, DEFAULT_LOCALE);

		const rewriteUrl = new URL(
			`/${DEFAULT_LOCALE}${pathSuffix}${search}`,
			request.url
		);
		const response = NextResponse.rewrite(rewriteUrl, {
			request: {
				headers: requestHeaders,
			},
		});
		response.headers.set("Content-Security-Policy", cspHeader);
		response.headers.set("Vary", "Accept-Language, Cookie");
		return response;
	}

	if (isProtectedRoute(pathname) && !hasSessionCookie(request)) {
		const targetPath = `${pathname}${search}`;
		const signInUrl = new URL(buildLocalizedPath(preferredLocale), request.url);
		signInUrl.searchParams.set("auth", "signin");
		signInUrl.searchParams.set("callbackUrl", targetPath);
		const response = NextResponse.redirect(signInUrl);
		response.headers.set("Content-Security-Policy", cspHeader);
		response.headers.set("X-Robots-Tag", "noindex, nofollow");
		return response;
	}

	const requestHeaders = new Headers(request.headers);
	requestHeaders.set("x-nonce", nonce);
	requestHeaders.set("Content-Security-Policy", cspHeader);
	requestHeaders.delete(URL_LOCALE_HEADER);

	const urlLocale = getLocaleFromPathname(pathname);
	if (urlLocale) {
		requestHeaders.set(URL_LOCALE_HEADER, urlLocale);
	}

	const response = NextResponse.next({
		request: {
			headers: requestHeaders,
		},
	});
	response.headers.set("Content-Security-Policy", cspHeader);
	return response;
}

export const config = {
	matcher: [
		{
			missing: [
				{ key: "next-router-prefetch", type: "header" },
				{ key: "purpose", type: "header", value: "prefetch" },
			],
			source:
				"/((?!api|_next/static|_next/image|(?:sw\\.js|offline\\.html|manifest\\.webmanifest|opengraph-image)$|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml)$).*)",
		},
	],
};
