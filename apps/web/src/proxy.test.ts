import { afterEach, describe, expect, test } from "bun:test";
import { NextRequest } from "next/server";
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
			new NextRequest("http://localhost:3000/dashboard/ai")
		);
		expect(unauthDashboardResponse.status).toBe(307);
		expect(unauthDashboardResponse.headers.get("location")).toBe(
			"http://localhost:3000/?auth=signin&callbackUrl=%2Fdashboard%2Fai"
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
