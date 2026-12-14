import { z } from "zod";

export const DEFAULT_AI_AGENT_ID = "workspace-assistant";
export const DEFAULT_CHAT_MODEL = "google/gemini-3.5-flash-lite";
export const DEFAULT_EMBEDDING_MODEL = "google/gemini-embedding-001";
export const DEFAULT_EMBEDDING_DIMENSIONS = 768;
export const RAG_EMBEDDING_COLUMN_DIMENSIONS = 768;
export const DEFAULT_MASTRA_DB_SCHEMA = "mastra";

export const RAG_RERANK_DRIVERS = ["llm", "none"] as const;
export type RagRerankDriver = (typeof RAG_RERANK_DRIVERS)[number];

export type EmbeddingTaskType = "document" | "query";

/**
 * Chat/embedding providers supported out of the box. Model IDs use Mastra's
 * `provider/model` router format; Mastra reads the API key from the listed
 * environment variables (first match wins).
 */
export const AI_PROVIDERS = {
	anthropic: {
		apiKeyEnvVars: ["ANTHROPIC_API_KEY"],
		exampleChatModel: "anthropic/claude-sonnet-4-5",
		label: "Anthropic",
		supportsEmbeddings: false,
	},
	google: {
		apiKeyEnvVars: ["GOOGLE_GENERATIVE_AI_API_KEY", "GOOGLE_API_KEY"],
		exampleChatModel: "google/gemini-3.5-flash-lite",
		label: "Google Gemini",
		supportsEmbeddings: true,
	},
	openai: {
		apiKeyEnvVars: ["OPENAI_API_KEY"],
		exampleChatModel: "openai/gpt-5-mini",
		label: "OpenAI",
		supportsEmbeddings: true,
	},
	openrouter: {
		apiKeyEnvVars: ["OPENROUTER_API_KEY"],
		exampleChatModel: "openrouter/anthropic/claude-sonnet-4.5",
		label: "OpenRouter",
		supportsEmbeddings: false,
	},
} as const satisfies Record<
	string,
	{
		apiKeyEnvVars: readonly string[];
		exampleChatModel: string;
		label: string;
		supportsEmbeddings: boolean;
	}
>;

export type AiProviderId = keyof typeof AI_PROVIDERS;

export interface AiProviderInfo {
	apiKeyEnvVars: string[];
	id: string;
	label: string;
	supported: boolean;
}

function isAiProviderId(value: string): value is AiProviderId {
	return Object.hasOwn(AI_PROVIDERS, value);
}

/** Returns the provider segment of a `provider/model` ID (lowercased). */
export function getModelProviderId(modelId: string): string {
	const [provider = ""] = modelId.trim().split("/");
	return provider.toLowerCase();
}

/** Describes the provider behind a model ID, including its API key env vars. */
export function getAiProviderInfo(modelId: string): AiProviderInfo {
	const id = getModelProviderId(modelId);
	if (isAiProviderId(id)) {
		const provider = AI_PROVIDERS[id];
		return {
			apiKeyEnvVars: [...provider.apiKeyEnvVars],
			id,
			label: provider.label,
			supported: true,
		};
	}
	return { apiKeyEnvVars: [], id, label: id || "unknown", supported: false };
}

/**
 * Returns whether an API key is present for the model's provider.
 * Unknown providers return `true` so Mastra can resolve credentials itself.
 */
export function hasAiProviderApiKey(
	modelId: string,
	envValues: Record<string, string | undefined>
): boolean {
	const info = getAiProviderInfo(modelId);
	if (!info.supported) {
		return true;
	}
	return info.apiKeyEnvVars.some((name) => Boolean(envValues[name]?.trim()));
}

/** Whether the embedding model belongs to a provider with embedding support. */
export function isSupportedEmbeddingModel(modelId: string): boolean {
	const id = getModelProviderId(modelId);
	return isAiProviderId(id) && AI_PROVIDERS[id].supportsEmbeddings;
}

/**
 * Provider-specific options that pin embedding output size so vectors fit
 * the pgvector index (max 2000 dimensions for HNSW) and set retrieval task types
 * where supported by the provider.
 */
