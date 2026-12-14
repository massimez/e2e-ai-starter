import { processKnowledgeDocumentIndex, RAG_CONFIG } from "@workspace/ai-core";
import { createQueue } from "@workspace/api-core";
import { logError, logInfo, logWarning } from "@workspace/shared/logger";
import {
	KNOWLEDGE_INDEX_QUEUE_NAME,
	type KnowledgeIndexJobData,
	knowledgeIndexJobDataSchema,
	withTimeout,
} from "@workspace/shared/queues";
import { env } from "../../env";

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

async function processInlineIndex({
	documentId,
	organizationId,
	reason,
}: KnowledgeIndexJobData): Promise<void> {
	try {
		const result = await processKnowledgeDocumentIndex({
			config: knowledgeIndexConfig,
			documentId,
			force: reason === "retry" || reason === "reindex",
			organizationId,
		});
		logInfo("KnowledgeQueue:Inline", "Processed document index inline", {
			chunkCount: result.chunkCount,
			documentId: result.documentId,
			organizationId,
			skipped: result.skipped,
			status: result.status,
		});
	} catch (error) {
		logError("KnowledgeQueue:Inline", error, { documentId, organizationId });
	}
}

export async function enqueueKnowledgeIndex(
	data: KnowledgeIndexJobData
): Promise<boolean> {
	const validated = knowledgeIndexJobDataSchema.parse(data);

	if (env.QUEUE_DRIVER === "inline") {
		if (inFlightInlineJobs.has(validated.documentId)) {
			return false;
		}
		const task = processInlineIndex(validated).finally(() => {
			inFlightInlineJobs.delete(validated.documentId);
		});
		inFlightInlineJobs.set(validated.documentId, task);
		return true;
	}
	await knowledgeIndexQueue.add("index-knowledge-document", validated, {
		attempts: 3,
		backoff: { delay: 5000, type: "exponential" },
		deduplication: { id: validated.documentId },
		removeOnComplete: { count: 200 },
		removeOnFail: { count: 500 },
	});
	return true;
}
