import { describe, expect, test } from "bun:test";
import { createLogger } from "@workspace/shared/logger";
import { Hono } from "hono";
import type { AppEnv } from "../lib/create-hono-app";
import { AppError, AuthError } from "../lib/errors";
import { httpLoggerMiddleware } from "./http-logger";
import { requestIdMiddleware } from "./request-id";

describe("httpLoggerMiddleware", () => {
	test("logs one completion entry with accurate status codes including handled 4xx AppErrors", async () => {
		const entries: string[] = [];
		const collectLine = (line: string) => entries.push(line);
		const testLogger = createLogger({
			colors: false,
			format: "json",
			level: "info",
			service: "api",
			sink: {
				debug: collectLine,
				error: collectLine,
				info: collectLine,
				warn: collectLine,
			},
		});

		const app = new Hono<AppEnv>()
			.use(requestIdMiddleware())
			.use(httpLoggerMiddleware({ logger: testLogger }))
			.get("/api/auth/get-session", (c) => c.json({ ok: true }))
			.get("/api/auth/organization/get-full-organization", () => {
				throw new AuthError("Unauthorized");
			})
			.get("/api/boom", () => {
				throw new AppError("Database failed", 500);
			})
			.onError((err, c) => {
				const status = err instanceof AppError ? err.statusCode : 500;
				return c.json({ error: err.message }, status as 401 | 500);
			});

		const okRes = await app.request("/api/auth/get-session", {
			headers: { "x-request-id": "req-ok-1" },
		});
		expect(okRes.status).toBe(200);

		const unauthRes = await app.request(
			"/api/auth/organization/get-full-organization?token=secret_123",
			{ headers: { "x-request-id": "req-auth-401" } }
		);
		expect(unauthRes.status).toBe(401);

		const errRes = await app.request("/api/boom", {
			headers: { "x-request-id": "req-boom-500" },
		});
		expect(errRes.status).toBe(500);

		expect(entries).toHaveLength(3);

		const log1 = JSON.parse(entries[0] ?? "{}") as Record<string, unknown>;
		expect(log1.level).toBe("info");
		expect(log1.path).toBe("/api/auth/get-session");
		expect(log1.status).toBe(200);
		expect(log1.requestId).toBe("req-ok-1");

		const log2 = JSON.parse(entries[1] ?? "{}") as Record<string, unknown>;
		expect(log2.level).toBe("warn");
		expect(log2.path).toBe(
			"/api/auth/organization/get-full-organization?token=[REDACTED]"
		);
		expect(log2.status).toBe(401);
		expect(log2.requestId).toBe("req-auth-401");

		const log3 = JSON.parse(entries[2] ?? "{}") as Record<string, unknown>;
		expect(log3.level).toBe("error");
		expect(log3.path).toBe("/api/boom");
		expect(log3.status).toBe(500);
		expect(log3.requestId).toBe("req-boom-500");
	});
});