export function buildEmbeddingProviderOptions(
	modelId: string,
	dimensions: number,
	taskType?: EmbeddingTaskType
): Record<string, Record<string, number | string>> {
	const id = getModelProviderId(modelId);
	if (id === "google") {
		return {
			google: {
				outputDimensionality: dimensions,
				...(taskType
					? {
							taskType:
								taskType === "query" ? "RETRIEVAL_QUERY" : "RETRIEVAL_DOCUMENT",
						}
					: {}),
			},
		};
	}
	if (id === "openai") {
		return { openai: { dimensions } };
	}
	return {};
}

export const AI_CONTEXT_KEYS = {
	canReadMemberEmails: "canReadMemberEmails",
	canReadStorage: "canReadStorage",
	modelId: "modelId",
	organizationId: "organizationId",
	requestId: "requestId",
	userId: "userId",
	userRole: "userRole",
} as const;

export const tenantAiContextSchema = z.object({
	canReadMemberEmails: z.boolean().optional(),
	canReadStorage: z.boolean().optional(),
	modelId: z.string().trim().min(1).max(128).optional(),
	organizationId: z.string().min(1),
	requestId: z.string().min(1).optional(),
	userId: z.string().min(1),
	userRole: z.string().min(1),
});

export type TenantAiContext = z.infer<typeof tenantAiContextSchema>;

/**
 * Formats an organization- and user-scoped resource identifier for Mastra memory.
 *
 * Combining `organizationId` and `userId` prevents semantic recall or thread lookups
 * from crossing tenant boundaries when the same user belongs to multiple workspaces.
 */
export function formatTenantMemoryResourceId(
	organizationId: string,
	userId: string
): string {
	const org = organizationId.trim();
	const user = userId.trim();
	if (!(org && user)) {
		throw new Error(
			"Both organizationId and userId are required to build a tenant resourceId"
		);
	}
	return `${org}:${user}`;
}

export const aiAgentSummarySchema = z.object({
	description: z.string(),
	id: z.string(),
	model: z.string(),
	name: z.string(),
});

export type AiAgentSummary = z.infer<typeof aiAgentSummarySchema>;

export const aiModelOptionSchema = z.object({
	configured: z.boolean(),
	id: z.string(),
	label: z.string(),
	providerId: z.string(),
});

export type AiModelOption = z.infer<typeof aiModelOptionSchema>;

export function listAvailableAiModels(
	defaultModel: string,
	envValues: Record<string, string | undefined>
): AiModelOption[] {
	const seen = new Set<string>();
	const options: AiModelOption[] = [];

	const addOption = (modelId: string, providerLabel?: string) => {
		const trimmed = modelId.trim();
		if (!trimmed || seen.has(trimmed)) {
			return;
		}
		seen.add(trimmed);
		const info = getAiProviderInfo(trimmed);
		options.push({
			configured: hasAiProviderApiKey(trimmed, envValues),
			id: trimmed,
			label: `${providerLabel ?? info.label} (${trimmed})`,
			providerId: info.id,
		});
	};

	addOption(defaultModel);
	for (const provider of Object.values(AI_PROVIDERS)) {
		addOption(provider.exampleChatModel, provider.label);
	}
	return options;
}

export const aiAgentsResponseSchema = z.object({
	agents: z.array(aiAgentSummarySchema),
	availableModels: z.array(aiModelOptionSchema).optional(),
	configured: z.boolean(),
	defaultAgentId: z.string(),
	model: z.string(),
	provider: z.object({
		apiKeyEnvVars: z.array(z.string()),
		id: z.string(),
		label: z.string(),
		supported: z.boolean(),
	}),
	semanticRecall: z.boolean(),
});

export type AiAgentsResponse = z.infer<typeof aiAgentsResponseSchema>;

export const aiUserTextPartSchema = z
	.object({
		state: z.enum(["done", "streaming"]).optional(),
		text: z.string().trim().min(1).max(32_000),
		type: z.literal("text"),
	})
	.strict();

export const aiChatUserMessageSchema = z
	.object({
		id: z.string().trim().min(1).max(128).optional(),
		parts: z.array(aiUserTextPartSchema).min(1).max(32),
		role: z.literal("user"),
	})
	.strict();

