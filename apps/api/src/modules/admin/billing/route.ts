import {
	createRouter,
	createSuccessResponse,
	jsonValidator,
	paramValidator,
	queryValidator,
} from "../../../lib/create-hono-app";
import { requireJsonContentType } from "../../../middleware/request-guards";
import {
	billingPackIdParamSchema,
	createBillingPackBodySchema,
	listAdminBillingOrdersQuerySchema,
	updateBillingPackBodySchema,
} from "../../billing/schema";
import { billingService } from "../../billing/service";

/** Platform Backoffice billing routes mounted under `/api/admin/billing`. */
export const adminBillingRoutes = createRouter()
	.get("/packs", async (c) => {
		const packs = await billingService.listAdminPacks();
		return c.json(createSuccessResponse(packs));
	})
	.post(
		"/packs",
		requireJsonContentType,
		jsonValidator(createBillingPackBodySchema),
		async (c) => {
			const body = c.req.valid("json");
			const baseAuditMeta = {
				action: "admin.billing.pack_create",
				details: {
					active: body.active,
					credits: body.credits,
					currencies: body.prices.map((price) => price.currency),
					slug: body.slug,
				},
				entityType: "billing_pack",
				organizationId: null,
			};
			c.set("auditMeta", baseAuditMeta);
			const created = await billingService.createAdminPack(body);
			c.set("auditMeta", { ...baseAuditMeta, entityId: created.id });
			return c.json(createSuccessResponse(created), 201);
		}
	)
	.patch(
		"/packs/:packId",
		requireJsonContentType,
		paramValidator(billingPackIdParamSchema),
		jsonValidator(updateBillingPackBodySchema),
		async (c) => {
			const { packId } = c.req.valid("param");
			const body = c.req.valid("json");
			c.set("auditMeta", {
				action: "admin.billing.pack_update",
				details: body,
				entityId: packId,
				entityType: "billing_pack",
				organizationId: null,
			});
			const updated = await billingService.updateAdminPack(packId, body);
			return c.json(createSuccessResponse(updated));
		}
	)
	.get(
		"/orders",
		queryValidator(listAdminBillingOrdersQuerySchema),
		async (c) => {
			const query = c.req.valid("query");
			const result = await billingService.listAdminOrders(query);
			return c.json(createSuccessResponse(result));
		}
	);
