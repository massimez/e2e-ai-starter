import {
	type BillingOrderRow,
	type BillingOrderStatus,
	type BillingProviderName,
	billingOrder,
} from "@workspace/db/schema";
import { formatCurrencyMinor } from "@workspace/shared/currency";
import { logError } from "@workspace/shared/logger";
import { eq } from "drizzle-orm";
import { AppError, ConflictError } from "../../lib/errors";
import { creditPurchaseInTx, type WalletTx } from "../wallet/service";
import {
	type BillingServiceContext,
	findOrderForUpdate,
	isPaidSessionSnapshot,
	PENDING_ORDER_DISPUTE_WINDOW_MS,
	resolvePostRefundStatus,
	resolveTargetRefundedCredits,
} from "./helpers";
import {
	type BillingCheckoutSessionSnapshot,
	type BillingProvider,
	checkBaselineFulfillmentIntegrity,
	parseSafeHttpsUrl,
} from "./provider";
import { createRefundOperations, runOrderClawbackInTx } from "./refunds";

interface InitialSettlementInput {
	amountMinor?: number | null;
	amountRefundedMinor?: number | null;
	disputed?: boolean;
	refunded?: boolean;
}

interface SettlementAuditInfo {
	action: "billing.order.disputed" | "billing.order.refunded";
	clawedBack: number;
	deltaCredits: number;
	shortfall: number;
}

const NO_INITIAL_SETTLEMENT = {
	clawedBackCredits: 0,
	refundedCredits: 0,
	settlementAudit: null as SettlementAuditInfo | null,
	status: "paid" as BillingOrderStatus,
	unrecoveredShortfallCredits: 0,
};

async function creditOrderWalletIfPresent(
	tx: WalletTx,
	order: BillingOrderRow
): Promise<string | null> {
	if (!order.organizationId) {
		return order.walletEntryId;
	}
	const credited = await creditPurchaseInTx(tx, {
		actorId: order.actorId,
		credits: order.credits,
		orderId: order.id,
		organizationId: order.organizationId,
		reason: `Credit pack purchase: ${order.packName}`,
	});
	return credited.entryId;
}

async function applyInitialSettlementInTx(
	tx: WalletTx,
	order: BillingOrderRow,
	settlement?: InitialSettlementInput
) {
	if (!settlement) {
		return NO_INITIAL_SETTLEMENT;
	}
	const isDisputed = Boolean(settlement.disputed);
	const chargeAmount = settlement.amountMinor ?? order.amountMinor;
	const refundedMinor =
		settlement.amountRefundedMinor ?? (settlement.refunded ? chargeAmount : 0);
	if (!(isDisputed || settlement.refunded || refundedMinor > 0)) {
		return NO_INITIAL_SETTLEMENT;
	}
	const mode = isDisputed ? "dispute" : "refund";
	const targetRefunded = resolveTargetRefundedCredits({
		amountMinor: chargeAmount,
		amountRefundedMinor: refundedMinor,
		mode,
		orderCredits: order.credits,
		previousRefundedCredits: 0,
	});
	if (targetRefunded <= 0) {
		return NO_INITIAL_SETTLEMENT;
	}
	const clawback = await runOrderClawbackInTx(tx, {
		deltaCredits: targetRefunded,
		mode,
		order,
		targetRefundedCredits: targetRefunded,
	});
	const status = resolvePostRefundStatus(
		mode,
		"paid",
		targetRefunded,
		order.credits
	);
	return {
		clawedBackCredits: clawback.clawedBack,
		refundedCredits: targetRefunded,
		settlementAudit: {
			action: isDisputed
				? ("billing.order.disputed" as const)
				: ("billing.order.refunded" as const),
			clawedBack: clawback.clawedBack,
			deltaCredits: targetRefunded,
			shortfall: clawback.shortfall,
		},
		status,
		unrecoveredShortfallCredits: clawback.shortfall,
	};
}

function shouldDeferUnrecordedSession(params: {
	activeProvider: BillingProvider | undefined;
	isMockProvider: boolean;
	order: BillingOrderRow;
	providerSessionId: string | undefined;
}): boolean {
	return Boolean(
		!(params.isMockProvider || params.order.providerSessionId) &&
			params.providerSessionId &&
			params.activeProvider?.supportsAsyncFulfillment &&
			params.order.createdAt.getTime() >=
				Date.now() - PENDING_ORDER_DISPUTE_WINDOW_MS
	);
}

