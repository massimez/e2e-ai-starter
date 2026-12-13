import { describe, expect, mock, test } from "bun:test";
import {
	checkReadiness,
	createServiceLifecycle,
} from "@workspace/shared/lifecycle";

function createLifecycle(
	steps: Parameters<typeof createServiceLifecycle>[0]["steps"],
	timeoutMs = 1000
) {
	const logger = { logInfo: mock(), logError: mock() };
	const service = createServiceLifecycle({
		service: "test",
		logger,
		steps,
		timeoutMs,
	});
	return { logger, service };
}

describe("service lifecycle", () => {
	test("marks unready immediately, waits for the whole phase, and drains only once", async () => {
		const gate = Promise.withResolvers<void>();
		const http = mock(() => gate.promise);
		const jobs = mock(() => Promise.resolve());
		const database = mock(() => Promise.resolve());
		const { service } = createLifecycle([{ http, jobs }, { database }]);
		expect(service.isReady()).toBe(false);
		service.markReady();
		expect(service.isReady()).toBe(true);
		const first = service.shutdown("SIGINT");
		expect(service.shutdown("SIGTERM")).toBe(first);
		expect(service.isReady()).toBe(false);
		expect(http).toHaveBeenCalledTimes(1);
		expect(jobs).toHaveBeenCalledTimes(1);
		expect(database).not.toHaveBeenCalled();
		gate.resolve();
		expect(await first).toBe(0);
		expect(database).toHaveBeenCalledTimes(1);
		service.markReady();
		expect(service.isReady()).toBe(false);
	});
	test("continues cleanup on synchronous and asynchronous failures", async () => {
		const database = mock(() => Promise.resolve());
		const { service, logger } = createLifecycle([
			{
				requests() {
					throw new Error("stop failed");
				},
				jobs: () => Promise.reject(new Error("close failed")),
			},
			{ database },
		]);
		expect(await service.shutdown("SIGTERM")).toBe(1);
		expect(database).toHaveBeenCalledTimes(1);
		expect(logger.logError).toHaveBeenCalledWith(
			"test",
			expect.any(AggregateError),
			expect.objectContaining({ signal: "SIGTERM" })
		);
	});
	test("a stalled cleanup reaches the shutdown deadline", async () => {
		const gate = Promise.withResolvers<void>();
		const { service, logger } = createLifecycle(
			[{ jobs: () => gate.promise }],
			10
		);
		expect(await service.shutdown("SIGTERM")).toBe(1);
		expect(logger.logError).toHaveBeenCalledTimes(1);
		gate.resolve();
	});
});

test("readiness requires a successful database query and Redis PONG", async () => {
	expect(
		(
			await checkReadiness(
				() => Promise.resolve([]),
				() => Promise.resolve("PONG")
			)
		).isHealthy
	).toBe(true);
	expect(
		await checkReadiness(
			() => {
				throw new Error("connection failed");
			},
			() => Promise.resolve("ERROR")
		)
	).toEqual({
		checks: { database: "unhealthy", redis: "unhealthy" },
		isHealthy: false,
	});
	const stalled = Promise.withResolvers<void>();
	expect(
		(
			await checkReadiness(
				() => stalled.promise,
				() => Promise.resolve("PONG"),
				10
			)
		).checks
	).toEqual({ database: "unhealthy", redis: "healthy" });
	stalled.resolve();
});
