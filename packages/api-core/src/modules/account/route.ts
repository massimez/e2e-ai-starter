import { createSuccessResponse } from "../../http/responses";
import { createAccountRouter } from "../../http/routers";
import { jsonValidator } from "../../http/validators";
import { rateLimiter } from "../../middleware/rate-limiter";
import {
	requireJsonContentType,
	requireNonImpersonatedSession,
	requireTrustedOrigin,
} from "../../middleware/request-guards";
import { deleteAccountSchema } from "./schema";
import { type AccountService, accountService } from "./service";

export function createAccountRoutes(service: AccountService = accountService) {
	return createAccountRouter().delete(
		"/",
		rateLimiter(60_000, 3, { identity: "actor", operation: "account:delete" }),
		requireNonImpersonatedSession,
		requireTrustedOrigin,
		requireJsonContentType,
		jsonValidator(deleteAccountSchema),
		async (c) => {
			const { userId } = c.var.actor;
			c.set("auditMeta", {
				action: "account.delete",
				entityId: userId,
				entityType: "user",
				organizationId: null,
			});
			const result = await service.deleteCurrentAccount(userId);
			// The user row no longer exists after deletion, so null out audit_log.user_id
			// (matching ON DELETE SET NULL) while keeping entityId = userId for the audit trail.
			c.set("auditMeta", {
				action: "account.delete",
				entityId: userId,
				entityType: "user",
				organizationId: null,
				userId: null,
			});
			c.header("Cache-Control", "no-store");
			return c.json(
				createSuccessResponse(result, "Account deleted successfully")
			);
		}
	);
}

export const accountRoutes = createAccountRoutes();
