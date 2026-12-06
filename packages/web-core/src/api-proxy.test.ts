import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { NextRequest } from "next/server";
import { createApiProxyHandler } from "./api-proxy";

describe("@workspace/web-core runtime API proxy", () => {
	const originalInternal = process.env.INTERNAL_API_URL;
	const originalPublicApi = process.env.NEXT_PUBLIC_API_URL;

	afterEach(() => {
		mock.restore();
		if (originalInternal === undefined) {
			delete process.env.INTERNAL_API_URL;
		} else {
			process.env.INTERNAL_API_URL = originalInternal;
		}
		if (originalPublicApi === undefined) {
			delete process.env.NEXT_PUBLIC_API_URL;
		} else {
			process.env.NEXT_PUBLIC_API_URL = originalPublicApi;
		}
	});

	test("resolves INTERNAL_API_URL at request time and forwards query, headers, and multiple Set-Cookie headers", async () => {
		process.env.INTERNAL_API_URL = "http://api-blue:3001";
		const { GET, POST } = createApiProxyHandler();
		const capturedCalls: Array<{ init?: RequestInit; url: string }> = [];

		spyOn(globalThis, "fetch").mockImplementation(((
			input: RequestInfo | URL,
			init?: RequestInit
		) => {
			capturedCalls.push({ init, url: String(input) });
			const headers = new Headers({
				"content-encoding": "gzip",
				"content-length": "999",
				"content-type": "application/json",
			});
			headers.append("set-cookie", "better-auth.session_token=abc; Path=/");
			headers.append("set-cookie", "active_org=org_1; Path=/");
			return Promise.resolve(
				new Response(JSON.stringify({ ok: true }), {
					headers,
					status: 200,
				})
			);
		}) as typeof fetch);

		const res1 = await GET(
			new NextRequest("http://localhost:3000/api/ai/threads?limit=10", {
				headers: {
					cookie: "better-auth.session_token=abc",
					"x-organization-id": "org_1",
				},
			})
		);

		expect(res1.status).toBe(200);
		expect(capturedCalls[0]?.url).toBe(
			"http://api-blue:3001/api/ai/threads?limit=10"
		);
		const forwardedHeaders = new Headers(capturedCalls[0]?.init?.headers);
		expect(forwardedHeaders.get("x-organization-id")).toBe("org_1");
		expect(forwardedHeaders.get("cookie")).toBe(
			"better-auth.session_token=abc"
		);
		expect(res1.headers.get("content-encoding")).toBeNull();
		expect(res1.headers.get("content-length")).toBeNull();
		expect(res1.headers.getSetCookie()).toEqual([
			"better-auth.session_token=abc; Path=/",
			"active_org=org_1; Path=/",
		]);

		process.env.INTERNAL_API_URL = "http://api-green:3002/";
		await POST(
			new NextRequest("http://localhost:3000/api/ai/chat", {
				body: JSON.stringify({ messages: [] }),
				headers: { "content-type": "application/json" },
				method: "POST",
			})
		);
		expect(capturedCalls[1]?.url).toBe("http://api-green:3002/api/ai/chat");
		expect(capturedCalls[1]?.init?.redirect).toBe("manual");
	});

	test("blocks disallowed prefixes on segment boundaries without calling upstream", async () => {
		const fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(
			new Response(JSON.stringify({ ok: true }), { status: 200 })
		);

		const webProxy = createApiProxyHandler({
			blockedPrefixes: ["/api/admin"],
		});

		const blockedExact = await webProxy.GET(
			new NextRequest("http://localhost:3000/api/admin")
		);
		const blockedNested = await webProxy.GET(
			new NextRequest("http://localhost:3000/api/admin/users")
		);
		expect(blockedExact.status).toBe(404);
		expect(blockedNested.status).toBe(404);
		expect(fetchSpy).not.toHaveBeenCalled();

		const allowedSimilar = await webProxy.GET(
			new NextRequest("http://localhost:3000/api/administrator")
		);
		expect(allowedSimilar.status).toBe(200);
		expect(fetchSpy).toHaveBeenCalledTimes(1);
	});

	test("blocks percent-encoded, uppercase, double-encoded, and malformed path bypass attempts", async () => {
		const fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(
			new Response(JSON.stringify({ ok: true }), { status: 200 })
		);

		const webProxy = createApiProxyHandler({
			blockedPrefixes: ["/api/admin"],
		});

		const bypassUrls = [
			"http://localhost:3000/api/%61dmin/users",
			"http://localhost:3000/api/admi%6e/audit/export",
			"http://localhost:3000/api/ADMIN/overview",
			"http://localhost:3000/api/%2561dmin/users",
			"http://localhost:3000/api/admin%2fusers",
			"http://localhost:3000/api/users/%2e%2e/admin/users",
			"http://localhost:3000/api//admin/users",
		];

		const responses = await Promise.all(
			bypassUrls.map((url) => webProxy.GET(new NextRequest(url)))
		);
		for (const res of responses) {
			expect(res.status).toBe(404);
		}
		expect(fetchSpy).not.toHaveBeenCalled();
	});

	test("enforces allowedPrefixes strictly for apps/admin", async () => {
		const fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(
			new Response(JSON.stringify({ ok: true }), { status: 200 })
		);

		const adminProxy = createApiProxyHandler({
			allowedPrefixes: ["/api/admin", "/api/auth", "/api/health"],
		});

		const disallowedTenant = await adminProxy.GET(
			new NextRequest("http://localhost:3003/api/storage/files")
		);
		expect(disallowedTenant.status).toBe(404);
		expect(fetchSpy).not.toHaveBeenCalled();

		const allowedAdmin = await adminProxy.GET(
			new NextRequest("http://localhost:3003/api/admin/overview")
		);
		const allowedAuth = await adminProxy.GET(
			new NextRequest("http://localhost:3003/api/auth/get-session")
		);
		expect(allowedAdmin.status).toBe(200);
		expect(allowedAuth.status).toBe(200);
		expect(fetchSpy).toHaveBeenCalledTimes(2);
	});

	test("returns structured 502 JSON envelope when upstream API is unreachable", async () => {
		process.env.INTERNAL_API_URL = "http://127.0.0.1:3999";
		const { GET } = createApiProxyHandler();
		spyOn(globalThis, "fetch").mockRejectedValueOnce(
			new Error("Connection refused")
		);

		const res = await GET(
			new NextRequest("http://localhost:3000/api/health/ready")
		);
		expect(res.status).toBe(502);
		const body = (await res.json()) as {
			error: { message: string; name: string };
			success: boolean;
		};
		expect(body.success).toBe(false);
		expect(body.error.name).toBe("BadGatewayError");
		expect(body.error.message).toBe("Upstream API service is unavailable");
	});

	test("strips upstream Access-Control-* response headers and spoofed x-resolved-client-ip", async () => {
		const capturedHeaders: Headers[] = [];
		spyOn(globalThis, "fetch").mockImplementation(((_input, init) => {
			capturedHeaders.push(new Headers(init?.headers));
			return Promise.resolve(
				new Response(JSON.stringify({ ok: true }), {
					headers: {
						"access-control-allow-credentials": "true",
						"access-control-allow-origin": "https://app.example.com",
						"access-control-expose-headers": "x-request-id",
						"content-type": "application/json",
					},
					status: 200,
				})
			);
		}) as typeof fetch);

		const { GET } = createApiProxyHandler();
		const res = await GET(
			new NextRequest("http://localhost:3003/api/auth/get-session", {
				headers: {
					"x-resolved-client-ip": "1.2.3.4",
				},
			})
		);

		expect(res.status).toBe(200);
		expect(capturedHeaders[0]?.get("x-resolved-client-ip")).toBeNull();
		expect(res.headers.get("access-control-allow-origin")).toBeNull();
		expect(res.headers.get("access-control-allow-credentials")).toBeNull();
		expect(res.headers.get("access-control-expose-headers")).toBeNull();
	});

	test("enforces same-origin requests when enforceSameOrigin is enabled", async () => {
		const fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(
			new Response(JSON.stringify({ ok: true }), { status: 200 })
		);

		const strictProxy = createApiProxyHandler({
			allowedOrigins: ["https://admin.example.com"],
			enforceSameOrigin: true,
		});

		const blocked = await Promise.all([
			strictProxy.OPTIONS(
				new NextRequest("http://localhost:3003/api/auth/get-session", {
					headers: { Origin: "https://app.example.com" },
					method: "OPTIONS",
				})
			),
			strictProxy.GET(
				new NextRequest("http://localhost:3003/api/auth/get-session", {
					headers: {
						Origin: "https://app.example.com",
						"Sec-Fetch-Site": "same-site",
					},
				})
			),
			strictProxy.POST(
				new NextRequest("http://localhost:3003/api/auth/sign-out", {
					headers: {
						Referer: "https://app.example.com/dashboard",
					},
					method: "POST",
				})
			),
			strictProxy.GET(
				new NextRequest("http://localhost:3003/api/auth/list-sessions", {
					headers: {
						"Sec-Fetch-Site": "cross-site",
					},
				})
			),
		]);
		for (const res of blocked) {
			expect(res.status).toBe(403);
		}
		expect(fetchSpy).not.toHaveBeenCalled();

		const allowedBehindTlsProxy = await strictProxy.POST(
			new NextRequest("http://0.0.0.0:3003/api/auth/sign-out", {
				headers: {
					Origin: "https://admin.example.com",
					"Sec-Fetch-Site": "same-origin",
				},
				method: "POST",
			})
		);
		expect(allowedBehindTlsProxy.status).toBe(200);
		expect(fetchSpy).toHaveBeenCalledTimes(1);
	});
});
