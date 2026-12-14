import { toAISdkMessages } from "@mastra/ai-sdk/ui";
import type { StorageThreadType } from "@mastra/core/memory";
import {
	type AiThreadDetailResponse,
	type AiThreadSummary,
	type AiThreadsResponse,
	formatTenantMemoryResourceId,
	type MastraRuntime,
} from "@workspace/ai-core";
import {
	isWorkspaceDocumentSectionToolName,
	isWorkspaceKnowledgeToolName,
	workspaceDocumentSectionOutputSchema,
	workspaceKnowledgeOutputSchema,
} from "@workspace/ai-core/contracts";
import { ForbiddenError, NotFoundError } from "@workspace/api-core";
import { drizzleStorageRepository } from "@workspace/api-core/storage";
import { logWarning } from "@workspace/shared/logger";
import { getToolName, isToolUIPart } from "ai";
import { z } from "zod";
import { ensureStorageInitialized, getAiRuntime } from "./runtime";
import { checkAiOrgPermission } from "./tenant-context";

export function assertOwnedThreadResource(params: {
	actionDescription: string;
	organizationId: string;
	resourceId: string;
	thread: StorageThreadType;
	userId: string;
}): void {
	if (params.thread.resourceId === params.resourceId) {
		return;
	}
	logWarning(
		"AIService",
		`Rejected cross-tenant AI thread ${params.actionDescription}`,
		{
			organizationId: params.organizationId,
			threadId: params.thread.id,
			userId: params.userId,
		}
	);
	throw new ForbiddenError(
		"Conversation thread does not belong to active tenant"
	);
}

function serializeThread(thread: StorageThreadType): AiThreadSummary {
	return {
		createdAt:
			thread.createdAt instanceof Date
				? thread.createdAt.toISOString()
				: String(thread.createdAt),
		id: thread.id,
		title: thread.title ?? null,
		updatedAt:
			thread.updatedAt instanceof Date
				? thread.updatedAt.toISOString()
				: String(thread.updatedAt),
	};
}

async function requireOwnedThread(
	runtime: MastraRuntime,
	organizationId: string,
	userId: string,
	threadId: string,
	actionDescription: string
) {
	if (!runtime.memory) {
		throw new NotFoundError("Conversation thread not found");
	}
	await ensureStorageInitialized(runtime);

	const resourceId = formatTenantMemoryResourceId(organizationId, userId);
	const thread = await runtime.memory.getThreadById({ threadId });
	if (!thread) {
		throw new NotFoundError("Conversation thread not found");
	}
	assertOwnedThreadResource({
		actionDescription,
		organizationId,
		resourceId,
		thread,
		userId,
	});
	return { memory: runtime.memory, resourceId, thread };
}

export interface ListAiThreadsParams {
	limit: number;
	organizationId: string;
	page: number;
	userId: string;
}

export async function listAiThreads(
	params: ListAiThreadsParams
): Promise<AiThreadsResponse> {
	const runtime = getAiRuntime();
	if (!runtime.memory) {
		return {
			hasMore: false,
			threads: [],
			total: 0,
		};
	}

	await ensureStorageInitialized(runtime);
	const resourceId = formatTenantMemoryResourceId(
		params.organizationId,
		params.userId
	);
	const result = await runtime.memory.listThreads({
		filter: { resourceId },
		orderBy: { direction: "DESC", field: "updatedAt" },
		page: params.page,
		perPage: params.limit,
	});

	return {
		hasMore: result.hasMore,
		threads: result.threads.map(serializeThread),
		total: result.total,
	};
}

export interface GetAiThreadParams {
	headers: Headers;
	organizationId: string;
	threadId: string;
	userId: string;
}

type StoredChatPart = ReturnType<
	typeof toAISdkMessages
>[number]["parts"][number];
type StoredDocumentPart = Extract<
	StoredChatPart,
	{ type: `tool-${string}` | "dynamic-tool" }
