import { ModelRouterLanguageModel } from "@mastra/core/llm";
import { MDocument } from "@mastra/rag";
import { RAG_CONFIG } from "./config";
import type { ExtractedDocument } from "./parsers";

export const CHUNKER_VERSION = "v3-mastra";
export const MAX_DOCUMENT_CHUNKS = 4000;
export const DEFAULT_CHUNK_TOKENS = RAG_CONFIG.chunkTokens;
export const DEFAULT_OVERLAP_RATIO = 0.15;
const CHARS_PER_TOKEN = 4;
const CSV_ROWS_PER_BLOCK = 50;
const MAX_BLOCK_CHARS = 6000;
const PDF_HEADING_CANDIDATE_REGEX = /^[A-Z0-9][A-Za-z0-9\s,&:/()-]{2,78}$/u;

interface StructuralBlock {
	headingPath: string[];
	pageEnd: number | null;
	pageStart: number | null;
	text: string;
}

export interface ChunkedChunk {
	chunkIndex: number;
	context: string | null;
	headingPath: string[];
	headingText: string;
	pageEnd: number | null;
	pageStart: number | null;
	text: string;
	tokenCount: number;
}

export interface ChunkingOptions {
	abortSignal?: AbortSignal;
	contextModel?: string;
	contextualChunks?: boolean;
	overlapRatio?: number;
	targetTokens?: number;
}

export function estimateTokenCount(text: string): number {
	const trimmed = text.trim();
	return trimmed ? Math.max(1, Math.ceil(trimmed.length / CHARS_PER_TOKEN)) : 0;
}

function detectPdfHeading(pageText: string): string[] {
	const [firstLine] = pageText
		.split("\n")
		.map((line) => line.trim())
		.filter(Boolean);
	return firstLine &&
		!firstLine.endsWith(".") &&
		PDF_HEADING_CANDIDATE_REGEX.test(firstLine)
		? [firstLine]
		: [];
}

function extractMarkdownHeadingPath(meta: Record<string, unknown>): string[] {
	return ["h1", "h2", "h3"]
		.map((key) => meta[key])
		.filter(
			(val): val is string => typeof val === "string" && Boolean(val.trim())
		)
		.map((val) => val.trim());
}

function extractCsvBlocks(
	document: Extract<ExtractedDocument, { kind: "csv" }>
) {
	const header = document.header.trim();
	if (!(header || document.rows.length > 0)) {
		return [];
	}
	if (document.rows.length === 0) {
		return [
			{
				headingPath: ["CSV Header"],
				pageEnd: null,
				pageStart: null,
				text: header,
			},
		];
	}
	const blocks: StructuralBlock[] = [];
	for (let i = 0; i < document.rows.length; i += CSV_ROWS_PER_BLOCK) {
		const slice = document.rows.slice(i, i + CSV_ROWS_PER_BLOCK);
		blocks.push({
			headingPath: [`Rows ${i + 1}-${i + slice.length}`],
			pageEnd: null,
			pageStart: null,
			text: header ? `${header}\n${slice.join("\n")}` : slice.join("\n"),
		});
	}
	return blocks;
}

async function extractJsonBlocks(
	document: Extract<ExtractedDocument, { kind: "json" }>
) {
	const trimmed = document.text.trim();
	if (!trimmed) {
		return [];
	}
	try {
		const parsed: unknown = JSON.parse(trimmed);
		if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
			return Object.entries(parsed as Record<string, unknown>).map(
				([key, value]) => ({
					headingPath: [`$.${key}`],
					pageEnd: null,
					pageStart: null,
					text: `${key}: ${JSON.stringify(value, null, 2)}`,
				})
			);
		}
		const jsonChunks = await MDocument.fromJSON(trimmed).chunk({
			maxSize: MAX_BLOCK_CHARS,
			strategy: "json",
		});
		return jsonChunks
			.map((c) => c.text.trim())
			.filter(Boolean)
			.map((text, index) => ({
				headingPath: [`$[${index}]`],
				pageEnd: null,
				pageStart: null,
				text,
			}));
	} catch {
		// Fall through to recursive text chunking on malformed JSON
	}
	return [
		{
			headingPath: [],
			pageEnd: null,
			pageStart: null,
			text: trimmed,
		},
	];
}