async function notifyPurchaseIfPossible(
	ctx: BillingServiceContext,
	order: BillingOrderRow
) {
	const { notify } = ctx;
	if (!(order.actorId && order.organizationId)) {
		return;
	}
	try {
		await notify({
			category: "billing",
			content: `Added ${order.credits.toLocaleString("en-US")} credits (${order.packName} · ${formatCurrencyMinor(order.amountMinor, order.currency)}) to ${order.organizationNameSnapshot}.`,
			data: {
				credits: order.credits,
				orderId: order.id,
				packSlug: order.packSlug,
			},
			idempotencyKey: `billing-order-paid:${order.id}`,
			organizationId: order.organizationId,
			title: "Workspace credits added",
			type: "billing.purchase_confirmed",
			userId: order.actorId,
		});
	} catch (error) {
		logError("BillingService:NotifyPurchase", error, {
			orderId: order.id,
			organizationId: order.organizationId,
		});
	}
}

async function recordFulfilledOrderEvents(
	ctx: BillingServiceContext,
	params: {
		order: BillingOrderRow;
		providerEventId: string;
		recoveredFromCanceled: boolean;
		settlementAudit: SettlementAuditInfo | null;
	}
): Promise<void> {
	const { writeAuditLog } = ctx;
	const { order, providerEventId, recoveredFromCanceled, settlementAudit } =
		params;
	await writeAuditLog({
		action: "billing.order.paid",
		details: {
			amountMinor: order.amountMinor,
			credits: order.credits,
			currency: order.currency,
			organizationMissing: !order.organizationId,
			packSlug: order.packSlug,
			provider: order.provider,
			providerEventId,
			recoveredFromCanceled,
			walletEntryId: order.walletEntryId,
		},
		entityId: order.id,
		entityType: "billing_order",
		organizationId: order.organizationId,
		userId: order.actorId,
	});
	if (settlementAudit) {
		await writeAuditLog({
			action: settlementAudit.action,
			details: {
				clawedBackCredits: settlementAudit.clawedBack,
				deltaCredits: settlementAudit.deltaCredits,
				orderStatus: order.status,
				provider: order.provider,
				providerEventId,
				shortfallCredits: settlementAudit.shortfall,
			},
			entityId: order.id,
			entityType: "billing_order",
			organizationId: order.organizationId,
			userId: null,
		});
	}
	if (order.status === "paid" || order.status === "partially_refunded") {
		await notifyPurchaseIfPossible(ctx, order);
	}
}

interface FulfillOrderInput {
	amountTotalMinor?: number | null;
	currency?: string | null;
	expectedProvider: BillingProviderName;
	orderId?: string;
	organizationId?: string;
	paymentIntentId?: string | null;
	providerEventId: string;
	providerSessionId?: string;
	settlement?: InitialSettlementInput;
}

interface FulfillmentOutcome {
	applied: boolean;
	integrityMismatch: string | null;
	order: BillingOrderRow | null;
	recoveredFromCanceled: boolean;
	settlementAudit: SettlementAuditInfo | null;
}

function unappliedFulfillment(
	order: BillingOrderRow | null,
	integrityMismatch: string | null
): FulfillmentOutcome {
	return {
		applied: false,
		integrityMismatch,
		order,
		recoveredFromCanceled: false,
		settlementAudit: null,
	};
}

async function fulfillOrderInTransaction(
	tx: WalletTx,
	params: FulfillOrderInput,
	activeProvider: BillingProvider | undefined,
	isMockProvider: boolean,
	onWalletCredit: (order: BillingOrderRow | null) => void
): Promise<FulfillmentOutcome> {
	const order = await findOrderForUpdate(tx, {
		expectedProvider: params.expectedProvider,
		orderId: params.orderId,
		providerSessionId: params.providerSessionId,
	});
	const canRecoverCanceled =
		order?.status === "canceled" &&
		!isMockProvider &&
		Boolean(activeProvider?.supportsAsyncFulfillment);
	if (!(order && (order.status === "pending" || canRecoverCanceled))) {
		return unappliedFulfillment(order ?? null, null);
	}
	if (
		shouldDeferUnrecordedSession({
			activeProvider,
			isMockProvider,
			order,
			providerSessionId: params.providerSessionId,
		})
	) {
		throw new AppError(
			"Checkout session is still being recorded",
			503,
			"BILLING_SESSION_PENDING"
		);
	}
	const mismatch = isMockProvider
		? null
		: checkBaselineFulfillmentIntegrity(order, params);
	if (mismatch) {
		return unappliedFulfillment(order ?? null, mismatch);
	}

	onWalletCredit(order);
	const walletEntryId = await creditOrderWalletIfPresent(tx, order);
	onWalletCredit(null);
	const settled = await applyInitialSettlementInTx(
		tx,
		order,
		params.settlement
	);
	const [updated] = await tx
		.update(billingOrder)
		.set({
			clawedBackCredits: settled.clawedBackCredits,
			paidAt: new Date(),
			providerPaymentIntentId:
				params.paymentIntentId ?? order.providerPaymentIntentId,
			refundedCredits: settled.refundedCredits,
			status: settled.status,
			unrecoveredShortfallCredits: settled.unrecoveredShortfallCredits,
			walletEntryId,
		})
		.where(eq(billingOrder.id, order.id))
		.returning();
	if (!updated) {
		throw new AppError("Failed to update fulfilled billing order", 500);
	}

	return {
		applied: true,
		integrityMismatch: null,
		order: updated,
		recoveredFromCanceled: canRecoverCanceled,
		settlementAudit: settled.settlementAudit,
	} as const;
}

