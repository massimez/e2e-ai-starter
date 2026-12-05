import { logError } from "@workspace/shared/logger";

export interface TenantCleanupHookParams {
	deleteOrganizationKnowledge?: boolean;
	organizationId: string;
	userIds: readonly string[];
}

export type TenantCleanupHook = (
	params: TenantCleanupHookParams
) => Promise<void>;

export interface UploadKnowledgeIndexParams {
	content: string;
	fileName: string;
	organizationId: string;
	uploadId: string;
}

export interface UploadKnowledgeDeleteParams {
	organizationId: string;
	uploadId: string;
}

export interface UploadKnowledgeScheduleParams {
	force?: boolean;
	organizationId: string;
	reason: "commit" | "retry";
	uploadId: string;
}

export interface WorkspaceReindexParams {
	force?: boolean;
	organizationId?: string;
}

export interface WorkspaceReindexSummary {
	queuedForExtract: number;
	queuedForIndex: number;
	total: number;
}

export interface KnowledgeIndexer {
	deleteUpload: (params: UploadKnowledgeDeleteParams) => Promise<void>;
	getQueue?: () => unknown;
	indexUpload: (
		params: UploadKnowledgeIndexParams
	) => Promise<{ chunkCount: number; indexed: boolean }>;
	isEnabled: () => boolean;
	reindexWorkspace?: (
		params?: WorkspaceReindexParams
	) => Promise<WorkspaceReindexSummary>;
	scheduleExtraction?: (params: UploadKnowledgeScheduleParams) => Promise<void>;
}

const tenantCleanupHooks = new Map<string, TenantCleanupHook>();
let knowledgeIndexer: KnowledgeIndexer | null = null;

/**
 * Registers a named tenant cleanup hook invoked on organization deletion or membership loss.
 * Using a stable `key` keeps registration idempotent across hot reloads and tests.
 */
export function registerTenantCleanupHook(
	key: string,
	hook: TenantCleanupHook
): void {
	tenantCleanupHooks.set(key, hook);
}

export function unregisterTenantCleanupHook(key: string): void {
	tenantCleanupHooks.delete(key);
}

export async function runTenantCleanupHooks(
	params: TenantCleanupHookParams
): Promise<void> {
	const results = await Promise.allSettled(
		[...tenantCleanupHooks.entries()].map(async ([key, hook]) => {
			try {
				await hook(params);
			} catch (error) {
				logError(`ApiCore:TenantCleanup:${key}`, error, {
					organizationId: params.organizationId,
					userCount: params.userIds.length,
				});
				throw error;
			}
		})
	);

	for (const result of results) {
		if (result.status === "rejected") {
			// Already logged with hook context above; never block core org cleanup.
		}
	}
}

/**
 * Registers the optional knowledge indexer used by the storage module for RAG indexing/cleanup.
 */
export function registerKnowledgeIndexer(
	indexer: KnowledgeIndexer | null
): void {
	knowledgeIndexer = indexer;
}

export function isKnowledgeIndexingEnabled(): boolean {
	return knowledgeIndexer ? knowledgeIndexer.isEnabled() : false;
}

export async function indexUploadKnowledge(
	params: UploadKnowledgeIndexParams
): Promise<{ chunkCount: number; indexed: boolean }> {
	if (!knowledgeIndexer) {
		return { chunkCount: 0, indexed: false };
	}
	return await knowledgeIndexer.indexUpload(params);
}

export async function deleteUploadKnowledge(
	params: UploadKnowledgeDeleteParams
): Promise<void> {
	if (!knowledgeIndexer) {
		return;
	}
	await knowledgeIndexer.deleteUpload(params);
}

export async function scheduleUploadExtractionHook(
	params: UploadKnowledgeScheduleParams
): Promise<void> {
	if (!knowledgeIndexer?.scheduleExtraction) {
		return;
	}
	await knowledgeIndexer.scheduleExtraction(params);
}

export function getKnowledgeIndexQueue(): unknown {
	return knowledgeIndexer?.getQueue?.() ?? null;
}

export async function reindexWorkspaceKnowledgeHook(
	params?: WorkspaceReindexParams
): Promise<WorkspaceReindexSummary> {
	if (!knowledgeIndexer?.reindexWorkspace) {
		return { queuedForExtract: 0, queuedForIndex: 0, total: 0 };
	}
	return await knowledgeIndexer.reindexWorkspace(params);
}
