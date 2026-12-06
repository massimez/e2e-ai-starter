import { afterEach, describe, expect, mock, test } from "bun:test";
import { roleAllows } from "@workspace/shared/permissions";
import { parseCoreApiEnv } from "../../env";
import { ValidationError } from "../../lib/errors";
import { createSampleRubProvider } from "./billing-test-fixtures";
import {
	checkBaselineFulfillmentIntegrity,
	createBillingProviderRegistry,
	parseSafeHttpsUrl,
	providerSupportsCurrency,
} from "./provider";
import {
	computeStripeSignatureHeader,
	createMockBillingProvider,
	createStripeBillingProvider,
	verifyStripeWebhookSignature,
} from "./providers";
import {
	createBillingPackBodySchema,
	updateBillingPackBodySchema,
} from "./schema";
import {
	resolveTargetRefundedCredits,
	selectCheckoutPriceAndProvider,
} from "./service";

const VALID_PROD_ENV: Record<string, string> = {
	ADMIN_ORIGIN: "https://admin.example.com",
	BETTER_AUTH_SECRET: "production_secret_with_at_least_32_characters_total",
	BETTER_AUTH_URL: "https://api.example.com",
	CORS_ORIGIN: "https://app.example.com",
	DATABASE_SSL: "true",
	DATABASE_URL: "postgresql://user:pass@db.internal:5432/app",
	NODE_ENV: "production",
	REDIS_URL: "redis://redis.internal:6379/1",
	S3_ACCESS_KEY_ID: "prod-access-key",
	S3_SECRET_ACCESS_KEY: "prod-secret-key",
};

afterEach(() => mock.restore());

describe("billing RBAC, env guards, and multi-currency schemas", () => {
	test("grants billing:read and billing:manage only to owner and admin roles", () => {
		expect(roleAllows("owner", "billing", "read")).toBe(true);
		expect(roleAllows("owner", "billing", "manage")).toBe(true);
		expect(roleAllows("admin", "billing", "read")).toBe(true);
		expect(roleAllows("admin", "billing", "manage")).toBe(true);
		expect(roleAllows("member", "billing", "read")).toBe(false);
		expect(roleAllows("member", "billing", "manage")).toBe(false);
		expect(roleAllows("viewer", "billing", "read")).toBe(false);
		expect(roleAllows("viewer", "billing", "manage")).toBe(false);
	});

	test("parses BILLING_PROVIDERS, enforces prod guards, and validates Stripe currencies", () => {
		expect(
			parseCoreApiEnv({ NODE_ENV: "development" }).BILLING_ENABLED_PROVIDERS
		).toEqual([]);
		expect(
			parseCoreApiEnv({
				BILLING_PROVIDERS: "disabled",
				NODE_ENV: "development",
			}).BILLING_ENABLED_PROVIDERS
		).toEqual([]);
		expect(
			parseCoreApiEnv({
				BILLING_PROVIDERS: "mock",
				NODE_ENV: "development",
			}).BILLING_ENABLED_PROVIDERS
		).toEqual(["mock"]);

		expect(() =>
			parseCoreApiEnv({ ...VALID_PROD_ENV, BILLING_PROVIDERS: "mock" })
		).toThrow("Invalid API environment variables");

		expect(() =>
			parseCoreApiEnv({ ...VALID_PROD_ENV, BILLING_PROVIDERS: "stripe,mock" })
		).toThrow("Invalid API environment variables");

		expect(() =>
			parseCoreApiEnv({
				BILLING_PROVIDERS: "unknown_gw",
				NODE_ENV: "development",
			})
		).toThrow("Invalid API environment variables");

		expect(() =>
			parseCoreApiEnv({
				...VALID_PROD_ENV,
				BILLING_PUBLIC_APP_URL: "http://app.example.com",
			})
		).toThrow("Invalid API environment variables");

		expect(() =>
			parseCoreApiEnv({ BILLING_PROVIDERS: "stripe", NODE_ENV: "development" })
		).toThrow("Invalid API environment variables");

		expect(() =>
			parseCoreApiEnv({
				BILLING_STRIPE_CURRENCIES: "invalid",
				NODE_ENV: "development",
			})
		).toThrow("Invalid API environment variables");

		const stripeEnv = parseCoreApiEnv({
			...VALID_PROD_ENV,
			BILLING_PROVIDERS: "stripe",
			BILLING_PUBLIC_APP_URL: "https://billing.example.com/",
			BILLING_STRIPE_CURRENCIES: "USD, usd, EUR",
			STRIPE_SECRET_KEY: "sk_live_test",
			STRIPE_WEBHOOK_SECRET: "whsec_test",
		});
		expect(stripeEnv.BILLING_ENABLED_PROVIDERS).toEqual(["stripe"]);
		expect(stripeEnv.BILLING_STRIPE_CURRENCIES_LIST).toEqual(["usd", "eur"]);
		expect(stripeEnv.BILLING_APP_ORIGIN).toBe("https://billing.example.com");
	});

	test("validates multi-currency pack schemas and preserves partial PATCH fields", () => {
		const valid = createBillingPackBodySchema.parse({
			credits: 500,
			name: "Growth Pack",
			prices: [
				{
					amountMinor: 4000,
					currency: "USD",
					providerPriceIds: { stripe: "price_growth_500" },
				},
				{
					amountMinor: 350_000,
					currency: "RUB",
				},
			],
			slug: "growth-500",
		});
		expect(valid.prices).toEqual([
			{
				amountMinor: 4000,
				currency: "usd",
				providerPriceIds: { stripe: "price_growth_500" },
			},
			{
				amountMinor: 350_000,
				currency: "rub",
				providerPriceIds: {},
			},
		]);

		// Duplicate currency must fail
		expect(() =>
			createBillingPackBodySchema.parse({
				credits: 100,
				name: "Duplicate Currency Pack",
				prices: [
					{ amountMinor: 1000, currency: "usd" },
					{ amountMinor: 2000, currency: "USD" },
				],
				slug: "dup-currency",
			})
		).toThrow();

		// Empty prices list must fail
		expect(() =>
			createBillingPackBodySchema.parse({
				credits: 100,
				name: "No Prices Pack",
				prices: [],
				slug: "no-prices",
			})
		).toThrow();

		expect(() => updateBillingPackBodySchema.parse({})).toThrow();
		expect(updateBillingPackBodySchema.parse({ name: "Renamed" })).toEqual({
			name: "Renamed",
		});
	});
});