async function auditFulfillmentOutcome(
	ctx: BillingServiceContext,
	params: FulfillOrderInput,
	outcome: FulfillmentOutcome
) {
	const { writeAuditLog } = ctx;
	if (outcome.integrityMismatch && outcome.order) {
		const { order } = outcome;
		await writeAuditLog({
			action: "billing.order.integrity_mismatch",
			details: {
				expectedAmountMinor: order.amountMinor,
				expectedCurrency: order.currency,
				expectedSessionId: order.providerSessionId,
				mismatchReason: outcome.integrityMismatch,
				provider: order.provider,
				providerEventId: params.providerEventId,
				receivedAmountMinor: params.amountTotalMinor ?? null,
				receivedCurrency: params.currency ?? null,
				receivedSessionId: params.providerSessionId ?? null,
			},
			entityId: order.id,
			entityType: "billing_order",
			organizationId: order.organizationId,
			userId: null,
		});
		return;
	}

	if (outcome.applied && outcome.order) {
		await recordFulfilledOrderEvents(ctx, {
			order: outcome.order,
			providerEventId: params.providerEventId,
			recoveredFromCanceled: outcome.recoveredFromCanceled,
			settlementAudit: outcome.settlementAudit,
		});
	}
}

async function fulfillOrder(
	ctx: BillingServiceContext,
	params: FulfillOrderInput
) {
	const { database, registry, writeAuditLog } = ctx;
	const activeProvider = registry.get(params.expectedProvider);
	const isMockProvider =
		Boolean(activeProvider?.isMock) || params.expectedProvider === "mock";

	let walletLimitOrder: BillingOrderRow | null = null;
	let outcome: FulfillmentOutcome;

	try {
		outcome = await database.transaction((tx) =>
			fulfillOrderInTransaction(
				tx,
				params,
				activeProvider,
				isMockProvider,
				(order) => {
					walletLimitOrder = order;
				}
			)
		);
	} catch (error) {
		if (error instanceof ConflictError && walletLimitOrder) {
			const overflowOrder = walletLimitOrder as BillingOrderRow;
			await writeAuditLog({
				action: "billing.order.wallet_limit_exceeded",
				details: {
					credits: overflowOrder.credits,
					provider: overflowOrder.provider,
					providerEventId: params.providerEventId,
				},
				entityId: overflowOrder.id,
				entityType: "billing_order",
				organizationId: overflowOrder.organizationId,
				userId: null,
			});
		}
		throw error;
	}

	await auditFulfillmentOutcome(ctx, params, outcome);
	return outcome;
}

async function attachReceiptUrl(
	ctx: BillingServiceContext,
	params: {
		expectedProvider: BillingProviderName;
		orderId?: string;
		paymentIntentId?: string | null;
		receiptUrl: string | null;
	}
) {
	const { database } = ctx;
	const safeReceiptUrl = parseSafeHttpsUrl(params.receiptUrl);
	if (!safeReceiptUrl) {
		return { applied: false };
	}
	return await database.transaction(async (tx) => {
		const order = await findOrderForUpdate(tx, {
			expectedProvider: params.expectedProvider,
			orderId: params.orderId,
			paymentIntentId: params.paymentIntentId,
		});
		if (
			!order ||
			order.status === "canceled" ||
			order.providerReceiptUrl === safeReceiptUrl
		) {
			return { applied: false };
		}
		if (
			params.paymentIntentId &&
			order.providerPaymentIntentId &&
			order.providerPaymentIntentId !== params.paymentIntentId
		) {
			return { applied: false };
		}
		await tx
			.update(billingOrder)
			.set({ providerReceiptUrl: safeReceiptUrl })
			.where(eq(billingOrder.id, order.id));
		return { applied: true };
	});
}

