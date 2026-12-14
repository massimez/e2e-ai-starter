import { handleChatStream, withSseHeartbeat } from "@mastra/ai-sdk";
import {
	type AiChatRequest,
	DEFAULT_AI_AGENT_ID,
	formatTenantMemoryResourceId,
} from "@workspace/ai-core";
import { NotFoundError } from "@workspace/api-core";
import { logError } from "@workspace/shared/logger";
import { createUIMessageStreamResponse, type UIMessageChunk } from "ai";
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

export interface CreateAiChatParams extends TenantAiRequest {
	abortSignal?: AbortSignal;
	input: AiChatRequest;
}

export async function createAiChatResponse(
	params: CreateAiChatParams,
	repository: AiRepository = drizzleAiRepository
): Promise<Response> {
	const selectedModel = assertModelProviderConfigured(params.input.modelId);

	const runtime = getAiRuntime();
	const agentId = params.input.agentId ?? DEFAULT_AI_AGENT_ID;
	if (!runtime.agents[agentId]) {
		throw new NotFoundError(`AI agent '${agentId}' was not found`);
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
