import { ModelRouterLanguageModel } from "@mastra/core/llm";
import type { ObservabilityContext } from "@mastra/core/observability";
import { rerank as mastraRerank } from "@mastra/rag";
import { DEFAULT_CHAT_MODEL, type RagRerankDriver } from "../../contracts";
import { RAG_CONFIG } from "./config";

const MAX_PASSAGE_CHARS_FOR_RERANK = 900;
/**
 * Mastra's built-in LLM relevance scorer evaluates candidates individually.
 * Capping the LLM rerank pool avoids N-call latency/rate-limit spikes until
 * a dedicated batch cross-encoder (Vertex AI Semantic Ranker / Cohere) is plugged in.
 */
export const MAX_LLM_RERANK_CANDIDATES = 10;
export const DEFAULT_MIN_RERANK_SCORE = RAG_CONFIG.minRerankScore;

export interface RerankCandidate {
	context?: string | null;
	fileName: string;
	headingPath?: readonly string[];
	score: number;
	text: string;
}

export interface RerankRankingItem {
	index: number;
	score: number;
}

/**
 * Pluggable reranker interface.
 *
 * Uses `@mastra/rag`'s built-in `rerank()` with the configured Mastra model router
 * (capped to top 10 hybrid candidates, zero extra API keys). At higher QPS or
 * stricter latency SLAs, swap in a dedicated cross-encoder (e.g. Google Vertex AI
 * Semantic Ranker, `@mastra/rag`'s `CohereRelevanceScorer`, or a self-hosted reranker).
 */
export interface RagReranker {
	maxCandidates?: number;
	name: string;
	rerank: (params: {
		candidates: readonly RerankCandidate[];
		observabilityContext?: ObservabilityContext;
		query: string;
		topN: number;
	}) => Promise<RerankRankingItem[]>;
}

export function normalizeCandidateScores<T extends { score: number }>(
	candidates: readonly T[]
): number[] {
	let maxScore = 0;
	for (const candidate of candidates) {
		if (candidate.score > maxScore) {
			maxScore = candidate.score;
		}
	}
	if (maxScore <= 0) {
		return candidates.map(() => 0);
	}
	return candidates.map((candidate) =>
		Number(Math.max(0, Math.min(1, candidate.score / maxScore)).toFixed(4))
	);
}

export function formatCandidateForRerank(candidate: RerankCandidate): string {
	const header = [
		candidate.fileName,
		candidate.headingPath?.length
			? candidate.headingPath.join(" > ")
			: undefined,
	]
		.filter(Boolean)
		.join(" | ");
	return [header, candidate.context?.trim() || undefined, candidate.text.trim()]
		.filter(Boolean)
		.join("\n")
		.slice(0, MAX_PASSAGE_CHARS_FOR_RERANK);
}

export function createMastraReranker(
	options: { maxCandidates?: number; modelId?: string } = {}
): RagReranker {
	const modelId = options.modelId ?? DEFAULT_CHAT_MODEL;
	const maxCandidates = Math.max(
		1,
		options.maxCandidates ?? MAX_LLM_RERANK_CANDIDATES
	);

	return {
		maxCandidates,
		name: `mastra:${modelId}`,
		async rerank({ candidates, observabilityContext, query, topN }) {
			const normalizedScores = normalizeCandidateScores(candidates);
			const queryResults = candidates.map((candidate, index) => ({
				id: String(index),
				metadata: { text: formatCandidateForRerank(candidate) },
				score: normalizedScores[index] ?? 0,
			}));

			const ranked = await mastraRerank(
				queryResults,
				query,
				new ModelRouterLanguageModel(modelId),
				{
					...(observabilityContext ? { observabilityContext } : {}),
					topK: topN,
					weights: { position: 0.1, semantic: 0.6, vector: 0.3 },
				}
			);

			return ranked.map((entry) => ({
				index: Number(entry.result.id),
				score: entry.score,
			}));
		},
	};
}

export interface RerankExecutionResult<T extends RerankCandidate> {
	items: Array<T & { rerankScore?: number | null }>;
	latencyMs: number;
	usedReranker: boolean;
}

export async function rerankCandidates<T extends RerankCandidate>(params: {
	candidates: readonly T[];
	driver?: RagRerankDriver;
	minScore?: number;
	observabilityContext?: ObservabilityContext;
	onError?: (error: unknown) => void;
	query: string;
	rerankModel?: string;
	reranker?: RagReranker;
	topN: number;
}): Promise<RerankExecutionResult<T>> {
	const driver = params.driver ?? RAG_CONFIG.rerankDriver;
	const topN = Math.max(1, params.topN);
	if (driver === "none" || params.candidates.length <= 1) {
		return {
			items: params.candidates.slice(0, topN),
			latencyMs: 0,
			usedReranker: false,
		};
	}

	const minScore = params.minScore ?? DEFAULT_MIN_RERANK_SCORE;
	const reranker =
		params.reranker ?? createMastraReranker({ modelId: params.rerankModel });
	const boundedCandidates = reranker.maxCandidates
		? params.candidates.slice(0, reranker.maxCandidates)
		: params.candidates;
	const startedAt = Date.now();

	try {
		const rawRankings = await reranker.rerank({
			candidates: boundedCandidates,
			observabilityContext: params.observabilityContext,
			query: params.query,
			topN,
		});
		const seen = new Set<number>();
		const ranked: Array<T & { rerankScore: number }> = [];

		for (const entry of rawRankings) {
			if (
				!Number.isInteger(entry.index) ||
				entry.index < 0 ||
				entry.index >= boundedCandidates.length ||
				!Number.isFinite(entry.score) ||
				seen.has(entry.index)
			) {
				continue;
			}
			const score = Number(Math.max(0, Math.min(1, entry.score)).toFixed(4));
			seen.add(entry.index);
			if (score < minScore) {
				continue;
			}
			const candidate = boundedCandidates[entry.index];
			if (!candidate) {
				continue;
			}
			ranked.push({ ...candidate, rerankScore: score, score });
		}

		ranked.sort((a, b) => b.rerankScore - a.rerankScore);
		return {
			items: ranked.slice(0, topN),
			latencyMs: Date.now() - startedAt,
			usedReranker: true,
		};
	} catch (error) {
		params.onError?.(error);
		return {
			items: params.candidates.slice(0, topN),
			latencyMs: Date.now() - startedAt,
			usedReranker: false,
		};
	}
}
