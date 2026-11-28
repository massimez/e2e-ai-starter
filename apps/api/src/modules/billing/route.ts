import {
	createRouter,
	createSuccessResponse,
	jsonValidator,
	paramValidator,
	queryValidator,
	requireUser,
} from "../../lib/create-hono-app";
import { getActiveOrgContext } from "../../lib/tenant";
import { authMiddleware } from "../../middleware/auth";
import { hasOrgPermission } from "../../middleware/org-permission";
import { rateLimiter } from "../../middleware/rate-limiter";
import {
	requireJsonContentType,
	requireNonImpersonatedSession,
	requireTrustedOrigin,
} from "../../middleware/request-guards";
import { tenantBoundaryMiddleware } from "../../middleware/tenant-boundary";
import { requireWalletOperationId } from "../wallet/schema";
import {
	billingOrderIdParamSchema,
	createCheckoutBodySchema,
	listBillingOrdersQuerySchema,
	mockRefundBodySchema,
	webhookProviderParamSchema,
} from "./schema";
import { billingService } from "./service";

async function runSimpleMockAction(
	organizationId: string,
	orderId: string,
	action: "cancel" | "dispute" | "pay"
) {
	return createSuccessResponse(
		await billingService.runMockOrderAction({ action, orderId, organizationId })
	);
}

const mockBillingRoutes = createRouter()
	.use(
		"*",
		hasOrgPermission("billing:manage"),
		requireNonImpersonatedSession,
		requireTrustedOrigin
	)
	.post(
		"/orders/:orderId/pay",
		paramValidator(billingOrderIdParamSchema),
		async (c) =>
			c.json(
				await runSimpleMockAction(
					getActiveOrgContext(c).organizationId,
					c.req.valid("param").orderId,
					"pay"
				)
			)
	)
	.post(
		"/orders/:orderId/cancel",
		paramValidator(billingOrderIdParamSchema),
		async (c) =>
			c.json(
				await runSimpleMockAction(
					getActiveOrgContext(c).organizationId,
					c.req.valid("param").orderId,
					"cancel"
				)
			)
	)
	.post(
		"/orders/:orderId/refund",
		requireJsonContentType,
		paramValidator(billingOrderIdParamSchema),
		jsonValidator(mockRefundBodySchema),
		async (c) => {
			const { organizationId } = getActiveOrgContext(c);
			const { orderId } = c.req.valid("param");
			const body = c.req.valid("json");
			return c.json(
				createSuccessResponse(
					await billingService.runMockOrderAction({
						action: "refund",
						amountMinor: body.amountMinor,
						orderId,
						organizationId,
					})
				)
			);
		}
	)
	.post(
		"/orders/:orderId/dispute",
		paramValidator(billingOrderIdParamSchema),
		async (c) =>
			c.json(
				await runSimpleMockAction(
					getActiveOrgContext(c).organizationId,
					c.req.valid("param").orderId,
					"dispute"
				)
			)
	);

const authenticatedBillingRoutes = createRouter()
	.use(
		"*",
		authMiddleware,
		tenantBoundaryMiddleware,
		rateLimiter(60_000, 60, { identity: "actor", operation: "billing" }),
		async (c, next) => {
			c.header("Cache-Control", "no-store");
			await next();
		}
	)
	.get("/catalog", hasOrgPermission("billing:read"), async (c) =>
		c.json(createSuccessResponse(await billingService.getCatalog()))
	)
	.get(
		"/orders",
		hasOrgPermission("billing:read"),
		queryValidator(listBillingOrdersQuerySchema),
		async (c) => {
			const { organizationId } = getActiveOrgContext(c);
			const query = c.req.valid("query");
			return c.json(
				createSuccessResponse(
					await billingService.listOrganizationOrders(organizationId, query)
				)
			);
		}
	)
	.get(
		"/orders/:orderId",
		hasOrgPermission("billing:read"),
		paramValidator(billingOrderIdParamSchema),
		async (c) => {
			const { organizationId } = getActiveOrgContext(c);
			const { orderId } = c.req.valid("param");
			return c.json(
				createSuccessResponse(
					await billingService.getOrganizationOrder(organizationId, orderId)
				)
			);
		}
	)
	.post(
		"/orders/:orderId/sync",
		hasOrgPermission("billing:read"),
		rateLimiter(60_000, 10, {
			identity: "actor",
			operation: "billing:sync",
		}),
		requireTrustedOrigin,
		paramValidator(billingOrderIdParamSchema),
		async (c) => {
			const { organizationId } = getActiveOrgContext(c);
			const { orderId } = c.req.valid("param");
			c.set("auditMeta", {
				action: "billing.order.sync",
				entityId: orderId,
				entityType: "billing_order",
				organizationId,
			});
			return c.json(
				createSuccessResponse(
					await billingService.syncOrganizationOrder(organizationId, orderId)
				)
			);
		}
	)
	.post(
		"/checkout",
		hasOrgPermission("billing:manage"),
		rateLimiter(60_000, 20, {
			identity: "actor",
			operation: "billing:checkout",
		}),
		requireNonImpersonatedSession,
		requireTrustedOrigin,
		requireJsonContentType,
		jsonValidator(createCheckoutBodySchema),
		async (c) => {
			const { organizationId, userId } = getActiveOrgContext(c);
			const user = requireUser(c);
			const body = c.req.valid("json");
			const baseAuditMeta = {
				action: "billing.checkout.created",
				details: {
					currency: body.currency ?? null,
					packId: body.packId,
					provider: body.provider ?? null,
				},
				entityType: "billing_order",
				organizationId,
			};
			c.set("auditMeta", baseAuditMeta);
			const operationId = requireWalletOperationId(
				c.req.header("Idempotency-Key")
			);
			const result = await billingService.createCheckout({
				actorEmail: user.email,
				actorId: userId,
				currency: body.currency,
				operationId,
				organizationId,
				packId: body.packId,
				provider: body.provider,
			});
			c.set("auditMeta", {
				...baseAuditMeta,
				details: {
					...baseAuditMeta.details,
					currency: result.currency,
					operationId,
					provider: result.provider,
				},
				entityId: result.orderId,
			});
			return c.json(createSuccessResponse(result));
		}
	)
	.route("/mock", mockBillingRoutes);

export const billingRoutes = createRouter()
	// Signed provider webhooks authenticate via provider-specific cryptographic signatures, not cookies.
	.post(
		"/webhooks/:provider",
		rateLimiter(60_000, 120, {
			identity: "ip",
			operation: "billing:webhook",
		}),
		paramValidator(webhookProviderParamSchema),
		async (c) => {
			const { provider } = c.req.valid("param");
			const rawBody = await c.req.text();
			const result = await billingService.handleProviderWebhook({
				headers: c.req.raw.headers,
				providerName: provider,
				rawBody,
			});
			return c.json(createSuccessResponse(result));
		}
	)
	.route("/", authenticatedBillingRoutes);