async function cancelPendingOrder(
	ctx: BillingServiceContext,
	params: {
		expectedProvider: BillingProviderName;
		orderId?: string;
		providerSessionId?: string;
	}
) {
	const { database } = ctx;
	return await database.transaction(async (tx) => {
		const order = await findOrderForUpdate(tx, {
			expectedProvider: params.expectedProvider,
			orderId: params.orderId,
			providerSessionId: params.providerSessionId,
		});
		if (order?.status !== "pending") {
			return { applied: false, order };
		}
		if (
			params.providerSessionId &&
			order.providerSessionId &&
			order.providerSessionId !== params.providerSessionId
		) {
			return { applied: false, order };
		}
		const [updated] = await tx
			.update(billingOrder)
			.set({ status: "canceled" })
			.where(eq(billingOrder.id, order.id))
			.returning();
		if (!updated) {
			throw new AppError("Failed to cancel pending billing order", 500);
		}
		return { applied: true, order: updated };
	});
}

async function reconcilePaidOrderSession(
	ctx: BillingServiceContext,
	params: {
		activeProvider: BillingProvider;
		order: BillingOrderRow;
		providerSessionId: string;
		session: BillingCheckoutSessionSnapshot;
	}
): Promise<boolean> {
	const { writeAuditLog } = ctx;
	const { activeProvider, order, providerSessionId, session } = params;
	const providerEventId = `sync:${providerSessionId}`;
	if (session.orderId && session.orderId !== order.id) {
		await writeAuditLog({
			action: "billing.order.integrity_mismatch",
			details: {
				expectedOrderId: order.id,
				expectedSessionId: providerSessionId,
				mismatchReason: "order_id_mismatch",
				provider: order.provider,
				providerEventId,
				receivedOrderId: session.orderId,
			},
			entityId: order.id,
			entityType: "billing_order",
			organizationId: order.organizationId,
			userId: null,
		});
		return false;
	}
	const outcome = await fulfillOrder(ctx, {
		amountTotalMinor: session.amountTotalMinor ?? null,
		currency: session.currency ?? null,
		expectedProvider: activeProvider.name,
		orderId: order.id,
		organizationId: session.organizationId ?? order.organizationId ?? undefined,
		paymentIntentId: session.paymentIntentId ?? null,
		providerEventId,
		providerSessionId,
		settlement: {
			amountMinor:
				session.chargeAmountMinor ?? session.amountTotalMinor ?? null,
			amountRefundedMinor: session.amountRefundedMinor ?? null,
			disputed: session.disputed,
			refunded: session.refunded,
		},
	});
	if (
		!outcome.integrityMismatch &&
		session.receiptUrl &&
		outcome.order &&
		outcome.order.status !== "canceled"
	) {
		await attachReceiptUrl(ctx, {
			expectedProvider: activeProvider.name,
			orderId: order.id,
			paymentIntentId: session.paymentIntentId ?? null,
			receiptUrl: session.receiptUrl,
		});
	}
	return true;
}

async function reconcilePendingOrderFromSession(
	ctx: BillingServiceContext,
	params: {
		activeProvider: BillingProvider;
		order: BillingOrderRow;
		session: BillingCheckoutSessionSnapshot;
	}
): Promise<boolean> {
	const { activeProvider, order, session } = params;
	if (!order.providerSessionId) {
		return false;
	}
	if (isPaidSessionSnapshot(session)) {
		return await reconcilePaidOrderSession(ctx, {
			activeProvider,
			order,
			providerSessionId: order.providerSessionId,
			session,
		});
	}
	if (session.status === "expired") {
		await cancelPendingOrder(ctx, {
			expectedProvider: activeProvider.name,
			orderId: order.id,
			providerSessionId: order.providerSessionId,
		});
		return true;
	}
	return false;
}

export function createOrderSettlement(ctx: BillingServiceContext) {
	const { applyRefundOrDispute } = createRefundOperations(ctx);
	return {
		applyRefundOrDispute,
		attachReceiptUrl: attachReceiptUrl.bind(null, ctx),
		cancelPendingOrder: cancelPendingOrder.bind(null, ctx),
		fulfillOrder: fulfillOrder.bind(null, ctx),
		reconcilePendingOrderFromSession: reconcilePendingOrderFromSession.bind(
			null,
			ctx
		),
	};
}

export type OrderSettlement = ReturnType<typeof createOrderSettlement>;
