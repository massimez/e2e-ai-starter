import { describe, expect, test } from "bun:test";
import {
	chunkExtractedDocument,
	estimateTokenCount,
} from "../src/mastra/rag/chunking";
import { embedTexts } from "../src/mastra/rag/embed";
import {
	deserializeExtractedDocument,
	KnowledgeParseError,
	parseKnowledgeDocument,
} from "../src/mastra/rag/parsers";
import {
	MAX_LLM_RERANK_CANDIDATES,
	normalizeCandidateScores,
	rerankCandidates,
} from "../src/mastra/rag/rerank";
import {
	applyDocumentDiversityCap,
	extractLexicalTerms,
	retrieveWorkspaceKnowledge,
} from "../src/mastra/rag/retrieve";

const encoder = new TextEncoder();

describe("RAG parsers and MDocument hierarchical chunking", () => {
	test("parses markdown with heading hierarchy while ignoring headings inside code fences", async () => {
		const markdown = [
			"# Pricing",
			"Overview paragraph about plans.",
			"```bash",
			"# this is a shell comment, not a heading",
			"echo hello",
			"```",
			"## Enterprise",
			"Enterprise SLA is 99.95% uptime with dedicated support.",
			"### Billing",
			"Invoice code INV-2026-0042 applies to annual terms.",
		].join("\n");

		const parsed = await parseKnowledgeDocument({
			bytes: encoder.encode(markdown),
			contentType: "text/markdown",
		});

		expect(parsed.truncated).toBe(false);
		expect(parsed.contentHash).toHaveLength(64);
		const doc = deserializeExtractedDocument(parsed.serialized);
		const chunks = await chunkExtractedDocument(doc, { targetTokens: 200 });

		expect(chunks).toHaveLength(3);
		expect(chunks[0]?.headingPath).toEqual(["Pricing"]);
		expect(chunks[0]?.text).toContain("echo hello");
		expect(chunks[1]?.headingPath).toEqual(["Pricing", "Enterprise"]);
		expect(chunks[2]?.headingPath).toEqual([
			"Pricing",
			"Enterprise",
			"Billing",
		]);
		expect(chunks.at(-1)?.headingText).toBe("Pricing Enterprise Billing");
	});

	test("chunks CSV sections while repeating the header row on every child chunk", async () => {
		const header = "sku,name,price_usd";
		const rows = Array.from(
			{ length: 25 },
			(_, i) =>
				`SKU-2026-${String(i).padStart(4, "0")},Enterprise Plan Item ${i},${100 + i}`
		);
		const parsed = await parseKnowledgeDocument({
			bytes: encoder.encode([header, ...rows].join("\n")),
			contentType: "text/csv",
		});
		const chunks = await chunkExtractedDocument(parsed.document, {
			targetTokens: 80,
		});

		expect(chunks.length).toBeGreaterThan(1);
		for (const chunk of chunks) {
			expect(chunk.text.startsWith(`${header}\n`)).toBe(true);
		}
	});

	test("counts quoted CSV records and preserves a multiline header", async () => {
		const content = [
			'id,"note',
			'continued"',
			'1,"first line',
			'second ""quoted"" line"',
			"2,plain",
		].join("\n");
		const parsed = await parseKnowledgeDocument({
			bytes: encoder.encode(content),
			contentType: "text/csv",
		});
		expect(parsed.document).toEqual({
			header: 'id,"note\ncontinued"',
			kind: "csv",
			rows: ['1,"first line\nsecond ""quoted"" line"', "2,plain"],
		});
		const chunks = await chunkExtractedDocument(parsed.document);
		expect(chunks[0]?.headingPath).toEqual(["Rows 1-2"]);
		expect(chunks[0]?.text).toBe(content);

		const truncated = await parseKnowledgeDocument({
			bytes: encoder.encode(content),
			contentType: "text/csv",
			maxChars: content.indexOf("second"),
		});
		expect(truncated.document).toMatchObject({ rows: [] });
		expect(truncated.truncated).toBe(true);
	});

	test("splits JSON top-level keys into blocks with JSON path headings", async () => {
		const json = JSON.stringify({
			billing: { currency: "USD", netDays: 30 },
			security: { soc2: true, sso: "SAML 2.0" },
		});
		const parsed = await parseKnowledgeDocument({
			bytes: encoder.encode(json),
			contentType: "application/json",
		});
		const chunks = await chunkExtractedDocument(parsed.document);

		expect(chunks.map((c) => c.headingPath)).toEqual([
			["$.billing"],
			["$.security"],
		]);
	});

	test("chunks per-page PDF extracted documents with page numbers and heading heuristic", async () => {
		const chunks = await chunkExtractedDocument(
			{
				kind: "pdf",
				pages: [
					{
						page: 1,
						text: "Executive Summary\nThis document covers our 2026 security posture.",
					},
					{
						page: 2,
						text: "Data Retention Policy\nCustomer files are erased immediately upon deletion.",
					},
				],
			},
			{ targetTokens: 200 }
		);

		expect(chunks).toHaveLength(2);
		expect(chunks[0]?.pageStart).toBe(1);
		expect(chunks[0]?.headingPath).toEqual(["Executive Summary"]);
		expect(chunks[1]?.pageStart).toBe(2);
		expect(chunks[1]?.headingPath).toEqual(["Data Retention Policy"]);
	});

	test("truncates oversized text documents cleanly and rejects unsupported content types", async () => {
		const bigText = "A".repeat(1000);
		const parsed = await parseKnowledgeDocument({
			bytes: encoder.encode(bigText),
			contentType: "text/plain",
			maxChars: 200,
		});
		expect(parsed.truncated).toBe(true);
		expect(parsed.document.kind).toBe("text");
		if (parsed.document.kind === "text") {
			expect(parsed.document.text).toHaveLength(200);
		}

		await expect(
			parseKnowledgeDocument({
				bytes: encoder.encode("abc"),
				contentType: "image/png",
			})
		).rejects.toBeInstanceOf(KnowledgeParseError);
		expect(estimateTokenCount("12345678")).toBe(2);
	});
});

