import {
	registerKnowledgeIndexer,
	registerTenantCleanupHook,
} from "@workspace/api-core/hooks";
import {
	cleanupTenantAiMemory,
	deleteUploadKnowledgeFromMastra,
	indexUploadKnowledgeInMastra,
	isSemanticRecallEnabled,
} from "./runtime";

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
		deleteUpload: deleteUploadKnowledgeFromMastra,
		indexUpload: indexUploadKnowledgeInMastra,
		isEnabled: isSemanticRecallEnabled,
	});
}
