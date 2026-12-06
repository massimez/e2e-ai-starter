import { describe, expect, expectTypeOf, test } from "bun:test";
import type { AppType } from "@workspace/api/hc";
import { hc } from "hono/client";
import {
	ApiError,
	fetchWithTimeout,
	orgHeadersInit,
	parseApiData,
	parseApiResponse,
} from "./api-client";

describe("@workspace/web-core api client helpers", () => {
	test("parseApiData infers the success payload from a typed response", async () => {
		type Envelope =
			| { data: { unreadCount: number }; success: true }
			| { error: { message: string }; success: false };
		const result = await parseApiData({
			json: (): Promise<Envelope> =>
				Promise.resolve({ data: { unreadCount: 3 }, success: true }),
			ok: true,
			status: 200,
		});

		expectTypeOf(result).toEqualTypeOf<{ unreadCount: number }>();
		expect(result).toEqual({ unreadCount: 3 });
	});

	test("parseApiResponse unwraps success envelope data", async () => {
		const response = new Response(
			JSON.stringify({ data: { unreadCount: 3 }, success: true }),
			{
				headers: { "content-type": "application/json" },
				status: 200,
			}
		);

		const result = await parseApiResponse<{ unreadCount: number }>(response);
		expect(result).toEqual({ unreadCount: 3 });
	});

	test("parseApiResponse throws structured ApiError on failure envelope", async () => {
		const response = new Response(
			JSON.stringify({
				error: {
					issues: [
						{ code: "invalid_type", message: "Bad field", path: ["name"] },
					],
					message: "Validation failed",
					name: "ValidationError",
				},
				success: false,
			}),
			{
				headers: { "content-type": "application/json" },
				status: 400,
			}
		);

		try {
			await parseApiResponse(response);
			throw new Error("Expected ApiError");
		} catch (error) {
			expect(error).toBeInstanceOf(ApiError);
			const apiError = error as ApiError;
			expect(apiError.status).toBe(400);
			expect(apiError.name).toBe("ValidationError");
			expect(apiError.message).toBe("Validation failed");
			expect(apiError.issues).toHaveLength(1);
		}
	});

	test("parseApiResponse falls back cleanly when body is non-JSON", async () => {
		const response = new Response("Bad Gateway", { status: 502 });

		await expect(parseApiResponse(response)).rejects.toThrow(
			"Request failed with status 502"
		);
	});

	test("parseApiResponse throws ApiError when a 200 response has an empty or non-JSON body", async () => {
		const emptyOk = new Response(null, { status: 200 });
		await expect(parseApiResponse(emptyOk)).rejects.toThrow(
			"Received an invalid response from the server"
		);

		const noContent = new Response(null, { status: 204 });
		await expect(parseApiResponse<void>(noContent)).resolves.toBeUndefined();
	});

	test("fetchWithTimeout rejects immediately when user signal is aborted", async () => {
		const controller = new AbortController();
		controller.abort();

		await expect(
			fetchWithTimeout("http://127.0.0.1:1/never", {
				signal: controller.signal,
			})
		).rejects.toThrow();
	});

	test("orgHeadersInit preserves Content-Type: application/json on Hono RPC JSON requests", async () => {
		let capturedHeaders: Headers | undefined;
		let capturedBody: BodyInit | null | undefined;

		const testClient = hc<AppType>("http://localhost:3000", {
			fetch: (_input: RequestInfo | URL, init?: RequestInit) => {
				capturedHeaders = new Headers(init?.headers);
				capturedBody = init?.body;
				return Promise.resolve(
					new Response(JSON.stringify({ data: { id: "1" }, success: true }), {
						headers: { "content-type": "application/json" },
						status: 201,
					})
				);
			},
		});

		await testClient.api.storage.folders.$post(
			{ json: { name: "Documents" } },
			orgHeadersInit("org_123")
		);

		expect(capturedHeaders?.get("x-organization-id")).toBe("org_123");
		expect(capturedHeaders?.get("content-type")).toBe("application/json");
		expect(capturedBody).toBe(JSON.stringify({ name: "Documents" }));
	});
});
