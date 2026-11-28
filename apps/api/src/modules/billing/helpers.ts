import type { Database } from "@workspace/db";
import {
	type BillingOrderRow,
	type BillingOrderStatus,
	type BillingPackPriceRow,
	type BillingPackRow,
	type BillingProviderName,
	billingOrder,
	billingPackPrice,
} from "@workspace/db/schema";
import type { NotificationJobData } from "@workspace/shared/queues";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { AuditLogWriter } from "../../lib/audit";
import {
	AppError,
	ConflictError,
	isPgErrorCode,
	ValidationError,
} from "../../lib/errors";
import type { WalletTx } from "../wallet/service";
import {
	type BillingCheckoutSessionSnapshot,
	type BillingProvider,
	parseSafeHttpsUrl,
	providerSupportsCurrency,
} from "./provider";
import type { CreateBillingPackBody } from "./schema";

export const PENDING_ORDER_DISPUTE_WINDOW_MS = 15 * 60 * 1000;
const uuidSchema = z.uuid();

export interface BillingServiceContext {
	appOrigin: string;
	catalogProviders: Array<{
		checkoutHosts: string[];
		isMock: boolean;
		label: string;
		name: BillingProviderName;
		supportedCurrencies: string[] | "*";
	}>;
	database: Database;
	hasMockProvider: boolean;
	notify: (data: NotificationJobData) => Promise<unknown>;
	providers: readonly BillingProvider[];
	registry: ReadonlyMap<string, BillingProvider>;
	writeAuditLog: AuditLogWriter;
}

export const TENANT_ORDER_COLUMNS = {
	amountMinor: billingOrder.amountMinor,
	clawedBackCredits: billingOrder.clawedBackCredits,
	createdAt: billingOrder.createdAt,
	credits: billingOrder.credits,
	currency: billingOrder.currency,
	id: billingOrder.id,
	packName: billingOrder.packName,
	packSlug: billingOrder.packSlug,
	paidAt: billingOrder.paidAt,
	provider: billingOrder.provider,
	providerReceiptUrl: billingOrder.providerReceiptUrl,
	refundedCredits: billingOrder.refundedCredits,
	status: billingOrder.status,
	unrecoveredShortfallCredits: billingOrder.unrecoveredShortfallCredits,
} as const;

export function toTenantOrder(order: BillingOrderRow) {
	return {
		amountMinor: order.amountMinor,
		clawedBackCredits: order.clawedBackCredits,
		createdAt: order.createdAt,
		credits: order.credits,
		currency: order.currency,
		id: order.id,
		packName: order.packName,
		packSlug: order.packSlug,
		paidAt: order.paidAt,
		provider: order.provider,
		providerReceiptUrl: order.providerReceiptUrl,
		refundedCredits: order.refundedCredits,
		status: order.status,
		unrecoveredShortfallCredits: order.unrecoveredShortfallCredits,
	};
}

export function pickTenantOrder(order: BillingOrderRow | null) {
	return order ? toTenantOrder(order) : null;
}

export function resolveTargetRefundedCredits(params: {
	amountMinor?: number;
	amountRefundedMinor?: number;
	mode: "dispute" | "refund";
	orderCredits: number;
	previousRefundedCredits: number;
}): number {
	let target = params.orderCredits;
	if (
		params.mode === "refund" &&
		params.amountMinor &&
		params.amountRefundedMinor !== undefined &&
		params.amountRefundedMinor < params.amountMinor
	) {
		const numerator =
			BigInt(params.amountRefundedMinor) * BigInt(params.orderCredits) +
			BigInt(params.amountMinor) -
			1n;
		const exactCeil = Number(numerator / BigInt(params.amountMinor));
		target = Math.min(params.orderCredits, Math.max(1, exactCeil));
	}
	return Math.max(params.previousRefundedCredits, target);
}

export function resolvePostRefundStatus(
	mode: "dispute" | "refund",
	currentStatus: BillingOrderStatus,
	targetRefundedCredits: number,
	orderCredits: number
): "disputed" | "partially_refunded" | "refunded" {
	if (mode === "dispute" || currentStatus === "disputed") {
		return "disputed";
	}
	return targetRefundedCredits >= orderCredits
		? "refunded"
		: "partially_refunded";
}

export function isPaidSessionSnapshot(
	session: BillingCheckoutSessionSnapshot
): boolean {
	return (
		session.status === "paid" ||
		(session.status === "complete" && session.paymentStatus === "paid")
	);
}

export function validateProviderCheckoutUrl(
	activeProvider: BillingProvider,
	checkoutUrl: string
): string {
	if (activeProvider.isMock) {
		return checkoutUrl;
	}
	const safeUrl = parseSafeHttpsUrl(
		checkoutUrl,
		activeProvider.allowedCheckoutHosts
	);
	if (!safeUrl) {
		throw new AppError(
			"Billing provider returned an untrusted checkout URL",
			502,
			"BILLING_PROVIDER_ERROR"
		);
	}
	return safeUrl;
}

