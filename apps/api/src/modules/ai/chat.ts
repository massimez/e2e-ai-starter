import { handleChatStream, withSseHeartbeat } from "@mastra/ai-sdk";
import {
	type AiChatRequest,
	DEFAULT_AI_AGENT_ID,
	formatTenantMemoryResourceId,
} from "@workspace/ai-core";
import { NotFoundError } from "@workspace/api-core";
import type { WalletService } from "@workspace/api-core/wallet";
import { logError, logWarning } from "@workspace/shared/logger";
import { createUIMessageStreamResponse, type UIMessageChunk } from "ai";
import { z } from "zod";
import { type AiRepository, drizzleAiRepository } from "./repository";
import {
	assertModelProviderConfigured,
	ensureStorageInitialized,
	getAiRuntime,
} from "./runtime";
import { formatAiStreamErrorMessage, toAiProviderError } from "./stream-errors";
import { resolveTenantAiContext, type TenantAiRequest } from "./tenant-context";
import { assertOwnedThreadResource } from "./threads";

const SSE_HEARTBEAT_MS = 5000;

function sanitizeUserMessages(messages: AiChatRequest["messages"]) {
	return messages.map((msg) => ({
		id: crypto.randomUUID(),
		parts: msg.parts.map((part) => ({
			...(part.state ? { state: part.state } : {}),
			text: part.text,
			type: "text" as const,
		})),
		role: "user" as const,
	}));
}

export type AiChatWallet = Pick<
	WalletService,
	"assertWithinAiBudget" | "recordAiUsage"
>;

const tokenUsageSchema = z.object({
	inputTokens: z.number().optional(),
	outputTokens: z.number().optional(),
	totalTokens: z.number().optional(),
});

const finishUsageEventSchema = z.object({
	totalUsage: tokenUsageSchema.optional(),
	usage: tokenUsageSchema.optional(),
});

function extractTokenUsage(event: unknown) {
	const parsed = finishUsageEventSchema.safeParse(event);
	const raw = parsed.success
		? (parsed.data.totalUsage ?? parsed.data.usage)
		: undefined;
	const inputTokens = raw?.inputTokens ?? 0;
	const outputTokens = raw?.outputTokens ?? 0;
	return {
		inputTokens,
		outputTokens,
		totalTokens: raw?.totalTokens ?? inputTokens + outputTokens,
	};
}

function createChatUsageFinishHandler(
	wallet: Partial<AiChatWallet> | undefined,
	selectedModel: string,
	params: Pick<CreateAiChatParams, "organizationId" | "requestId" | "userId">
) {
	return (event: unknown) => {
		if (!wallet?.recordAiUsage) {
			return;
		}
		const usage = extractTokenUsage(event);
		void wallet
			.recordAiUsage({
				creditsCharged: 0,
				inputTokens: usage.inputTokens,
				model: selectedModel,
				operation: "chat",
				organizationId: params.organizationId,
				outputTokens: usage.outputTokens,
				requestId: params.requestId ?? null,
				totalTokens: usage.totalTokens,
				userId: params.userId,
			})
			.catch((usageError) => {
				logWarning("AIService:ChatStream", "Failed to record AI usage", {
					error:
						usageError instanceof Error
							? usageError.message
							: String(usageError),
					organizationId: params.organizationId,
					requestId: params.requestId,
				});
			});
	};
}

export interface CreateAiChatParams extends TenantAiRequest {
	abortSignal?: AbortSignal;
	input: AiChatRequest;
}

export async function createAiChatResponse(
	params: CreateAiChatParams,
	repository: AiRepository = drizzleAiRepository,
	wallet?: Partial<AiChatWallet>
): Promise<Response> {
	const selectedModel = assertModelProviderConfigured(params.input.modelId);

	const runtime = getAiRuntime();
	const agentId = params.input.agentId ?? DEFAULT_AI_AGENT_ID;
	if (!runtime.agents[agentId]) {
		throw new NotFoundError(`AI agent '${agentId}' was not found`);
	}

	if (wallet?.assertWithinAiBudget) {
		await wallet.assertWithinAiBudget(params.organizationId);
	}

	const requestContext = await resolveTenantAiContext(
		params,
		selectedModel,
		repository
	);
	await ensureStorageInitialized(runtime);

	const resourceId = formatTenantMemoryResourceId(
		params.organizationId,
		params.userId
	);
	const threadId = params.input.id ?? crypto.randomUUID();

	if (params.input.id && runtime.memory) {
		const existingThread = await runtime.memory.getThreadById({
			threadId: params.input.id,
		});
		if (existingThread) {
			assertOwnedThreadResource({
				actionDescription: "access",
				organizationId: params.organizationId,
				resourceId,
				thread: existingThread,
				userId: params.userId,
			});
		}
	}

	const sanitizedMessages = sanitizeUserMessages(params.input.messages);

	let stream: Awaited<ReturnType<typeof handleChatStream>>;
	try {
		stream = await handleChatStream({
			agentId,
			defaultOptions: {
				maxSteps: 5,
				modelSettings: { maxOutputTokens: 2048, maxRetries: 1 },
				onFinish: createChatUsageFinishHandler(wallet, selectedModel, params),
				tracingOptions: { hideInput: true, hideOutput: true },
			},
			mastra: runtime.mastra,
			onError: (error) => {
				logError("AIService:ChatStream", "Chat stream failed", {
					agentId,
					organizationId: params.organizationId,
					requestId: params.requestId,
					threadId,
					userId: params.userId,
				});
				return formatAiStreamErrorMessage(error);
			},
			params: {
				...(params.abortSignal ? { abortSignal: params.abortSignal } : {}),
				id: threadId,
				memory: {
					resource: resourceId,
					thread: threadId,
				},
				messages: sanitizedMessages as unknown as Parameters<
					typeof handleChatStream
				>[0]["params"]["messages"],
				requestContext,
				...(params.input.trigger ? { trigger: params.input.trigger } : {}),
			},
			version: "v7",
		});
	} catch (error) {
		throw toAiProviderError(error, "AI_STREAM_FAILED");
	}
	const headers: Record<string, string> = {
		"X-AI-Thread-Id": threadId,
	};
	if (params.requestId) {
		headers["X-Request-Id"] = params.requestId;
	}

	const response = createUIMessageStreamResponse({
		headers,
		stream: stream as unknown as ReadableStream<UIMessageChunk>,
	});

	return withSseHeartbeat(response, SSE_HEARTBEAT_MS);
}
