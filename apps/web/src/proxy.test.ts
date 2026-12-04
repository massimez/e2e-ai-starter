import { afterEach, describe, expect, test } from "bun:test";
import { NextRequest } from "next/server";
import { LOCALE_COOKIE } from "./i18n/locales";
import { URL_LOCALE_HEADER } from "./i18n/routing";
import { proxy, config as proxyConfig } from "./proxy";

describe("proxy Content-Security-Policy for Turnstile", () => {
	const originalSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

	afterEach(() => {
		if (originalSiteKey === undefined) {
			delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
		} else {
			process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = originalSiteKey;
		}
	});

	test("omits Cloudflare Turnstile origins when site key is unset", () => {
		delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
		const response = proxy(new NextRequest("http://localhost:3000/"));
		const csp = response.headers.get("Content-Security-Policy") ?? "";
		expect(csp).not.toContain("https://challenges.cloudflare.com");
		expect(csp).toContain("frame-src 'self'");
	});

	test("allows Cloudflare Turnstile script, frame, and connect origins when enabled", () => {
		process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "1x00000000000000000000AA";
		const response = proxy(new NextRequest("http://localhost:3000/"));
		const csp = response.headers.get("Content-Security-Policy") ?? "";
		expect(csp).toContain("script-src");
		expect(csp).toContain("https://challenges.cloudflare.com");
		expect(csp).toContain("frame-src 'self' https://challenges.cloudflare.com");
		expect(csp).toContain(
			"connect-src 'self' https://challenges.cloudflare.com"
		);
	});
});

describe("proxy hybrid locale routing with default /", () => {
	test("rewrites / to /en for default locale and redirects / to non-default preferred locales", () => {
		const defaultResponse = proxy(new NextRequest("http://localhost:3000/"));
		expect(defaultResponse.status).toBe(200);
		expect(defaultResponse.headers.get("x-middleware-rewrite")).toBe(
			"http://localhost:3000/en"
		);
		expect(
			defaultResponse.headers.get(`x-middleware-request-${URL_LOCALE_HEADER}`)
		).toBe("en");
		expect(defaultResponse.headers.get("Vary")).toBe("Accept-Language, Cookie");

		const cookieResponse = proxy(
			new NextRequest(
				"http://localhost:3000/?auth=signin&callbackUrl=%2Fdashboard",
				{
					headers: {
						"accept-language": "ar-SA,ar;q=0.9",
						cookie: `${LOCALE_COOKIE}=fr`,
					},
				}
			)
		);
		expect(cookieResponse.status).toBe(307);
		expect(cookieResponse.headers.get("location")).toBe(
			"http://localhost:3000/fr?auth=signin&callbackUrl=%2Fdashboard"
		);

		const acceptLanguageResponse = proxy(
			new NextRequest("http://localhost:3000/", {
				headers: {
					"accept-language": "ar-SA,ar;q=0.9,en;q=0.8",
				},
			})
		);
		expect(acceptLanguageResponse.status).toBe(307);
		expect(acceptLanguageResponse.headers.get("location")).toBe(
			"http://localhost:3000/ar"
		);
	});

	test("redirects /en permanently to / so default locale has a single canonical URL", () => {
		const rootDefaultPrefix = proxy(
			new NextRequest("http://localhost:3000/en?auth=signin")
		);
		expect(rootDefaultPrefix.status).toBe(308);
		expect(rootDefaultPrefix.headers.get("location")).toBe(
			"http://localhost:3000/?auth=signin"
		);

		const doubleSlashAttempt = proxy(
			new NextRequest("http://localhost:3000/en//evil.com?next=1")
		);
		expect(doubleSlashAttempt.status).toBe(308);
		expect(doubleSlashAttempt.headers.get("location")).toBe(
			"http://localhost:3000/evil.com?next=1"
		);

		const backslashAttempt = proxy(
			new NextRequest("http://localhost:3000/en/%5Cevil.com")
		);
		expect(backslashAttempt.status).toBe(308);
		expect(new URL(backslashAttempt.headers.get("location") ?? "").origin).toBe(
			"http://localhost:3000"
		);
	});

	test("forwards x-url-locale only on localized public paths and strips spoofed headers on app routes", () => {
		const localizedResponse = proxy(
			new NextRequest("http://localhost:3000/fr")
		);
		expect(localizedResponse.status).toBe(200);
		expect(
			localizedResponse.headers.get(`x-middleware-request-${URL_LOCALE_HEADER}`)
		).toBe("fr");

		const spoofedAppResponse = proxy(
			new NextRequest("http://localhost:3000/dashboard", {
				headers: {
					cookie: "better-auth.session_token=valid-token",
					[URL_LOCALE_HEADER]: "ar",
				},
			})
		);
		expect(spoofedAppResponse.status).toBe(200);
		expect(
			spoofedAppResponse.headers.get(
				`x-middleware-request-${URL_LOCALE_HEADER}`
			)
		).toBeNull();
	});
});