describe("BillingProvider registry, custom RUB adapter & Stripe provider", () => {
	const webhookSecret = "whsec_unit_test_secret";

	test("routes currencies cleanly across Stripe (USD/EUR), custom RUB provider, and Mock (*)", () => {
		const stripe = createStripeBillingProvider({
			secretKey: "sk_test_123",
			supportedCurrencies: ["usd", "eur"],
			webhookSecret,
		});
		const rubProvider = createSampleRubProvider();
		const mockProvider = createMockBillingProvider("http://localhost:3000");

		const registry = createBillingProviderRegistry([
			stripe,
			rubProvider,
			mockProvider,
		]);
		expect(registry.size).toBe(3);

		expect(providerSupportsCurrency(stripe, "usd")).toBe(true);
		expect(providerSupportsCurrency(stripe, "rub")).toBe(false);
		expect(providerSupportsCurrency(rubProvider, "rub")).toBe(true);
		expect(providerSupportsCurrency(rubProvider, "usd")).toBe(false);
		expect(providerSupportsCurrency(mockProvider, "rub")).toBe(true);
		expect(providerSupportsCurrency(mockProvider, "usd")).toBe(true);

		const rubPayload = JSON.stringify({
			amountMinor: 90_000,
			eventId: "rub_evt_1",
			orderId: "550e8400-e29b-41d4-a716-446655440099",
			sessionId: "rub_cs_1",
		});
		expect(() =>
			rubProvider.verifyWebhook({
				headers: new Headers({ signature: "wrong" }),
				rawBody: rubPayload,
			})
		).toThrow(ValidationError);

		expect(
			rubProvider.verifyWebhook({
				headers: new Headers({ signature: "valid_rub_sig" }),
				rawBody: rubPayload,
			})
		).toEqual({
			amountTotalMinor: 90_000,
			currency: "rub",
			orderId: "550e8400-e29b-41d4-a716-446655440099",
			providerEventId: "rub_evt_1",
			providerSessionId: "rub_cs_1",
			type: "checkout.completed",
		});
	});

	test("enforces strict Stripe v1 HMAC signature verification", () => {
		const payload = JSON.stringify({
			data: {
				object: {
					amount_total: 4000,
					client_reference_id: "spoofed-client-ref",
					currency: "usd",
					id: "cs_test_123",
					metadata: {
						orderId: "550e8400-e29b-41d4-a716-446655440000",
						organizationId: "org_1",
					},
					mode: "payment",
					payment_intent: "pi_test_123",
					payment_status: "paid",
				},
			},
			id: "evt_test_1",
			type: "checkout.session.completed",
		});

		const now = 1_700_000_000;
		const validHeader = computeStripeSignatureHeader(
			payload,
			webhookSecret,
			now
		);
		expect(
			verifyStripeWebhookSignature({
				nowSeconds: now + 30,
				rawBody: payload,
				signatureHeader: validHeader,
				webhookSecret,
			})
		).toBe(true);

		// Empty secret, expired timestamp, tampered body, odd-length hex, and extra = suffix must fail
		expect(
			verifyStripeWebhookSignature({
				nowSeconds: now,
				rawBody: payload,
				signatureHeader: validHeader,
				webhookSecret: "",
			})
		).toBe(false);

		expect(
			verifyStripeWebhookSignature({
				nowSeconds: now + 301,
				rawBody: payload,
				signatureHeader: validHeader,
				webhookSecret,
			})
		).toBe(false);

		expect(
			verifyStripeWebhookSignature({
				nowSeconds: now,
				rawBody: `${payload} `,
				signatureHeader: validHeader,
				webhookSecret,
			})
		).toBe(false);

		expect(
			verifyStripeWebhookSignature({
				nowSeconds: now,
				rawBody: payload,
				signatureHeader: `${validHeader}f`,
				webhookSecret,
			})
		).toBe(false);

		expect(
			verifyStripeWebhookSignature({
				nowSeconds: now,
				rawBody: payload,
				signatureHeader: `${validHeader}=extra`,
				webhookSecret,
			})
		).toBe(false);

		const provider = createStripeBillingProvider({
			secretKey: "sk_test_123",
			webhookSecret,
		});
		expect(() =>
			provider.verifyWebhook({
				headers: new Headers({ "stripe-signature": "invalid" }),
				rawBody: payload,
			})
		).toThrow(ValidationError);

		const event = provider.verifyWebhook({
			headers: new Headers({
				"stripe-signature": computeStripeSignatureHeader(
					payload,
					webhookSecret
				),
			}),
			rawBody: payload,
		});
		expect(event).toEqual({
			amountTotalMinor: 4000,
			currency: "usd",
			orderId: "550e8400-e29b-41d4-a716-446655440000",
			organizationId: "org_1",
			paymentIntentId: "pi_test_123",
			providerEventId: "evt_test_1",
			providerSessionId: "cs_test_123",
			type: "checkout.completed",
		});
	});

	test("ignores client_reference_id, non-UUID metadata, non-payment mode, and unsafe URLs", () => {
		const provider = createStripeBillingProvider({
			secretKey: "sk_test_123",
			webhookSecret,
		});

		const paymentLinkPayload = JSON.stringify({
			data: {
				object: {
					amount_total: 100,
					client_reference_id: "550e8400-e29b-41d4-a716-446655440000",
					currency: "usd",
					id: "cs_live_payment_link",
					metadata: { orderId: "not-a-uuid" },
					mode: "payment",
					payment_status: "paid",
				},
			},
			id: "evt_pl_1",
			type: "checkout.session.completed",
		});
		const plEvent = provider.verifyWebhook({
			headers: new Headers({
				"stripe-signature": computeStripeSignatureHeader(
					paymentLinkPayload,
					webhookSecret
				),
			}),
			rawBody: paymentLinkPayload,
		});
		expect(plEvent).toMatchObject({
			amountTotalMinor: 100,
			orderId: undefined,
			providerSessionId: "cs_live_payment_link",
			type: "checkout.completed",
		});

		const subscriptionPayload = JSON.stringify({
			data: {
				object: {
					id: "cs_sub_1",
					mode: "subscription",
					payment_status: "paid",
				},
			},
			id: "evt_sub_1",
			type: "checkout.session.completed",
		});
		expect(
			provider.verifyWebhook({
				headers: new Headers({
					"stripe-signature": computeStripeSignatureHeader(
						subscriptionPayload,
						webhookSecret
					),
				}),
				rawBody: subscriptionPayload,
			})
		).toEqual({ providerEventId: "evt_sub_1", type: "ignored" });

		const chargePayload = JSON.stringify({
			data: {
				object: {
					payment_intent: "pi_test_123",
					receipt_url: "https://pay.stripe.com/receipts/test_123",
				},
			},
			id: "evt_ch_1",
			type: "charge.succeeded",
		});
		expect(
			provider.verifyWebhook({
				headers: new Headers({
					"stripe-signature": computeStripeSignatureHeader(
						chargePayload,
						webhookSecret
					),
				}),
				rawBody: chargePayload,
			})
		).toEqual({
			orderId: undefined,
			paymentIntentId: "pi_test_123",
			providerEventId: "evt_ch_1",
			receiptUrl: "https://pay.stripe.com/receipts/test_123",
			type: "charge.succeeded",
		});

		expect(parseSafeHttpsUrl("javascript:alert(1)")).toBeNull();
		expect(parseSafeHttpsUrl("http://checkout.stripe.com/pay")).toBeNull();
		expect(
			parseSafeHttpsUrl("https://evil.example/pay", ["checkout.stripe.com"])
		).toBeNull();
		// Explicit empty allowlist, userinfo, and non-standard ports must fail closed
		expect(parseSafeHttpsUrl("https://checkout.stripe.com/pay", [])).toBeNull();
		expect(
			parseSafeHttpsUrl("https://evil@checkout.stripe.com/pay", [
				"checkout.stripe.com",
			])
		).toBeNull();
		expect(
			parseSafeHttpsUrl("https://checkout.stripe.com:8443/pay", [
				"checkout.stripe.com",
			])
		).toBeNull();

		// Stripe charge.succeeded must reject receipt URLs outside pay.stripe.com
		const untrustedReceiptPayload = JSON.stringify({
			data: {
				object: {
					payment_intent: "pi_test_123",
					receipt_url: "https://evil.example/receipts/phish",
				},
			},
			id: "evt_ch_bad_receipt",
			type: "charge.succeeded",
		});
		expect(
			provider.verifyWebhook({
				headers: new Headers({
					"stripe-signature": computeStripeSignatureHeader(
						untrustedReceiptPayload,
						webhookSecret
					),
				}),
				rawBody: untrustedReceiptPayload,
			})
		).toEqual({ providerEventId: "evt_ch_bad_receipt", type: "ignored" });
	});

	test("uses exact BigInt partial-refund math, baseline integrity checks, and unambiguous checkout selection", () => {
		// Exact decimal ratios that suffer IEEE-754 float drift ($1.40, $2.80, $5.60 of $10 / 100 credits)
		expect(
			resolveTargetRefundedCredits({
				amountMinor: 1000,
				amountRefundedMinor: 140,
				mode: "refund",
				orderCredits: 100,
				previousRefundedCredits: 0,
			})
		).toBe(14);
		expect(
			resolveTargetRefundedCredits({
				amountMinor: 1000,
				amountRefundedMinor: 280,
				mode: "refund",
				orderCredits: 100,
				previousRefundedCredits: 0,
			})
		).toBe(28);
		expect(
			resolveTargetRefundedCredits({
				amountMinor: 1000,
				amountRefundedMinor: 560,
				mode: "refund",
				orderCredits: 100,
				previousRefundedCredits: 0,
			})
		).toBe(56);
		expect(
			resolveTargetRefundedCredits({
				amountMinor: 1000,
				amountRefundedMinor: 141,
				mode: "refund",
				orderCredits: 100,
				previousRefundedCredits: 14,
			})
		).toBe(15);

		// Baseline integrity catches tampering for any provider
		const orderSnap = {
			amountMinor: 90_000,
			currency: "rub",
			id: "550e8400-e29b-41d4-a716-446655440000",
			organizationId: "org_1",
			providerSessionId: "rub_cs_1",
		};
		expect(
			checkBaselineFulfillmentIntegrity(orderSnap, {
				amountTotalMinor: 90_000,
				currency: "rub",
				orderId: orderSnap.id,
				organizationId: "org_1",
				providerSessionId: "rub_cs_1",
			})
		).toBeNull();
		expect(
			checkBaselineFulfillmentIntegrity(orderSnap, {
				amountTotalMinor: 100,
				currency: "rub",
				providerSessionId: "rub_cs_1",
			})
		).toBe("amount_mismatch");
		expect(
			checkBaselineFulfillmentIntegrity(orderSnap, {
				amountTotalMinor: 90_000,
				currency: "usd",
				providerSessionId: "rub_cs_1",
			})
		).toBe("currency_mismatch");

		// Multi-currency / multi-provider selection guards
		const stripe = createStripeBillingProvider({
			secretKey: "sk_test_123",
			supportedCurrencies: ["usd"],
			webhookSecret,
		});
		const rubProvider = createSampleRubProvider();
		const mockProvider = createMockBillingProvider("http://localhost:3000");
		const now = new Date();
		const prices = [
			{
				amountMinor: 1000,
				createdAt: now,
				currency: "usd",
				id: "p_usd",
				packId: "pack_1",
				providerPriceIds: {},
				updatedAt: now,
			},
			{
				amountMinor: 90_000,
				createdAt: now,
				currency: "rub",
				id: "p_rub",
				packId: "pack_1",
				providerPriceIds: {},
				updatedAt: now,
			},
		];

		// Unambiguous auto-selection when single currency matches
		expect(
			selectCheckoutPriceAndProvider({
				prices: prices.slice(0, 1),
				providers: [stripe],
			}).provider.name
		).toBe("stripe");
		// Ambiguous currency when pack has USD + RUB
		expect(() =>
			selectCheckoutPriceAndProvider({
				prices,
				providers: [stripe, rubProvider],
			})
		).toThrow(ValidationError);
		// Ambiguous provider when both Stripe and Mock support USD
		expect(() =>
			selectCheckoutPriceAndProvider({
				prices,
				providers: [stripe, mockProvider],
				requestedCurrency: "usd",
			})
		).toThrow(ValidationError);
		// Unsupported provider for RUB
		expect(() =>
			selectCheckoutPriceAndProvider({
				prices,
				providers: [stripe, rubProvider],
				requestedCurrency: "rub",
				requestedProvider: "stripe",
			})
		).toThrow(ValidationError);
	});

	test("sends providerPriceId vs price_data and wraps network errors in 502 BILLING_PROVIDER_ERROR", async () => {
		const capturedBodies: URLSearchParams[] = [];
		const capturedKeys: Array<string | null> = [];
		const fetchMock = mock(
			(_url: string | URL | Request, init?: RequestInit) => {
				capturedBodies.push(new URLSearchParams(String(init?.body ?? "")));
				capturedKeys.push(new Headers(init?.headers).get("Idempotency-Key"));
				return Promise.resolve(
					Response.json({
						id: "cs_test_created",
						url: "https://checkout.stripe.com/c/pay/cs_test_created",
					})
				);
			}
		);

		const provider = createStripeBillingProvider({
			fetchImpl: fetchMock,
			secretKey: "sk_test_123",
			webhookSecret,
		});

		const baseInput = {
			actorEmail: "owner@example.com",
			amountMinor: 4000,
			cancelUrl:
				"https://app.example.com/settings/workspace/billing?checkout=canceled",
			credits: 500,
			currency: "usd",
			orderId: "550e8400-e29b-41d4-a716-446655440000",
			organizationId: "org_1",
			packDescription: "500 workspace credits",
			packId: "550e8400-e29b-41d4-a716-446655440001",
			packName: "Growth Pack",
			successUrl:
				"https://app.example.com/settings/workspace/billing?checkout=success",
		};

		await provider.createCheckoutSession({
			...baseInput,
			providerPriceId: "price_growth_500",
		});
		await provider.createCheckoutSession({
			...baseInput,
			providerPriceId: null,
		});

		expect(capturedKeys).toEqual([
			`checkout:${baseInput.orderId}`,
			`checkout:${baseInput.orderId}`,
		]);
		expect(capturedBodies[0]?.get("line_items[0][price]")).toBe(
			"price_growth_500"
		);
		expect(capturedBodies[1]?.get("line_items[0][price]")).toBeNull();
		expect(
			capturedBodies[1]?.get("line_items[0][price_data][unit_amount]")
		).toBe("4000");

		const failingProvider = createStripeBillingProvider({
			fetchImpl: () => Promise.reject(new TypeError("Network down")),
			secretKey: "sk_test_123",
			webhookSecret,
		});
		await expect(
			failingProvider.createCheckoutSession(baseInput)
		).rejects.toMatchObject({
			code: "BILLING_PROVIDER_ERROR",
			statusCode: 502,
		});

		// Mismatched Stripe Price amount_total triggers best-effort expire + 502 error before redirecting user
		const requestedPaths: string[] = [];
		const driftedPriceProvider = createStripeBillingProvider({
			fetchImpl: (url) => {
				requestedPaths.push(String(url));
				if (String(url).endsWith("/expire")) {
					return Promise.resolve(
						Response.json({ id: "cs_drift", status: "expired" })
					);
				}
				return Promise.resolve(
					Response.json({
						amount_total: 9999,
						currency: "usd",
						id: "cs_drift",
						url: "https://checkout.stripe.com/c/pay/cs_drift",
					})
				);
			},
			secretKey: "sk_test_123",
			webhookSecret,
		});
		await expect(
			driftedPriceProvider.createCheckoutSession({
				...baseInput,
				providerPriceId: "price_drifted",
			})
		).rejects.toMatchObject({
			code: "BILLING_PROVIDER_ERROR",
			statusCode: 502,
		});
		expect(
			requestedPaths.some((p) =>
				p.endsWith("/checkout/sessions/cs_drift/expire")
			)
		).toBe(true);
	});

	test("retrieveCheckoutSession parses paid status, amount, metadata, and safe expanded receipt URL", async () => {
		const requestedUrls: string[] = [];
		const provider = createStripeBillingProvider({
			fetchImpl: (url) => {
				requestedUrls.push(String(url));
				if (String(url).includes("cs_paid_ok")) {
					return Promise.resolve(
						Response.json({
							amount_total: 4000,
							currency: "USD",
							id: "cs_paid_ok",
							metadata: {
								orderId: "550e8400-e29b-41d4-a716-446655440099",
								organizationId: "org_1",
							},
							mode: "payment",
							payment_intent: {
								id: "pi_sync_123",
								latest_charge: {
									amount: 4000,
									amount_refunded: 0,
									disputed: false,
									receipt_url: "https://pay.stripe.com/receipts/sync_123",
									refunded: false,
								},
							},
							payment_status: "paid",
							status: "complete",
							url: null,
						})
					);
				}
				return Promise.resolve(
					Response.json({
						amount_total: 4000,
						currency: "usd",
						id: "cs_bad_mode",
						mode: "subscription",
						payment_intent: {
							id: "pi_bad",
							latest_charge: {
								receipt_url: "https://evil.example/phish",
							},
						},
						payment_status: "paid",
						status: "complete",
						url: null,
					})
				);
			},
			secretKey: "sk_test_123",
			webhookSecret,
		});

		const paidSnapshot = await provider.retrieveCheckoutSession?.("cs_paid_ok");
		expect(requestedUrls[0]).toContain(
			"/checkout/sessions/cs_paid_ok?expand[]=payment_intent.latest_charge"
		);
		expect(paidSnapshot).toEqual({
			amountRefundedMinor: 0,
			amountTotalMinor: 4000,
			chargeAmountMinor: 4000,
			checkoutUrl: null,
			currency: "usd",
			disputed: false,
			orderId: "550e8400-e29b-41d4-a716-446655440099",
			organizationId: "org_1",
			paymentIntentId: "pi_sync_123",
			paymentStatus: "paid",
			receiptUrl: "https://pay.stripe.com/receipts/sync_123",
			refunded: false,
			status: "complete",
		});

		const badModeSnapshot =
			await provider.retrieveCheckoutSession?.("cs_bad_mode");
		expect(badModeSnapshot?.paymentStatus).toBeUndefined();
		expect(badModeSnapshot?.receiptUrl).toBeNull();
	});
});
