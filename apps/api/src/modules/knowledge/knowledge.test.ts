import { describe, expect, spyOn, test } from "bun:test";
import { knowledgeParserVersion, RAG_CONFIG } from "@workspace/ai-core";
import { db } from "@workspace/db";
import { withTimeout } from "@workspace/shared/queues";
import * as extraction from "./extract";
import { drainKnowledgeWork } from "./extract";
import * as worker from "./extraction-worker";
import { readBoundedBytes } from "./extraction-worker";
import * as queue from "./queue";
import { partitionStaleDocuments } from "./recovery";
import { reindexWorkspaceKnowledge } from "./reindex";
import * as repository from "./sweep-repository";
import { runKnowledgeSweep } from "./sweeper";

describe("knowledge recovery", () => {
	test("counts only accepted extraction and indexing submissions", async () => {
		const doc = { id: "doc", organizationId: "org" };
		const claim = spyOn(repository, "claimKnowledgeSweep").mockResolvedValue({
			missingDocs: [],
			toExtract: [doc, doc],
			toEnqueue: [
				{ ...doc, id: "duplicate" },
				{ ...doc, id: "accepted" },
			],
		});
		const extract = spyOn(worker, "runUploadExtraction").mockResolvedValue(
			undefined
		);
		const enqueue = spyOn(queue, "enqueueKnowledgeIndex")
			.mockResolvedValueOnce(false)
			.mockResolvedValueOnce(true);
		try {
			expect(await runKnowledgeSweep()).toMatchObject({
				recoveredExtracting: 1,
				recoveredQueued: 1,
			});
			expect(extract).toHaveBeenCalledTimes(1);
		} finally {
			await drainKnowledgeWork();
			enqueue.mockRestore();
			extract.mockRestore();
			claim.mockRestore();
		}
	});

	test("reindex counts only accepted indexing submissions", async () => {
		const rows = ["duplicate", "accepted"].map((documentId) => ({
			documentId,
			uploadId: documentId,
			organizationId: "org",
			hasExtractedText: true,
			parserVersion: knowledgeParserVersion(RAG_CONFIG.maxDocumentChars),
			status: "failed",
		}));
		const scan = {
			from: () => scan,
			leftJoin: () => scan,
			where: () => scan,
			orderBy: () => scan,
			limit: () => Promise.resolve(rows),
		};
		const update = {
			set: () => update,
			where: () => update,
			returning: () => Promise.resolve([{ id: "queued" }]),
		};
		const select = spyOn(db, "select").mockReturnValue(scan as never);
		const save = spyOn(db, "update").mockReturnValue(update as never);
		const enqueue = spyOn(queue, "enqueueKnowledgeIndex")
			.mockResolvedValueOnce(false)
			.mockResolvedValueOnce(true);
		try {
			expect(await reindexWorkspaceKnowledge()).toEqual({
				queuedForExtract: 0,
				queuedForIndex: 1,
				total: 1,
			});
			expect(enqueue).toHaveBeenCalledTimes(2);
		} finally {
			enqueue.mockRestore();
			save.mockRestore();
			select.mockRestore();
		}
	});

	test("skips recovery when another sweep holds the lock", async () => {
		const claim = spyOn(repository, "claimKnowledgeSweep").mockResolvedValue(
			null
		);
		try {
			expect(await runKnowledgeSweep()).toEqual({
				backfilled: 0,
				recoveredExtracting: 0,
				recoveredQueued: 0,
				skippedLock: true,
			});
		} finally {
			claim.mockRestore();
		}
	});

	test("continues backfill and indexing after individual failures", async () => {
		const claim = spyOn(repository, "claimKnowledgeSweep").mockResolvedValue({
			missingDocs: [
				{ organizationId: "org_a", uploadId: "upload_a" },
				{ organizationId: "org_b", uploadId: "upload_b" },
			],
			toExtract: [],
			toEnqueue: [
				{ organizationId: "org_a", id: "doc_a" },
				{ organizationId: "org_b", id: "doc_b" },
			],
		});
		const schedule = spyOn(extraction, "scheduleUploadExtraction")
			.mockRejectedValueOnce(new Error("Backfill failed"))
			.mockResolvedValueOnce({ documentId: "new_doc", status: "extracting" });
		const enqueue = spyOn(queue, "enqueueKnowledgeIndex")
			.mockRejectedValueOnce(new Error("Queue unavailable"))
			.mockResolvedValueOnce(true);
		try {
			expect(await runKnowledgeSweep()).toEqual({
				backfilled: 1,
				recoveredExtracting: 0,
				recoveredQueued: 1,
				skippedLock: false,
			});
			expect(schedule).toHaveBeenLastCalledWith({
				organizationId: "org_b",
				uploadId: "upload_b",
				reason: "backfill",
			});
			expect(enqueue).toHaveBeenLastCalledWith({
				organizationId: "org_b",
				documentId: "doc_b",
				reason: "retry",
			});
		} finally {
			enqueue.mockRestore();
			schedule.mockRestore();
			claim.mockRestore();
		}
	});

	test("retries expired work in its original workspace and stage", () => {
		const extract = { id: "a", organizationId: "org-1" };
		const index = { id: "b", organizationId: "org-2" };
		expect(
			partitionStaleDocuments([
				{ ...extract, status: "extracting", attempts: 2 },
				{ ...index, status: "processing", attempts: 2 },
			])
		).toEqual({ failedIds: [], toExtract: [extract], toEnqueue: [index] });
	});

	test("fails exhausted claims but keeps queued documents eligible", () => {
		const queued = { id: "waiting", organizationId: "org" };
		expect(
			partitionStaleDocuments([
				{ id: "a", organizationId: "org", status: "extracting", attempts: 3 },
				{ id: "b", organizationId: "org", status: "processing", attempts: 4 },
				{ ...queued, status: "queued", attempts: 3 },
			])
		).toEqual({ failedIds: ["a", "b"], toExtract: [], toEnqueue: [queued] });
	});
});