async function extractStructuralBlocks(
	document: ExtractedDocument
): Promise<StructuralBlock[]> {
	switch (document.kind) {
		case "markdown": {
			const mdChunks = await MDocument.fromMarkdown(document.text).chunk({
				headers: [
					["#", "h1"],
					["##", "h2"],
					["###", "h3"],
				],
				strategy: "markdown",
				stripHeaders: false,
			});
			return mdChunks
				.map((chunk) => ({
					headingPath: extractMarkdownHeadingPath(chunk.metadata),
					pageEnd: null,
					pageStart: null,
					text: chunk.text.trim(),
				}))
				.filter((item) => item.text.length > 0);
		}
		case "pdf":
			return document.pages
				.filter((page) => page.text.trim().length > 0)
				.map((page) => ({
					headingPath: detectPdfHeading(page.text),
					pageEnd: page.page,
					pageStart: page.page,
					text: page.text.trim(),
				}));
		case "csv":
			return extractCsvBlocks(document);
		case "json":
			return await extractJsonBlocks(document);
		case "text":
			return document.text.trim()
				? [
						{
							headingPath: [],
							pageEnd: null,
							pageStart: null,
							text: document.text.trim(),
						},
					]
				: [];
		default:
			return [];
	}
}

async function splitBlockIntoPieces(params: {
	csvHeader: string;
	originalCsvHeader: string;
	maxChars: number;
	overlapChars: number;
	text: string;
}): Promise<string[]> {
	if (params.csvHeader) {
		const body = params.text.slice(params.originalCsvHeader.length).trim();
		if (!body) {
			return [params.csvHeader];
		}
		const prefix = `${params.csvHeader}\n`;
		const sub = await MDocument.fromText(body).chunk({
			maxSize: Math.max(80, params.maxChars - prefix.length),
			overlap: 0,
			strategy: "recursive",
		});
		return sub
			.map((c) => c.text.trim())
			.filter(Boolean)
			.map((piece) => `${prefix}${piece}`);
	}

	const sub = await MDocument.fromText(params.text).chunk({
		maxSize: params.maxChars,
		overlap: params.overlapChars,
		strategy: "recursive",
	});
	return sub.map((c) => c.text.trim()).filter(Boolean);
}

async function addChunkSummaries(
	chunks: ChunkedChunk[],
	contextModel: string
): Promise<void> {
	try {
		const mdoc = new MDocument({
			docs: chunks.map((chunk) => ({
				metadata: { chunkIndex: chunk.chunkIndex },
				text: chunk.text,
			})),
			type: "text",
		});
		await mdoc.extractMetadata({
			summary: {
				llm: new ModelRouterLanguageModel(contextModel),
				summaries: ["self"],
			},
		});
		const enriched = mdoc.getDocs();
		for (let i = 0; i < chunks.length; i += 1) {
			const summary = enriched[i]?.metadata?.sectionSummary;
			const target = chunks[i];
			if (target && typeof summary === "string" && summary.trim()) {
				target.context = summary.trim().slice(0, 320);
			}
		}
	} catch {
		// Degrade gracefully to non-contextual chunks rather than failing ingestion.
	}
}

export async function chunkExtractedDocument(
	document: ExtractedDocument,
	options: ChunkingOptions = {}
): Promise<ChunkedChunk[]> {
	const targetTokens = Math.max(
		50,
		options.targetTokens ?? DEFAULT_CHUNK_TOKENS
	);
	const overlapRatio = Math.max(
		0,
		Math.min(0.4, options.overlapRatio ?? DEFAULT_OVERLAP_RATIO)
	);
	const maxChars = targetTokens * CHARS_PER_TOKEN;
	const overlapChars = Math.floor(maxChars * overlapRatio);
	const originalCsvHeader =
		document.kind === "csv" ? document.header.trim() : "";
	const csvHeader = originalCsvHeader.slice(0, Math.floor(maxChars / 2));

	const blocks = await extractStructuralBlocks(document);
	const chunks: ChunkedChunk[] = [];

	blocksLoop: for (const block of blocks) {
		// biome-ignore lint/performance/noAwaitInLoops: preserves deterministic sequential chunkIndex order
		const pieces = await splitBlockIntoPieces({
			csvHeader,
			originalCsvHeader,
			maxChars,
			overlapChars,
			text: block.text,
		});
		const headingText = block.headingPath.join(" ");
		for (const piece of pieces) {
			const tokenCount = estimateTokenCount(piece);
			if (tokenCount === 0) {
				continue;
			}
			if (chunks.length >= MAX_DOCUMENT_CHUNKS) {
				break blocksLoop;
			}
			chunks.push({
				chunkIndex: chunks.length,
				context: null,
				headingPath: [...block.headingPath],
				headingText,
				pageEnd: block.pageEnd,
				pageStart: block.pageStart,
				text: piece,
				tokenCount,
			});
		}
	}

	if (options.contextualChunks && chunks.length > 0 && options.contextModel) {
		options.abortSignal?.throwIfAborted();
		await addChunkSummaries(chunks, options.contextModel);
	}

	return chunks;
}
