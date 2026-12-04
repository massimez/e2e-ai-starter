import { afterEach, describe, expect, mock, test } from "bun:test";
import {
	deleteUploadKnowledge,
	indexUploadKnowledge,
	isKnowledgeIndexingEnabled,
	registerKnowledgeIndexer,
	registerTenantCleanupHook,
	runTenantCleanupHooks,
	unregisterTenantCleanupHook,
} from "./hooks";

afterEach(() => {
	unregisterTenantCleanupHook("test-hook");
	unregisterTenantCleanupHook("failing-hook");
	unregisterTenantCleanupHook("second-hook");
	registerKnowledgeIndexer(null);
});

describe("api-core lifecycle and knowledge hooks", () => {
	test("registers tenant cleanup hooks idempotently by key and isolates failures", async () => {
		const calls: string[] = [];
		const failingHook = mock(() => {
			calls.push("failing");
			return Promise.reject(new Error("boom"));
		});
		const secondHook = mock(() => {
			calls.push("second");
			return Promise.resolve();
		});

		registerTenantCleanupHook("test-hook", () => {
			calls.push("old");
			return Promise.resolve();
		});
		registerTenantCleanupHook("test-hook", () => {
			calls.push("replaced");
			return Promise.resolve();
		});
		registerTenantCleanupHook("failing-hook", failingHook);
		registerTenantCleanupHook("second-hook", secondHook);

		await runTenantCleanupHooks({
			deleteOrganizationKnowledge: true,
			organizationId: "org_1",
			userIds: ["user_1"],
		});

		expect(calls).toEqual(["replaced", "failing", "second"]);
		expect(secondHook).toHaveBeenCalledWith({
			deleteOrganizationKnowledge: true,
			organizationId: "org_1",
			userIds: ["user_1"],
		});
	});

	test("falls back safely when no knowledge indexer is registered and delegates when set", async () => {
		expect(isKnowledgeIndexingEnabled()).toBe(false);
		expect(
			await indexUploadKnowledge({
				content: "hello",
				fileName: "doc.txt",
				organizationId: "org_1",
				uploadId: "upload_1",
			})
		).toEqual({ chunkCount: 0, indexed: false });
		await expect(
			deleteUploadKnowledge({ organizationId: "org_1", uploadId: "upload_1" })
		).resolves.toBeUndefined();

		const deleteUpload = mock(() => Promise.resolve());
		const indexUpload = mock(() =>
			Promise.resolve({ chunkCount: 4, indexed: true })
		);
		registerKnowledgeIndexer({
			deleteUpload,
			indexUpload,
			isEnabled: () => true,
		});

		expect(isKnowledgeIndexingEnabled()).toBe(true);
		expect(
			await indexUploadKnowledge({
				content: "hello",
				fileName: "doc.txt",
				organizationId: "org_1",
				uploadId: "upload_1",
			})
		).toEqual({ chunkCount: 4, indexed: true });
		await deleteUploadKnowledge({
			organizationId: "org_1",
			uploadId: "upload_1",
		});

		expect(indexUpload).toHaveBeenCalledTimes(1);
		expect(deleteUpload).toHaveBeenCalledWith({
			organizationId: "org_1",
			uploadId: "upload_1",
		});
	});
});