describe("bounded upload reads", () => {
	test("stops at the cap even if the source stays open", async () => {
		let cancelled = false;
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(new Uint8Array([1]));
			},
			cancel() {
				cancelled = true;
			},
		});
		expect(await withTimeout(readBoundedBytes(stream, 1), 500)).toEqual(
			new Uint8Array([1])
		);
		expect(cancelled).toBe(true);
		expect(stream.locked).toBe(false);
	});

	test("aborts a stalled read without returning partial data", async () => {
		const deadline = new AbortController();
		let cancelled = false;
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(new Uint8Array([1]));
			},
			cancel() {
				cancelled = true;
			},
		});
		const read = readBoundedBytes(stream, 3, deadline.signal);
		await Promise.resolve();
		deadline.abort(new Error("download deadline"));
		await expect(withTimeout(read, 500)).rejects.toThrow("download deadline");
		expect(cancelled).toBe(true);
		expect(stream.locked).toBe(false);
	});

	test("combines chunks through the exact byte limit", async () => {
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(new Uint8Array([1]));
				controller.enqueue(new Uint8Array([2, 3]));
				controller.close();
			},
		});
		expect(await readBoundedBytes(stream, 3)).toEqual(
			new Uint8Array([1, 2, 3])
		);
		expect(stream.locked).toBe(false);
	});

	test("truncates the last chunk and cancels an oversized stream", async () => {
		let cancelled = false;
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(new Uint8Array([1, 2]));
				controller.enqueue(new Uint8Array([3, 4]));
			},
			cancel() {
				cancelled = true;
			},
		});
		expect(await readBoundedBytes(stream, 3)).toEqual(
			new Uint8Array([1, 2, 3])
		);
		expect(cancelled).toBe(true);
		expect(stream.locked).toBe(false);
	});

	test("propagates storage errors and releases the reader", async () => {
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.error(new Error("read failed"));
			},
		});
		await expect(readBoundedBytes(stream, 3)).rejects.toThrow("read failed");
		expect(stream.locked).toBe(false);
	});
});
