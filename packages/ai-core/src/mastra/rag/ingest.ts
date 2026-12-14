import { createHash } from "node:crypto";
import { db } from "@workspace/db";
import {
	type KnowledgeDocument,
	knowledgeChunks,
	knowledgeDocuments,
	uploads,
} from "@workspace/db/schema";
import { and, eq, inArray, isNull, lt, or, type SQL, sql } from "drizzle-orm";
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
const INDEX_LEASE_RENEWAL_MS = INDEX_LEASE_MS / 3;
const INDEX_ATTEMPT_TIMEOUT_MS = 15 * 60 * 1000;
const INDEX_TIMEOUT_MESSAGE =
	"Indexing timed out. Retry indexing from the file list.";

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
	if (text === INDEX_TIMEOUT_MESSAGE) {
		return { code: "unknown", message: INDEX_TIMEOUT_MESSAGE };
	}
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

interface KnowledgeIndexInput {
	config?: KnowledgeIndexConfig;
	database?: typeof db;
	documentId: string;
	embedFn?: EmbedKnowledgeFn;
	force?: boolean;
	organizationId: string;
}

function resolveIndexConfig(config?: KnowledgeIndexConfig) {
	const embeddingModel = config?.embeddingModel ?? DEFAULT_EMBEDDING_MODEL;
	const embeddingDimension =
		config?.embeddingDimension ?? DEFAULT_EMBEDDING_DIMENSIONS;
	const chunkerVersion = knowledgeChunkerVersion(config);
	const chunkTokens = config?.chunkTokens ?? DEFAULT_CHUNK_TOKENS;
	const contextualChunks = config?.contextualChunks ?? false;
	const contextModel = config?.contextModel ?? DEFAULT_CHAT_MODEL;
	return {
		chunkerVersion,
		chunkTokens,
		contextualChunks,
		contextModel,
		embeddingDimension,
		embeddingModel,
	};
}

type ResolvedIndexConfig = ReturnType<typeof resolveIndexConfig>;

