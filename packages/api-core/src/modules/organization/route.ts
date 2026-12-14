import { createSuccessResponse } from "../../http/responses";
import { createAccountRouter } from "../../http/routers";
import {
	jsonValidator,
	paramValidator,
	queryValidator,
} from "../../http/validators";
import { NotFoundError } from "../../lib/errors";
import { tenantActorMiddleware } from "../../middleware/actor";
import {
	hasAnyOrgPermission,
	hasOrgPermission,
	requireOrgOwner,
} from "../../middleware/org-permission";
import { rateLimiter } from "../../middleware/rate-limiter";
import {
	requireJsonContentType,
	requireNonImpersonatedSession,
	requireTrustedOrigin,
} from "../../middleware/request-guards";
import { tenantBoundaryMiddleware } from "../../middleware/tenant-boundary";
import { aiUsageQuerySchema, updateWalletLimitsSchema } from "../wallet/schema";
import { walletService } from "../wallet/service";
import { resolveSessionOrganizationOnConnect } from "./default-organization";
import {
	memberIdParamSchema,
	transferOwnershipSchema,
	updateOrganizationSchema,
} from "./schema";
import {
	getOrganizationById,
	getUserOrganizations,
	removeOrganizationMember,
	transferOwnership,
	updateCurrentOrganization,
} from "./service";

export const organizationRoutes = createAccountRouter()
	// Account discovery must work before an organization is selected.
	.use(
		"*",
		tenantBoundaryMiddleware,
		rateLimiter(60_000, 120, { identity: "actor" })
	)

	// List user's organizations
	.get("/", async (c) => {
		const { userId } = c.var.actor;
		const orgs = await getUserOrganizations(userId);
		return c.json(createSuccessResponse(orgs));
	})

	// Resolve persisted default organization (falling back to earliest membership if needed)
	.get("/default", async (c) => {
		const { userId } = c.var.actor;
		const defaultOrganizationId = await resolveSessionOrganizationOnConnect({
			userId,
		});
		return c.json(createSuccessResponse({ defaultOrganizationId }));
	})

	.use("*", tenantActorMiddleware)

	// Get current active organization details
	.get("/current", hasOrgPermission("setting:read"), async (c) => {
		const { organizationId } = c.var.actor;
		const org = await getOrganizationById(organizationId);
		if (!org) {
			throw new NotFoundError("Organization");
		}
		return c.json(createSuccessResponse(org));
	})
	.get(
		"/current/wallet",
		hasAnyOrgPermission(["ai:read", "billing:read"]),
		async (c) => {
			const { organizationId } = c.var.actor;
			c.header("Cache-Control", "no-store");
			return c.json(
				createSuccessResponse(await walletService.getWallet(organizationId))
			);
		}
	)
	.patch(
		"/current/wallet/limits",
		requireNonImpersonatedSession,
		requireTrustedOrigin,
		requireJsonContentType,
		hasOrgPermission("billing:manage"),
		jsonValidator(updateWalletLimitsSchema),
		async (c) => {
			const { organizationId } = c.var.actor;
			const input = c.req.valid("json");
			c.header("Cache-Control", "no-store");
			return c.json(
				createSuccessResponse(
					await walletService.updateWalletLimits(organizationId, input)
				)
			);
		}
	)
	.get(
		"/current/ai-usage",
		hasAnyOrgPermission(["ai:read", "billing:read"]),
		queryValidator(aiUsageQuerySchema),
		async (c) => {
			const { organizationId } = c.var.actor;
			const { days } = c.req.valid("query");
			c.header("Cache-Control", "no-store");
			return c.json(
				createSuccessResponse(
					await walletService.getAiUsageSummary(organizationId, days)
				)
			);
		}
	)

	// Update current active organization profile
	.patch(
		"/current",
		requireNonImpersonatedSession,
		requireTrustedOrigin,
		requireJsonContentType,
		hasOrgPermission("organization:update"),
		jsonValidator(updateOrganizationSchema),
		async (c) => {
			const { organizationId } = c.var.actor;
			const input = c.req.valid("json");
			const updated = await updateCurrentOrganization(organizationId, input);
			return c.json(
				createSuccessResponse(updated, "Organization updated successfully")
			);
		}
	)

	// Transfer organization ownership atomically from current owner to an active admin
	.post(
		"/transfer-ownership",
		requireNonImpersonatedSession,
		requireTrustedOrigin,
		requireJsonContentType,
		requireOrgOwner(),
		jsonValidator(transferOwnershipSchema),
		async (c) => {
			const { organizationId, userId } = c.var.actor;
			const input = c.req.valid("json");
			const result = await transferOwnership({
				currentOwnerUserId: userId,
				newOwnerUserId: input.newOwnerUserId,
				organizationId,
			});
			return c.json(
				createSuccessResponse(result, "Organization ownership transferred")
			);
		}
	)

	// Remove a member from the active organization using dynamic RBAC
	.delete(
		"/members/:memberId",
		requireNonImpersonatedSession,
		requireTrustedOrigin,
		hasOrgPermission("member:remove"),
		paramValidator(memberIdParamSchema),
		async (c) => {
			const { organizationId, userId } = c.var.actor;
			const { memberId } = c.req.valid("param");
			const result = await removeOrganizationMember({
				actorUserId: userId,
				memberId,
				organizationId,
			});
			return c.json(
				createSuccessResponse(result, "Member removed from organization")
			);
		}
	);
