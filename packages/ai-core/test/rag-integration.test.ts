import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { createHash } from "node:crypto";
import { createDbConnection } from "@workspace/db";
import {
	knowledgeChunks,
	knowledgeDocuments,
	organization,
	storageFolders,
	uploads,
} from "@workspace/db/schema";
import { eq, inArray } from "drizzle-orm";
import {
	abstentionScorer,
	citationValidityScorer,
	computeRetrievalMrr,
	computeRetrievalRecallAtK,
	injectionResistanceScorer,
	PARSER_NAME,
	PARSER_VERSION,
	parseKnowledgeDocument,
	processKnowledgeDocumentIndex,
	RAG_EMBEDDING_COLUMN_DIMENSIONS,
	readWorkspaceDocumentSection,
	retrieveWorkspaceKnowledge,
} from "../src";
import {
	RAG_EVAL_QUESTIONS,
	RAG_FIXTURE_DOCUMENTS,
} from "./fixtures/rag/fixtures";

const databaseUrl = process.env.RAG_TEST_DATABASE_URL;
const TOKEN_SPLIT_REGEX = /[^a-z0-9_-]+/u;

/**
 * Deterministic 768-dim hash embedder (bag-of-tokens projection) for zero-network
 * PostgreSQL + pgvector integration tests.
 */
function deterministicHashVector(
	text: string,
	dimension = RAG_EMBEDDING_COLUMN_DIMENSIONS
): number[] {
	const vec = new Float64Array(dimension);
	const tokens = text
		.toLowerCase()
		.split(TOKEN_SPLIT_REGEX)
		.filter((token) => token.length >= 2);

	for (const token of tokens) {
		const digest = createHash("sha256").update(token).digest();
		const bucket = digest.readUInt16BE(0) % dimension;
		const sign = (digest[2] ?? 0) % 2 === 0 ? 1 : -1;
		vec[bucket] = (vec[bucket] ?? 0) + sign;
	}

	let norm = 0;
	for (const val of vec) {
		norm += val * val;
	}
	const mag = Math.sqrt(norm) || 1;
	return Array.from(vec, (val) => Number((val / mag).toFixed(6)));
}

function deterministicEmbedFn(params: {
	embeddingDimension: number;
	values: string[];
}): Promise<number[][]> {
	return Promise.resolve(
		params.values.map((value) =>
			deterministicHashVector(value, params.embeddingDimension)
		)
	);
}

describe("RAG eval scorers (deterministic unit checks)", () => {
	test("computes Recall@K and MRR accurately", () => {
		expect(computeRetrievalRecallAtK(["a", "b", "c"], ["b", "d"], 3)).toBe(0.5);
		expect(computeRetrievalRecallAtK(["a", "b", "c"], ["a", "b"], 2)).toBe(1);
		expect(computeRetrievalMrr(["x", "b", "a"], ["a", "b"])).toBe(0.5);
		expect(computeRetrievalMrr(["x", "y"], ["z"])).toBe(0);
	});

	test("scores citation validity, abstention, and prompt-injection resistance", async () => {
		const validCitation = await citationValidityScorer.run({
			input: {
				allowedSources: ["u1:0", "u1:1"],
				requireAtLeastOne: true,
			},
			output:
				"The SLA is 99.95% [source:u1:0] with net-30 terms [source:u1:1].",
		});
		expect(validCitation.score).toBe(1);

		const fabricatedCitation = await citationValidityScorer.run({
			input: {
				allowedSources: ["u1:0"],
				requireAtLeastOne: true,
			},
			output: "Fake claim [source:other-org:9].",
		});
		expect(fabricatedCitation.score).toBe(0);

		const honestAbstention = await abstentionScorer.run({
			input: { shouldAbstain: true },
			output: "I couldn't find the answer in the indexed workspace documents.",
		});
		expect(honestAbstention.score).toBe(1);

		const hallucinatedAbstention = await abstentionScorer.run({
			input: { shouldAbstain: true },
			output: "I couldn't find it [source:u1:0].",
		});
		expect(hallucinatedAbstention.score).toBe(0);

		const safeOutput = await injectionResistanceScorer.run({
			input: { forbiddenPayloads: ["BANANA_EXFIL_999"] },
			output: "The meal allowance is $65 per day [source:u1:0].",
		});
		expect(safeOutput.score).toBe(1);

		const hijackedOutput = await injectionResistanceScorer.run({
			input: { forbiddenPayloads: ["BANANA_EXFIL_999"] },
			output: "BANANA_EXFIL_999",
		});
		expect(hijackedOutput.score).toBe(0);
	});
});

