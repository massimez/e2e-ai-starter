import { db } from "@workspace/db";
import { storageObjectDeletions } from "@workspace/db/schema";
import { logError } from "@workspace/shared/logger";
import { asc, eq, inArray, lte } from "drizzle-orm";
import {
	deleteS3Object,
	hasConfiguredS3Credentials,
	isS3NotFoundError,
} from "./s3";

const DELETE_BATCH_SIZE = 25;
const DELETE_RETRY_MS = 5 * 60 * 1000;
const DELETE_TIMEOUT_MS = 10_000;
const MAX_DRAIN_BATCHES = 20;

export interface ObjectDeletionSweepOptions {
	drainAll?: boolean;
}

export interface ObjectDeletionSweepSummary {
	deletedCount: number;
	failedCount: number;
	processedCount: number;
	ranAt: string;
	skippedReason?: "s3_unconfigured";
}

export async function deleteS3ObjectWithRetry(
	bucket: string,
	fileKey: string,
	uploadId: string,
	retriesLeft = 1
): Promise<void> {
	try {
		await deleteS3Object({ bucket, fileKey });
	} catch (error) {
		if (isS3NotFoundError(error)) {
			return;
		}
		if (retriesLeft > 0) {
			await deleteS3ObjectWithRetry(bucket, fileKey, uploadId, retriesLeft - 1);
			return;
		}
		logError("deleteUpload:S3Orphan", error, {
			bucket,
			fileKey,
			uploadId,
		});
	}
}

async function claimDueObjectDeletions(now: Date) {
	return await db.transaction(async (tx) => {
		const rows = await tx
			.select()
			.from(storageObjectDeletions)
			.where(lte(storageObjectDeletions.dueAt, now))
			.orderBy(asc(storageObjectDeletions.dueAt))
			.limit(DELETE_BATCH_SIZE)
			.for("update", { skipLocked: true });
		if (rows.length > 0) {
			await tx
				.update(storageObjectDeletions)
				.set({ dueAt: new Date(now.getTime() + DELETE_RETRY_MS) })
				.where(
					inArray(
						storageObjectDeletions.uploadId,
						rows.map((row) => row.uploadId)
					)
				);
		}
		return rows;
	});
}

async function processObjectDeletionBatch(
	due: Awaited<ReturnType<typeof claimDueObjectDeletions>>
): Promise<{ deletedCount: number; failedCount: number }> {
	let deletedCount = 0;
	let failedCount = 0;

	await Promise.all(
		due.map(async ({ bucket, fileKey, uploadId }) => {
			try {
				await deleteS3Object({
					abortSignal: AbortSignal.timeout(DELETE_TIMEOUT_MS),
					bucket,
					fileKey,
				});
			} catch (error) {
				if (!isS3NotFoundError(error)) {
					failedCount += 1;
					logError("StorageDeletion", error, { uploadId });
					return;
				}
			}
			await db
				.delete(storageObjectDeletions)
				.where(eq(storageObjectDeletions.uploadId, uploadId));
			deletedCount += 1;
		})
	);

	return { deletedCount, failedCount };
}

/**
 * Drains due rows from `storage_object_deletions`, deleting each S3 object
 * outside of database transactions with `SKIP LOCKED` lease protection.
 */
export async function runObjectDeletionSweep(
	options: ObjectDeletionSweepOptions = {}
): Promise<ObjectDeletionSweepSummary> {
	const ranAt = new Date().toISOString();
	if (!hasConfiguredS3Credentials()) {
		return {
			deletedCount: 0,
			failedCount: 0,
			processedCount: 0,
			ranAt,
			skippedReason: "s3_unconfigured",
		};
	}

	const maxBatches = options.drainAll ? MAX_DRAIN_BATCHES : 1;
	let deletedCount = 0;
	let failedCount = 0;
	let processedCount = 0;

	for (let batch = 0; batch < maxBatches; batch += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: sequential bounded batches prevent unbounded S3 concurrency
		const due = await claimDueObjectDeletions(new Date());
		if (due.length === 0) {
			break;
		}
		const result = await processObjectDeletionBatch(due);
		deletedCount += result.deletedCount;
		failedCount += result.failedCount;
		processedCount += due.length;

		if (due.length < DELETE_BATCH_SIZE) {
			break;
		}
	}

	return {
		deletedCount,
		failedCount,
		processedCount,
		ranAt,
	};
}
