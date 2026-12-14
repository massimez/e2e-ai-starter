import { defineModule } from "@workspace/api-core";
import { registerKnowledgeIndexer } from "@workspace/api-core/hooks";
import { withTimeout } from "@workspace/shared/queues";
import { isSemanticRecallEnabled } from "../ai/runtime";
import { drainKnowledgeWork, scheduleUploadExtraction } from "./extract";
import { knowledgeIndexQueue } from "./queue";
import { reindexWorkspaceKnowledge } from "./reindex";
import { startKnowledgeSweeper, stopKnowledgeSweeper } from "./sweeper";

/**
 * Background knowledge indexing module: registers the storage-to-RAG indexer
 * hook, starts the recovery sweeper, and coordinates stop + drain on shutdown.
 */
export const knowledgeModule = defineModule({
	name: "knowledge",
	registerHooks: () => {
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
	},
	onStart: () => {
		startKnowledgeSweeper();
	},
	shutdown: {
		stop: () =>
			withTimeout(
				stopKnowledgeSweeper(),
				3000,
				"Knowledge sweep drain timed out"
			),
		drain: () =>
			withTimeout(
				drainKnowledgeWork(3000),
				3000,
				"Knowledge work drain timed out"
			),
	},
});
