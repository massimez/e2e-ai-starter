import { db } from "@workspace/db";
import { knowledgeChunks, uploads } from "@workspace/db/schema";
import { and, asc, eq, gte, isNull, lte, type SQL, sql } from "drizzle-orm";
import {
	DEFAULT_CHAT_MODEL,
	DEFAULT_EMBEDDING_DIMENSIONS,
	DEFAULT_EMBEDDING_MODEL,
	type RagRerankDriver,
	type WorkspaceDocumentSectionOutput,
	type WorkspaceKnowledgeChunk,
} from "../../contracts";
import { RAG_CONFIG } from "./config";
import { type EmbedKnowledgeFn, embedTexts } from "./embed";
import {
	DEFAULT_MIN_RERANK_SCORE,
	type RagReranker,
	rerankCandidates,
} from "./rerank";

export const DEFAULT_RRF_K = 60;
export const DEFAULT_RAG_CANDIDATES = RAG_CONFIG.candidates;
export const DEFAULT_RAG_LIMIT = 6;
export const MAX_CHUNKS_PER_DOCUMENT = 3;
export const DEFAULT_NEIGHBOR_RADIUS = 2;
const MAX_SECTION_READ_CHARS = 8000;
const MAX_LEXICAL_TERMS = 12;
const LEXICAL_TERM_REGEX = /[\p{L}\p{N}][\p{L}\p{N}._-]*/gu;
const LEXICAL_STOP_WORDS = new Set([
	"a",
	"an",
	"and",
	"are",
	"as",
	"at",
	"be",
	"by",
	"can",
	"could",
	"did",
	"do",
	"does",
	"for",
	"from",
	"had",
	"has",
	"have",
	"how",
	"in",
	"into",
	"is",
	"it",
	"its",
	"me",
	"my",
	"of",
	"on",
	"or",
	"our",
	"should",
	"that",
	"the",
	"their",
	"them",
	"there",
	"these",
	"they",
	"this",
	"to",
	"us",
	"was",
	"we",
	"were",
	"what",
	"when",
	"where",
	"which",
	"who",
	"why",
	"will",
	"with",
	"would",
	"you",
	"your",
]);

/**
 * Cached probe for pgvector >= 0.8 `hnsw.iterative_scan` support.
 * Avoids running a SAVEPOINT round-trip on every single retrieval query.
 */
let iterativeScanSupported: boolean | null = null;

export interface RetrievalTelemetry {
	candidateCount: number;
	denseCount: number;
	embeddingUnavailable: boolean;
	finalCount: number;
	lexicalCount: number;
	organizationId: string;
	rerankLatencyMs: number;
	totalLatencyMs: number;
	usedReranker: boolean;
}

export interface HybridCandidateRow {
	chunkIndex: number;
	context: string | null;
	denseRank: number | null;
	fileName: string;
	folderId: string | null;
	headingPath: string[];
	lexicalRank: number | null;
	pageEnd: number | null;
	pageStart: number | null;
	score: number;
	text: string;
	uploadId: string;
}

export function extractLexicalTerms(query: string): string[] {
	const raw = query.match(LEXICAL_TERM_REGEX) ?? [];
	const unique: string[] = [];
	const seen = new Set<string>();
	for (const token of raw) {
		const key = token.toLowerCase();
		if (seen.has(key)) {
			continue;
		}
		seen.add(key);
		unique.push(token);
	}
	const meaningful = unique.filter(
		(token) => token.length > 1 && !LEXICAL_STOP_WORDS.has(token.toLowerCase())
	);
	return (meaningful.length > 0 ? meaningful : unique).slice(
		0,
		MAX_LEXICAL_TERMS
	);
}

function buildLexicalTsQuerySql(query: string): SQL {
	const terms = extractLexicalTerms(query);
	if (terms.length === 0) {
		return sql`NULL::tsquery`;
	}
	return sql.join(
		terms.map((term) => sql`websearch_to_tsquery('simple', ${term})`),
		sql` || `
	);
}

