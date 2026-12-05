import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { AppError, ValidationError } from "../../../lib/errors";
import {
	type BillingProvider,
	type NormalizedBillingWebhookEvent,
	parseSafeHttpsUrl,
} from "../provider";

const STRIPE_API_BASE_URL = "https://api.stripe.com/v1";
const STRIPE_CHECKOUT_HOSTS = ["checkout.stripe.com"] as const;
const STRIPE_RECEIPT_HOSTS = ["pay.stripe.com"] as const;
const STRIPE_SIGNATURE_TOLERANCE_SECONDS = 300;
const SHA256_HEX_REGEX = /^[0-9a-f]{64}$/iu;
const uuidSchema = z.uuid();

export function computeStripeSignatureHeader(
	rawBody: string,
	webhookSecret: string,
	timestampSeconds = Math.floor(Date.now() / 1000)
): string {
	const digest = createHmac("sha256", webhookSecret)
		.update(`${timestampSeconds}.${rawBody}`, "utf8")
		.digest("hex");
	return `t=${timestampSeconds},v1=${digest}`;
}

function parseStripeSignatureHeader(header: string): {
	signatures: string[];
	timestamp: number | null;
} {
	let timestamp: number | null = null;
	const signatures: string[] = [];

	for (const part of header.split(",")) {
		const trimmed = part.trim();
		const eqIndex = trimmed.indexOf("=");
		if (eqIndex <= 0) {
			continue;
		}
		const key = trimmed.slice(0, eqIndex);
		const value = trimmed.slice(eqIndex + 1);
		if (!value) {
			continue;
		}
		if (key === "t") {
			const parsed = Number(value);
			if (Number.isInteger(parsed) && parsed > 0) {
				timestamp = parsed;
			}
		} else if (key === "v1" && SHA256_HEX_REGEX.test(value)) {
			signatures.push(value.toLowerCase());
		}
	}

	return { signatures, timestamp };
}

export function verifyStripeWebhookSignature(params: {
	nowSeconds?: number;
	rawBody: string;
	signatureHeader: string | undefined;
	toleranceSeconds?: number;
	webhookSecret: string;
}): boolean {
	const header = params.signatureHeader?.trim();
	if (!(params.webhookSecret && header)) {
		return false;
	}

	const { signatures, timestamp } = parseStripeSignatureHeader(header);
	if (timestamp === null || signatures.length === 0) {
		return false;
	}

	const nowSeconds = params.nowSeconds ?? Math.floor(Date.now() / 1000);
	const tolerance =
		params.toleranceSeconds ?? STRIPE_SIGNATURE_TOLERANCE_SECONDS;
	if (Math.abs(nowSeconds - timestamp) > tolerance) {
		return false;
	}

	const expected = createHmac("sha256", params.webhookSecret)
		.update(`${timestamp}.${params.rawBody}`, "utf8")
		.digest();

	return signatures.some((candidate) => {
		const actual = Buffer.from(candidate, "hex");
		return (
			actual.length === expected.length && timingSafeEqual(actual, expected)
		);
	});
}

function asRecord(value: unknown): Record<string, unknown> {
	return value && typeof value === "object"
		? (value as Record<string, unknown>)
		: {};
}

function asString(value: unknown): string | undefined {
	return typeof value === "string" && value.length > 0 ? value : undefined;
}

function asUuid(value: unknown): string | undefined {
	const str = asString(value);
	if (!str) {
		return undefined;
	}
	const parsed = uuidSchema.safeParse(str);
	return parsed.success ? parsed.data.toLowerCase() : undefined;
}

function asNonNegativeInt(value: unknown): number | null {
	return typeof value === "number" && Number.isInteger(value) && value >= 0
		? value
		: null;
}

function extractPaymentIntentId(value: unknown): string | null {
	if (typeof value === "string" && value.length > 0) {
		return value;
	}
	return asString(asRecord(value).id) ?? null;
}

