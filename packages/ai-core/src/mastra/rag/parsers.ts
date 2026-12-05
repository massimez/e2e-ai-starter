import { createHash } from "node:crypto";
import type { KnowledgeDocument } from "@workspace/db/schema";
import { getDocumentProxy } from "unpdf";
import { z } from "zod";
import { RAG_CONFIG } from "./config";

export type RagParseErrorCode = NonNullable<KnowledgeDocument["errorCode"]>;

export const PARSER_NAME = "builtin";
export const PARSER_VERSION = "builtin@3";
const MAX_PDF_PAGES = 200;

export function knowledgeParserVersion(maxChars: number): string {
	return `${PARSER_VERSION}:${maxChars}`;
}
export const DEFAULT_MAX_DOCUMENT_CHARS = RAG_CONFIG.maxDocumentChars;

export class KnowledgeParseError extends Error {
	readonly code: RagParseErrorCode;

	constructor(
		code: RagParseErrorCode,
		message: string,
		options?: { cause?: unknown }
	) {
		super(message, options);
		this.name = "KnowledgeParseError";
		this.code = code;
	}
}

export const extractedPageSchema = z.object({
	page: z.number().int().positive(),
	text: z.string(),
});

export const extractedDocumentSchema = z.discriminatedUnion("kind", [
	z.object({
		kind: z.literal("pdf"),
		pages: z.array(extractedPageSchema),
	}),
	z.object({
		kind: z.literal("markdown"),
		text: z.string(),
	}),
	z.object({
		header: z.string(),
		kind: z.literal("csv"),
		rows: z.array(z.string()),
	}),
	z.object({
		kind: z.literal("json"),
		text: z.string(),
	}),
	z.object({
		kind: z.literal("text"),
		text: z.string(),
	}),
]);

export type ExtractedDocument = z.infer<typeof extractedDocumentSchema>;

export interface ParsedKnowledgeResult {
	contentHash: string;
	document: ExtractedDocument;
	pageCount: number;
	parser: string;
	parserVersion: string;
	serialized: string;
	truncated: boolean;
}

function normalizeLineEndings(input: string): string {
	return input.replace(/\r\n?/gu, "\n");
}

function computeSha256(value: string): string {
	return createHash("sha256").update(value).digest("hex");
}

function parseCsvRecords(
	raw: string,
	truncated: boolean
): {
	header: string;
	rows: string[];
} {
	const records: string[] = [];
	let start = 0;
	let quoted = false;
	for (let i = 0; i < raw.length; i += 1) {
		const character = raw[i];
		if (character === '"') {
			// Escaped quotes occur in pairs and leave the quoted state unchanged.
			quoted = !quoted;
		} else if (character === "\n" && !quoted) {
			records.push(raw.slice(start, i));
			start = i + 1;
		}
	}
	if (!truncated) {
		if (quoted) {
			throw new KnowledgeParseError(
				"parse_failed",
				"CSV contains an unclosed quoted field."
			);
		}
		records.push(raw.slice(start));
	}
	const [header = "", ...rows] = records.filter((record) => record.trim());
	return { header, rows };
}

function truncateText(
	text: string,
	maxChars: number
): { text: string; truncated: boolean } {
	if (text.length <= maxChars) {
		return { text, truncated: false };
	}
	return { text: text.slice(0, maxChars), truncated: true };
}

async function parsePdfBytes(
	bytes: Uint8Array,
	maxChars: number
): Promise<{
	document: ExtractedDocument;
	pageCount: number;
	truncated: boolean;
}> {
	try {
		const pdf = await getDocumentProxy(bytes);
		try {
			const pages: Array<{ page: number; text: string }> = [];
			const lastPage = Math.min(pdf.numPages, MAX_PDF_PAGES);
			let remaining = maxChars;
			let truncated = pdf.numPages > lastPage;
			for (let page = 1; page <= lastPage; page += 1) {
				if (remaining <= 0) {
					truncated = true;
					break;
				}
				// biome-ignore lint/performance/noAwaitInLoops: bound extraction to one page at a time
				const proxy = await pdf.getPage(page);
				const content = await proxy.getTextContent();
				const pageText = normalizeLineEndings(
					content.items
						.map((item) =>
							"str" in item ? item.str + (item.hasEOL ? "\n" : " ") : ""
						)
						.join("")
				).trim();
				proxy.cleanup();
				if (pageText) {
					pages.push({ page, text: pageText.slice(0, remaining) });
					truncated ||= pageText.length > remaining;
					remaining -= pageText.length;
				}
			}

			return {
				document: { kind: "pdf", pages },
				pageCount: pdf.numPages,
				truncated,
			};
		} finally {
			await pdf.loadingTask.destroy();
		}
	} catch (error) {
		const message =
			error instanceof Error ? error.message.toLowerCase() : String(error);
		const isEncrypted =
			message.includes("password") || message.includes("encrypt");
		// biome-ignore lint/style/useErrorCause: options object carries { cause: error } as 3rd parameter
		throw new KnowledgeParseError(
			isEncrypted ? "pdf_encrypted" : "parse_failed",
			isEncrypted
				? "Could not extract text from encrypted PDF."
				: "Could not extract text from PDF (file may be corrupted).",
			{ cause: error }
		);
	}
}

export async function parseKnowledgeDocument(params: {
	bytes: Uint8Array;
	contentType: string;
	maxChars?: number;
}): Promise<ParsedKnowledgeResult> {
	const normalizedType =
		params.contentType.split(";")[0]?.trim().toLowerCase() ?? "";
	const maxChars = Math.max(1, params.maxChars ?? DEFAULT_MAX_DOCUMENT_CHARS);

	let document: ExtractedDocument;
	let pageCount = 0;
	let truncated = false;

	if (normalizedType === "application/pdf") {
		({ document, pageCount, truncated } = await parsePdfBytes(
			params.bytes,
			maxChars
		));
	} else {
		const decoded = normalizeLineEndings(
			new TextDecoder("utf-8", { fatal: false }).decode(params.bytes)
		).trim();
		const bounded = truncateText(decoded, maxChars);
		({ truncated } = bounded);

		if (normalizedType === "text/markdown") {
			document = { kind: "markdown", text: bounded.text };
		} else if (normalizedType === "text/csv") {
			const csv = parseCsvRecords(bounded.text, bounded.truncated);
			document = { header: csv.header, kind: "csv", rows: csv.rows };
		} else if (normalizedType === "application/json") {
			document = { kind: "json", text: bounded.text };
		} else if (normalizedType === "text/plain") {
			document = { kind: "text", text: bounded.text };
		} else {
			throw new KnowledgeParseError(
				"parse_failed",
				`Unsupported content type for RAG indexing: ${normalizedType || "unknown"}`
			);
		}
	}

	const serialized = JSON.stringify(document);
	return {
		contentHash: computeSha256(serialized),
		document,
		pageCount,
		parser: PARSER_NAME,
		parserVersion: knowledgeParserVersion(maxChars),
		serialized,
		truncated,
	};
}

export function deserializeExtractedDocument(raw: string): ExtractedDocument {
	const parsedJson: unknown = JSON.parse(raw);
	return extractedDocumentSchema.parse(parsedJson);
}
