import { processKnowledgeDocumentIndex, RAG_CONFIG } from "@workspace/ai-core";
import { logError, logInfo, logWarning } from "@workspace/shared/logger";
import {
	KNOWLEDGE_INDEX_QUEUE_NAME,
	type KnowledgeIndexJobData,
	knowledgeIndexJobDataSchema,
	withTimeout,
} from "@workspace/shared/queues";
import { env } from "../../env";
import { createQueue } from "../../lib/redis/queue";

export const knowledgeIndexQueue = createQueue<KnowledgeIndexJobData>(
	KNOWLEDGE_INDEX_QUEUE_NAME
);

const inFlightInlineJobs = new Map<string, Promise<void>>();

export async function drainInlineKnowledgeJobs(
	timeoutMs = 3000
): Promise<void> {
	if (inFlightInlineJobs.size === 0) {
		return;
	}
	try {
		await withTimeout(
			Promise.allSettled(Array.from(inFlightInlineJobs.values())),
			timeoutMs
		);
	} catch {
		logWarning(
			"KnowledgeQueue:Inline",
			"Timed out draining in-flight inline knowledge indexing jobs",
			{ pendingCount: inFlightInlineJobs.size }
		);
	}
}

export const knowledgeIndexConfig = {
	chunkTokens: RAG_CONFIG.chunkTokens,
	contextModel: RAG_CONFIG.contextModel ?? env.MASTRA_DEFAULT_MODEL,
	contextualChunks: RAG_CONFIG.contextualChunks,
	embeddingDimension: env.MASTRA_EMBEDDING_DIMENSIONS,
	embeddingModel: env.MASTRA_EMBEDDING_MODEL,
};

export async function enqueueKnowledgeIndex(
	data: KnowledgeIndexJobData
): Promise<void> {
	const validated = knowledgeIndexJobDataSchema.parse(data);

	if (env.QUEUE_DRIVER === "inline") {
		if (inFlightInlineJobs.has(validated.documentId)) {
			return;
		}
		const inlineTask = processKnowledgeDocumentIndex({
			config: knowledgeIndexConfig,
			documentId: validated.documentId,
			force: validated.reason === "retry" || validated.reason === "reindex",
			organizationId: validated.organizationId,
		})
			.then((result) => {
				logInfo("KnowledgeQueue:Inline", "Processed document index inline", {
					chunkCount: result.chunkCount,
					documentId: result.documentId,
					organizationId: validated.organizationId,
					skipped: result.skipped,
					status: result.status,
				});
			})
			.catch((error) => {
				logError("KnowledgeQueue:Inline", error, {
					documentId: validated.documentId,
					organizationId: validated.organizationId,
				});
			})
			.finally(() => {
				inFlightInlineJobs.delete(validated.documentId);
			});

		inFlightInlineJobs.set(validated.documentId, inlineTask);
		return;
	}

	await knowledgeIndexQueue.add("index-knowledge-document", validated, {
		attempts: 3,
		backoff: { delay: 5000, type: "exponential" },
		deduplication: { id: validated.documentId },
		removeOnComplete: { count: 200 },
		removeOnFail: { count: 500 },
	});
}
