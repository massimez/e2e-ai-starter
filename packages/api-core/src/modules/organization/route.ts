import {
	createRouter,
	createSuccessResponse,
	jsonValidator,
	paramValidator,
	requireUser,
} from "../../lib/create-hono-app";
import { NotFoundError } from "../../lib/errors";
import { getActiveOrgContext } from "../../lib/tenant";
import { authMiddleware } from "../../middleware/auth";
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

export const organizationRoutes = createRouter()
	// All routes in this module require an active authenticated user & tenant boundary check
	.use(
		"*",
		authMiddleware,
		tenantBoundaryMiddleware,
		rateLimiter(60_000, 120, { identity: "actor" })
	)

	// List user's organizations
	.get("/", async (c) => {
		const user = requireUser(c);
		const orgs = await getUserOrganizations(user.id);
		return c.json(createSuccessResponse(orgs));
	})

	// Resolve persisted default organization (falling back to earliest membership if needed)
	.get("/default", async (c) => {
		const user = requireUser(c);
		const defaultOrganizationId = await resolveSessionOrganizationOnConnect({
			userId: user.id,
		});
		return c.json(createSuccessResponse({ defaultOrganizationId }));
	})

	// Get current active organization details
	.get("/current", hasOrgPermission("setting:read"), async (c) => {
		const { organizationId } = getActiveOrgContext(c);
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
			const { organizationId } = getActiveOrgContext(c);
			c.header("Cache-Control", "no-store");
			return c.json(
				createSuccessResponse(await walletService.getWallet(organizationId))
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
			const { organizationId } = getActiveOrgContext(c);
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
			const { organizationId, userId } = getActiveOrgContext(c);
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
			const { organizationId, userId } = getActiveOrgContext(c);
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
