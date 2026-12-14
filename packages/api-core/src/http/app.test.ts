import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { env } from "../env";
import { AppError } from "../lib/errors";
import { createApp } from "./app";
import { buildPaginationMeta, createSuccessResponse } from "./responses";
import { jsonValidator, paramValidator, queryValidator } from "./validators";

const app = createApp()
	.post(
		"/api/items/:id",
		paramValidator(z.object({ id: z.string() })),
		queryValidator(z.object({ limit: z.coerce.number().int() })),
		jsonValidator(z.object({ name: z.string().trim() })),
		(c) =>
			c.json(
				createSuccessResponse({
					id: c.req.valid("param").id,
					limit: c.req.valid("query").limit,
					name: c.req.valid("json").name,
				}),
				201
			)
	)
	.get("/api/unavailable", () => {
		throw new AppError("private dependency detail", 503, "NOT_READY", [
			"service",
		]);
	})
	.get("/api/safe-provider-error", () => {
		throw new AppError("Curated provider outage message", {
			code: "AI_STREAM_FAILED",
			exposeMessage: true,
			statusCode: 502,
		});
	});

const headers = {
	"content-type": "application/json",
	"x-request-id": "test-http",
};

describe("HTTP app contracts", () => {
	test("combines validated params, coerced query values and JSON", async () => {
		const response = await app.request("/api/items/abc?limit=2", {
			method: "POST",
			headers,
			body: JSON.stringify({ name: "  sample  " }),
		});
		expect(response.status).toBe(201);
		expect(await response.json()).toEqual({
			success: true,
			data: { id: "abc", limit: 2, name: "sample" },
		});
	});

	test("keeps field paths and the validation error envelope", async () => {
		const response = await app.request("/api/items/abc?limit=2", {
			method: "POST",
			headers,
			body: "{}",
		});
		expect(response.status).toBe(400);
		expect(await response.json()).toMatchObject({
			success: false,
			error: {
				name: "ValidationError",
				issues: [{ code: "invalid_type", path: ["name"] }],
			},
		});
	});

	test("request ID, security headers and CORS apply before the body limit", async () => {
		const [origin] = env.CORS_ORIGINS;
		if (!origin) {
			throw new Error("Expected a configured web origin");
		}
		const response = await app.request("/api/items/abc?limit=2", {
			method: "POST",
			headers: { ...headers, origin },
			body: "x".repeat(2 * 1024 * 1024 + 1),
		});
		expect(response.status).toBe(413);
		expect(response.headers.get("x-request-id")).toBe("test-http");
		expect(response.headers.get("x-content-type-options")).toBe("nosniff");
		expect(response.headers.get("access-control-allow-origin")).toBe(origin);
		expect(await response.json()).toMatchObject({
			success: false,
			error: { name: "PayloadTooLarge" },
		});
	});

	test("redacts private server messages in errors and field issues", async () => {
		const response = await app.request("/api/unavailable", { headers });
		expect(response.status).toBe(503);
		expect(response.headers.get("x-request-id")).toBe("test-http");
		expect(await response.json()).toEqual({
			success: false,
			error: {
				name: "AppError",
				code: "NOT_READY",
				message: "Service unavailable",
				issues: [
					{
						code: "NOT_READY",
						message: "Service unavailable",
						path: ["service"],
					},
				],
			},
		});
	});

	test("preserves curated AppError messages when exposeMessage is true", async () => {
		const response = await app.request("/api/safe-provider-error", { headers });
		expect(response.status).toBe(502);
		expect(await response.json()).toEqual({
			success: false,
			error: {
				name: "AppError",
				code: "AI_STREAM_FAILED",
				message: "Curated provider outage message",
				issues: [],
			},
		});
	});

	test("buildPaginationMeta handles empty, exact-boundary, and partial pages", () => {
		expect(
			buildPaginationMeta({
				itemCount: 0,
				limit: 20,
				offset: 0,
				page: 1,
				total: 0,
			})
		).toEqual({
			hasMore: false,
			limit: 20,
			page: 1,
			total: 0,
			totalPages: 1,
		});
		expect(
			buildPaginationMeta({
				itemCount: 20,
				limit: 20,
				offset: 20,
				page: 2,
				total: 40,
			})
		).toEqual({
			hasMore: false,
			limit: 20,
			page: 2,
			total: 40,
			totalPages: 2,
		});
		expect(
			buildPaginationMeta({
				itemCount: 20,
				limit: 20,
				offset: 0,
				page: 1,
				total: 45,
			})
		).toEqual({
			hasMore: true,
			limit: 20,
			page: 1,
			total: 45,
			totalPages: 3,
		});
	});

	test("unknown paths return the standard JSON response", async () => {
		const response = await app.request("/api/unknown");
		expect(response.status).toBe(404);
		expect(await response.json()).toEqual({
			success: false,
			error: {
				name: "NotFound",
				message: "Path /api/unknown not found",
				issues: [],
			},
		});
	});
});
