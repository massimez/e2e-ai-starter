import {
	type BillingOrderRow,
	type BillingProviderName,
	billingOrder,
} from "@workspace/db/schema";
import { and, eq, gte } from "drizzle-orm";
import { AppError } from "../../lib/errors";
import { clawbackCreditsInTx, type WalletTx } from "../wallet/service";
import {
	type BillingServiceContext,
	findOrderForUpdate,
	PENDING_ORDER_DISPUTE_WINDOW_MS,
	resolvePostRefundStatus,
	resolveTargetRefundedCredits,
} from "./helpers";
import { parseSafeHttpsUrl } from "./provider";

export async function runOrderClawbackInTx(
	tx: WalletTx,
	params: {
		deltaCredits: number;
		mode: "dispute" | "refund";
		order: BillingOrderRow;
		targetRefundedCredits: number;
	}
): Promise<{ clawedBack: number; shortfall: number }> {
	if (params.deltaCredits <= 0) {
		return { clawedBack: 0, shortfall: 0 };
	}
	if (!params.order.organizationId) {
		return { clawedBack: 0, shortfall: params.deltaCredits };
	}
	const reason =
		params.mode === "dispute"
			? `Payment dispute clawback (${params.order.packName})`
			: `Payment refund clawback (${params.order.packName})`;
	const { clawedBack, shortfall } = await clawbackCreditsInTx(tx, {
		credits: params.deltaCredits,
		operationKey: `clawback:${params.order.id}:${params.targetRefundedCredits}`,
		organizationId: params.order.organizationId,
		reason,
	});
	return { clawedBack, shortfall };
}

async function throwIfRecentPendingProviderOrder(
	tx: WalletTx,
	providerName: BillingProviderName
): Promise<void> {
	const cutoff = new Date(Date.now() - PENDING_ORDER_DISPUTE_WINDOW_MS);
	const [recentPending] = await tx
		.select({ id: billingOrder.id })
		.from(billingOrder)
		.where(
			and(
				eq(billingOrder.provider, providerName),
				eq(billingOrder.status, "pending"),
				gte(billingOrder.createdAt, cutoff)
			)
		)
		.limit(1);
	if (recentPending) {
		throw new AppError(
			"Waiting for checkout fulfillment before processing refund or dispute",
			503,
			"BILLING_ORDER_PENDING"
		);
	}
}

async function validateRefundTargetOrder(
	tx: WalletTx,
	order: BillingOrderRow | null,
	params: {
		expectedProvider: BillingProviderName;
		paymentIntentId?: string | null;
		supportsAsyncFulfillment: boolean;
	}
): Promise<BillingOrderRow | null> {
	if (!order) {
		if (params.supportsAsyncFulfillment && params.paymentIntentId) {
			await throwIfRecentPendingProviderOrder(tx, params.expectedProvider);
		}
		return null;
	}
	if (order.status === "pending") {
		if (params.supportsAsyncFulfillment) {
			throw new AppError(
				"Order fulfillment is still pending",
				503,
				"BILLING_ORDER_PENDING"
			);
		}
		return null;
	}
	if (order.status === "canceled") {
		return null;
	}
	if (
		params.paymentIntentId &&
		order.providerPaymentIntentId &&
		order.providerPaymentIntentId !== params.paymentIntentId
	) {
		return null;
	}
	return order;
}

interface RefundOrDisputeInput {
	amountMinor?: number;
	amountRefundedMinor?: number;
	expectedProvider: BillingProviderName;
	mode: "dispute" | "refund";
	orderId?: string;
	paymentIntentId?: string | null;
	providerEventId: string;
	receiptUrl?: string | null;
}

function skippedRefund(order: BillingOrderRow | null) {
	return {
		applied: false,
		clawedBack: 0,
		deltaCredits: 0,
		order,
		shortfall: 0,
	} as const;
}

async function applyRefundInTransaction(
	tx: WalletTx,
	params: RefundOrDisputeInput,
	supportsAsyncFulfillment: boolean
) {
	const fetchedOrder = await findOrderForUpdate(tx, {
		expectedProvider: params.expectedProvider,
		orderId: params.orderId,
		paymentIntentId: params.paymentIntentId,
	});
	const order = await validateRefundTargetOrder(tx, fetchedOrder, {
		expectedProvider: params.expectedProvider,
		paymentIntentId: params.paymentIntentId,
		supportsAsyncFulfillment,
	});
	if (!order) {
		return skippedRefund(fetchedOrder);
	}

	const targetRefundedCredits = resolveTargetRefundedCredits({
		amountMinor: params.amountMinor,
		amountRefundedMinor: params.amountRefundedMinor,
		mode: params.mode,
		orderCredits: order.credits,
		previousRefundedCredits: order.refundedCredits,
	});
	const deltaCredits = targetRefundedCredits - order.refundedCredits;
	const nextStatus = resolvePostRefundStatus(
		params.mode,
		order.status,
		targetRefundedCredits,
		order.credits
	);
	if (deltaCredits <= 0 && order.status === nextStatus) {
		return skippedRefund(order);
	}

	const { clawedBack, shortfall } = await runOrderClawbackInTx(tx, {
		deltaCredits,
		mode: params.mode,
		order,
		targetRefundedCredits,
	});

	const safeReceiptUrl = parseSafeHttpsUrl(params.receiptUrl);
	const [updated] = await tx
		.update(billingOrder)
		.set({
			clawedBackCredits: order.clawedBackCredits + clawedBack,
			providerReceiptUrl: safeReceiptUrl ?? order.providerReceiptUrl,
			refundedCredits: targetRefundedCredits,
			status: nextStatus,
			unrecoveredShortfallCredits:
				order.unrecoveredShortfallCredits + shortfall,
		})
		.where(eq(billingOrder.id, order.id))
		.returning();
	if (!updated) {
		throw new AppError("Failed to update refunded billing order", 500);
	}

	return {
		applied: true,
		clawedBack,
		deltaCredits,
		order: updated,
		shortfall,
	} as const;
}

async function applyRefundOrDispute(
	ctx: BillingServiceContext,
	params: RefundOrDisputeInput
) {
	const { database, registry, writeAuditLog } = ctx;
	const supportsAsyncFulfillment = Boolean(
		registry.get(params.expectedProvider)?.supportsAsyncFulfillment
	);

	const outcome = await database.transaction((tx) =>
		applyRefundInTransaction(tx, params, supportsAsyncFulfillment)
	);

	if (outcome.applied && outcome.order) {
		const { order } = outcome;
		await writeAuditLog({
			action:
				params.mode === "dispute"
					? "billing.order.dispute_clawback"
					: "billing.order.refund_clawback",
			details: {
				clawedBackCredits: outcome.clawedBack,
				deltaRefundedCredits: outcome.deltaCredits,
				orderStatus: order.status,
				provider: order.provider,
				providerEventId: params.providerEventId,
				shortfallCredits: outcome.shortfall,
				totalUnrecoveredShortfallCredits: order.unrecoveredShortfallCredits,
			},
			entityId: order.id,
			entityType: "billing_order",
			organizationId: order.organizationId,
			userId: null,
		});
	}

	return outcome;
}

export function createRefundOperations(ctx: BillingServiceContext) {
	return {
		applyRefundOrDispute: applyRefundOrDispute.bind(null, ctx),
	};
}