async function readIndexState(
	database: typeof db,
	params: KnowledgeIndexInput
) {
	// Check current state for idempotent short-circuit before claiming the lease.
	const [existing] = await database
		.select({
			chunkCount: knowledgeDocuments.chunkCount,
			chunkerVersion: knowledgeDocuments.chunkerVersion,
			contentHash: knowledgeDocuments.contentHash,
			embeddingDimensions: knowledgeDocuments.embeddingDimensions,
			embeddingModel: knowledgeDocuments.embeddingModel,
			id: knowledgeDocuments.id,
			status: knowledgeDocuments.status,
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
	return existing;
}

function skippedIndexResult(
	documentId: string,
	status: KnowledgeIndexStatus,
	chunkCount = 0
): ProcessKnowledgeIndexResult {
	return { chunkCount, documentId, skipped: true, status };
}

function isCurrentIndex(
	existing: NonNullable<Awaited<ReturnType<typeof readIndexState>>>,
	force: boolean | undefined,
	config: ResolvedIndexConfig
) {
	return (
		!force &&
		(existing.status === "ready" || existing.status === "partial") &&
		existing.chunkCount > 0 &&
		Boolean(existing.contentHash) &&
		existing.embeddingModel === config.embeddingModel &&
		existing.embeddingDimensions === config.embeddingDimension &&
		existing.chunkerVersion === config.chunkerVersion
	);
}

async function claimDocumentIndex(
	database: typeof db,
	params: KnowledgeIndexInput,
	previousStatus: KnowledgeIndexStatus
) {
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
				previousStatus === "ready" || previousStatus === "partial"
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
	return claimed;
}

function startIndexLease(
	database: typeof db,
	claimed: KnowledgeDocument,
	ownsClaim: SQL
) {
	const abortController = new AbortController();
	const { signal } = abortController;
	const deadline = Date.now() + INDEX_ATTEMPT_TIMEOUT_MS;
	const { promise: timedOut, reject } = Promise.withResolvers<never>();
	const timeout = setTimeout(() => {
		const error = new Error(INDEX_TIMEOUT_MESSAGE);
		reject(error);
		abortController.abort(error);
	}, INDEX_ATTEMPT_TIMEOUT_MS);
	let renewingLease = false;
	const heartbeat = setInterval(async () => {
		if (renewingLease || signal.aborted) {
			return;
		}
		renewingLease = true;
		try {
			await database
				.update(knowledgeDocuments)
				.set({
					leaseExpiresAt: new Date(
						Math.min(Date.now() + INDEX_LEASE_MS, deadline)
					),
					// Keep the claim timestamp stable across renewals.
					updatedAt: claimed.updatedAt,
				})
				.where(ownsClaim);
		} catch {
			console.warn("Could not renew knowledge indexing lease", claimed.id);
		} finally {
			renewingLease = false;
		}
	}, INDEX_LEASE_RENEWAL_MS);
	heartbeat.unref();
	return {
		signal,
		timedOut,
		release: () => {
			clearTimeout(timeout);
			clearInterval(heartbeat);
		},
	};
}

async function prepareIndex(
	extractedDoc: ReturnType<typeof deserializeExtractedDocument>,
	config: ResolvedIndexConfig,
	embedFn: EmbedKnowledgeFn | undefined,
	signal: AbortSignal
) {
	const {
		contextModel,
		contextualChunks,
		chunkTokens,
		embeddingDimension,
		embeddingModel,
	} = config;
	const chunks = await chunkExtractedDocument(extractedDoc, {
		abortSignal: signal,
		contextModel,
		contextualChunks,
		targetTokens: chunkTokens,
	});
	signal.throwIfAborted();
	const valuesToEmbed = chunks.map((chunk) => {
		const headingPrefix =
			chunk.headingPath.length > 0 ? `${chunk.headingPath.join(" > ")}\n` : "";
		return chunk.context
			? `${chunk.context}\n\n${headingPrefix}${chunk.text}`
			: `${headingPrefix}${chunk.text}`;
	});
	const vectors = await embedTexts({
		abortSignal: signal,
		embedFn,
		embeddingDimension,
		embeddingModel,
		taskType: "document",
		values: valuesToEmbed,
	});
	return { chunks, vectors };
}

function buildKnowledgeChunkRows(
	chunks: Awaited<ReturnType<typeof prepareIndex>>["chunks"],
	vectors: Awaited<ReturnType<typeof prepareIndex>>["vectors"],
	claimed: KnowledgeDocument,
	organizationId: string
) {
	return chunks.map((chunk, index) => {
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
			organizationId,
			pageEnd: chunk.pageEnd,
			pageStart: chunk.pageStart,
			text: chunk.text,
			tokenCount: chunk.tokenCount,
			uploadId: claimed.uploadId,
		};
	});
}

async function publishKnowledgeIndex(
	database: typeof db,
	config: ResolvedIndexConfig,
	{
		chunks,
		vectors,
		claimed,
		organizationId,
		ownsClaim,
		finalStatus,
	}: Awaited<ReturnType<typeof prepareIndex>> & {
		claimed: KnowledgeDocument;
		organizationId: string;
		ownsClaim: SQL;
		finalStatus: KnowledgeIndexStatus;
	}
) {
	const {
		chunkerVersion,
		contextualChunks,
		embeddingDimension,
		embeddingModel,
	} = config;
	const partial = finalStatus === "partial";
	const finishedAt = new Date();

	return await database.transaction(async (tx) => {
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

		const chunkRows = buildKnowledgeChunkRows(
			chunks,
			vectors,
			claimed,
			organizationId
		);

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
}

async function recordIndexFailure(
	database: typeof db,
	ownsClaim: SQL,
	error: unknown
): Promise<never> {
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
		.catch((dbError: unknown) => {
			console.warn(
				"Could not persist knowledge indexing failure",
				dbError instanceof Error ? dbError.name : "unknown"
			);
		});
	// The original error can contain private document content.
	throw new Error(classified.message);
}

export async function processKnowledgeDocumentIndex(
	params: KnowledgeIndexInput
): Promise<ProcessKnowledgeIndexResult> {
	const database = params.database ?? db;
	const config = resolveIndexConfig(params.config);

	const existing = await readIndexState(database, params);
	if (!existing) {
		return skippedIndexResult(params.documentId, "failed");
	}
	if (isCurrentIndex(existing, params.force, config)) {
		return skippedIndexResult(
			existing.id,
			existing.status,
			existing.chunkCount
		);
	}

	const claimed = await claimDocumentIndex(database, params, existing.status);

	if (!claimed) {
		return skippedIndexResult(
			existing.id,
			existing.status,
			existing.chunkCount
		);
	}

	const ownsClaim = and(
		eq(knowledgeDocuments.id, claimed.id),
		eq(knowledgeDocuments.attempts, claimed.attempts),
		eq(knowledgeDocuments.status, "processing"),
		eq(knowledgeDocuments.updatedAt, claimed.updatedAt)
	);
	if (!ownsClaim) {
		throw new Error("Could not construct claim predicate");
	}
	const { signal, timedOut, release } = startIndexLease(
		database,
		claimed,
		ownsClaim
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

		const preparePromise = prepareIndex(
			extractedDoc,
			config,
			params.embedFn,
			signal
		);
		// Prevent unhandled rejections if the timeout wins the race and aborts work.
		preparePromise.catch(() => undefined);

		const preparedIndex = await Promise.race([preparePromise, timedOut]);

		const finalStatus = indexedStatus(
			preparedIndex.chunks.length,
			claimed.truncated
		);
		const published = await publishKnowledgeIndex(database, config, {
			...preparedIndex,
			claimed,
			finalStatus,
			organizationId: params.organizationId,
			ownsClaim,
		});
		if (!published) {
			return superseded;
		}

		return {
			chunkCount: preparedIndex.chunks.length,
			documentId: claimed.id,
			skipped: false,
			status: finalStatus,
		};
	} catch (error) {
		return await recordIndexFailure(database, ownsClaim, error);
	} finally {
		release();
	}
}