export type AiChatUserMessage = z.infer<typeof aiChatUserMessageSchema>;

export const aiChatRequestSchema = z.object({
	agentId: z.string().trim().min(1).max(128).optional(),
	id: z.string().trim().min(1).max(128).optional(),
	messages: z.array(aiChatUserMessageSchema).min(1).max(1),
	modelId: z.string().trim().min(1).max(128).optional(),
	trigger: z.literal("submit-message").optional(),
});

export type AiChatRequest = z.infer<typeof aiChatRequestSchema>;

export const aiThreadSummarySchema = z.object({
	createdAt: z.string(),
	id: z.string(),
	title: z.string().nullable(),
	updatedAt: z.string(),
});

export type AiThreadSummary = z.infer<typeof aiThreadSummarySchema>;

export const aiThreadsResponseSchema = z.object({
	hasMore: z.boolean(),
	threads: z.array(aiThreadSummarySchema),
	total: z.number().int().nonnegative(),
});

export type AiThreadsResponse = z.infer<typeof aiThreadsResponseSchema>;

export const aiThreadDetailResponseSchema = z.object({
	messages: z.array(z.record(z.string(), z.unknown())),
	thread: aiThreadSummarySchema,
});

export type AiThreadDetailResponse = z.infer<
	typeof aiThreadDetailResponseSchema
>;

export const workspaceWorkingMemorySchema = z.object({
	activeGoals: z
		.array(z.string())
		.optional()
		.describe("Current workspace tasks or objectives the user is working on."),
	communicationPreference: z
		.string()
		.optional()
		.describe("Preferred tone, verbosity, or formatting style."),
	notes: z
		.string()
		.optional()
		.describe("Persistent workspace notes remembered across conversations."),
});

export type WorkspaceWorkingMemory = z.infer<
	typeof workspaceWorkingMemorySchema
>;

export const workspaceBriefRequestSchema = z.object({
	focus: z.string().trim().min(1).max(300).optional(),
	modelId: z.string().trim().min(1).max(128).optional(),
});

export type WorkspaceBriefRequest = z.infer<typeof workspaceBriefRequestSchema>;

export const workspaceBriefMetricsSchema = z.object({
	committedUploadCount: z.number().int().nonnegative(),
	memberCount: z.number().int().nonnegative(),
	organizationId: z.string(),
	organizationName: z.string(),
	organizationSlug: z.string().nullable(),
	recentFileNames: z.array(z.string()),
	roleBreakdown: z.record(z.string(), z.number().int().nonnegative()),
	storageCurrentUsageBytes: z.number().int().nonnegative(),
	storageLimitBytes: z.number().int().nonnegative(),
	userRole: z.string(),
});

export type WorkspaceBriefMetrics = z.infer<typeof workspaceBriefMetricsSchema>;

export const workspaceBriefStructuredOutputSchema = z.object({
	highlights: z
		.array(z.string().trim().min(1))
		.max(5)
		.default([])
		.describe("2 to 4 concise positive workspace or team highlights."),
	recommendedActions: z
		.array(z.string().trim().min(1))
		.max(5)
		.default([])
		.describe("1 to 3 concrete recommended next steps for the workspace."),
	risks: z
		.array(z.string().trim().min(1))
		.max(5)
		.default([])
		.describe("0 to 3 quota, access, or operational risks noticed."),
	summary: z
		.string()
		.trim()
		.min(1)
		.describe("Executive summary paragraph grounded in workspace metrics."),
});

export type WorkspaceBriefStructuredOutput = z.infer<
	typeof workspaceBriefStructuredOutputSchema
>;

export const workspaceBriefResponseSchema = z.object({
	generatedAt: z.string(),
	highlights: z.array(z.string()).optional(),
	metrics: workspaceBriefMetricsSchema,
	recommendedActions: z.array(z.string()).optional(),
	risks: z.array(z.string()).optional(),
	summary: z.string(),
});

export type WorkspaceBriefResponse = z.infer<
	typeof workspaceBriefResponseSchema
>;

export const workspaceKnowledgeRetrievalMetaSchema = z.object({
	denseRank: z.number().int().positive().nullable().optional(),
	lexicalRank: z.number().int().positive().nullable().optional(),
	rerankScore: z.number().nullable().optional(),
});

