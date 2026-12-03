import { ModelRouterEmbeddingModel } from "@mastra/core/llm";
import {
	buildEmbeddingProviderOptions,
	DEFAULT_EMBEDDING_DIMENSIONS,
	DEFAULT_EMBEDDING_MODEL,
	type EmbeddingTaskType,
} from "../../contracts";

const EMBED_BATCH_SIZE = 64;

export type EmbedKnowledgeFn = (params: {
	abortSignal?: AbortSignal;
	embeddingDimension: number;
	embeddingModel: string;
	taskType: EmbeddingTaskType;
	values: string[];
}) => Promise<number[][]>;

const defaultEmbedKnowledgeValues: EmbedKnowledgeFn = async (params) => {
	const model = new ModelRouterEmbeddingModel(params.embeddingModel);
	const result = await model.doEmbed({
		abortSignal: params.abortSignal,
		providerOptions: buildEmbeddingProviderOptions(
			params.embeddingModel,
			params.embeddingDimension,
			params.taskType
		),
		values: params.values,
	});
	return result.embeddings;
};

export async function embedTexts(params: {
	abortSignal?: AbortSignal;
	embedFn?: EmbedKnowledgeFn;
	embeddingDimension?: number;
	embeddingModel?: string;
	taskType: EmbeddingTaskType;
	values: readonly string[];
}): Promise<number[][]> {
	if (params.values.length === 0) {
		return [];
	}

	const embeddingModel = params.embeddingModel ?? DEFAULT_EMBEDDING_MODEL;
	const embeddingDimension =
		params.embeddingDimension ?? DEFAULT_EMBEDDING_DIMENSIONS;
	const embedFn = params.embedFn ?? defaultEmbedKnowledgeValues;

	const output: number[][] = [];
	for (let i = 0; i < params.values.length; i += EMBED_BATCH_SIZE) {
		params.abortSignal?.throwIfAborted();
		const slice = params.values.slice(i, i + EMBED_BATCH_SIZE);
		// biome-ignore lint/performance/noAwaitInLoops: bounded sequential batching respects provider rate limits
		const vectors = await embedFn({
			abortSignal: params.abortSignal,
			embeddingDimension,
			embeddingModel,
			taskType: params.taskType,
			values: slice,
		});
		if (vectors.length !== slice.length) {
			throw new Error(
				`Embedding provider returned ${vectors.length} vectors for ${slice.length} inputs`
			);
		}
		for (const vector of vectors) {
			if (vector.length !== embeddingDimension) {
				throw new Error(
					`Embedding dimension mismatch: expected ${embeddingDimension}, received ${vector.length}`
				);
			}
			output.push(vector);
		}
	}
	return output;
}
