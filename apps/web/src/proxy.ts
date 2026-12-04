import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { DEFAULT_LOCALE, LOCALE_COOKIE } from "./i18n/locales";
import {
	buildLocalizedPath,
	getLocaleFromPathname,
	resolvePreferredLocale,
	URL_LOCALE_HEADER,
} from "./i18n/routing";
import { SESSION_COOKIE_NAMES } from "./lib/session-cookie";

function extractOrigin(rawUrl: string | undefined): string | null {
	if (!rawUrl) {
		return null;
	}
	try {
		return new URL(rawUrl).origin;
	} catch {
		return null;
	}
}

const CLOUDFLARE_TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";

const DEFAULT_LOCALE_LEADING_SLASHES_PATTERN = /^\/+/u;

function buildContentSecurityPolicy(nonce: string, prodEnv: boolean): string {
	const turnstileEnabled = Boolean(
		process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim()
	);
	const connectSources = new Set<string>(["'self'"]);
	const frameSources = new Set<string>(["'self'"]);
	const imageSources = new Set<string>([
		"'self'",
		"data:",
		"blob:",
		"https://lh3.googleusercontent.com",
	]);

	if (turnstileEnabled) {
		connectSources.add(CLOUDFLARE_TURNSTILE_ORIGIN);
		frameSources.add(CLOUDFLARE_TURNSTILE_ORIGIN);
	}

	for (const candidate of [
		process.env.NEXT_PUBLIC_API_URL,
		process.env.NEXT_PUBLIC_STORAGE_ORIGIN,
		process.env.S3_ENDPOINT,
		process.env.S3_PUBLIC_URL,
	]) {
		const origin = extractOrigin(candidate);
		if (origin) {
			connectSources.add(origin);
			imageSources.add(origin);
		}
	}

	if (!prodEnv) {
		connectSources.add("http://localhost:3001");
		connectSources.add("http://localhost:9000");
		connectSources.add("http://127.0.0.1:9000");
		imageSources.add("http://localhost:9000");
		imageSources.add("http://127.0.0.1:9000");
	}

	const scriptTurnstileSource = turnstileEnabled
		? ` ${CLOUDFLARE_TURNSTILE_ORIGIN}`
		: "";
	const scriptDirectives = prodEnv
		? `'self' 'nonce-${nonce}' 'strict-dynamic'${scriptTurnstileSource}`
		: `'self' 'unsafe-inline' 'unsafe-eval'${scriptTurnstileSource}`;

	return [
		"default-src 'self'",
		`script-src ${scriptDirectives}`,
		"style-src 'self' 'unsafe-inline'",
		`img-src ${Array.from(imageSources).join(" ")}`,
		"font-src 'self' data:",
		`connect-src ${Array.from(connectSources).join(" ")}`,
		`frame-src ${Array.from(frameSources).join(" ")}`,
		"worker-src 'self'",
		"manifest-src 'self'",
		"object-src 'none'",
		"base-uri 'self'",
		"form-action 'self'",
		"frame-ancestors 'none'",
	].join("; ");
}

function hasSessionCookie(request: NextRequest): boolean {
	return SESSION_COOKIE_NAMES.some((name) =>
		Boolean(request.cookies.get(name)?.value)
	);
}

function isProtectedRoute(pathname: string): boolean {
	return (
		pathname === "/admin" ||
		pathname.startsWith("/admin/") ||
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
	const cspHeader = buildContentSecurityPolicy(
		nonce,
		process.env.NODE_ENV === "production"
	);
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

	if (pathname === "/") {
		if (preferredLocale !== DEFAULT_LOCALE) {
			const localizedUrl = new URL(`/${preferredLocale}${search}`, request.url);
			const response = NextResponse.redirect(localizedUrl);
			response.headers.set("Content-Security-Policy", cspHeader);
			response.headers.set("Vary", "Accept-Language, Cookie");
			return response;
		}

		const requestHeaders = new Headers(request.headers);
		requestHeaders.set("x-nonce", nonce);
		requestHeaders.set("Content-Security-Policy", cspHeader);
		requestHeaders.set(URL_LOCALE_HEADER, DEFAULT_LOCALE);

		const rewriteUrl = new URL(`/${DEFAULT_LOCALE}${search}`, request.url);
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
