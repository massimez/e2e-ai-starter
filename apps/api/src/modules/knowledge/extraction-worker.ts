import {
	KnowledgeParseError,
	parseKnowledgeDocument,
	RAG_CONFIG,
} from "@workspace/ai-core";
import { getS3ObjectStream } from "@workspace/api-core/storage";
import { db } from "@workspace/db";
import { knowledgeDocuments, uploads } from "@workspace/db/schema";
import { logError, logInfo, logWarning } from "@workspace/shared/logger";
import type { KnowledgeIndexJobData } from "@workspace/shared/queues";
import {
	isRagIndexableContentType,
	type KnowledgeErrorCode,
	normalizeStorageContentType,
	STORAGE_CONFIG,
} from "@workspace/shared/storage";
import { and, eq, isNull, lt, or, type SQL, sql } from "drizzle-orm";
import { isSemanticRecallEnabled } from "../ai/runtime";
import { enqueueKnowledgeIndex } from "./queue";
import { MAX_KNOWLEDGE_ATTEMPTS } from "./recovery";

const DOWNLOAD_TIMEOUT_MS = 60_000;
const EXTRACT_LEASE_MS = 5 * 60 * 1000;

export async function readBoundedBytes(
	stream: ReadableStream<Uint8Array>,
	maxBytes: number,
	signal?: AbortSignal
): Promise<Uint8Array> {
	const reader = stream.getReader();
	const parts: Uint8Array[] = [];
	let total = 0;

	let cancelPromise: Promise<void> | null = null;
	const cancel = () => {
		if (!cancelPromise) {
			cancelPromise = reader.cancel().catch((error: unknown) => {
				logWarning("KnowledgeExtract", "Could not cancel upload stream", {
					errorType: error instanceof Error ? error.name : "unknown",
				});
			});
		}
		return cancelPromise;
	};
	const onAbort = () => {
		void cancel();
	};
	if (signal?.aborted) {
		onAbort();
	} else {
		signal?.addEventListener("abort", onAbort, { once: true });
	}
	try {
		while (total < maxBytes && !signal?.aborted) {
			// biome-ignore lint/performance/noAwaitInLoops: stream chunks must be read sequentially
			const chunk = await reader.read();
			if (chunk.done) {
				break;
			}
			const slice = chunk.value.subarray(0, maxBytes - total);
			parts.push(slice);
			total += slice.byteLength;
		}
		signal?.throwIfAborted();
	} finally {
		signal?.removeEventListener("abort", onAbort);
		if (total >= maxBytes || signal?.aborted) {
			await cancel();
		}
		reader.releaseLock();
	}

	const combined = new Uint8Array(total);
	let offset = 0;
	for (const part of parts) {
		combined.set(part, offset);
		offset += part.byteLength;
	}
	return combined;
}

async function findExtractableUpload(params: KnowledgeIndexJobData) {
	const [row] = await db
		.select({
			bucket: uploads.bucket,
			contentType: uploads.contentType,
			fileKey: uploads.fileKey,
			uploadId: uploads.id,
		})
		.from(knowledgeDocuments)
		.innerJoin(uploads, eq(uploads.id, knowledgeDocuments.uploadId))
		.where(
			and(
				eq(knowledgeDocuments.id, params.documentId),
				eq(knowledgeDocuments.status, "extracting"),
				eq(knowledgeDocuments.organizationId, params.organizationId),
				eq(uploads.organizationId, params.organizationId),
				eq(uploads.status, "committed"),
				isNull(uploads.deletedAt)
			)
		)
		.limit(1);
	return row;
}

async function claimExtraction(params: KnowledgeIndexJobData) {
	const now = new Date();
	const lease = new Date(now.getTime() + EXTRACT_LEASE_MS);
	const extracting = and(
		eq(knowledgeDocuments.id, params.documentId),
		eq(knowledgeDocuments.organizationId, params.organizationId),
		eq(knowledgeDocuments.status, "extracting")
	);
	const [claimed] = await db
		.update(knowledgeDocuments)
		.set({
			attempts: sql`${knowledgeDocuments.attempts} + 1`,
			leaseExpiresAt: lease,
			updatedAt: now,
		})
		.where(
			and(
				extracting,
				lt(knowledgeDocuments.attempts, MAX_KNOWLEDGE_ATTEMPTS),
				or(
					isNull(knowledgeDocuments.leaseExpiresAt),
					lt(knowledgeDocuments.leaseExpiresAt, now)
				)
			)
		)
		.returning({ id: knowledgeDocuments.id });
	if (!claimed) {
		return;
	}

	return and(extracting, eq(knowledgeDocuments.leaseExpiresAt, lease));
}