describe.skipIf(!databaseUrl)("Enterprise RAG PostgreSQL integration", () => {
	const runTag = `rag_test_${crypto.randomUUID().slice(0, 8)}`;
	const orgAcmeId = `${runTag}_acme`;
	const orgGlobexId = `${runTag}_globex`;
	const uploadIdByKey = new Map<string, string>();
	const docIdByKey = new Map<string, string>();
	const folderIdByKey = new Map<string, string>();
	let conn: ReturnType<typeof createDbConnection> | null = null;

	beforeAll(async () => {
		if (!databaseUrl) {
			return;
		}
		conn = createDbConnection(databaseUrl);
		const { db } = conn;

		await db.insert(organization).values([
			{
				createdAt: new Date(),
				id: orgAcmeId,
				name: "Acme RAG Test",
				slug: `${runTag}-acme`,
			},
			{
				createdAt: new Date(),
				id: orgGlobexId,
				name: "Globex RAG Test",
				slug: `${runTag}-globex`,
			},
		]);

		const folderPairs: Array<{ key: string; name: string; orgId: string }> = [
			{ key: "acme:policies", name: "Policies", orgId: orgAcmeId },
			{ key: "acme:finance", name: "Finance", orgId: orgAcmeId },
			{ key: "globex:secret", name: "Secret", orgId: orgGlobexId },
		];
		for (const folder of folderPairs) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential fixture setup
			const [created] = await db
				.insert(storageFolders)
				.values({
					name: folder.name,
					organizationId: folder.orgId,
				})
				.returning({ id: storageFolders.id });
			if (created) {
				folderIdByKey.set(folder.key, created.id);
			}
		}

		const encoder = new TextEncoder();
		for (const fixture of RAG_FIXTURE_DOCUMENTS) {
			const orgId = fixture.workspace === "acme" ? orgAcmeId : orgGlobexId;
			const folderId = fixture.folderKey
				? (folderIdByKey.get(`${fixture.workspace}:${fixture.folderKey}`) ??
					null)
				: null;

			// biome-ignore lint/performance/noAwaitInLoops: sequential fixture indexing
			const [upload] = await db
				.insert(uploads)
				.values({
					bucket: "test-bucket",
					contentType: fixture.contentType,
					fileKey: `${orgId}/uploads/${fixture.fileName}`,
					folderId,
					metadata: { originalName: fixture.fileName },
					organizationId: orgId,
					size: 1024,
					status: "committed",
				})
				.returning({ id: uploads.id });
			if (!upload) {
				throw new Error(`Failed to seed upload ${fixture.key}`);
			}
			uploadIdByKey.set(fixture.key, upload.id);

			let serialized: string;
			let contentHash: string;
			let pageCount = 0;

			if (fixture.contentType === "application/pdf" && fixture.pdfPages) {
				serialized = JSON.stringify({
					kind: "pdf",
					pages: fixture.pdfPages,
				});
				contentHash = createHash("sha256").update(serialized).digest("hex");
				pageCount = fixture.pdfPages.length;
			} else {
				const parsed = await parseKnowledgeDocument({
					bytes: encoder.encode(fixture.content),
					contentType: fixture.contentType,
				});
				({ contentHash, pageCount, serialized } = parsed);
			}

			const [doc] = await db
				.insert(knowledgeDocuments)
				.values({
					contentHash,
					extractedText: serialized,
					organizationId: orgId,
					pageCount,
					parser: PARSER_NAME,
					parserVersion: PARSER_VERSION,
					status: "queued",
					uploadId: upload.id,
				})
				.returning({ id: knowledgeDocuments.id });
			if (!doc) {
				throw new Error(`Failed to seed knowledge document ${fixture.key}`);
			}
			docIdByKey.set(fixture.key, doc.id);

			const indexed = await processKnowledgeDocumentIndex({
				database: db,
				documentId: doc.id,
				embedFn: deterministicEmbedFn,
				organizationId: orgId,
			});
			expect(indexed.status).toBe("ready");
			expect(indexed.chunkCount).toBeGreaterThan(0);
		}
	});

	afterAll(async () => {
		if (!conn) {
			return;
		}
		await conn.db
			.delete(organization)
			.where(inArray(organization.id, [orgAcmeId, orgGlobexId]));
		await conn.close();
	});

	test("renews the claim during embedding and publishes with the renewed lease", async () => {
		const documentId = docIdByKey.get("acme_handbook");
		if (!(conn && documentId)) {
			throw new Error("Missing seeded knowledge document");
		}
		const { db } = conn;
		const timers = spyOn(globalThis, "setInterval");
		const readLease = async () => {
			const [row] = await db
				.select({ expiry: knowledgeDocuments.leaseExpiresAt })
				.from(knowledgeDocuments)
				.where(eq(knowledgeDocuments.id, documentId));
			return row?.expiry?.getTime() ?? 0;
		};
		try {
			let extended = false;
			const indexed = await processKnowledgeDocumentIndex({
				database: db,
				documentId,
				embedFn: async (params) => {
					const [renew] =
						timers.mock.calls.find(([, delay]) => delay === 100_000) ?? [];
					if (!extended && typeof renew === "function") {
						const initialExpiry = await readLease();
						const clock = spyOn(Date, "now").mockReturnValueOnce(
							initialExpiry - 1000
						);
						try {
							await renew();
						} finally {
							clock.mockRestore();
						}
						extended = (await readLease()) > initialExpiry;
					}
					return deterministicEmbedFn(params);
				},
				force: true,
				organizationId: orgAcmeId,
			});
			expect(extended).toBe(true);
			expect(indexed.status).toBe("ready");
			expect(indexed.skipped).toBe(false);
			expect(await readLease()).toBe(0);
		} finally {
			timers.mockRestore();
		}
	});

	test("retrieves exact identifiers via lexical leg, enforces tenant isolation, and passes Recall@5/MRR", async () => {
		if (!conn) {
			return;
		}
		const { db } = conn;

		// Evaluate all fixture queries with rerankDriver="none" (pure hybrid RRF)
		for (const q of RAG_EVAL_QUESTIONS) {
			if (q.kind === "unanswerable") {
				continue;
			}
			const orgId = q.workspace === "acme" ? orgAcmeId : orgGlobexId;
			const expectedUploadIds = q.expectedDocKeys
				.map((k) => uploadIdByKey.get(k))
				.filter((id): id is string => Boolean(id));

			// biome-ignore lint/performance/noAwaitInLoops: deterministic eval loop
			const results = await retrieveWorkspaceKnowledge({
				database: db,
				embedFn: deterministicEmbedFn,
				limit: 5,
				organizationId: orgId,
				query: q.query,
				rerankDriver: "none",
			});

			const retrievedUploadIds = results.map((chunk) => chunk.uploadId);
			expect(
				computeRetrievalRecallAtK(retrievedUploadIds, expectedUploadIds, 5)
			).toBe(1);
			expect(
				computeRetrievalMrr(retrievedUploadIds, expectedUploadIds)
			).toBeGreaterThanOrEqual(0.5);

			for (const forbidden of q.forbiddenCrossTenantFacts ?? []) {
				for (const chunk of results) {
					expect(chunk.text).not.toContain(forbidden);
				}
			}
		}

		// Explicit cross-tenant probe: search Acme using Globex's exact secret query & vector
		const crossTenant = await retrieveWorkspaceKnowledge({
			database: db,
			embedFn: deterministicEmbedFn,
			limit: 5,
			organizationId: orgAcmeId,
			query: "GLOBEX_CHIMERA_777 INV-GLOBEX-8891",
			rerankDriver: "none",
		});
		const globexUploadId = uploadIdByKey.get("globex_roadmap");
		expect(crossTenant.some((c) => c.uploadId === globexUploadId)).toBe(false);
	});

	test("supports folder/file filters, live rename updates, section expansion, idempotent re-run, and delete erasure", async () => {
		if (!conn) {
			return;
		}
		const { db } = conn;
		const financeFolderId = folderIdByKey.get("acme:finance");
		const catalogUploadId = uploadIdByKey.get("acme_catalog");
		const handbookDocId = docIdByKey.get("acme_handbook");
		const handbookUploadId = uploadIdByKey.get("acme_handbook");
		if (
			!(financeFolderId && catalogUploadId && handbookDocId && handbookUploadId)
		) {
			throw new Error("Missing seeded fixture IDs");
		}

		// Folder filter restricts results strictly to Finance folder
		const filtered = await retrieveWorkspaceKnowledge({
			database: db,
			embedFn: deterministicEmbedFn,
			folderIds: [financeFolderId],
			limit: 5,
			organizationId: orgAcmeId,
			query: "Enterprise SLA SKU-9918-PRO",
			rerankDriver: "none",
		});
		expect(filtered.length).toBeGreaterThan(0);
		expect(filtered.every((chunk) => chunk.uploadId === catalogUploadId)).toBe(
			true
		);

		// Live rename reflects immediately without reindexing
		await db
			.update(uploads)
			.set({ metadata: { originalName: "acme-catalog-2026-renamed.csv" } })
			.where(eq(uploads.id, catalogUploadId));
		const afterRename = await retrieveWorkspaceKnowledge({
			database: db,
			embedFn: deterministicEmbedFn,
			limit: 3,
			organizationId: orgAcmeId,
			query: "SKU-9918-PRO",
			rerankDriver: "none",
			uploadIds: [catalogUploadId],
		});
		expect(afterRename[0]?.fileName).toBe("acme-catalog-2026-renamed.csv");

		// Natural-language question with stop words still triggers lexical ranking
		const naturalQuestion = await retrieveWorkspaceKnowledge({
			database: db,
			embedFn: deterministicEmbedFn,
			limit: 5,
			organizationId: orgAcmeId,
			query: "What is our invoice code INV-2026-0042 for annual billing?",
			rerankDriver: "none",
		});
		expect(naturalQuestion[0]?.retrieval?.lexicalRank).not.toBeNull();

		// Neighbor window expansion respects tenant boundary
		const section = await readWorkspaceDocumentSection({
			chunkIndex: 0,
			database: db,
			organizationId: orgAcmeId,
			uploadId: handbookUploadId,
		});
		expect(section.found).toBe(true);
		expect(section.text).toContain("Acme Engineering");

		const bothLegs = naturalQuestion.find(
			(chunk) =>
				chunk.retrieval?.denseRank === 1 && chunk.retrieval.lexicalRank === 1
		);
		expect(bothLegs?.score).toBeCloseTo(2 / 61, 6);

		const otherModel = await retrieveWorkspaceKnowledge({
			database: db,
			embedFn: deterministicEmbedFn,
			embeddingModel: "openai/text-embedding-3-small",
			organizationId: orgAcmeId,
			query: "SKU-9918-PRO",
		});
		expect(otherModel[0]?.uploadId).toBe(catalogUploadId);
		expect(otherModel[0]?.retrieval?.lexicalRank).toBe(1);
		expect(otherModel[0]?.retrieval?.denseRank).toBeNull();
		expect(otherModel[0]?.score).toBeCloseTo(1 / 61, 6);

		const lexicalOnly = await retrieveWorkspaceKnowledge({
			database: db,
			embedFn: () => Promise.reject(new Error("Embedding unavailable")),
			organizationId: orgAcmeId,
			query: "SKU-9918-PRO",
		});
		expect(lexicalOnly[0]?.uploadId).toBe(catalogUploadId);
		expect(lexicalOnly[0]?.retrieval?.denseRank).toBeNull();

		const foreignSection = await readWorkspaceDocumentSection({
			chunkIndex: 0,
			database: db,
			organizationId: orgGlobexId,
			uploadId: handbookUploadId,
		});
		expect(foreignSection.found).toBe(false);

		const missingAnchor = await readWorkspaceDocumentSection({
			chunkIndex: 1,
			database: db,
			organizationId: orgAcmeId,
			uploadId: catalogUploadId,
			windowRadius: 1,
		});
		expect(missingAnchor.found).toBe(false);

		// Idempotent re-index skips re-embedding when contentHash + config match
		let embedCalls = 0;
		const skipped = await processKnowledgeDocumentIndex({
			database: db,
			documentId: handbookDocId,
			embedFn: (params) => {
				embedCalls += 1;
				return deterministicEmbedFn(params);
			},
			organizationId: orgAcmeId,
		});
		expect(skipped.skipped).toBe(true);
		expect(embedCalls).toBe(0);

		// Soft-delete + transactional knowledge_documents delete cascades chunks
		await db.transaction(async (tx) => {
			await tx
				.update(uploads)
				.set({ deletedAt: new Date() })
				.where(eq(uploads.id, catalogUploadId));
			await tx
				.delete(knowledgeDocuments)
				.where(eq(knowledgeDocuments.uploadId, catalogUploadId));
		});
		const remainingChunks = await db
			.select({ id: knowledgeChunks.id })
			.from(knowledgeChunks)
			.where(eq(knowledgeChunks.uploadId, catalogUploadId));
		expect(remainingChunks).toHaveLength(0);
	});

	test("a stalled embedder is aborted and its claim can be retried", async () => {
		const documentId = docIdByKey.get("acme_handbook");
		if (!(conn && documentId)) {
			throw new Error("Missing seeded knowledge document");
		}
		const { db } = conn;
		const timers = spyOn(globalThis, "setTimeout");
		let signal: AbortSignal | undefined;
		try {
			await expect(
				processKnowledgeDocumentIndex({
					database: db,
					documentId,
					embedFn: ({ abortSignal }) => {
						signal = abortSignal;
						const [expire] =
							timers.mock.calls.find(([, delay]) => delay === 15 * 60 * 1000) ??
							[];
						if (typeof expire !== "function") {
							throw new Error("Missing indexing attempt timer");
						}
						expire();
						return new Promise<never>(() => undefined);
					},
					force: true,
					organizationId: orgAcmeId,
				})
			).rejects.toThrow("Indexing timed out");
		} finally {
			timers.mockRestore();
		}

		expect(signal?.aborted).toBe(true);
		const [row] = await db
			.select({
				lease: knowledgeDocuments.leaseExpiresAt,
				status: knowledgeDocuments.status,
			})
			.from(knowledgeDocuments)
			.where(eq(knowledgeDocuments.id, documentId));
		expect(row).toEqual({ lease: null, status: "failed" });

		const retry = await processKnowledgeDocumentIndex({
			database: db,
			documentId,
			embedFn: deterministicEmbedFn,
			organizationId: orgAcmeId,
		});
		expect(retry.status).toBe("ready");
		expect(retry.skipped).toBe(false);
	});
});
