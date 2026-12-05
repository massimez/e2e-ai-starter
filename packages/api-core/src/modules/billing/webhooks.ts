import { billingOrder } from "@workspace/db/schema";
import { and, eq } from "drizzle-orm";
import { env } from "../../env";
import { NotFoundError, ValidationError } from "../../lib/errors";
import {
	type BillingServiceContext,
	pickTenantOrder,
	TENANT_ORDER_COLUMNS,
	toTenantOrder,
} from "./helpers";
import type { OrderSettlement } from "./settlement";

async function handleProviderWebhook(
	ctx: BillingServiceContext,
	settlement: OrderSettlement,
	params: {
		headers: Headers;
		providerName: string;
		rawBody: string;
	}
) {
	const { registry } = ctx;
	const activeProvider = registry.get(params.providerName.toLowerCase());
	if (!activeProvider || activeProvider.isMock) {
		throw new NotFoundError("Billing webhook endpoint");
	}

	const event = activeProvider.verifyWebhook({
		headers: params.headers,
		rawBody: params.rawBody,
	});

	switch (event.type) {
		case "checkout.completed":
			await settlement.fulfillOrder({
				amountTotalMinor: event.amountTotalMinor,
				currency: event.currency,
				expectedProvider: activeProvider.name,
				orderId: event.orderId,
				organizationId: event.organizationId,
				paymentIntentId: event.paymentIntentId,
				providerEventId: event.providerEventId,
				providerSessionId: event.providerSessionId,
			});
			break;
		case "checkout.expired":
			await settlement.cancelPendingOrder({
				expectedProvider: activeProvider.name,
				orderId: event.orderId,
				providerSessionId: event.providerSessionId,
			});
			break;
		case "charge.succeeded":
			await settlement.attachReceiptUrl({
				expectedProvider: activeProvider.name,
				orderId: event.orderId,
				paymentIntentId: event.paymentIntentId,
				receiptUrl: event.receiptUrl,
			});
			break;
		case "charge.refunded":
			await settlement.applyRefundOrDispute({
				amountMinor: event.amountMinor,
				amountRefundedMinor: event.amountRefundedMinor,
				expectedProvider: activeProvider.name,
				mode: "refund",
				orderId: event.orderId,
				paymentIntentId: event.paymentIntentId,
				providerEventId: event.providerEventId,
				receiptUrl: event.receiptUrl,
			});
			break;
		case "charge.disputed":
			await settlement.applyRefundOrDispute({
				expectedProvider: activeProvider.name,
				mode: "dispute",
				orderId: event.orderId,
				paymentIntentId: event.paymentIntentId,
				providerEventId: event.providerEventId,
			});
			break;
		default:
			break;
	}

	return { eventType: event.type, received: true as const };
}

async function runMockOrderAction(
	ctx: BillingServiceContext,
	settlement: OrderSettlement,
	params: {
		action: "cancel" | "dispute" | "pay" | "refund";
		amountMinor?: number;
		orderId: string;
		organizationId: string;
	}
) {
	const { database, hasMockProvider } = ctx;
	if (env.NODE_ENV === "production" || !hasMockProvider) {
		throw new NotFoundError("Mock billing action");
	}

	const [order] = await database
		.select()
		.from(billingOrder)
		.where(
			and(
				eq(billingOrder.id, params.orderId),
				eq(billingOrder.organizationId, params.organizationId),
				eq(billingOrder.provider, "mock")
			)
		)
		.limit(1);
	if (!order) {
		throw new NotFoundError("Mock billing order");
	}

	const eventId = `mock_evt_${crypto.randomUUID()}`;
	if (params.action === "pay") {
		const res = await settlement.fulfillOrder({
			expectedProvider: "mock",
			orderId: order.id,
			paymentIntentId: `mock_pi_${order.id}`,
			providerEventId: eventId,
			providerSessionId: order.providerSessionId ?? undefined,
		});
		return { ...res, order: pickTenantOrder(res.order) };
	}
	if (params.action === "cancel") {
		const res = await settlement.cancelPendingOrder({
			expectedProvider: "mock",
			orderId: order.id,
		});
		return { ...res, order: pickTenantOrder(res.order) };
	}
	if (params.action === "refund") {
		const refundAmount = params.amountMinor ?? order.amountMinor;
		if (refundAmount > order.amountMinor) {
			throw new ValidationError(
				"Refund amount cannot exceed the original order amount",
				"amountMinor"
			);
		}
		const res = await settlement.applyRefundOrDispute({
			amountMinor: order.amountMinor,
			amountRefundedMinor: refundAmount,
			expectedProvider: "mock",
			mode: "refund",
			orderId: order.id,
			providerEventId: eventId,
		});
		return { ...res, order: pickTenantOrder(res.order) };
	}
	const res = await settlement.applyRefundOrDispute({
		expectedProvider: "mock",
		mode: "dispute",
		orderId: order.id,
		providerEventId: eventId,
	});
	return { ...res, order: pickTenantOrder(res.order) };
}

async function syncOrganizationOrder(
	ctx: BillingServiceContext,
	settlement: OrderSettlement,
	organizationId: string,
	orderId: string
) {
	const { database, registry } = ctx;
	const [order] = await database
		.select()
		.from(billingOrder)
		.where(
			and(
				eq(billingOrder.id, orderId),
				eq(billingOrder.organizationId, organizationId)
			)
		)
		.limit(1);
	if (!order) {
		throw new NotFoundError("Billing order");
	}
	if (order.status !== "pending") {
		return toTenantOrder(order);
	}
	const activeProvider = registry.get(order.provider);
	if (
		!activeProvider ||
		activeProvider.isMock ||
		!activeProvider.retrieveCheckoutSession ||
		!order.providerSessionId
	) {
		return toTenantOrder(order);
	}

	const session = await activeProvider.retrieveCheckoutSession(
		order.providerSessionId
	);
	const reconciled = await settlement.reconcilePendingOrderFromSession({
		activeProvider,
		order,
		session,
	});
	if (!reconciled) {
		return toTenantOrder(order);
	}

	const [refreshed] = await database
		.select(TENANT_ORDER_COLUMNS)
		.from(billingOrder)
		.where(
			and(
				eq(billingOrder.id, orderId),
				eq(billingOrder.organizationId, organizationId)
			)
		)
		.limit(1);
	if (!refreshed) {
		throw new NotFoundError("Billing order");
	}
	return refreshed;
}

export function createWebhookAndSyncOperations(
	ctx: BillingServiceContext,
	settlement: OrderSettlement
) {
	return {
		handleProviderWebhook: handleProviderWebhook.bind(null, ctx, settlement),
		runMockOrderAction: runMockOrderAction.bind(null, ctx, settlement),
		syncOrganizationOrder: syncOrganizationOrder.bind(null, ctx, settlement),
	};
}