describe("proxy onboarding gate protection and CSP", () => {
	test("protects both /dashboard/:path* and /onboarding and sets CSP header", () => {
		const unauthOnboardingResponse = proxy(
			new NextRequest("http://localhost:3000/onboarding")
		);
		expect(unauthOnboardingResponse.status).toBe(307);
		expect(unauthOnboardingResponse.headers.get("location")).toBe(
			"http://localhost:3000/?auth=signin&callbackUrl=%2Fonboarding"
		);
		expect(
			unauthOnboardingResponse.headers.get("Content-Security-Policy")
		).toBeTruthy();

		const unauthDashboardResponse = proxy(
			new NextRequest("http://localhost:3000/dashboard/ai", {
				headers: {
					cookie: `${LOCALE_COOKIE}=fr`,
				},
			})
		);
		expect(unauthDashboardResponse.status).toBe(307);
		expect(unauthDashboardResponse.headers.get("location")).toBe(
			"http://localhost:3000/fr?auth=signin&callbackUrl=%2Fdashboard%2Fai"
		);

		const unauthWorkspaceSettingsResponse = proxy(
			new NextRequest("http://localhost:3000/settings/workspace/members")
		);
		expect(unauthWorkspaceSettingsResponse.status).toBe(307);
		expect(unauthWorkspaceSettingsResponse.headers.get("location")).toBe(
			"http://localhost:3000/?auth=signin&callbackUrl=%2Fsettings%2Fworkspace%2Fmembers"
		);

		const authRequest = new NextRequest("http://localhost:3000/onboarding", {
			headers: {
				cookie: "better-auth.session_token=valid-token",
			},
		});
		const authResponse = proxy(authRequest);
		expect(authResponse.status).toBe(200);
		expect(authResponse.headers.get("Content-Security-Policy")).toBeTruthy();

		const publicResponse = proxy(new NextRequest("http://localhost:3000/"));
		expect(publicResponse.status).toBe(200);
		expect(publicResponse.headers.get("Content-Security-Policy")).toBeTruthy();
		expect(publicResponse.headers.get("X-Robots-Tag")).toBeNull();
	});
});

test.each([
	"/sw.js",
	"/offline.html",
	"/manifest.webmanifest",
	"/pwa/icon-192.png",
	"/apple-icon.png",
	"/favicon.ico",
	"/opengraph-image",
	"/robots.txt",
	"/sitemap.xml",
])("serves the public PWA asset %s without the page proxy", (url) => {
	const [matcher] = proxyConfig.matcher;
	expect(matcher?.source).toBeDefined();
	expect(url).not.toMatch(new RegExp(`^${matcher?.source}$`, "u"));
});

test.each([
	"/",
	"/en",
	"/fr",
	"/ar",
	"/dashboard",
	"/dashboard/ai",
	"/admin",
	"/onboarding",
	"/settings/account",
	"/sw.js/foo",
	"/offline.html/bar",
	"/manifest.webmanifest/extra",
	"/opengraph-image/extra",
	"/robots-txt",
	"/sitemap-xml",
])("matches %s with the page proxy for CSP and route guards", (url) => {
	const [matcher] = proxyConfig.matcher;
	expect(matcher?.source).toBeDefined();
	expect(url).toMatch(new RegExp(`^${matcher?.source}$`, "u"));
});

test.each([
	"/admin",
	"/admin/audit",
	"/settings",
	"/settings/account",
	"/settings/account/profile",
	"/settings/account/security",
])("preserves the destination when signing in to %s", (path) => {
	const response = proxy(new NextRequest(`http://localhost:3000${path}`));
	expect(response.status).toBe(307);
	expect(response.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
	expect(response.headers.get("location")).toBe(
		`http://localhost:3000/?auth=signin&callbackUrl=${encodeURIComponent(path)}`
	);
});
