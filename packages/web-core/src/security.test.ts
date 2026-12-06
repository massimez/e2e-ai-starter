import { describe, expect, test } from "bun:test";
import { NextRequest } from "next/server";
import {
	buildBaseSecurityHeaders,
	buildContentSecurityPolicy,
	hasSessionCookie,
} from "./security";

describe("@workspace/web-core security helpers", () => {
	test("builds strict nonce CSP in production and ignores malformed origins", () => {
		const csp = buildContentSecurityPolicy({
			allowDevMinio: true,
			extraConnectOrigins: ["https://api.example.com/v1", "not-a-url"],
			extraImageOrigins: ["https://cdn.example.com/bucket", "ftp://bad.host"],
			isProduction: true,
			nonce: "test-nonce",
			turnstileEnabled: true,
		});

		expect(csp).toContain("'nonce-test-nonce'");
		expect(csp).toContain("'strict-dynamic'");
		expect(csp).not.toContain("'unsafe-eval'");
		expect(csp).not.toContain("http://localhost:9000");
		expect(csp).toContain("https://api.example.com");
		expect(csp).toContain("https://cdn.example.com");
		expect(csp).not.toContain("ftp://bad.host");
		expect(csp).toContain("https://challenges.cloudflare.com");
		expect(csp).toContain("frame-ancestors 'none'");
	});

	test("includes HSTS only in production base security headers", () => {
		const devHeaders = buildBaseSecurityHeaders(false);
		const prodHeaders = buildBaseSecurityHeaders(true);

		expect(devHeaders.some((h) => h.key === "Strict-Transport-Security")).toBe(
			false
		);
		expect(prodHeaders.some((h) => h.key === "Strict-Transport-Security")).toBe(
			true
		);
	});

	test("detects both standard and __Secure- Better Auth session cookies", () => {
		expect(hasSessionCookie(new NextRequest("http://localhost:3003/"))).toBe(
			false
		);
		expect(
			hasSessionCookie(
				new NextRequest("http://localhost:3003/", {
					headers: { cookie: "better-auth.session_token=abc" },
				})
			)
		).toBe(true);
		expect(
			hasSessionCookie(
				new NextRequest("https://admin.example.com/", {
					headers: { cookie: "__Secure-better-auth.session_token=abc" },
				})
			)
		).toBe(true);
	});
});