export function applyDocumentDiversityCap<T extends { uploadId: string }>(
	items: readonly T[],
	limit: number,
	maxPerDocument = MAX_CHUNKS_PER_DOCUMENT
): T[] {
	const perDocCounts = new Map<string, number>();
	const selected: T[] = [];
	for (const item of items) {
		const count = perDocCounts.get(item.uploadId) ?? 0;
		if (count >= maxPerDocument) {
			continue;
		}
		perDocCounts.set(item.uploadId, count + 1);
		selected.push(item);
		if (selected.length >= limit) {
			break;
		}
	}
	return selected;
}

function parsePgTextArray(value: unknown): string[] {
	return Array.isArray(value)
		? value.filter((item): item is string => typeof item === "string")
		: [];
}

function extractFileNameFromRow(row: {
	file_key?: unknown;
	original_name?: unknown;
}): string {
	if (typeof row.original_name === "string" && row.original_name.trim()) {
		return row.original_name.trim();
	}
	if (typeof row.file_key === "string" && row.file_key.trim()) {
		const last = row.file_key.split("/").at(-1)?.trim();
		if (last) {
			return last;
		}
	}
	return "document";
}

function toNullableNumber(value: unknown): number | null {
	if (value === null || value === undefined) {
		return null;
	}
	const num = Number(value);
	return Number.isFinite(num) ? num : null;
}

function mapHybridCandidateRow(
	row: Record<string, unknown>
): HybridCandidateRow {
	return {
		chunkIndex: Number(row.chunk_index ?? 0),
		context: typeof row.context === "string" ? row.context : null,
		denseRank: toNullableNumber(row.dense_rank),
		fileName: extractFileNameFromRow({
			file_key: row.file_key,
			original_name: row.original_name,
		}),
		folderId: typeof row.folder_id === "string" ? row.folder_id : null,
		headingPath: parsePgTextArray(row.heading_path),
		lexicalRank: toNullableNumber(row.lexical_rank),
		pageEnd: toNullableNumber(row.page_end),
		pageStart: toNullableNumber(row.page_start),
		score: Number(Number(row.rrf_score ?? 0).toFixed(6)),
		text: String(row.text ?? ""),
		uploadId: String(row.upload_id ?? ""),
	};
}

function buildOptionalUploadFilters(params: {
	folderIds?: readonly string[];
	uploadIds?: readonly string[];
}): SQL {
	const conditions: SQL[] = [];
	if (params.uploadIds && params.uploadIds.length > 0) {
		const idList = sql.join(
			params.uploadIds.map((id) => sql`${id}::uuid`),
			sql`, `
		);
		conditions.push(sql`AND u.id IN (${idList})`);
	}
	if (params.folderIds && params.folderIds.length > 0) {
		const folderList = sql.join(
			params.folderIds.map((id) => sql`${id}::uuid`),
			sql`, `
		);
		conditions.push(sql`AND u.folder_id IN (${folderList})`);
	}
	return conditions.length > 0 ? sql.join(conditions, sql` `) : sql``;
}

async function configureHnswSession(tx: {
	execute: typeof db.execute;
}): Promise<void> {
	await tx.execute(sql`SET LOCAL hnsw.ef_search = 100`);

	if (iterativeScanSupported === true) {
		await tx.execute(sql`SET LOCAL hnsw.iterative_scan = relaxed_order`);
		return;
	}
	if (iterativeScanSupported === false) {
		return;
	}

	await tx.execute(sql`SAVEPOINT rag_iterative_scan`);
	try {
		await tx.execute(sql`SET LOCAL hnsw.iterative_scan = relaxed_order`);
		await tx.execute(sql`RELEASE SAVEPOINT rag_iterative_scan`);
		iterativeScanSupported = true;
	} catch {
		await tx.execute(sql`ROLLBACK TO SAVEPOINT rag_iterative_scan`);
		await tx.execute(sql`RELEASE SAVEPOINT rag_iterative_scan`);
		iterativeScanSupported = false;
	}
}

