import {
	indexableUploadContentType,
	runObjectDeletionSweep,
} from "@workspace/api-core/storage";
import { db } from "@workspace/db";
import { knowledgeDocuments, uploads } from "@workspace/db/schema";
import { logError, logInfo } from "@workspace/shared/logger";
import { and, asc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { env } from "../../env";
import {
	dispatchUploadExtraction,
	MAX_KNOWLEDGE_ATTEMPTS,
	scheduleUploadExtraction,
} from "./extract";
import { enqueueKnowledgeIndex } from "./queue";

const SWEEP_INTERVAL_MS = 5 * 60 * 1000;
const BOOT_SWEEP_DELAY_MS = 5000;
const STALE_QUEUED_MS = 5 * 60 * 1000;
const SWEEP_BATCH_SIZE = 50;
const SWEEPER_ADVISORY_LOCK_KEY = 7_421_903;

let bootTimer: ReturnType<typeof setTimeout> | null = null;
let intervalTimer: ReturnType<typeof setInterval> | null = null;
const activeSweeps = new Set<Promise<unknown>>();
let objectDeletionSweepInFlight = false;

type KnowledgeSweepTransaction = Parameters<
	Parameters<typeof db.transaction>[0]
>[0];

async function findMissingKnowledgeDocuments(tx: KnowledgeSweepTransaction) {
	return await tx
		.select({
			organizationId: uploads.organizationId,
			uploadId: uploads.id,
		})
		.from(uploads)
		.leftJoin(knowledgeDocuments, eq(knowledgeDocuments.uploadId, uploads.id))
		.where(
			and(
				eq(uploads.status, "committed"),
				isNull(uploads.deletedAt),
				indexableUploadContentType,
				isNull(knowledgeDocuments.id)
			)
		)
		.limit(SWEEP_BATCH_SIZE);
}

async function findStaleKnowledgeDocuments(
	tx: KnowledgeSweepTransaction,
	now: Date,
	staleQueueCutoff: Date
) {
	return await tx
		.select({
			attempts: knowledgeDocuments.attempts,
			id: knowledgeDocuments.id,
			organizationId: knowledgeDocuments.organizationId,
			status: knowledgeDocuments.status,
		})
		.from(knowledgeDocuments)
		.where(
			or(
				and(
					eq(knowledgeDocuments.status, "extracting"),
					or(
						isNull(knowledgeDocuments.leaseExpiresAt),
						lt(knowledgeDocuments.leaseExpiresAt, now)
					)
				),
				and(
					eq(knowledgeDocuments.status, "queued"),
					lt(knowledgeDocuments.updatedAt, staleQueueCutoff)
				),
				and(
					eq(knowledgeDocuments.status, "processing"),
					lt(knowledgeDocuments.leaseExpiresAt, now)
				)
			)
		)
		.orderBy(asc(knowledgeDocuments.updatedAt))
		.limit(SWEEP_BATCH_SIZE)
		.for("update", { skipLocked: true });
}

function partitionStaleDocuments(
	stuckDocs: Awaited<ReturnType<typeof findStaleKnowledgeDocuments>>
) {
	const toExtract: Array<{ id: string; organizationId: string }> = [];
	const toEnqueue: Array<{
		id: string;
		organizationId: string;
	}> = [];
	const failedIds: string[] = [];

	for (const doc of stuckDocs) {
		if (doc.status !== "queued" && doc.attempts >= MAX_KNOWLEDGE_ATTEMPTS) {
			failedIds.push(doc.id);
			continue;
		}
		if (doc.status === "extracting") {
			toExtract.push({ id: doc.id, organizationId: doc.organizationId });
		} else {
			toEnqueue.push({
				id: doc.id,
				organizationId: doc.organizationId,
			});
		}
	}
	return { failedIds, toEnqueue, toExtract };
}

async function claimKnowledgeSweep(now: Date) {
	const staleQueueCutoff = new Date(now.getTime() - STALE_QUEUED_MS);

	// Claim all work inside one short transaction using a transaction-scoped advisory lock
	// so the lock is guaranteed to release on commit/rollback on the same pooled connection.
	return await db.transaction(async (tx) => {
		const lockResult = await tx.execute(
			sql`SELECT pg_try_advisory_xact_lock(${SWEEPER_ADVISORY_LOCK_KEY}) AS locked`
		);
		const [lockRow] = Array.from(lockResult) as Array<{ locked?: boolean }>;
		if (!lockRow?.locked) {
			return null;
		}

		const missingDocs = await findMissingKnowledgeDocuments(tx);

		const stuckDocs = await findStaleKnowledgeDocuments(
			tx,
			now,
			staleQueueCutoff
		);

		const { failedIds, toEnqueue, toExtract } =
			partitionStaleDocuments(stuckDocs);

		if (failedIds.length > 0) {
			await tx
				.update(knowledgeDocuments)
				.set({
					errorCode: "unknown",
					errorMessage:
						"Document indexing failed after multiple attempts. Retry indexing from the file list.",
					leaseExpiresAt: null,
					status: "failed",
					updatedAt: now,
				})
				.where(inArray(knowledgeDocuments.id, failedIds));
		}

		if (toExtract.length > 0) {
			await tx
				.update(knowledgeDocuments)
				.set({
					updatedAt: now,
				})
				.where(
					inArray(
						knowledgeDocuments.id,
						toExtract.map((item) => item.id)
					)
				);
		}

		if (toEnqueue.length > 0) {
			await tx
				.update(knowledgeDocuments)
				.set({
					leaseExpiresAt: null,
					status: "queued",
					updatedAt: now,
				})
				.where(
					inArray(
						knowledgeDocuments.id,
						toEnqueue.map((item) => item.id)
					)
				);
		}

		return { missingDocs, toEnqueue, toExtract };
	});
}

export async function runKnowledgeSweep(): Promise<{
	backfilled: number;
	recoveredExtracting: number;
	recoveredQueued: number;
	skippedLock: boolean;
}> {
	const now = new Date();

	const claimed = await claimKnowledgeSweep(now);

	if (!claimed) {
		return {
			backfilled: 0,
			recoveredExtracting: 0,
			recoveredQueued: 0,
			skippedLock: true,
		};
	}

	let backfilled = 0;
	for (const item of claimed.missingDocs) {
		// biome-ignore lint/performance/noAwaitInLoops: bounded sequential batch prevents DB/S3 burst
		const scheduled = await scheduleUploadExtraction({
			organizationId: item.organizationId,
			reason: "backfill",
			uploadId: item.uploadId,
		});
		if (scheduled) {
			backfilled += 1;
		}
	}

	for (const doc of claimed.toExtract) {
		dispatchUploadExtraction({
			documentId: doc.id,
			organizationId: doc.organizationId,
			reason: "retry",
		});
	}

	let recoveredQueued = 0;
	for (const doc of claimed.toEnqueue) {
		// biome-ignore lint/performance/noAwaitInLoops: bounded sequential enqueue
		await enqueueKnowledgeIndex({
			documentId: doc.id,
			organizationId: doc.organizationId,
			reason: "retry",
		});
		recoveredQueued += 1;
	}

	const recoveredExtracting = claimed.toExtract.length;
	if (backfilled + recoveredExtracting + recoveredQueued > 0) {
		logInfo("KnowledgeSweeper", "Completed knowledge sweep", {
			backfilled,
			recoveredExtracting,
			recoveredQueued,
		});
	}

	return {
		backfilled,
		recoveredExtracting,
		recoveredQueued,
		skippedLock: false,
	};
}

async function sweepObjectDeletions(): Promise<void> {
	if (objectDeletionSweepInFlight) {
		return;
	}
	objectDeletionSweepInFlight = true;
	try {
		const summary = await runObjectDeletionSweep({ drainAll: true });
		if (summary.processedCount > 0) {
			logInfo(
				"StorageDeletionSweep",
				"Completed storage object deletion sweep",
				{
					...summary,
				}
			);
		}
	} catch (error) {
		logError("StorageDeletionSweep", error);
	} finally {
		objectDeletionSweepInFlight = false;
	}
}

export function startKnowledgeSweeper(): void {
	if (env.NODE_ENV === "test") {
		return;
	}

	const trigger = () => {
		const sweep = Promise.all([
			sweepObjectDeletions(),
			runKnowledgeSweep().catch((error) => {
				logError("KnowledgeSweeper", error);
			}),
		]);
		activeSweeps.add(sweep);
		void sweep.finally(() => activeSweeps.delete(sweep));
	};

	bootTimer = setTimeout(trigger, BOOT_SWEEP_DELAY_MS);
	if (typeof bootTimer.unref === "function") {
		bootTimer.unref();
	}

	intervalTimer = setInterval(trigger, SWEEP_INTERVAL_MS);
	if (typeof intervalTimer.unref === "function") {
		intervalTimer.unref();
	}
}

export async function stopKnowledgeSweeper(): Promise<void> {
	if (bootTimer) {
		clearTimeout(bootTimer);
		bootTimer = null;
	}
	if (intervalTimer) {
		clearInterval(intervalTimer);
		intervalTimer = null;
	}
	await Promise.all(activeSweeps);
}