function parseStripeCheckoutEvent(params: {
	eventType: string;
	obj: Record<string, unknown>;
	orderId: string | undefined;
	organizationId: string | undefined;
	providerEventId: string;
}): NormalizedBillingWebhookEvent | null {
	const { eventType, obj, orderId, organizationId, providerEventId } = params;

	if (
		eventType === "checkout.session.completed" ||
		eventType === "checkout.session.async_payment_succeeded"
	) {
		const providerSessionId = asString(obj.id);
		const paymentStatus = asString(obj.payment_status);
		const mode = asString(obj.mode);
		if (
			!providerSessionId ||
			paymentStatus !== "paid" ||
			(mode !== undefined && mode !== "payment")
		) {
			return { providerEventId, type: "ignored" };
		}
		return {
			amountTotalMinor: asNonNegativeInt(obj.amount_total),
			currency: asString(obj.currency)?.toLowerCase() ?? null,
			orderId,
			organizationId,
			paymentIntentId: extractPaymentIntentId(obj.payment_intent),
			providerEventId,
			providerSessionId,
			type: "checkout.completed",
		};
	}

	if (
		eventType === "checkout.session.expired" ||
		eventType === "checkout.session.async_payment_failed"
	) {
		const providerSessionId = asString(obj.id);
		if (!providerSessionId) {
			return { providerEventId, type: "ignored" };
		}
		return {
			orderId,
			providerEventId,
			providerSessionId,
			type: "checkout.expired",
		};
	}

	return null;
}

function parseStripeChargeEvent(params: {
	eventType: string;
	obj: Record<string, unknown>;
	orderId: string | undefined;
	providerEventId: string;
}): NormalizedBillingWebhookEvent {
	const { eventType, obj, orderId, providerEventId } = params;

	if (eventType === "charge.succeeded") {
		const receiptUrl = parseSafeHttpsUrl(obj.receipt_url, STRIPE_RECEIPT_HOSTS);
		if (!receiptUrl) {
			return { providerEventId, type: "ignored" };
		}
		return {
			orderId,
			paymentIntentId: extractPaymentIntentId(obj.payment_intent),
			providerEventId,
			receiptUrl,
			type: "charge.succeeded",
		};
	}

	if (eventType === "charge.refunded") {
		const amountMinor = asNonNegativeInt(obj.amount) ?? 0;
		const amountRefundedMinor = asNonNegativeInt(obj.amount_refunded) ?? 0;
		if (amountMinor <= 0 || amountRefundedMinor <= 0) {
			return { providerEventId, type: "ignored" };
		}
		return {
			amountMinor,
			amountRefundedMinor,
			orderId,
			paymentIntentId: extractPaymentIntentId(obj.payment_intent),
			providerEventId,
			receiptUrl: parseSafeHttpsUrl(obj.receipt_url, STRIPE_RECEIPT_HOSTS),
			type: "charge.refunded",
		};
	}

	if (eventType === "charge.dispute.created") {
		return {
			orderId,
			paymentIntentId: extractPaymentIntentId(obj.payment_intent),
			providerEventId,
			type: "charge.disputed",
		};
	}

	return { providerEventId, type: "ignored" };
}

function parseStripeWebhookPayload(
	rawBody: string
): NormalizedBillingWebhookEvent {
	let parsed: unknown;
	try {
		parsed = JSON.parse(rawBody);
	} catch (error) {
		throw new ValidationError("Invalid Stripe webhook JSON payload", {
			cause: error,
		});
	}

	const event = asRecord(parsed);
	const providerEventId = asString(event.id);
	const eventType = asString(event.type);
	if (!(providerEventId && eventType)) {
		throw new ValidationError("Invalid Stripe webhook event envelope");
	}

	const obj = asRecord(asRecord(event.data).object);
	const metadata = asRecord(obj.metadata);
	// Never fall back to user-injectable client_reference_id (Payment Links allow arbitrary values).
	const orderId = asUuid(metadata.orderId);
	const organizationId = asString(metadata.organizationId);

	return (
		parseStripeCheckoutEvent({
			eventType,
			obj,
			orderId,
			organizationId,
			providerEventId,
		}) ??
		parseStripeChargeEvent({
			eventType,
			obj,
			orderId,
			providerEventId,
		})
	);
}

