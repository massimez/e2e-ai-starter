import {
	KnowledgeParseError,
	PARSER_NAME,
	PARSER_VERSION,
	parseKnowledgeDocument,
	RAG_CONFIG,
} from "@workspace/ai-core";
import { getS3ObjectStream } from "@workspace/api-core/storage";
import { db } from "@workspace/db";
import { knowledgeDocuments, uploads } from "@workspace/db/schema";
import { logError, logInfo, logWarning } from "@workspace/shared/logger";
import { withTimeout } from "@workspace/shared/queues";
import {
	isRagIndexableContentType,
	type KnowledgeErrorCode,
	normalizeStorageContentType,
	STORAGE_CONFIG,
} from "@workspace/shared/storage";
import { and, eq, isNull, lt, ne, or, type SQL, sql } from "drizzle-orm";
import { env } from "../../env";
import { isSemanticRecallEnabled } from "../ai/runtime";
import { drainInlineKnowledgeJobs, enqueueKnowledgeIndex } from "./queue";

export const MAX_KNOWLEDGE_ATTEMPTS = 3;
const EXTRACT_LEASE_MS = 5 * 60 * 1000;
const MAX_PENDING_EXTRACTIONS = 100;
const inFlightExtractions = new Map<string, Promise<void>>();
let extractionSlots: [Promise<void>, Promise<void>] = [
	Promise.resolve(),
	Promise.resolve(),
];

export function dispatchUploadExtraction(
	params: Parameters<typeof runUploadExtraction>[0]
): void {
	if (
		inFlightExtractions.has(params.documentId) ||
		inFlightExtractions.size >= MAX_PENDING_EXTRACTIONS
	) {
		return;
	}

	const [available, next] = extractionSlots;
	const task = available
		.then(() => runUploadExtraction(params))
		.catch(() => {
			logError("KnowledgeExtract", "Extraction could not start", {
				documentId: params.documentId,
			});
		})
		.finally(() => {
			inFlightExtractions.delete(params.documentId);
		});
	extractionSlots = [next, task];
	inFlightExtractions.set(params.documentId, task);
}

export async function drainKnowledgeWork(timeoutMs = 3000): Promise<void> {
	const pending = Array.from(inFlightExtractions.values());
	if (pending.length > 0) {
		try {
			await withTimeout(Promise.allSettled(pending), timeoutMs);
		} catch {
			logWarning(
				"KnowledgeExtract",
				"Timed out draining in-flight extraction tasks",
				{ pendingCount: inFlightExtractions.size }
			);
		}
	}
	await drainInlineKnowledgeJobs(timeoutMs);
}

async function readBoundedBytes(
	stream: ReadableStream<Uint8Array>,
	maxBytes: number
): Promise<Uint8Array> {
	const reader = stream.getReader();
	const parts: Uint8Array[] = [];
	let total = 0;
	let finished = false;

	try {
		while (!finished) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential stream chunk read
			const { done, value } = await reader.read();
			if (done || !value) {
				finished = true;
				break;
			}
			const remaining = maxBytes - total;
			if (remaining <= 0) {
				finished = true;
				await reader.cancel();
				break;
			}
			const slice =
				value.byteLength > remaining ? value.subarray(0, remaining) : value;
			parts.push(slice);
			total += slice.byteLength;
			if (value.byteLength > remaining) {
				finished = true;
				await reader.cancel();
				break;
			}
		}
	} finally {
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

interface UploadExtractionInput {
	documentId: string;
	organizationId: string;
	reason: "backfill" | "commit" | "reindex" | "retry";
}

async function findExtractableUpload(params: UploadExtractionInput) {
	const [row] = await db
		.select({
			bucket: uploads.bucket,
			contentType: uploads.contentType,
			documentId: knowledgeDocuments.id,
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

async function claimExtraction(
	params: UploadExtractionInput,
	documentId: string
) {
	const now = new Date();
	const lease = new Date(now.getTime() + EXTRACT_LEASE_MS);
	const extracting = and(
		eq(knowledgeDocuments.id, documentId),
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
	params: UploadExtractionInput,
	row: NonNullable<Awaited<ReturnType<typeof findExtractableUpload>>>,
	normalizedType: ReturnType<typeof normalizeStorageContentType>,
	ownsClaim: SQL
) {
	const stream = await getS3ObjectStream({
		bucket: row.bucket,
		fileKey: row.fileKey,
	});
	if (!stream) {
		throw new Error("Object stream missing from storage");
	}
	const bytes = await readBoundedBytes(stream, STORAGE_CONFIG.MAX_FILE_SIZE);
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
		await enqueueKnowledgeIndex({
			documentId: row.documentId,
			organizationId: params.organizationId,
			reason: params.reason,
		});
		logInfo("KnowledgeExtract", "Extracted and queued knowledge document", {
			documentId: row.documentId,
			organizationId: params.organizationId,
			pageCount: parsed.pageCount,
			truncated: parsed.truncated,
			uploadId: row.uploadId,
		});
	} catch (enqueueError) {
		// Document stays in `queued` so the sweeper retries enqueueing automatically.
		logError("KnowledgeExtract:Enqueue", enqueueError, {
			documentId: row.documentId,
			organizationId: params.organizationId,
			uploadId: row.uploadId,
		});
	}
}

async function runUploadExtraction(
	params: UploadExtractionInput
): Promise<void> {
	const row = await findExtractableUpload(params);

	if (!row) {
		return;
	}
	const normalizedType = normalizeStorageContentType(row.contentType);
	if (!isRagIndexableContentType(normalizedType)) {
		return;
	}

	const ownsClaim = await claimExtraction(params, row.documentId);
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
			documentId: row.documentId,
			errorCode,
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
					documentId: row.documentId,
				});
			});
	}
}

export async function scheduleUploadExtraction(params: {
	force?: boolean;
	organizationId: string;
	reason: "backfill" | "commit" | "reindex" | "retry";
	uploadId: string;
}): Promise<{ documentId: string; status: "extracting" } | null> {
	const now = new Date();

	const [doc] = await db
		.insert(knowledgeDocuments)
		.values({
			attempts: 0,
			errorCode: null,
			errorMessage: null,
			leaseExpiresAt: null,
			organizationId: params.organizationId,
			parser: PARSER_NAME,
			parserVersion: PARSER_VERSION,
			status: "extracting",
			updatedAt: now,
			uploadId: params.uploadId,
		})
		.onConflictDoUpdate({
			set: {
				attempts: 0,
				errorCode: null,
				errorMessage: null,
				leaseExpiresAt: null,
				status: "extracting",
				updatedAt: now,
			},
			target: knowledgeDocuments.uploadId,
			setWhere: or(
				eq(knowledgeDocuments.status, "failed"),
				lt(knowledgeDocuments.leaseExpiresAt, now),
				and(
					isNull(knowledgeDocuments.leaseExpiresAt),
					params.force
						? and(
								ne(knowledgeDocuments.status, "queued"),
								ne(knowledgeDocuments.status, "extracting")
							)
						: eq(knowledgeDocuments.status, "unavailable")
				)
			),
		})
		.returning({ id: knowledgeDocuments.id });

	if (!doc) {
		return null;
	}

	if (env.NODE_ENV !== "test") {
		dispatchUploadExtraction({
			documentId: doc.id,
			organizationId: params.organizationId,
			reason: params.reason,
		});
	}

	return {
		documentId: doc.id,
		status: "extracting",
	};
}