export const workspaceKnowledgeChunkSchema = z.object({
	chunkIndex: z.number().int().nonnegative(),
	fileName: z.string(),
	folderId: z.string().nullable().optional(),
	headingPath: z.array(z.string()).optional(),
	pageEnd: z.number().int().positive().nullable().optional(),
	pageStart: z.number().int().positive().nullable().optional(),
	retrieval: workspaceKnowledgeRetrievalMetaSchema.optional(),
	score: z.number(),
	text: z.string(),
	uploadId: z.string(),
});

export const WORKSPACE_KNOWLEDGE_TOOL_ID = "search-workspace-knowledge";
export const WORKSPACE_DOCUMENT_SECTION_TOOL_ID = "read-document-section";

export function isWorkspaceKnowledgeToolName(name: string): boolean {
	return (
		name === WORKSPACE_KNOWLEDGE_TOOL_ID || name === "workspaceKnowledgeTool"
	);
}

export function isWorkspaceDocumentSectionToolName(name: string): boolean {
	return (
		name === WORKSPACE_DOCUMENT_SECTION_TOOL_ID ||
		name === "workspaceDocumentSectionTool"
	);
}

export const workspaceKnowledgeOutputSchema = z.object({
	chunks: z.array(workspaceKnowledgeChunkSchema),
	organizationId: z.string(),
	returnedCount: z.number().int().nonnegative(),
});

export const workspaceDocumentSectionOutputSchema = z.object({
	chunkIndex: z.number().int().nonnegative(),
	fileName: z.string(),
	found: z.boolean(),
	headingPath: z.array(z.string()),
	organizationId: z.string(),
	pageEnd: z.number().int().positive().nullable(),
	pageStart: z.number().int().positive().nullable(),
	text: z.string(),
	truncated: z.boolean(),
	uploadId: z.string(),
});

export type WorkspaceDocumentSectionOutput = z.infer<
	typeof workspaceDocumentSectionOutputSchema
>;

export type WorkspaceKnowledgeChunk = z.infer<
	typeof workspaceKnowledgeChunkSchema
>;

const AI_MODEL_ID_REGEX = /^[a-z0-9-]+\/.+$/iu;

const optionalAiEnvString = z
	.string()
	.optional()
	.transform((value) => {
		const trimmed = value?.trim();
		return trimmed ? trimmed : undefined;
	});

/** Shared AI / Mastra environment validation fields used by both API and Worker. */
export const aiEnvFields = {
	ANTHROPIC_API_KEY: optionalAiEnvString,
	GOOGLE_API_KEY: optionalAiEnvString,
	GOOGLE_GENERATIVE_AI_API_KEY: optionalAiEnvString,
	MASTRA_DEFAULT_MODEL: z
		.string()
		.trim()
		.regex(
			AI_MODEL_ID_REGEX,
			`MASTRA_DEFAULT_MODEL must use the provider/model format (e.g. ${DEFAULT_CHAT_MODEL})`
		)
		.default(DEFAULT_CHAT_MODEL),
	MASTRA_EMBEDDING_DIMENSIONS: z.preprocess(
		(value) =>
			typeof value === "string" && value.trim() === "" ? undefined : value,
		z.coerce
			.number()
			.int()
			.positive()
			.max(2000)
			.default(RAG_EMBEDDING_COLUMN_DIMENSIONS)
			.refine((value) => value === RAG_EMBEDDING_COLUMN_DIMENSIONS, {
				message: `MASTRA_EMBEDDING_DIMENSIONS must match the knowledge_chunks halfvec column dimension (${RAG_EMBEDDING_COLUMN_DIMENSIONS}). Create a new migration and run scripts/rag-reindex.ts to change dimensions.`,
			})
	),
	MASTRA_EMBEDDING_MODEL: z
		.string()
		.trim()
		.refine(
			isSupportedEmbeddingModel,
			"MASTRA_EMBEDDING_MODEL must be a supported embedding model (e.g. google/* or openai/*)"
		)
		.default(DEFAULT_EMBEDDING_MODEL),
	OPENAI_API_KEY: optionalAiEnvString,
	OPENROUTER_API_KEY: optionalAiEnvString,
};