interface StripeBillingProviderOptions {
	fetchImpl?: (
		input: string | URL | Request,
		init?: RequestInit
	) => Promise<Response>;
	secretKey: string;
	supportedCurrencies?: readonly string[];
	webhookSecret: string;
}

function createStripeRequester(options: StripeBillingProviderOptions) {
	const fetchFn = options.fetchImpl ?? fetch;
	return async function stripeRequest(
		path: string,
		init: RequestInit
	): Promise<Record<string, unknown>> {
		let response: Response;
		try {
			response = await fetchFn(`${STRIPE_API_BASE_URL}${path}`, {
				...init,
				headers: {
					Authorization: `Bearer ${options.secretKey}`,
					...init.headers,
				},
				signal: AbortSignal.timeout(15_000),
			});
		} catch (error) {
			throw new AppError("Stripe Checkout request failed or timed out", {
				cause: error,
				code: "BILLING_PROVIDER_ERROR",
				statusCode: 502,
			});
		}

		let payload: Record<string, unknown> = {};
		try {
			payload = asRecord(await response.json());
		} catch {
			payload = {};
		}

		if (!response.ok) {
			const stripeError = asRecord(payload.error);
			const message =
				asString(stripeError.message) ??
				`Stripe request failed with status ${response.status}`;
			throw new AppError(message, 502, "BILLING_PROVIDER_ERROR");
		}
		return payload;
	};
}

function buildStripeCheckoutForm(
	input: Parameters<BillingProvider["createCheckoutSession"]>[0]
) {
	const form = new URLSearchParams();
	form.set("mode", "payment");
	form.set("success_url", input.successUrl);
	form.set("cancel_url", input.cancelUrl);
	form.set("client_reference_id", input.orderId);
	form.set("metadata[orderId]", input.orderId);
	form.set("metadata[organizationId]", input.organizationId);
	form.set("metadata[packId]", input.packId);
	form.set("payment_intent_data[metadata][orderId]", input.orderId);
	form.set(
		"payment_intent_data[metadata][organizationId]",
		input.organizationId
	);
	form.set("line_items[0][quantity]", "1");

	if (input.actorEmail) {
		form.set("customer_email", input.actorEmail);
	}

	if (input.providerPriceId) {
		form.set("line_items[0][price]", input.providerPriceId);
	} else {
		form.set("line_items[0][price_data][currency]", input.currency);
		form.set(
			"line_items[0][price_data][unit_amount]",
			String(input.amountMinor)
		);
		form.set(
			"line_items[0][price_data][product_data][name]",
			`${input.packName} (${input.credits.toLocaleString("en-US")} credits)`
		);
		if (input.packDescription) {
			form.set(
				"line_items[0][price_data][product_data][description]",
				input.packDescription
			);
		}
	}
	return form;
}

