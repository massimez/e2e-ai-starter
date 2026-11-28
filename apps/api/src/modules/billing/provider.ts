import type { BillingProviderName } from "@workspace/db/schema";

export interface BillingCheckoutInput {
	actorEmail?: string | null;
	amountMinor: number;
	cancelUrl: string;
	credits: number;
	currency: string;
	orderId: string;
	organizationId: string;
	packDescription: string;
	packId: string;
	packName: string;
	providerPriceId?: string | null;
	successUrl: string;
}

export interface BillingOrderIntegritySnapshot {
	amountMinor: number;
	currency: string;
	id: string;
	organizationId: string | null;
	providerSessionId: string | null;
}

export interface CheckoutCompletedWebhookEvent {
	amountTotalMinor: number | null;
	currency: string | null;
	orderId?: string;
	organizationId?: string;
	paymentIntentId?: string | null;
	providerEventId: string;
	providerSessionId: string;
	type: "checkout.completed";
}

export type NormalizedBillingWebhookEvent =
	| CheckoutCompletedWebhookEvent
	| {
			orderId?: string;
			providerEventId: string;
			providerSessionId: string;
			type: "checkout.expired";
	  }
	| {
			orderId?: string;
			paymentIntentId?: string | null;
			providerEventId: string;
			receiptUrl: string | null;
			type: "charge.succeeded";
	  }
	| {
			amountMinor: number;
			amountRefundedMinor: number;
			orderId?: string;
			paymentIntentId?: string | null;
			providerEventId: string;
			receiptUrl?: string | null;
			type: "charge.refunded";
	  }
	| {
			orderId?: string;
			paymentIntentId?: string | null;
			providerEventId: string;
			type: "charge.disputed";
	  }
	| {
			providerEventId: string;
			type: "ignored";
	  };

export interface BillingCheckoutSessionSnapshot {
	amountRefundedMinor?: number | null;
	amountTotalMinor?: number | null;
	chargeAmountMinor?: number | null;
	checkoutUrl: string | null;
	currency?: string | null;
	disputed?: boolean;
	orderId?: string;
	organizationId?: string;
	paymentIntentId?: string | null;
	paymentStatus?: string;
	receiptUrl?: string | null;
	refunded?: boolean;
	status: string;
}

/**
 * Payment provider adapter contract.
 * To add another gateway (e.g. YooKassa for RUB), implement this interface
 * in `providers/<name>.ts` and register it in `providers/index.ts`.
 */
export interface BillingProvider {
	/** Allowed HTTPS hostnames for hosted checkout redirects (empty for same-origin mock). */
	readonly allowedCheckoutHosts: readonly string[];
	createCheckoutSession: (input: BillingCheckoutInput) => Promise<{
		checkoutUrl: string;
		providerSessionId: string;
	}>;
	/** Marks dev/test-only mock providers (disables external webhooks and enables mock actions). */
	readonly isMock?: boolean;
	/** Human-friendly label shown in the workspace checkout UI when multiple providers exist. */
	readonly label: string;
	readonly name: BillingProviderName;
	retrieveCheckoutSession?: (
		providerSessionId: string
	) => Promise<BillingCheckoutSessionSnapshot>;
	/**
	 * Lowercase 3-letter ISO currency codes supported by this provider, or `"*"` for any currency.
	 */
	readonly supportedCurrencies: readonly string[] | "*";
	/**
	 * When true, refunds/disputes arriving before checkout fulfillment return a retryable 503.
	 */
	readonly supportsAsyncFulfillment?: boolean;
	verifyWebhook: (params: {
		headers: Headers;
		rawBody: string;
	}) => NormalizedBillingWebhookEvent;
}

export function providerSupportsCurrency(
	provider: BillingProvider,
	currency: string
): boolean {
	if (provider.supportedCurrencies === "*") {
		return true;
	}
	return provider.supportedCurrencies.includes(currency.toLowerCase());
}

/**
 * Baseline integrity check enforced for all non-mock providers before crediting a wallet.
 */
export function checkBaselineFulfillmentIntegrity(
	order: BillingOrderIntegritySnapshot,
	event: {
		amountTotalMinor?: number | null;
		currency?: string | null;
		orderId?: string;
		organizationId?: string;
		providerSessionId?: string;
	}
): string | null {
	if (
		event.providerSessionId &&
		order.providerSessionId !== event.providerSessionId
	) {
		return "provider_session_mismatch";
	}
	if (event.orderId && order.id !== event.orderId) {
		return "order_id_mismatch";
	}
	if (
		event.organizationId &&
		order.organizationId &&
		order.organizationId !== event.organizationId
	) {
		return "organization_mismatch";
	}
	if (
		event.amountTotalMinor === undefined ||
		event.amountTotalMinor === null ||
		event.amountTotalMinor !== order.amountMinor
	) {
		return "amount_mismatch";
	}
	if (!event.currency || event.currency.toLowerCase() !== order.currency) {
		return "currency_mismatch";
	}
	return null;
}

export function parseSafeHttpsUrl(
	raw: unknown,
	allowedHostnames?: readonly string[]
): string | null {
	if (typeof raw !== "string" || raw.trim().length === 0) {
		return null;
	}
	try {
		const parsed = new URL(raw.trim());
		if (parsed.protocol !== "https:") {
			return null;
		}
		if (
			allowedHostnames !== undefined &&
			(parsed.username ||
				parsed.password ||
				parsed.port ||
				allowedHostnames.length === 0 ||
				!allowedHostnames.includes(parsed.hostname))
		) {
			return null;
		}
		return parsed.toString();
	} catch {
		return null;
	}
}

export function createBillingProviderRegistry(
	providers: readonly BillingProvider[]
): ReadonlyMap<string, BillingProvider> {
	const registry = new Map<string, BillingProvider>();
	for (const provider of providers) {
		registry.set(provider.name.toLowerCase(), provider);
	}
	return registry;
}
