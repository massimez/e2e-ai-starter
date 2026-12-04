import { logError } from "@workspace/shared/logger";
import type { AuditLogWriter } from "../../lib/audit";
import type { WalletService } from "../wallet/service";
import type { RunWorkspaceBriefParams } from "./service";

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