async function extractAndQueueUpload(
	params: KnowledgeIndexJobData,
	row: NonNullable<Awaited<ReturnType<typeof findExtractableUpload>>>,
	normalizedType: ReturnType<typeof normalizeStorageContentType>,
	ownsClaim: SQL
) {
	const abortSignal = AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS);
	const stream = await getS3ObjectStream({
		abortSignal,
		bucket: row.bucket,
		fileKey: row.fileKey,
	});
	if (!stream) {
		throw new Error("Object stream missing from storage");
	}
	const bytes = await readBoundedBytes(
		stream,
		STORAGE_CONFIG.MAX_FILE_SIZE,
		abortSignal
	);
	const parsed = await parseKnowledgeDocument({
		bytes,
		contentType: normalizedType,
		maxChars: RAG_CONFIG.maxDocumentChars,
	});

	const canIndex = isSemanticRecallEnabled();
	const [saved] = await db
		.update(knowledgeDocuments)
		.set({
			attempts: 0,
			contentHash: parsed.contentHash,
			errorCode: null,
			errorMessage: canIndex
				? null
				: "Embedding provider API key is not configured.",
			extractedText: parsed.serialized,
			leaseExpiresAt: null,
			pageCount: parsed.pageCount,
			parser: parsed.parser,
			parserVersion: parsed.parserVersion,
			status: canIndex ? "queued" : "unavailable",
			truncated: parsed.truncated,
			updatedAt: new Date(),
		})
		.where(ownsClaim)
		.returning({ id: knowledgeDocuments.id });
	if (!(saved && canIndex)) {
		return;
	}

	try {
		const accepted = await enqueueKnowledgeIndex(params);
		if (!accepted) {
			return;
		}
		logInfo("KnowledgeExtract", "Extracted and queued knowledge document", {
			documentId: params.documentId,
			organizationId: params.organizationId,
			pageCount: parsed.pageCount,
			truncated: parsed.truncated,
			uploadId: row.uploadId,
		});
	} catch (enqueueError) {
		// Document stays in `queued` so the sweeper retries enqueueing automatically.
		logError("KnowledgeExtract:Enqueue", enqueueError, {
			documentId: params.documentId,
			organizationId: params.organizationId,
			uploadId: row.uploadId,
		});
	}
}

export async function runUploadExtraction(
	params: KnowledgeIndexJobData
): Promise<void> {
	const row = await findExtractableUpload(params);

	if (!row) {
		return;
	}
	const normalizedType = normalizeStorageContentType(row.contentType);
	if (!isRagIndexableContentType(normalizedType)) {
		return;
	}

	const ownsClaim = await claimExtraction(params);
	if (!ownsClaim) {
		return;
	}

	try {
		await extractAndQueueUpload(params, row, normalizedType, ownsClaim);
	} catch (error) {
		let errorCode: KnowledgeErrorCode = "storage_read_failed";
		let errorMessage =
			"Could not read or parse this file for AI search. Retry indexing from the file list.";

		if (error instanceof KnowledgeParseError) {
			errorCode = error.code;
			errorMessage = error.message;
		}

		logError("KnowledgeExtract", errorMessage, {
			documentId: params.documentId,
			errorCode,
			errorType: error instanceof Error ? error.name : "unknown",
			organizationId: params.organizationId,
			uploadId: row.uploadId,
		});

		await db
			.update(knowledgeDocuments)
			.set({
				errorCode,
				errorMessage,
				leaseExpiresAt: null,
				status: "failed",
				updatedAt: new Date(),
			})
			.where(ownsClaim)
			.catch((updateError) => {
				logError("KnowledgeExtract:SaveFailure", updateError, {
					documentId: params.documentId,
				});
			});
	}
}