export async function findOrderForUpdate(
	tx: WalletTx,
	lookup: {
		expectedProvider: BillingProviderName;
		orderId?: string;
		paymentIntentId?: string | null;
		providerSessionId?: string;
	}
) {
	const providerFilter = eq(billingOrder.provider, lookup.expectedProvider);

	if (lookup.providerSessionId) {
		const [bySession] = await tx
			.select()
			.from(billingOrder)
			.where(
				and(
					providerFilter,
					eq(billingOrder.providerSessionId, lookup.providerSessionId)
				)
			)
			.for("update");
		if (bySession) {
			return bySession;
		}
	}

	if (lookup.orderId && uuidSchema.safeParse(lookup.orderId).success) {
		const [byId] = await tx
			.select()
			.from(billingOrder)
			.where(and(providerFilter, eq(billingOrder.id, lookup.orderId)))
			.for("update");
		if (byId) {
			return byId;
		}
	}

	if (lookup.paymentIntentId) {
		const [byIntent] = await tx
			.select()
			.from(billingOrder)
			.where(
				and(
					providerFilter,
					eq(billingOrder.providerPaymentIntentId, lookup.paymentIntentId)
				)
			)
			.for("update");
		if (byIntent) {
			return byIntent;
		}
	}

	return null;
}

export function groupPricesByPackId(
	priceRows: readonly BillingPackPriceRow[]
): Map<string, BillingPackPriceRow[]> {
	const grouped = new Map<string, BillingPackPriceRow[]>();
	for (const row of priceRows) {
		const list = grouped.get(row.packId);
		if (list) {
			list.push(row);
		} else {
			grouped.set(row.packId, [row]);
		}
	}
	return grouped;
}

export function formatAdminPack(
	pack: BillingPackRow,
	prices: readonly BillingPackPriceRow[]
) {
	return {
		...pack,
		prices: [...prices]
			.sort((a, b) => a.currency.localeCompare(b.currency))
			.map((price) => ({
				amountMinor: price.amountMinor,
				currency: price.currency,
				id: price.id,
				providerPriceIds: price.providerPriceIds,
			})),
	};
}

export async function insertPackPricesInTx(
	tx: WalletTx,
	packId: string,
	prices: CreateBillingPackBody["prices"]
) {
	return await tx
		.insert(billingPackPrice)
		.values(
			prices.map((price) => ({
				amountMinor: price.amountMinor,
				currency: price.currency,
				packId,
				providerPriceIds: price.providerPriceIds,
			}))
		)
		.returning();
}

export function rethrowPackConflict(error: unknown): never {
	if (isPgErrorCode(error, "23505")) {
		throw new ConflictError(
			"A credit pack with this slug or duplicate currency already exists",
			{ cause: error }
		);
	}
	throw error;
}

export function selectCheckoutPriceAndProvider(params: {
	prices: readonly BillingPackPriceRow[];
	providers: readonly BillingProvider[];
	requestedCurrency?: string;
	requestedProvider?: string;
}): { price: BillingPackPriceRow; provider: BillingProvider } {
	const available = params.prices
		.map((price) => ({
			price,
			providers: params.providers.filter((provider) =>
				providerSupportsCurrency(provider, price.currency)
			),
		}))
		.filter((candidate) => candidate.providers.length > 0);

	if (available.length === 0) {
		throw new ValidationError(
			"This credit pack has no prices supported by the enabled payment providers"
		);
	}

	let [selectedEntry] = available;
	if (params.requestedCurrency) {
		selectedEntry = available.find(
			(item) => item.price.currency === params.requestedCurrency
		);
		if (!selectedEntry) {
			throw new ValidationError(
				`Currency "${params.requestedCurrency.toUpperCase()}" is not available for this credit pack`,
				"currency"
			);
		}
	} else if (available.length > 1) {
		throw new ValidationError(
			"Specify a currency when a credit pack has multiple currency options",
			"currency"
		);
	}

	if (!selectedEntry) {
		throw new ValidationError("No price option available for this credit pack");
	}

	let [activeProvider] = selectedEntry.providers;
	if (params.requestedProvider) {
		activeProvider = selectedEntry.providers.find(
			(provider) => provider.name === params.requestedProvider
		);
		if (!activeProvider) {
			throw new ValidationError(
				`Payment provider "${params.requestedProvider}" does not support ${selectedEntry.price.currency.toUpperCase()}`,
				"provider"
			);
		}
	} else if (selectedEntry.providers.length > 1) {
		throw new ValidationError(
			"Specify a payment provider when multiple providers support this currency",
			"provider"
		);
	}

	if (!activeProvider) {
		throw new ValidationError(
			"No enabled payment provider supports this currency"
		);
	}

	return { price: selectedEntry.price, provider: activeProvider };
}
