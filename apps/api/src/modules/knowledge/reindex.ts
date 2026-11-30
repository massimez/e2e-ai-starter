import {
	knowledgeChunkerVersion,
	knowledgeParserVersion,
	RAG_CONFIG,
} from "@workspace/ai-core";
import { closeDb, db } from "@workspace/db";
import { knowledgeDocuments, uploads } from "@workspace/db/schema";
import { logInfo } from "@workspace/shared/logger";
import { and, asc, eq, gt, isNull, notInArray, sql } from "drizzle-orm";
import { closeRedis } from "../../lib/redis/client";
import { closeQueues } from "../../lib/redis/queue";
import { closeAiRuntime } from "../ai/runtime";
import { indexableUploadContentType } from "../storage/repository";
import { drainKnowledgeWork, scheduleUploadExtraction } from "./extract";
import { enqueueKnowledgeIndex, knowledgeIndexConfig } from "./queue";

const REINDEX_PAGE_SIZE = 200;
const expectedChunkerVersion = knowledgeChunkerVersion(knowledgeIndexConfig);
const expectedParserVersion = knowledgeParserVersion(
	RAG_CONFIG.maxDocumentChars
);

export interface ReindexWorkspaceKnowledgeResult {
	queuedForExtract: number;
	queuedForIndex: number;
	total: number;
}

interface ReindexScanRow {
	chunkerVersion: string | null;
	documentId: string | null;
	embeddingDimensions: number | null;
	embeddingModel: string | null;
	hasExtractedText: boolean;
	organizationId: string;
	parserVersion: string | null;
	status: string | null;
	uploadId: string;
}

async function scheduleRowReindex(
	row: ReindexScanRow,
	force: boolean
): Promise<"extract" | "index" | "skip"> {
	const needsExtract =
		!(row.documentId && row.hasExtractedText) ||
		row.parserVersion !== expectedParserVersion;

	if (needsExtract) {
		const scheduled = await scheduleUploadExtraction({
			force: true,
			organizationId: row.organizationId,
			reason: "reindex",
			uploadId: row.uploadId,
		});
		return scheduled === null ? "skip" : "extract";
	}

	const needsReindex =
		force ||
		row.status === "failed" ||
		row.status === "unavailable" ||
		row.embeddingModel !== knowledgeIndexConfig.embeddingModel ||
		row.embeddingDimensions !== knowledgeIndexConfig.embeddingDimension ||
		row.chunkerVersion !== expectedChunkerVersion;

	if (!(needsReindex && row.documentId)) {
		return "skip";
	}

	const [queued] = await db
		.update(knowledgeDocuments)
		.set({
			attempts: 0,
			errorCode: null,
			errorMessage: null,
			leaseExpiresAt: null,
			status: "queued",
			updatedAt: new Date(),
		})
		.where(
			and(
				eq(knowledgeDocuments.id, row.documentId),
				notInArray(knowledgeDocuments.status, [
					"extracting",
					"queued",
					"processing",
				])
			)
		)
		.returning({ id: knowledgeDocuments.id });
	if (!queued) {
		return "skip";
	}

	await enqueueKnowledgeIndex({
		documentId: row.documentId,
		organizationId: row.organizationId,
		reason: "reindex",
	});
	return "index";
}

export async function reindexWorkspaceKnowledge(
	params: { force?: boolean; organizationId?: string } = {}
): Promise<ReindexWorkspaceKnowledgeResult> {
	const orgFilter = params.organizationId
		? [eq(uploads.organizationId, params.organizationId)]
		: [];
	const force = Boolean(params.force);

	let queuedForExtract = 0;
	let queuedForIndex = 0;
	let lastUploadId: string | null = null;
	let hasMore = true;

	// Keyset-paginated scan projecting only a boolean for extracted_text (avoids loading raw text into RAM).
	while (hasMore) {
		const cursorFilter = lastUploadId ? [gt(uploads.id, lastUploadId)] : [];
		// biome-ignore lint/performance/noAwaitInLoops: bounded sequential keyset pagination
		const rows: ReindexScanRow[] = await db
			.select({
				chunkerVersion: knowledgeDocuments.chunkerVersion,
				contentHash: knowledgeDocuments.contentHash,
				contextualized: knowledgeDocuments.contextualized,
				documentId: knowledgeDocuments.id,
				embeddingDimensions: knowledgeDocuments.embeddingDimensions,
				embeddingModel: knowledgeDocuments.embeddingModel,
				hasExtractedText: sql<boolean>`${knowledgeDocuments.extractedText} IS NOT NULL`,
				organizationId: uploads.organizationId,
				parserVersion: knowledgeDocuments.parserVersion,
				status: knowledgeDocuments.status,
				uploadId: uploads.id,
			})
			.from(uploads)
			.leftJoin(knowledgeDocuments, eq(knowledgeDocuments.uploadId, uploads.id))
			.where(
				and(
					eq(uploads.status, "committed"),
					isNull(uploads.deletedAt),
					indexableUploadContentType,
					...orgFilter,
					...cursorFilter
				)
			)
			.orderBy(asc(uploads.id))
			.limit(REINDEX_PAGE_SIZE);

		lastUploadId = rows.at(-1)?.uploadId ?? null;
		hasMore = rows.length === REINDEX_PAGE_SIZE;

		for (const row of rows) {
			// biome-ignore lint/performance/noAwaitInLoops: bounded sequential scheduling avoids DB/queue burst
			const outcome = await scheduleRowReindex(row, force);
			if (outcome === "extract") {
				queuedForExtract += 1;
			} else if (outcome === "index") {
				queuedForIndex += 1;
			}
		}
	}

	const summary = {
		queuedForExtract,
		queuedForIndex,
		total: queuedForExtract + queuedForIndex,
	};
	logInfo("KnowledgeReindex", "Scheduled workspace knowledge reindex", {
		...summary,
		force,
		organizationId: params.organizationId ?? "all",
	});
	return summary;
}

export async function runRagReindexScript(options: {
	force?: boolean;
	organizationId?: string;
}): Promise<ReindexWorkspaceKnowledgeResult> {
	try {
		const summary = await reindexWorkspaceKnowledge(options);
		await drainKnowledgeWork(60_000);
		return summary;
	} finally {
		await Promise.allSettled([
			closeAiRuntime(),
			closeQueues(),
			closeRedis(),
			closeDb(),
		]);
	}
}