interface WorkspaceKnowledgeSearch {
	candidates?: number;
	database?: typeof db;
	embeddingDimension?: number;
	embeddingModel?: string;
	embedFn?: EmbedKnowledgeFn;
	folderIds?: readonly string[];
	limit?: number;
	minRerankScore?: number;
	onRerankError?: (error: unknown) => void;
	onTelemetry?: (telemetry: RetrievalTelemetry) => void;
	organizationId: string;
	query: string;
	rerankDriver?: RagRerankDriver;
	reranker?: RagReranker;
	rerankModel?: string;
	uploadIds?: readonly string[];
}

async function findHybridCandidates(
	database: typeof db,
	{
		candidateLimit,
		queryVector,
		query,
		organizationId,
		legLimit,
		embeddingModel,
		embeddingDimension,
		folderIds,
		uploadIds,
	}: {
		candidateLimit: number;
		queryVector: number[] | undefined;
		query: string;
		organizationId: string;
		legLimit: number;
		embeddingModel: string;
		embeddingDimension: number;
		folderIds?: readonly string[];
		uploadIds?: readonly string[];
	}
) {
	const vectorParam = sql.param(queryVector ?? null, knowledgeChunks.embedding);
	const lexicalTsQuery = buildLexicalTsQuerySql(query);
	const extraFilters = buildOptionalUploadFilters({
		folderIds,
		uploadIds,
	});

	return await database.transaction(async (tx) => {
		if (queryVector) {
			await configureHnswSession(tx);
		}

		const result = await tx.execute(sql`
			WITH q AS (
				SELECT (${lexicalTsQuery}) AS tsq
			),
			dense AS (
				SELECT
					kc.id,
					ROW_NUMBER() OVER (ORDER BY kc.embedding <=> ${vectorParam}::halfvec) AS rank
				FROM knowledge_chunks kc
				INNER JOIN uploads u ON u.id = kc.upload_id
				INNER JOIN knowledge_documents kd ON kd.id = kc.document_id
				WHERE ${Boolean(queryVector)}
					AND kd.embedding_model = ${embeddingModel}
					AND kd.embedding_dimensions = ${embeddingDimension}
					AND kc.organization_id = ${organizationId}
					AND u.organization_id = ${organizationId}
					AND u.status = 'committed'
					AND u.deleted_at IS NULL
					${extraFilters}
				ORDER BY kc.embedding <=> ${vectorParam}::halfvec
				LIMIT ${legLimit}
			),
			lexical AS (
				SELECT
					kc.id,
					ROW_NUMBER() OVER (ORDER BY ts_rank_cd(kc.search_tsv, q.tsq) DESC) AS rank
				FROM knowledge_chunks kc
				CROSS JOIN q
				INNER JOIN uploads u ON u.id = kc.upload_id
				WHERE kc.organization_id = ${organizationId}
					AND u.organization_id = ${organizationId}
					AND u.status = 'committed'
					AND u.deleted_at IS NULL
					AND q.tsq IS NOT NULL
					AND kc.search_tsv @@ q.tsq
					${extraFilters}
				ORDER BY ts_rank_cd(kc.search_tsv, q.tsq) DESC
				LIMIT ${legLimit}
			),
			fused AS (
				SELECT
					COALESCE(d.id, l.id) AS id,
					d.rank AS dense_rank,
					l.rank AS lexical_rank,
					(
						COALESCE(1.0 / (${DEFAULT_RRF_K} + d.rank), 0.0) +
						COALESCE(1.0 / (${DEFAULT_RRF_K} + l.rank), 0.0)
					) AS rrf_score
				FROM dense d
				FULL OUTER JOIN lexical l ON d.id = l.id
			)
			SELECT
				kc.upload_id,
				kc.chunk_index,
				kc.text,
				kc.context,
				kc.heading_path,
				kc.page_start,
				kc.page_end,
				u.folder_id,
				u.file_key,
				u.metadata->>'originalName' AS original_name,
				f.dense_rank,
				f.lexical_rank,
				f.rrf_score
			FROM fused f
			INNER JOIN knowledge_chunks kc ON kc.id = f.id
			INNER JOIN uploads u ON u.id = kc.upload_id
			WHERE kc.organization_id = ${organizationId}
				AND u.organization_id = ${organizationId}
				AND u.status = 'committed'
				AND u.deleted_at IS NULL
			ORDER BY f.rrf_score DESC
			LIMIT ${candidateLimit}
		`);

		return Array.from(result) as Record<string, unknown>[];
	});
}

