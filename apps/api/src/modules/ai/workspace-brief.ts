import {
	type WorkspaceBriefRequest,
	type WorkspaceBriefResponse,
	workspaceBriefResponseSchema,
} from "@workspace/ai-core";
import { type AuditLogWriter, persistAuditLog } from "@workspace/api-core";
import {
	type WalletService,
	WORKSPACE_BRIEF_CREDIT_COST,
	walletService,
} from "@workspace/api-core/wallet";
import { logError, logWarning } from "@workspace/shared/logger";
import { reverseWorkspaceBriefCharge } from "./brief-wallet-reversal";
import { type AiRepository, drizzleAiRepository } from "./repository";
import {
	assertModelProviderConfigured,
	ensureStorageInitialized,
	getAiRuntime,
} from "./runtime";
import { toAiProviderError } from "./stream-errors";
import { resolveTenantAiContext, type TenantAiRequest } from "./tenant-context";

export type WorkspaceBriefWallet = Pick<
	WalletService,
	"chargeWorkspaceBrief" | "reverseCharge"
> &
	Partial<Pick<WalletService, "getWorkspaceBriefCost" | "recordAiUsage">>;

export interface RunWorkspaceBriefParams extends TenantAiRequest {
	input: WorkspaceBriefRequest;
	operationId: string;
}

export async function runWorkspaceBrief(
	params: RunWorkspaceBriefParams,
	repository: AiRepository = drizzleAiRepository,
	wallet: WorkspaceBriefWallet = walletService,
	writeAuditLog: AuditLogWriter = persistAuditLog
): Promise<WorkspaceBriefResponse> {
	const selectedModel = assertModelProviderConfigured(params.input.modelId);

	const runtime = getAiRuntime();
	const requestContext = await resolveTenantAiContext(
		params,
		selectedModel,
		repository
	);
	await ensureStorageInitialized(runtime);

	const run = await runtime.mastra
		.getWorkflowById("workspace-brief")
		.createRun()
		.catch((error: unknown) => {
			throw toAiProviderError(error, "AI_WORKFLOW_FAILED");
		});
	const entryId = await wallet.chargeWorkspaceBrief({
		actorId: params.userId,
		operationId: params.operationId,
		organizationId: params.organizationId,
	});

	try {
		const result = await run.start({
			inputData: params.input,
			requestContext,
		});

		if (result.status !== "success") {
			throw "error" in result
				? result.error
				: new Error("Workspace brief did not complete");
		}
		const parsed = workspaceBriefResponseSchema.parse(result.result);
		if (wallet.recordAiUsage) {
			const creditsCharged = wallet.getWorkspaceBriefCost
				? await wallet.getWorkspaceBriefCost()
				: WORKSPACE_BRIEF_CREDIT_COST;
			void wallet
				.recordAiUsage({
					creditsCharged,
					model: selectedModel,
					operation: "workspace_brief",
					organizationId: params.organizationId,
					requestId: params.requestId ?? null,
					userId: params.userId,
				})
				.catch((usageError) => {
					logWarning("AIService:WorkspaceBrief", "Failed to record AI usage", {
						error:
							usageError instanceof Error
								? usageError.message
								: String(usageError),
						organizationId: params.organizationId,
						requestId: params.requestId,
					});
				});
		}
		return parsed;
	} catch (error) {
		await reverseWorkspaceBriefCharge(entryId, params, wallet, writeAuditLog);
		const failure = toAiProviderError(error, "AI_WORKFLOW_FAILED");
		logError("AIService:WorkspaceBrief", "Workspace brief failed", {
			organizationId: params.organizationId,
			requestId: params.requestId,
			statusCode: failure.statusCode,
			userId: params.userId,
		});
		throw failure;
	}
}
