import { RAG_EMBEDDING_COLUMN_DIMENSIONS } from "@workspace/ai-core/contracts";
import {
	optionalTrimmedStringSchema,
	parseCoreApiEnv,
} from "@workspace/api-core/env";
import { z } from "zod";

const MODEL_ID_REGEX = /^[a-z0-9-]+\/.+$/iu;

const aiApiEnvSchema = z.object({
	// AI provider keys (Mastra reads these from process.env; listed here for validation & preflight checks)
	ANTHROPIC_API_KEY: optionalTrimmedStringSchema,
	GOOGLE_API_KEY: optionalTrimmedStringSchema,
	GOOGLE_GENERATIVE_AI_API_KEY: optionalTrimmedStringSchema,
	MASTRA_DB_SCHEMA: z.string().trim().min(1).default("mastra"),
	MASTRA_DEFAULT_MODEL: z
		.string()
		.trim()
		.regex(
			MODEL_ID_REGEX,
			"MASTRA_DEFAULT_MODEL must use the provider/model format (e.g. openai/gpt-5-mini)"
		)
		.default("google/gemini-3.5-flash-lite"),
	MASTRA_EMBEDDING_DIMENSIONS: z.coerce
		.number()
		.int()
		.positive()
		.max(2000)
		.default(RAG_EMBEDDING_COLUMN_DIMENSIONS)
		.refine((value) => value === RAG_EMBEDDING_COLUMN_DIMENSIONS, {
			message: `MASTRA_EMBEDDING_DIMENSIONS must match the knowledge_chunks halfvec column dimension (${RAG_EMBEDDING_COLUMN_DIMENSIONS}). Create a new migration and run scripts/rag-reindex.ts to change dimensions.`,
		}),
	MASTRA_EMBEDDING_MODEL: z
		.string()
		.trim()
		.refine(
			(value) => value.startsWith("google/") || value.startsWith("openai/"),
			"MASTRA_EMBEDDING_MODEL must be a google/* or openai/* embedding model"
		)
		.default("google/gemini-embedding-001"),
	OPENAI_API_KEY: optionalTrimmedStringSchema,
	OPENROUTER_API_KEY: optionalTrimmedStringSchema,
});

export function parseApiEnv(
	input: Record<string, string | undefined> = process.env
) {
	const coreEnv = parseCoreApiEnv(input);
	const parsedAi = aiApiEnvSchema.safeParse(input);

	if (!parsedAi.success) {
		console.error(
			"Invalid API environment variables:\n",
			JSON.stringify(z.treeifyError(parsedAi.error), null, 2)
		);
		throw new Error("Invalid API environment variables");
	}

	return {
		...coreEnv,
		...parsedAi.data,
	};
}

export const env = parseApiEnv(process.env);