function toWorkspaceKnowledgeChunks(
	items: readonly (HybridCandidateRow & { rerankScore?: number | null })[]
): WorkspaceKnowledgeChunk[] {
	return items.map((item) => ({
		chunkIndex: item.chunkIndex,
		fileName: item.fileName,
		folderId: item.folderId,
		headingPath: item.headingPath,
		pageEnd: item.pageEnd,
		pageStart: item.pageStart,
		retrieval: {
			denseRank: item.denseRank,
			lexicalRank: item.lexicalRank,
			rerankScore: item.rerankScore ?? null,
		},
		score: item.score,
		text: item.text,
		uploadId: item.uploadId,
	}));
}

async function rankHybridCandidates(
	params: WorkspaceKnowledgeSearch,
	rawRows: Record<string, unknown>[],
	{
		limit,
		startedAt,
		organizationId,
		query,
		embeddingUnavailable,
	}: {
		limit: number;
		startedAt: number;
		organizationId: string;
		query: string;
		embeddingUnavailable: boolean;
	}
): Promise<WorkspaceKnowledgeChunk[]> {
	const candidates = rawRows.map(mapHybridCandidateRow);
	let denseCount = 0;
	let lexicalCount = 0;
	for (const candidate of candidates) {
		if (candidate.denseRank !== null) {
			denseCount += 1;
		}
		if (candidate.lexicalRank !== null) {
			lexicalCount += 1;
		}
	}

	if (candidates.length === 0) {
		params.onTelemetry?.({
			candidateCount: 0,
			embeddingUnavailable,
			denseCount: 0,
			finalCount: 0,
			lexicalCount: 0,
			organizationId,
			rerankLatencyMs: 0,
			totalLatencyMs: Date.now() - startedAt,
			usedReranker: false,
		});
		return [];
	}

	const rerankResult = await rerankCandidates({
		candidates,
		driver: params.rerankDriver ?? RAG_CONFIG.rerankDriver,
		minScore: params.minRerankScore ?? DEFAULT_MIN_RERANK_SCORE,
		onError: params.onRerankError,
		query,
		rerankModel: params.rerankModel ?? DEFAULT_CHAT_MODEL,
		reranker: params.reranker,
		topN: candidates.length,
	});

	const diverse = applyDocumentDiversityCap(rerankResult.items, limit);
	const chunks = toWorkspaceKnowledgeChunks(diverse);

	params.onTelemetry?.({
		candidateCount: candidates.length,
		embeddingUnavailable,
		denseCount,
		finalCount: chunks.length,
		lexicalCount,
		organizationId,
		rerankLatencyMs: rerankResult.latencyMs,
		totalLatencyMs: Date.now() - startedAt,
		usedReranker: rerankResult.usedReranker,
	});

	return chunks;
}

export async function retrieveWorkspaceKnowledge(
	params: WorkspaceKnowledgeSearch
): Promise<WorkspaceKnowledgeChunk[]> {
	const startedAt = Date.now();
	const organizationId = params.organizationId.trim();
	const query = params.query.trim();
	if (!(organizationId && query)) {
		return [];
	}

	const database = params.database ?? db;
	const limit = Math.min(10, Math.max(1, params.limit ?? DEFAULT_RAG_LIMIT));
	const candidateLimit = Math.max(
		limit,
		Math.min(100, params.candidates ?? DEFAULT_RAG_CANDIDATES)
	);
	const legLimit = Math.max(40, candidateLimit);
	const embeddingModel = params.embeddingModel ?? DEFAULT_EMBEDDING_MODEL;
	const embeddingDimension =
		params.embeddingDimension ?? DEFAULT_EMBEDDING_DIMENSIONS;

	const [queryVector] = await embedTexts({
		embedFn: params.embedFn,
		embeddingDimension,
		embeddingModel,
		taskType: "query",
		values: [query],
	}).catch(() => []);

	const rawRows = await findHybridCandidates(database, {
		candidateLimit,
		queryVector,
		query,
		organizationId,
		legLimit,
		embeddingModel,
		embeddingDimension,
		folderIds: params.folderIds,
		uploadIds: params.uploadIds,
	});

	return await rankHybridCandidates(params, rawRows, {
		limit,
		startedAt,
		organizationId,
		query,
		embeddingUnavailable: !queryVector,
	});
}