async function createStripeCheckoutSession(
	stripeRequest: ReturnType<typeof createStripeRequester>,
	input: Parameters<BillingProvider["createCheckoutSession"]>[0]
) {
	const form = buildStripeCheckoutForm(input);

	const payload = await stripeRequest("/checkout/sessions", {
		body: form.toString(),
		headers: {
			"Content-Type": "application/x-www-form-urlencoded",
			"Idempotency-Key": `checkout:${input.orderId}`,
		},
		method: "POST",
	});

	const providerSessionId = asString(payload.id);
	const checkoutUrl = parseSafeHttpsUrl(payload.url, STRIPE_CHECKOUT_HOSTS);
	if (!(providerSessionId && checkoutUrl)) {
		throw new AppError(
			"Stripe Checkout returned an invalid session response",
			502,
			"BILLING_PROVIDER_ERROR"
		);
	}

	const sessionAmount = asNonNegativeInt(payload.amount_total);
	const sessionCurrency = asString(payload.currency)?.toLowerCase();
	if (
		(sessionAmount !== null && sessionAmount !== input.amountMinor) ||
		(sessionCurrency !== undefined && sessionCurrency !== input.currency)
	) {
		try {
			await stripeRequest(
				`/checkout/sessions/${encodeURIComponent(providerSessionId)}/expire`,
				{ method: "POST" }
			);
		} catch {
			// Best-effort expire before rejecting mismatched Stripe Price configuration.
		}
		throw new AppError(
			"Configured Stripe Price does not match this credit pack's amount or currency",
			502,
			"BILLING_PROVIDER_ERROR"
		);
	}

	return { checkoutUrl, providerSessionId };
}

async function retrieveStripeCheckoutSession(
	stripeRequest: ReturnType<typeof createStripeRequester>,
	providerSessionId: string
) {
	const payload = await stripeRequest(
		`/checkout/sessions/${encodeURIComponent(providerSessionId)}?expand[]=payment_intent.latest_charge`,
		{ method: "GET" }
	);
	const metadata = asRecord(payload.metadata);
	const mode = asString(payload.mode);
	const rawStatus = asString(payload.status) ?? "unknown";
	const rawPaymentStatus = asString(payload.payment_status);
	const expandedPi = asRecord(payload.payment_intent);
	const latestCharge = asRecord(expandedPi.latest_charge);
	const chargeAmountMinor = asNonNegativeInt(latestCharge.amount);
	const amountRefundedMinor = asNonNegativeInt(latestCharge.amount_refunded);
	return {
		amountRefundedMinor,
		amountTotalMinor: asNonNegativeInt(payload.amount_total),
		chargeAmountMinor,
		checkoutUrl: parseSafeHttpsUrl(payload.url, STRIPE_CHECKOUT_HOSTS),
		currency: asString(payload.currency)?.toLowerCase() ?? null,
		disputed: latestCharge.disputed === true,
		orderId: asUuid(metadata.orderId),
		organizationId: asString(metadata.organizationId),
		paymentIntentId: extractPaymentIntentId(payload.payment_intent),
		paymentStatus:
			mode !== undefined && mode !== "payment" ? undefined : rawPaymentStatus,
		receiptUrl: parseSafeHttpsUrl(
			latestCharge.receipt_url,
			STRIPE_RECEIPT_HOSTS
		),
		refunded: latestCharge.refunded === true,
		status: rawStatus,
	};
}

export function createStripeBillingProvider(
	options: StripeBillingProviderOptions
): BillingProvider {
	const stripeRequest = createStripeRequester(options);
	const supportedCurrencies = (
		options.supportedCurrencies ?? ["usd", "eur"]
	).map((currency) => currency.toLowerCase());

	return {
		allowedCheckoutHosts: STRIPE_CHECKOUT_HOSTS,
		createCheckoutSession: createStripeCheckoutSession.bind(
			null,
			stripeRequest
		),
		label: "Card (Stripe)",
		name: "stripe",
		retrieveCheckoutSession: retrieveStripeCheckoutSession.bind(
			null,
			stripeRequest
		),
		supportedCurrencies,
		supportsAsyncFulfillment: true,
		verifyWebhook(params) {
			const valid = verifyStripeWebhookSignature({
				rawBody: params.rawBody,
				signatureHeader: params.headers.get("stripe-signature") ?? undefined,
				webhookSecret: options.webhookSecret,
			});
			if (!valid) {
				throw new ValidationError("Invalid Stripe webhook signature");
			}
			return parseStripeWebhookPayload(params.rawBody);
		},
	};
}
