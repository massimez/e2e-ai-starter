import { processKnowledgeDocumentIndex, RAG_CONFIG } from "@workspace/ai-core";
import {
	type KnowledgeIndexJobData,
	knowledgeIndexJobDataSchema,
} from "@workspace/shared/queues";
import { type Job, UnrecoverableError } from "bullmq";
import { env } from "../../env";
import { logInfo } from "../../lib/logger";

export type { KnowledgeIndexJobData } from "@workspace/shared/queues";
export { KNOWLEDGE_INDEX_QUEUE_NAME } from "@workspace/shared/queues";

export async function processKnowledgeIndexJob(
	job: Job<KnowledgeIndexJobData>
): Promise<void> {
	const parsed = knowledgeIndexJobDataSchema.safeParse(job.data);
	if (!parsed.success) {
		throw new UnrecoverableError(
			`Invalid knowledge index job payload: ${parsed.error.message}`
		);
	}
	const { data } = parsed;
	const startedAt = Date.now();

	const result = await processKnowledgeDocumentIndex({
		config: {
			chunkTokens: RAG_CONFIG.chunkTokens,
			contextModel: RAG_CONFIG.contextModel ?? env.MASTRA_DEFAULT_MODEL,
			contextualChunks: RAG_CONFIG.contextualChunks,
			embeddingDimension: env.MASTRA_EMBEDDING_DIMENSIONS,
			embeddingModel: env.MASTRA_EMBEDDING_MODEL,
		},
		documentId: data.documentId,
		force: data.reason === "reindex" || data.reason === "retry",
		organizationId: data.organizationId,
	});

	logInfo("KnowledgeIndexWorker", "Processed knowledge indexing job", {
		chunkCount: result.chunkCount,
		documentId: result.documentId,
		durationMs: Date.now() - startedAt,
		jobId: job.id,
		organizationId: data.organizationId,
		reason: data.reason,
		skipped: result.skipped,
		status: result.status,
	});
}
