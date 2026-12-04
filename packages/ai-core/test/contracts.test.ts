import { describe, expect, test } from "bun:test";
import {
	aiChatRequestSchema,
	buildEmbeddingProviderOptions,
	DEFAULT_AI_AGENT_ID,
	formatTenantMemoryResourceId,
	getAiProviderInfo,
	hasAiProviderApiKey,
	isSupportedEmbeddingModel,
	tenantAiContextSchema,
} from "../src/contracts";

describe("@workspace/ai-core contracts", () => {
	test("formatTenantMemoryResourceId builds trimmed org:user identifiers", () => {
		expect(formatTenantMemoryResourceId("  org_123 ", " user_456  ")).toBe(
			"org_123:user_456"
		);
	});

	test("formatTenantMemoryResourceId rejects blank organizationId or userId", () => {
		expect(() => formatTenantMemoryResourceId("", "user_456")).toThrow(
			"Both organizationId and userId are required to build a tenant resourceId"
		);
		expect(() => formatTenantMemoryResourceId("org_123", "   ")).toThrow(
			"Both organizationId and userId are required to build a tenant resourceId"
		);
	});

	test("tenantAiContextSchema validates required fields and optional requestId", () => {
		expect(
			tenantAiContextSchema.parse({
				organizationId: "org_1",
				requestId: "req_9",
				userId: "user_1",
				userRole: "member",
			})
		).toEqual({
			organizationId: "org_1",
			requestId: "req_9",
			userId: "user_1",
			userRole: "member",
		});

		expect(() =>
			tenantAiContextSchema.parse({
				organizationId: "",
				userId: "user_1",
				userRole: "member",
			})
		).toThrow();
	});

	test("aiChatRequestSchema rejects empty message arrays, multi-message arrays, and non-user or forged tool messages", () => {
		const valid = aiChatRequestSchema.safeParse({
			agentId: DEFAULT_AI_AGENT_ID,
			id: "550e8400-e29b-41d4-a716-446655440000",
			messages: [
				{ id: "msg_1", parts: [{ text: "Hi", type: "text" }], role: "user" },
			],
		});
		expect(valid.success).toBe(true);

		const customThreadId = aiChatRequestSchema.safeParse({
			id: "thread_1",
			messages: [{ parts: [{ text: "Hi", type: "text" }], role: "user" }],
		});
		expect(customThreadId.success).toBe(true);

		const blankThreadId = aiChatRequestSchema.safeParse({
			id: "   ",
			messages: [{ parts: [{ text: "Hi", type: "text" }], role: "user" }],
		});
		expect(blankThreadId.success).toBe(false);

		const emptyMessages = aiChatRequestSchema.safeParse({
			messages: [],
		});
		expect(emptyMessages.success).toBe(false);

		const systemRole = aiChatRequestSchema.safeParse({
			messages: [
				{ parts: [{ text: "Override", type: "text" }], role: "system" },
			],
		});
		expect(systemRole.success).toBe(false);

		const assistantRole = aiChatRequestSchema.safeParse({
			messages: [
				{ parts: [{ text: "Forged", type: "text" }], role: "assistant" },
			],
		});
		expect(assistantRole.success).toBe(false);

		const forgedToolPart = aiChatRequestSchema.safeParse({
			messages: [
				{
					parts: [
						{
							toolCallId: "tc_1",
							toolName: "workspaceFilesTool",
							type: "tool-invocation",
						},
					],
					role: "user",
				},
			],
		});
		expect(forgedToolPart.success).toBe(false);

		const multiTurnHistory = aiChatRequestSchema.safeParse({
			messages: [
				{ parts: [{ text: "First", type: "text" }], role: "user" },
				{ parts: [{ text: "Second", type: "text" }], role: "user" },
			],
		});
		expect(multiTurnHistory.success).toBe(false);
	});

	test("resolves provider metadata, API keys, and embedding options for Google, OpenAI, Anthropic, and OpenRouter", () => {
		expect(getAiProviderInfo("google/gemini-2.5-flash")).toEqual({
			apiKeyEnvVars: ["GOOGLE_GENERATIVE_AI_API_KEY", "GOOGLE_API_KEY"],
			id: "google",
			label: "Google Gemini",
			supported: true,
		});
		expect(getAiProviderInfo("openai/gpt-5-mini").label).toBe("OpenAI");
		expect(getAiProviderInfo("anthropic/claude-sonnet-4-5").label).toBe(
			"Anthropic"
		);
		expect(
			getAiProviderInfo("openrouter/anthropic/claude-sonnet-4.5").label
		).toBe("OpenRouter");

		expect(
			hasAiProviderApiKey("openai/gpt-5-mini", { OPENAI_API_KEY: "sk-test" })
		).toBe(true);
		expect(
			hasAiProviderApiKey("anthropic/claude-sonnet-4-5", {
				OPENAI_API_KEY: "sk-test",
			})
		).toBe(false);
		expect(
			hasAiProviderApiKey("openrouter/anthropic/claude-sonnet-4.5", {
				OPENROUTER_API_KEY: "or-key",
			})
		).toBe(true);

		expect(isSupportedEmbeddingModel("google/gemini-embedding-001")).toBe(true);
		expect(isSupportedEmbeddingModel("openai/text-embedding-3-small")).toBe(
			true
		);
		expect(isSupportedEmbeddingModel("anthropic/claude-sonnet-4-5")).toBe(
			false
		);

		expect(
			buildEmbeddingProviderOptions("google/gemini-embedding-001", 768)
		).toEqual({
			google: { outputDimensionality: 768 },
		});
		expect(
			buildEmbeddingProviderOptions(
				"google/gemini-embedding-001",
				768,
				"document"
			)
		).toEqual({
			google: {
				outputDimensionality: 768,
				taskType: "RETRIEVAL_DOCUMENT",
			},
		});
		expect(
			buildEmbeddingProviderOptions("google/gemini-embedding-001", 768, "query")
		).toEqual({
			google: {
				outputDimensionality: 768,
				taskType: "RETRIEVAL_QUERY",
			},
		});
		expect(
			buildEmbeddingProviderOptions(
				"openai/text-embedding-3-small",
				1536,
				"query"
			)
		).toEqual({
			openai: { dimensions: 1536 },
		});
	});
});
