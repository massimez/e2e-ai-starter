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

export async function runObjectDeletionSweep(): Promise<void> {
	if (!hasConfiguredS3Credentials()) {
		return;
	}

	const now = new Date();
	const due = await db.transaction(async (tx) => {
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

	await Promise.all(
		due.map(async ({ bucket, fileKey, uploadId }) => {
			try {
				await deleteS3Object({ bucket, fileKey });
			} catch (error) {
				if (!isS3NotFoundError(error)) {
					logError("StorageDeletion", error, { uploadId });
					return;
				}
			}
			await db
				.delete(storageObjectDeletions)
				.where(eq(storageObjectDeletions.uploadId, uploadId));
		})
	);
}
