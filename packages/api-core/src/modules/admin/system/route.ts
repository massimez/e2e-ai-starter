import { z } from "zod";
import { createSuccessResponse } from "../../../http/responses";
import { createRouter } from "../../../http/routers";
import { jsonValidator } from "../../../http/validators";
import { rateLimiter } from "../../../middleware/rate-limiter";
import { adminSystemService } from "./service";

const triggerRagReindexSchema = z
	.object({
		force: z.boolean().optional(),
		organizationId: z.string().trim().min(1).optional(),
	})
	.optional();

/** System health and queue sub-routes mounted under `/api/admin/system`. */
export const adminSystemRoutes = createRouter()
	.get("/", async (c) => {
		const status = await adminSystemService.getSystemStatus();
		return c.json(createSuccessResponse(status));
	})
	.post(
		"/rag/reindex",
		rateLimiter(60_000, 3, {
			identity: "user",
			operation: "admin:system:rag-reindex",
		}),
		jsonValidator(triggerRagReindexSchema),
		async (c) => {
			const input = c.req.valid("json");
			const result = await adminSystemService.triggerRagReindex(input);
			c.set("auditMeta", {
				action: "admin.system.rag_reindex",
				details: {
					force: Boolean(input?.force),
					organizationId: input?.organizationId ?? null,
					queuedForExtract: result.queuedForExtract,
					queuedForIndex: result.queuedForIndex,
					total: result.total,
				},
				entityId: input?.organizationId ?? "all",
				entityType: "knowledge-index-queue",
				organizationId: input?.organizationId ?? null,
			});
			return c.json(createSuccessResponse(result), 202);
		}
	)
	.post(
		"/retention/run",
		rateLimiter(60_000, 3, {
			identity: "user",
			operation: "admin:system:retention-run",
		}),
		async (c) => {
			const result = await adminSystemService.triggerRetentionSweep();
			c.set("auditMeta", {
				action: "admin.system.retention_trigger",
				details: { jobId: result.jobId, queue: result.queue },
				entityId: result.jobId,
				entityType: "retention-queue",
				organizationId: null,
			});
			return c.json(createSuccessResponse(result), 202);
		}
	)
	.post(
		"/storage-cleanup",
		rateLimiter(60_000, 3, {
			identity: "user",
			operation: "admin:system:storage-cleanup",
		}),
		async (c) => {
			const result = await adminSystemService.triggerStorageCleanup();
			c.set("auditMeta", {
				action: "admin.system.storage_cleanup",
				details: {
					deletedCount: result.deletedCount,
					failedCount: result.failedCount,
					processedCount: result.processedCount,
					ranAt: result.ranAt,
					skippedReason: result.skippedReason ?? null,
				},
				entityId: "storage-object-deletions",
				entityType: "storage",
				organizationId: null,
			});
			return c.json(createSuccessResponse(result));
		}
	);
