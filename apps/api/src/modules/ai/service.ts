import {
	type AiAgentsResponse,
	DEFAULT_AI_AGENT_ID,
	getAiProviderInfo,
} from "@workspace/ai-core";
import { type AuditLogWriter, persistAuditLog } from "@workspace/api-core";
import { walletService } from "@workspace/api-core/wallet";
import {
	type AiChatWallet,
	type CreateAiChatParams,
	createAiChatResponse,
} from "./chat";
import { type AiRepository, drizzleAiRepository } from "./repository";
import {
	cleanupTenantAiMemory,
	closeAiRuntime,
	getAiRuntime,
	getAvailableAiModels,
	isAiProviderConfigured,
	isSemanticRecallEnabled,
} from "./runtime";
import { deleteAiThread, getAiThread, listAiThreads } from "./threads";
import {
	type RunWorkspaceBriefParams,
	runWorkspaceBrief,
	type WorkspaceBriefWallet,
} from "./workspace-brief";

export { type CreateAiChatParams, createAiChatResponse } from "./chat";
export {
	cleanupTenantAiMemory,
	closeAiRuntime,
	isAiProviderConfigured,
	isSemanticRecallEnabled,
} from "./runtime";
export { formatAiStreamErrorMessage } from "./stream-errors";
export {
	type DeleteAiThreadParams,
	deleteAiThread,
	type GetAiThreadParams,
	getAiThread,
	type ListAiThreadsParams,
	listAiThreads,
} from "./threads";
export {
	type RunWorkspaceBriefParams,
	runWorkspaceBrief,
} from "./workspace-brief";

export function listAiAgents(): AiAgentsResponse {
	const runtime = getAiRuntime();
	const agents = Object.values(runtime.agents).map((agent) => ({
		description: agent.getDescription() || "Workspace assistant agent",
		id: agent.id,
		model: runtime.model,
		name: agent.name,
	}));

	return {
		agents,
		availableModels: getAvailableAiModels(),
		configured: isAiProviderConfigured(),
		defaultAgentId: DEFAULT_AI_AGENT_ID,
		model: runtime.model,
		provider: getAiProviderInfo(runtime.model),
		semanticRecall: isSemanticRecallEnabled(),
	};
}

export type AiServiceWallet = WorkspaceBriefWallet & Partial<AiChatWallet>;

export function createAiService(
	repository: AiRepository = drizzleAiRepository,
	wallet: AiServiceWallet = walletService,
	writeAuditLog: AuditLogWriter = persistAuditLog
) {
	return {
		cleanupTenantAiMemory,
		closeAiRuntime,
		createAiChatResponse: (params: CreateAiChatParams) =>
			createAiChatResponse(params, repository, wallet),
		deleteAiThread,
		getAiThread,
		listAiAgents,
		listAiThreads,
		runWorkspaceBrief: (params: RunWorkspaceBriefParams) =>
			runWorkspaceBrief(params, repository, wallet, writeAuditLog),
	};
}

export const aiService = createAiService();
