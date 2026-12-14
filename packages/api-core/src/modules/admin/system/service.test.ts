import { describe, expect, test } from "bun:test";
import { ValidationError } from "../../../lib/errors";
import { type AdminSystemDeps, createAdminSystemService } from "./service";

describe("admin system service", () => {
	test("reports dependency health, queue depths, and manual maintenance sweep rules", async () => {
		let enqueuedManual = false;
		const redisDeps: AdminSystemDeps = {
			checkDatabase: () => Promise.resolve(),
			checkRedis: () => Promise.resolve("PONG"),
			enqueueRetentionJob: (data) => {
				expect(data.triggeredBy).toBe("manual");
				enqueuedManual = true;
				return Promise.resolve({ id: "job_42" });
			},
			getQueueCounts: () =>
				Promise.resolve({
					active: 1,
					completed: 10,
					delayed: 0,
					failed: 0,
					waiting: 2,
				}),
			queueDriver: "redis",
			runObjectDeletionSweep: () =>
				Promise.resolve({
					deletedCount: 2,
					failedCount: 1,
					processedCount: 3,
					ranAt: "2026-12-05T12:00:00.000Z",
				}),
			s3Bucket: "starter-bucket",
			s3Configured: true,
			s3Region: "us-east-1",
			s3UseIamRole: false,
		};

		const service = createAdminSystemService(redisDeps);
		const status = await service.getSystemStatus();
		expect(status.status).toBe("ok");
		expect(status.queues).toHaveLength(4);
		expect(status.queues.map((q) => q.name)).toContain("knowledge-index-queue");
		expect(status.queues[0]?.counts?.waiting).toBe(2);

		const coreOnly = createAdminSystemService({
			...redisDeps,
			getQueueCounts: (name) =>
				Promise.resolve(name === "knowledge-index-queue" ? null : {}),
		});
		const { queues } = await coreOnly.getSystemStatus();
		expect(
			queues.find((q) => q.name === "knowledge-index-queue")
		).toMatchObject({
			counts: null,
			error: "Queue is not configured",
			mode: "redis",
		});
		expect(queues[0]?.counts?.waiting).toBe(0);

		const sweep = await service.triggerRetentionSweep();
		expect(enqueuedManual).toBe(true);
		expect(sweep.jobId).toBe("job_42");
		expect(sweep.triggeredBy).toBe("manual");

		const cleanup = await service.triggerStorageCleanup();
		expect(cleanup).toEqual({
			deletedCount: 2,
			failedCount: 1,
			processedCount: 3,
			ranAt: "2026-12-05T12:00:00.000Z",
		});

		const inlineService = createAdminSystemService({
			...redisDeps,
			checkRedis: () => Promise.reject(new Error("Redis down")),
			queueDriver: "inline",
		});
		const degraded = await inlineService.getSystemStatus();
		expect(degraded.status).toBe("degraded");
		expect(degraded.queues[0]?.mode).toBe("inline");
		expect(degraded.queues[0]?.counts).toBeNull();

		await expect(inlineService.triggerRetentionSweep()).rejects.toBeInstanceOf(
			ValidationError
		);
	});
});