describe("RAG embedding batching, RRF, and reranking", () => {
	test("embedTexts batches requests, forwards taskType, and validates dimensions", async () => {
		const seenBatches: Array<{ taskType: string; count: number }> = [];
		const vectors = await embedTexts({
			embedFn: ({ embeddingDimension, taskType, values }) => {
				seenBatches.push({ count: values.length, taskType });
				return Promise.resolve(
					values.map((_, idx) =>
						Array.from({ length: embeddingDimension }, () => idx + 0.1)
					)
				);
			},
			embeddingDimension: 4,
			taskType: "document",
			values: Array.from({ length: 129 }, (_, i) => `passage ${i}`),
		});

		expect(vectors).toHaveLength(129);
		expect(seenBatches.map((b) => b.count)).toEqual([64, 64, 1]);
		expect(seenBatches.every((b) => b.taskType === "document")).toBe(true);

		await expect(
			embedTexts({
				embedFn: () => Promise.resolve([[0.1, 0.2]]),
				embeddingDimension: 4,
				taskType: "query",
				values: ["q"],
			})
		).rejects.toThrow("Embedding dimension mismatch");
	});

	test("enforces per-document diversity caps", () => {
		const capped = applyDocumentDiversityCap(
			[
				{ id: 1, uploadId: "u1" },
				{ id: 2, uploadId: "u1" },
				{ id: 3, uploadId: "u1" },
				{ id: 4, uploadId: "u1" },
				{ id: 5, uploadId: "u2" },
			],
			5,
			3
		);
		expect(capped.map((item) => item.id)).toEqual([1, 2, 3, 5]);
	});

	test("selects passages from later files when the highest ranks share one file", async () => {
		const fileIds = [
			...Array.from({ length: 12 }, () => "first"),
			"second",
			"third",
			"fourth",
		];
		const rows = fileIds.map((uploadId, chunkIndex) => ({
			chunk_index: chunkIndex,
			text: "Synthetic passage",
			upload_id: uploadId,
		}));
		const database = {
			transaction: async (
				run: (tx: { execute: () => Promise<typeof rows> }) => unknown
			) => await run({ execute: () => Promise.resolve(rows) }),
		} as unknown as NonNullable<
			Parameters<typeof retrieveWorkspaceKnowledge>[0]["database"]
		>;
		const result = await retrieveWorkspaceKnowledge({
			database,
			embedFn: () => Promise.reject(new Error("Use lexical results")),
			organizationId: "org",
			query: "passage",
		});
		expect(result.map((item) => item.uploadId)).toEqual([
			"first",
			"first",
			"first",
			"second",
			"third",
			"fourth",
		]);
	});

	test("extractLexicalTerms strips stop words for natural questions while preserving exact identifiers", () => {
		expect(
			extractLexicalTerms(
				"What is our enterprise SLA guarantee for INV-2026-0042?"
			)
		).toEqual(["enterprise", "SLA", "guarantee", "INV-2026-0042"]);
		expect(extractLexicalTerms("is it there?")).toEqual(["is", "it", "there"]);
		expect(extractLexicalTerms("???")).toEqual([]);
	});

	test("rerankCandidates reorders via pluggable reranker, applies threshold, and falls back to RRF on errors", async () => {
		const candidates = [
			{ fileName: "a.md", score: 0.03, text: "General overview" },
			{ fileName: "b.md", score: 0.02, text: "Exact answer: INV-2026-0042" },
			{ fileName: "c.md", score: 0.01, text: "Unrelated lunch menu" },
		];

		const reranked = await rerankCandidates({
			candidates,
			driver: "llm",
			minScore: 0.15,
			query: "What is invoice INV-2026-0042?",
			reranker: {
				name: "stub-mastra",
				rerank: () =>
					Promise.resolve([
						{ index: 1, score: 0.94 },
						{ index: 0, score: 0.45 },
						{ index: 2, score: 0.05 },
					]),
			},
			topN: 3,
		});

		expect(reranked.usedReranker).toBe(true);
		expect(reranked.items.map((item) => item.fileName)).toEqual([
			"b.md",
			"a.md",
		]);
		expect(reranked.items[0]?.rerankScore).toBe(0.94);

		let capturedError = false;
		const fallback = await rerankCandidates({
			candidates,
			driver: "llm",
			onError: () => {
				capturedError = true;
			},
			query: "test",
			reranker: {
				name: "broken",
				rerank: () => Promise.reject(new Error("provider down")),
			},
			topN: 2,
		});
		expect(capturedError).toBe(true);
		expect(fallback.usedReranker).toBe(false);
		expect(fallback.items.map((item) => item.fileName)).toEqual([
			"a.md",
			"b.md",
		]);

		const disabled = await rerankCandidates({
			candidates,
			driver: "none",
			query: "test",
			topN: 2,
		});
		expect(disabled.usedReranker).toBe(false);
		expect(disabled.items.map((item) => item.fileName)).toEqual([
			"a.md",
			"b.md",
		]);
	});

	test("normalizes RRF scores to 0..1, defaults rerank driver to none, and enforces reranker maxCandidates cap", async () => {
		expect(MAX_LLM_RERANK_CANDIDATES).toBe(10);
		expect(
			normalizeCandidateScores([
				{ score: 0.032 },
				{ score: 0.016 },
				{ score: 0 },
			])
		).toEqual([1, 0.5, 0]);
		expect(normalizeCandidateScores([{ score: 0 }, { score: -1 }])).toEqual([
			0, 0,
		]);

		const fifteenCandidates = Array.from({ length: 15 }, (_, index) => ({
			fileName: `doc-${index}.md`,
			score: Number((0.03 - index * 0.001).toFixed(4)),
			text: `Passage ${index}`,
		}));

		const defaultRun = await rerankCandidates({
			candidates: fifteenCandidates,
			query: "default behavior",
			topN: 4,
		});
		expect(defaultRun.usedReranker).toBe(false);
		expect(defaultRun.items).toHaveLength(4);

		let receivedCandidateCount = 0;
		const cappedRun = await rerankCandidates({
			candidates: fifteenCandidates,
			driver: "llm",
			query: "capped pool",
			reranker: {
				maxCandidates: 5,
				name: "stub-capped",
				rerank: ({ candidates: pool }) => {
					receivedCandidateCount = pool.length;
					return Promise.resolve(
						pool.map((_, idx) => ({
							index: idx,
							score: Number((1 - idx * 0.1).toFixed(2)),
						}))
					);
				},
			},
			topN: 3,
		});
		expect(receivedCandidateCount).toBe(5);
		expect(cappedRun.usedReranker).toBe(true);
		expect(cappedRun.items).toHaveLength(3);
	});
});
