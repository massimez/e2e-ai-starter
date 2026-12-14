import { indexableUploadContentType } from "@workspace/api-core/storage";
import { db } from "@workspace/db";
import { knowledgeDocuments, uploads } from "@workspace/db/schema";
import { and, asc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { partitionStaleDocuments } from "./recovery";

const STALE_EXTRACTING_GRACE_MS = 60 * 1000;
const STALE_QUEUED_MS = 5 * 60 * 1000;
const SWEEP_BATCH_SIZE = 50;
const SWEEPER_ADVISORY_LOCK_KEY = 7_421_903;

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
	staleExtractCutoff: Date,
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
						and(
							isNull(knowledgeDocuments.leaseExpiresAt),
							lt(knowledgeDocuments.updatedAt, staleExtractCutoff)
						),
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

export async function claimKnowledgeSweep(now: Date) {
	const staleExtractCutoff = new Date(
		now.getTime() - STALE_EXTRACTING_GRACE_MS
	);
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
			staleExtractCutoff,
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