>;
const storedUploadIdSchema = z.uuid();

function isStoredDocumentPart(
	part: StoredChatPart
): part is StoredDocumentPart {
	if (!isToolUIPart(part)) {
		return false;
	}
	const name = getToolName(part);
	return (
		isWorkspaceKnowledgeToolName(name) ||
		isWorkspaceDocumentSectionToolName(name)
	);
}

function parseStoredDocumentPart(
	part: StoredDocumentPart,
	organizationId: string
) {
	if (part.state !== "output-available") {
		return;
	}
	const schema = isWorkspaceDocumentSectionToolName(getToolName(part))
		? workspaceDocumentSectionOutputSchema
		: workspaceKnowledgeOutputSchema;
	const output = schema.safeParse(part.output);
	if (output.success && output.data.organizationId === organizationId) {
		return output.data;
	}
}

function keepVisibleDocumentPart(
	part: StoredDocumentPart,
	output: ReturnType<typeof parseStoredDocumentPart>,
	visibleIds: ReadonlySet<string>
): boolean {
	if (!output) {
		return false;
	}
	if (!("chunks" in output)) {
		return visibleIds.has(output.uploadId);
	}
	const chunks = output.chunks.filter((chunk) =>
		visibleIds.has(chunk.uploadId)
	);
	part.output = { ...output, chunks, returnedCount: chunks.length };
	return chunks.length > 0;
}

export async function getAiThread(
	params: GetAiThreadParams
): Promise<AiThreadDetailResponse> {
	const runtime = getAiRuntime();
	const { memory, resourceId, thread } = await requireOwnedThread(
		runtime,
		params.organizationId,
		params.userId,
		params.threadId,
		"access"
	);

	const recalled = await memory.recall({
		page: 0,
		perPage: 100,
		resourceId,
		threadId: params.threadId,
	});
	const messages = toAISdkMessages(recalled.messages, { version: "v7" });
	const parts = messages.flatMap((message) => message.parts);
	const storedSources = parts.filter(isStoredDocumentPart);
	const canReadStorage =
		storedSources.length > 0 &&
		(await checkAiOrgPermission({
			action: "read",
			headers: params.headers,
			organizationId: params.organizationId,
			resource: "storage",
		}));
	const sources = new Map(
		canReadStorage
			? storedSources.map(
					(part) =>
						[
							part,
							parseStoredDocumentPart(part, params.organizationId),
						] as const
				)
			: []
	);
	const uploadIds = new Set(
		Array.from(sources.values()).flatMap((output) => {
			if (!output) {
				return [];
			}
			const ids =
				"chunks" in output
					? output.chunks.map((chunk) => chunk.uploadId)
					: [output.uploadId];
			return ids.filter((id) => storedUploadIdSchema.safeParse(id).success);
		})
	);
	const visibleIds = new Set(
		await drizzleStorageRepository.findCommittedUploadIds(
			params.organizationId,
			Array.from(uploadIds)
		)
	);
	for (const message of messages) {
		message.parts = message.parts.filter((part) => {
			if (!isToolUIPart(part)) {
				return true;
			}
			// Only document outputs have a live visibility check. Other snapshots may contain revoked data.
			return (
				isStoredDocumentPart(part) &&
				keepVisibleDocumentPart(part, sources.get(part), visibleIds)
			);
		});
	}

	return {
		messages: messages as unknown as Record<string, unknown>[],
		thread: serializeThread(thread),
	};
}

export interface DeleteAiThreadParams {
	organizationId: string;
	threadId: string;
	userId: string;
}

export async function deleteAiThread(
	params: DeleteAiThreadParams
): Promise<{ deleted: true; id: string }> {
	const runtime = getAiRuntime();
	const { memory } = await requireOwnedThread(
		runtime,
		params.organizationId,
		params.userId,
		params.threadId,
		"deletion"
	);

	await memory.deleteThread(params.threadId);
	return { deleted: true, id: params.threadId };
}
