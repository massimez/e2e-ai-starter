import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { NextRequest } from "next/server";
import { GET, OPTIONS, POST } from "./route";

describe("apps/admin runtime API proxy boundary", () => {
	afterEach(() => {
		mock.restore();
	});

	test("blocks non-backoffice Better Auth and tenant endpoints before hitting upstream", async () => {
		const fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(
			new Response(JSON.stringify({ ok: true }), { status: 200 })
		);

		const disallowedUrls = [
			"http://localhost:3003/api/auth/sign-in/email-otp",
			"http://localhost:3003/api/auth/sign-up/email",
			"http://localhost:3003/api/auth/sign-in/social",
			"http://localhost:3003/api/auth/callback/google",
			"http://localhost:3003/api/auth/organization/list",
			"http://localhost:3003/api/auth/admin/impersonate-user",
			"http://localhost:3003/api/auth/delete-user",
			"http://localhost:3003/api/storage/files",
		];

		const responses = await Promise.all(
			disallowedUrls.map((url) =>
				POST(
					new NextRequest(url, {
						headers: {
							Origin: "http://localhost:3003",
							"Sec-Fetch-Site": "same-origin",
						},
						method: "POST",
					})
				)
			)
		);
		for (const res of responses) {
			expect(res.status).toBe(404);
		}
		expect(fetchSpy).not.toHaveBeenCalled();
	});

	test("rejects sibling-origin browser requests and strips CORS headers from allowed backoffice endpoints", async () => {
		const fetchSpy = spyOn(globalThis, "fetch").mockImplementation((() =>
			Promise.resolve(
				new Response(JSON.stringify({ ok: true }), {
					headers: {
						"access-control-allow-credentials": "true",
						"access-control-allow-origin": "http://localhost:3000",
						"content-type": "application/json",
					},
					status: 200,
				})
			)) as unknown as typeof fetch);

		const crossOriginGet = await GET(
			new NextRequest("http://localhost:3003/api/auth/get-session", {
				headers: {
					Origin: "http://localhost:3000",
					"Sec-Fetch-Site": "same-site",
				},
			})
		);
		const preflight = await OPTIONS(
			new NextRequest("http://localhost:3003/api/auth/get-session", {
				headers: { Origin: "http://localhost:3000" },
				method: "OPTIONS",
			})
		);
		expect(crossOriginGet.status).toBe(403);
		expect(preflight.status).toBe(403);
		expect(fetchSpy).not.toHaveBeenCalled();

		const allowedReset = await POST(
			new NextRequest(
				"http://localhost:3003/api/auth/email-otp/request-password-reset",
				{
					headers: {
						Origin: "http://localhost:3003",
						"Sec-Fetch-Site": "same-origin",
					},
					method: "POST",
				}
			)
		);
		const allowedOverview = await GET(
			new NextRequest("http://localhost:3003/api/admin/overview", {
				headers: { "Sec-Fetch-Site": "same-origin" },
			})
		);

		expect(allowedReset.status).toBe(200);
		expect(allowedOverview.status).toBe(200);
		expect(
			allowedOverview.headers.get("access-control-allow-origin")
		).toBeNull();
		expect(fetchSpy).toHaveBeenCalledTimes(2);
	});
});
