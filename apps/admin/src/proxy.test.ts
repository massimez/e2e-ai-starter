import { describe, expect, test } from "bun:test";
import { NextRequest } from "next/server";
import { proxy } from "./proxy";

describe("@workspace/admin proxy", () => {
	test("redirects unauthenticated backoffice requests to /sign-in with callbackUrl", () => {
		const response = proxy(
			new NextRequest("http://localhost:3003/users?role=admin")
		);
		expect(response.status).toBe(307);
		expect(response.headers.get("location")).toBe(
			"http://localhost:3003/sign-in?callbackUrl=%2Fusers%3Frole%3Dadmin"
		);
		expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow");
		expect(response.headers.get("content-security-policy")).toContain(
			"frame-ancestors 'none'"
		);
	});

	test("allows /sign-in without a session cookie", () => {
		const response = proxy(new NextRequest("http://localhost:3003/sign-in"));
		expect(response.status).toBe(200);
		expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow");
	});

	test("allows authenticated backoffice requests through to server layout verification", () => {
		const response = proxy(
			new NextRequest("http://localhost:3003/audit", {
				headers: {
					cookie: "better-auth.session_token=test-session-token",
				},
			})
		);
		expect(response.status).toBe(200);
		expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow");
	});

	test("redirects root / without callbackUrl and accepts __Secure- session cookies", () => {
		const rootRedirect = proxy(new NextRequest("http://localhost:3003/"));
		expect(rootRedirect.status).toBe(307);
		expect(rootRedirect.headers.get("location")).toBe(
			"http://localhost:3003/sign-in"
		);

		const secureCookieRes = proxy(
			new NextRequest("https://admin.example.com/users", {
				headers: {
					cookie: "__Secure-better-auth.session_token=prod-token",
				},
			})
		);
		expect(secureCookieRes.status).toBe(200);
	});

	test("includes Turnstile CSP origins only when NEXT_PUBLIC_TURNSTILE_SITE_KEY is set", () => {
		const originalKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
		try {
			delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
			const withoutKey = proxy(
				new NextRequest("http://localhost:3003/sign-in")
			);
			expect(withoutKey.headers.get("content-security-policy")).not.toContain(
				"challenges.cloudflare.com"
			);

			process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "site-key-123";
			const withKey = proxy(new NextRequest("http://localhost:3003/sign-in"));
			expect(withKey.headers.get("content-security-policy")).toContain(
				"challenges.cloudflare.com"
			);
		} finally {
			if (originalKey === undefined) {
				delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
			} else {
				process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = originalKey;
			}
		}
	});
});