function findSectionNeighbors(
	database: typeof db,
	organizationId: string,
	uploadId: string,
	minIndex: number,
	maxIndex: number
) {
	return database
		.select({
			chunkIndex: knowledgeChunks.chunkIndex,
			fileKey: uploads.fileKey,
			headingPath: knowledgeChunks.headingPath,
			metadata: uploads.metadata,
			pageEnd: knowledgeChunks.pageEnd,
			pageStart: knowledgeChunks.pageStart,
			text: knowledgeChunks.text,
		})
		.from(knowledgeChunks)
		.innerJoin(uploads, eq(uploads.id, knowledgeChunks.uploadId))
		.where(
			and(
				eq(knowledgeChunks.organizationId, organizationId),
				eq(knowledgeChunks.uploadId, uploadId),
				gte(knowledgeChunks.chunkIndex, minIndex),
				lte(knowledgeChunks.chunkIndex, maxIndex),
				eq(uploads.organizationId, organizationId),
				eq(uploads.status, "committed"),
				isNull(uploads.deletedAt)
			)
		)
		.orderBy(asc(knowledgeChunks.chunkIndex));
}

export async function readWorkspaceDocumentSection(params: {
	chunkIndex: number;
	database?: typeof db;
	organizationId: string;
	uploadId: string;
	windowRadius?: number;
}): Promise<WorkspaceDocumentSectionOutput> {
	const database = params.database ?? db;
	const organizationId = params.organizationId.trim();
	const radius = Math.min(
		5,
		Math.max(1, params.windowRadius ?? DEFAULT_NEIGHBOR_RADIUS)
	);
	const minIndex = Math.max(0, params.chunkIndex - radius);
	const maxIndex = params.chunkIndex + radius;

	const neighbors = await findSectionNeighbors(
		database,
		organizationId,
		params.uploadId,
		minIndex,
		maxIndex
	);

	const anchor = neighbors.find(
		(item) => item.chunkIndex === params.chunkIndex
	);
	if (!anchor) {
		return {
			chunkIndex: params.chunkIndex,
			fileName: "document",
			found: false,
			headingPath: [],
			organizationId,
			pageEnd: null,
			pageStart: null,
			text: "",
			truncated: false,
			uploadId: params.uploadId,
		};
	}

	const fileName = extractFileNameFromRow({
		file_key: anchor.fileKey,
		original_name: anchor.metadata?.originalName,
	});
	const combined = neighbors
		.map((item) => `[chunk ${item.chunkIndex}]\n${item.text}`)
		.join("\n\n");
	const truncated = combined.length > MAX_SECTION_READ_CHARS;
	const pageStarts = neighbors
		.map((item) => item.pageStart)
		.filter((value): value is number => typeof value === "number");
	const pageEnds = neighbors
		.map((item) => item.pageEnd)
		.filter((value): value is number => typeof value === "number");

	return {
		chunkIndex: params.chunkIndex,
		fileName,
		found: true,
		headingPath: anchor.headingPath,
		organizationId,
		pageEnd: pageEnds.length > 0 ? Math.max(...pageEnds) : anchor.pageEnd,
		pageStart:
			pageStarts.length > 0 ? Math.min(...pageStarts) : anchor.pageStart,
		text: truncated ? combined.slice(0, MAX_SECTION_READ_CHARS) : combined,
		truncated,
		uploadId: params.uploadId,
	};
}
