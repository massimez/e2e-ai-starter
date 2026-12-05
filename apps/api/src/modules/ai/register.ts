import {
	registerKnowledgeIndexer,
	registerTenantCleanupHook,
} from "@workspace/api-core/hooks";
import { scheduleUploadExtraction } from "../knowledge/extract";
import { knowledgeIndexQueue } from "../knowledge/queue";
import { reindexWorkspaceKnowledge } from "../knowledge/reindex";
import { cleanupTenantAiMemory, isSemanticRecallEnabled } from "./runtime";

/**
 * Wires Mastra AI memory cleanup and document RAG indexing into `@workspace/api-core`
 * without coupling `@workspace/api-core` directly to `@workspace/ai-core`.
 */
export function registerAiCoreHooks(): void {
	registerTenantCleanupHook("mastra-ai-memory", async (params) => {
		await cleanupTenantAiMemory(params.organizationId, params.userIds, {
			deleteOrganizationKnowledge: params.deleteOrganizationKnowledge,
		});
	});

	registerKnowledgeIndexer({
		deleteUpload: async () => {
			// Knowledge rows cascade-delete with uploads/organizations in Postgres.
		},
		getQueue: () => knowledgeIndexQueue,
		indexUpload: async () => ({ chunkCount: 0, indexed: false }),
		isEnabled: isSemanticRecallEnabled,
		reindexWorkspace: reindexWorkspaceKnowledge,
		scheduleExtraction: async (params) => {
			await scheduleUploadExtraction(params);
		},
	});
}
