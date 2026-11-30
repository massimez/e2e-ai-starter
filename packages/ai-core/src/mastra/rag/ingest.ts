import { createHash } from "node:crypto";
import { db } from "@workspace/db";
import {
	type KnowledgeDocument,
	knowledgeChunks,
	knowledgeDocuments,
	uploads,
} from "@workspace/db/schema";
import { and, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import {
	DEFAULT_CHAT_MODEL,
	DEFAULT_EMBEDDING_DIMENSIONS,
	DEFAULT_EMBEDDING_MODEL,
} from "../../contracts";
import {
	CHUNKER_VERSION,
	chunkExtractedDocument,
	DEFAULT_CHUNK_TOKENS,
	MAX_DOCUMENT_CHUNKS,
} from "./chunking";
import { type EmbedKnowledgeFn, embedTexts } from "./embed";
import { deserializeExtractedDocument } from "./parsers";

type KnowledgeIndexStatus = KnowledgeDocument["status"];
type KnowledgeErrorCode = NonNullable<KnowledgeDocument["errorCode"]>;

const INDEX_LEASE_MS = 5 * 60 * 1000;

export interface KnowledgeIndexConfig {
	chunkTokens?: number;
	contextModel?: string;
	contextualChunks?: boolean;
	embeddingDimension?: number;
	embeddingModel?: string;
}

export function knowledgeChunkerVersion(config?: KnowledgeIndexConfig): string {
	const settings = [
		config?.chunkTokens ?? DEFAULT_CHUNK_TOKENS,
		config?.contextualChunks
			? (config.contextModel ?? DEFAULT_CHAT_MODEL)
			: null,
	];
	const hash = createHash("sha256")
		.update(JSON.stringify(settings))
		.digest("hex");
	return `${CHUNKER_VERSION}:${hash.slice(0, 16)}`;
}

export interface ProcessKnowledgeIndexResult {
	chunkCount: number;
	documentId: string;
	skipped: boolean;
	status: KnowledgeIndexStatus;
}

function classifyIndexError(error: unknown): {
	code: KnowledgeErrorCode;
	message: string;
} {
	const text = error instanceof Error ? error.message : String(error);
	const lower = text.toLowerCase();
	if (
		lower.includes("embed") ||
		lower.includes("api key") ||
		lower.includes("quota") ||
		lower.includes("rate limit") ||
		lower.includes("429") ||
		lower.includes("401") ||
		lower.includes("403")
	) {
		return {
			code: "embedding_provider_error",
			message:
				"The embedding provider failed while indexing this document. Retry shortly or check AI provider credentials.",
		};
	}
	if (lower.includes("json") || lower.includes("parse")) {
		return {
			code: "parse_failed",
			message: "Stored document extraction could not be parsed for indexing.",
		};
	}
	return {
		code: "unknown",
		message: "Indexing failed unexpectedly. Retry indexing from the file list.",
	};
}

function indexedStatus(
	chunkCount: number,
	truncated: boolean
): KnowledgeIndexStatus {
	if (chunkCount === 0) {
		return "no_text";
	}
	return truncated || chunkCount === MAX_DOCUMENT_CHUNKS ? "partial" : "ready";
}

export async function processKnowledgeDocumentIndex(params: {
	config?: KnowledgeIndexConfig;
	database?: typeof db;
	documentId: string;
	embedFn?: EmbedKnowledgeFn;
	force?: boolean;
	organizationId: string;
}): Promise<ProcessKnowledgeIndexResult> {
	const database = params.database ?? db;
	const embeddingModel =
		params.config?.embeddingModel ?? DEFAULT_EMBEDDING_MODEL;
	const embeddingDimension =
		params.config?.embeddingDimension ?? DEFAULT_EMBEDDING_DIMENSIONS;
	const chunkerVersion = knowledgeChunkerVersion(params.config);
	const chunkTokens = params.config?.chunkTokens ?? DEFAULT_CHUNK_TOKENS;
	const contextualChunks = params.config?.contextualChunks ?? false;
	const contextModel = params.config?.contextModel ?? DEFAULT_CHAT_MODEL;

	// Check current state for idempotent short-circuit before claiming the lease.
	const [existing] = await database
		.select({
			chunkCount: knowledgeDocuments.chunkCount,
			chunkerVersion: knowledgeDocuments.chunkerVersion,
			contentHash: knowledgeDocuments.contentHash,
			embeddingDimensions: knowledgeDocuments.embeddingDimensions,
			embeddingModel: knowledgeDocuments.embeddingModel,
			extractedText: knowledgeDocuments.extractedText,
			id: knowledgeDocuments.id,
			status: knowledgeDocuments.status,
			truncated: knowledgeDocuments.truncated,
			uploadId: knowledgeDocuments.uploadId,
		})
		.from(knowledgeDocuments)
		.innerJoin(uploads, eq(uploads.id, knowledgeDocuments.uploadId))
		.where(
			and(
				eq(knowledgeDocuments.id, params.documentId),
				eq(knowledgeDocuments.organizationId, params.organizationId),
				eq(uploads.organizationId, params.organizationId),
				eq(uploads.status, "committed"),
				isNull(uploads.deletedAt)
			)
		)
		.limit(1);

	if (!existing) {
		return {
			chunkCount: 0,
			documentId: params.documentId,
			skipped: true,
			status: "failed",
		};
	}

	const alreadyCurrent =
		!params.force &&
		(existing.status === "ready" || existing.status === "partial") &&
		existing.chunkCount > 0 &&
		Boolean(existing.contentHash) &&
		existing.embeddingModel === embeddingModel &&
		existing.embeddingDimensions === embeddingDimension &&
		existing.chunkerVersion === chunkerVersion;

	if (alreadyCurrent) {
		return {
			chunkCount: existing.chunkCount,
			documentId: existing.id,
			skipped: true,
			status: existing.status,
		};
	}

	const now = new Date();
	const leaseExpiresAt = new Date(now.getTime() + INDEX_LEASE_MS);
	const claimStatuses: KnowledgeIndexStatus[] = params.force
		? ["queued", "failed", "ready", "partial", "no_text", "unavailable"]
		: ["queued", "failed"];

	// Atomically increment attempts on claim so OOM/process crashes still count against retries.
	const [claimed] = await database
		.update(knowledgeDocuments)
		.set({
			attempts:
				existing.status === "ready" || existing.status === "partial"
					? 1
					: sql`${knowledgeDocuments.attempts} + 1`,
			errorCode: null,
			errorMessage: null,
			leaseExpiresAt,
			status: "processing",
			updatedAt: now,
		})
		.where(
			and(
				eq(knowledgeDocuments.id, params.documentId),
				eq(knowledgeDocuments.organizationId, params.organizationId),
				or(
					inArray(knowledgeDocuments.status, claimStatuses),
					and(
						eq(knowledgeDocuments.status, "processing"),
						lt(knowledgeDocuments.leaseExpiresAt, now)
					)
				)
			)
		)
		.returning();

	if (!claimed) {
		return {
			chunkCount: existing.chunkCount,
			documentId: existing.id,
			skipped: true,
			status: existing.status,
		};
	}

	const ownsClaim = and(
		eq(knowledgeDocuments.id, claimed.id),
		eq(knowledgeDocuments.status, "processing"),
		eq(knowledgeDocuments.leaseExpiresAt, leaseExpiresAt)
	);
	const superseded = {
		chunkCount: existing.chunkCount,
		documentId: claimed.id,
		skipped: true,
		status: "processing",
	} as const;

	try {
		if (!claimed.extractedText) {
			throw new Error("Missing extracted_text payload for knowledge document");
		}

		const extractedDoc = deserializeExtractedDocument(claimed.extractedText);
		const chunks = await chunkExtractedDocument(extractedDoc, {
			contextModel,
			contextualChunks,
			targetTokens: chunkTokens,
		});

		const valuesToEmbed = chunks.map((chunk) => {
			const headingPrefix =
				chunk.headingPath.length > 0
					? `${chunk.headingPath.join(" > ")}\n`
					: "";
			return chunk.context
				? `${chunk.context}\n\n${headingPrefix}${chunk.text}`
				: `${headingPrefix}${chunk.text}`;
		});

		const vectors = await embedTexts({
			embedFn: params.embedFn,
			embeddingDimension,
			embeddingModel,
			taskType: "document",
			values: valuesToEmbed,
		});

		const finalStatus = indexedStatus(chunks.length, claimed.truncated);
		const partial = finalStatus === "partial";
		const finishedAt = new Date();

		const published = await database.transaction(async (tx) => {
			const [publishedDocument] = await tx
				.update(knowledgeDocuments)
				.set({
					chunkCount: chunks.length,
					chunkerVersion,
					contextualized: contextualChunks,
					embeddingDimensions: embeddingDimension,
					embeddingModel,
					errorCode: partial ? "too_large" : null,
					errorMessage: partial
						? "Document reached an indexing limit. Only part of it was indexed."
						: null,
					indexedAt: finishedAt,
					leaseExpiresAt: null,
					status: finalStatus,
					updatedAt: finishedAt,
				})
				.where(ownsClaim)
				.returning({ id: knowledgeDocuments.id });
			if (!publishedDocument) {
				return false;
			}

			await tx
				.delete(knowledgeChunks)
				.where(eq(knowledgeChunks.documentId, claimed.id));

			const chunkRows = chunks.map((chunk, index) => {
				const embedding = vectors[index];
				if (!embedding) {
					throw new Error(`Missing embedding for chunk ${chunk.chunkIndex}`);
				}
				return {
					chunkIndex: chunk.chunkIndex,
					context: chunk.context,
					documentId: claimed.id,
					embedding,
					headingPath: chunk.headingPath,
					headingText: chunk.headingText,
					organizationId: params.organizationId,
					pageEnd: chunk.pageEnd,
					pageStart: chunk.pageStart,
					text: chunk.text,
					tokenCount: chunk.tokenCount,
					uploadId: claimed.uploadId,
				};
			});

			// Insert in batches to stay well below Postgres parameter limits.
			const INSERT_BATCH_SIZE = 100;
			for (let i = 0; i < chunkRows.length; i += INSERT_BATCH_SIZE) {
				// biome-ignore lint/performance/noAwaitInLoops: sequential batched insert inside a single transaction
				await tx
					.insert(knowledgeChunks)
					.values(chunkRows.slice(i, i + INSERT_BATCH_SIZE));
			}

			return true;
		});
		if (!published) {
			return superseded;
		}

		return {
			chunkCount: chunks.length,
			documentId: claimed.id,
			skipped: false,
			status: finalStatus,
		};
	} catch (error) {
		const classified = classifyIndexError(error);
		await database
			.update(knowledgeDocuments)
			.set({
				errorCode: classified.code,
				errorMessage: classified.message,
				leaseExpiresAt: null,
				status: "failed",
				updatedAt: new Date(),
			})
			.where(ownsClaim)
			.catch(() => undefined);
		// biome-ignore lint/style/useErrorCause: the original error can contain private document content
		throw new Error(classified.message);
	}
}
