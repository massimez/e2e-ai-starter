import type { AuditLogWriter } from "@workspace/api-core";
import type { WalletService } from "@workspace/api-core/wallet";
import { logError } from "@workspace/shared/logger";
import type { RunWorkspaceBriefParams } from "./workspace-brief";

export async function reverseWorkspaceBriefCharge(
	entryId: string,
	params: RunWorkspaceBriefParams,
	wallet: Pick<WalletService, "reverseCharge">,
	writeAuditLog: AuditLogWriter
): Promise<void> {
	try {
		await wallet.reverseCharge({
			entryId,
			organizationId: params.organizationId,
			reason: "Workspace summary failed",
		});
	} catch (reversalError) {
		logError("AIService:WalletReversal", reversalError, {
			entryId,
			event: "wallet.reversal_failed",
			operationId: params.operationId,
			organizationId: params.organizationId,
			requestId: params.requestId,
		});
		await writeAuditLog({
			action: "ai.workspace_brief.reversal_failed",
			details: {
				chargeEntryId: entryId,
				operationId: params.operationId,
				requestId: params.requestId,
				reversalFailed: true,
			},
			entityId: entryId,
			entityType: "wallet_entry",
			organizationId: params.organizationId,
			userId: params.userId,
		});
	}
}
