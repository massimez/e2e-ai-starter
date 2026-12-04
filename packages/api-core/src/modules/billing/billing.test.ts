import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { createDbConnection } from "@workspace/db";
import {
	billingOrder,
	billingPack,
	organization,
	user,
	walletEntry,
} from "@workspace/db/schema";
import { roleAllows } from "@workspace/shared/permissions";
import type { NotificationJobData } from "@workspace/shared/queues";
import { and, eq } from "drizzle-orm";
import { createCoreApiApp } from "../../core-app";
import { parseCoreApiEnv } from "../../env";
import type { AuditLogRecord } from "../../lib/audit";
import { auth } from "../../lib/auth";
import { createApp } from "../../lib/create-hono-app";
import { ValidationError } from "../../lib/errors";
import { createAccessAuditMiddleware } from "../../middleware/audit";
import { adminRoutes } from "../admin/route";
import { createWalletService, walletService } from "../wallet/service";
import {
	type BillingProvider,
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
	billingService,
	createBillingService,
	resolveTargetRefundedCredits,
	selectCheckoutPriceAndProvider,
} from "./service";

const app = createCoreApiApp();
const databaseUrl = process.env.WALLET_TEST_DATABASE_URL;
const VALID_PROD_ENV: Record<string, string> = {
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

function mockSession(overrides?: {
	activeOrganizationId?: string | null;
	impersonatedBy?: string | null;
	role?: "admin" | "user";
	userId?: string;
}) {
	return spyOn(auth.api, "getSession").mockResolvedValue({
		session: {
			activeOrganizationId:
				overrides?.activeOrganizationId === undefined
					? "org_1"
					: overrides.activeOrganizationId,
			expiresAt: new Date(Date.now() + 3_600_000),
			id: "sess_billing",
			impersonatedBy: overrides?.impersonatedBy ?? null,
			userId: overrides?.userId ?? "usr_1",
		},
		user: {
			banned: false,
			email: "owner@example.com",
			id: overrides?.userId ?? "usr_1",
			name: "Owner",
			role: overrides?.role ?? "user",
		},
	} as never);
}

function createSampleRubProvider(): BillingProvider {
	return {
		allowedCheckoutHosts: ["pay.rub-gateway.example"],
		createCheckoutSession(input) {
			return Promise.resolve({
				checkoutUrl: `https://pay.rub-gateway.example/checkout/${input.orderId}`,
				providerSessionId: `rub_cs_${input.orderId}`,
			});
		},
		label: "Ruble Gateway (RUB)",
		name: "yookassa",
		supportedCurrencies: ["rub"],
		supportsAsyncFulfillment: true,
		verifyWebhook({ headers, rawBody }) {
			if (headers.get("signature") !== "valid_rub_sig") {
				throw new ValidationError("Invalid RUB gateway signature");
			}
			const parsed = JSON.parse(rawBody) as {
				amountMinor: number;
				eventId: string;
				orderId: string;
				sessionId: string;
			};
			return {
				amountTotalMinor: parsed.amountMinor,
				currency: "rub",
				orderId: parsed.orderId,
				providerEventId: parsed.eventId,
				providerSessionId: parsed.sessionId,
				type: "checkout.completed",
			};
		},
	};
}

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

describe("/api/billing & /api/admin/billing route security guards", () => {
	const packId = "550e8400-e29b-41d4-a716-446655440010";
	const opId = "550e8400-e29b-41d4-a716-446655440020";

	test("enforces auth, RBAC, impersonation block, Origin, JSON content-type, Idempotency-Key, and webhook dispatch", async () => {
		const unauth = await app.request("/api/billing/catalog");
		expect(unauth.status).toBe(401);

		mockSession();
		const permSpy = spyOn(auth.api, "hasPermission").mockResolvedValue({
			error: null,
			success: false,
		});
		expect((await app.request("/api/billing/catalog")).status).toBe(403);

		permSpy.mockResolvedValue({ error: null, success: true });
		const checkoutSpy = spyOn(
			billingService,
			"createCheckout"
		).mockResolvedValue({
			amountMinor: 1000,
			checkoutUrl: "http://localhost:3000/mock",
			currency: "usd",
			orderId: opId,
			provider: "mock",
			status: "pending",
		});

		const untrustedOrigin = await app.request("/api/billing/checkout", {
			body: JSON.stringify({ packId }),
			headers: {
				"content-type": "application/json",
				"Idempotency-Key": opId,
				Origin: "https://evil.example",
			},
			method: "POST",
		});
		expect(untrustedOrigin.status).toBe(403);

		const wrongContentType = await app.request("/api/billing/checkout", {
			body: JSON.stringify({ packId }),
			headers: {
				"content-type": "text/plain",
				"Idempotency-Key": opId,
			},
			method: "POST",
		});
		expect(wrongContentType.status).toBe(415);

		const missingKey = await app.request("/api/billing/checkout", {
			body: JSON.stringify({ packId }),
			headers: { "content-type": "application/json" },
			method: "POST",
		});
		expect(missingKey.status).toBe(400);

		mockSession({ impersonatedBy: "platform_admin" });
		const impersonated = await app.request("/api/billing/checkout", {
			body: JSON.stringify({ packId }),
			headers: {
				"content-type": "application/json",
				"Idempotency-Key": opId,
			},
			method: "POST",
		});
		expect(impersonated.status).toBe(403);
		expect(checkoutSpy).not.toHaveBeenCalled();

		// Unconfigured provider webhooks return 404; invalid provider param returns 400
		expect(
			(
				await app.request("/api/billing/webhooks/stripe", {
					body: "{}",
					headers: { "content-type": "application/json" },
					method: "POST",
				})
			).status
		).toBe(404);
		expect(
			(
				await app.request("/api/billing/webhooks/yookassa", {
					body: "{}",
					headers: { "content-type": "application/json" },
					method: "POST",
				})
			).status
		).toBe(404);
		expect(
			(
				await app.request("/api/billing/webhooks/BAD!", {
					body: "{}",
					headers: { "content-type": "application/json" },
					method: "POST",
				})
			).status
		).toBe(400);
		// Custom role with billing:read (without ai:read) can read workspace wallet balance
		mockSession();
		spyOn(auth.api, "hasPermission").mockImplementation(((input: {
			body: { permissions: Partial<Record<string, string[]>> };
		}) =>
			Promise.resolve({
				error: null,
				success: Boolean(input.body.permissions.billing?.includes("read")),
			})) as never);
		const walletSpy = spyOn(walletService, "getWallet").mockResolvedValue({
			balance: 42,
			entries: [],
			prices: { workspace_brief: 3 },
		});
		const walletRes = await app.request("/api/organizations/current/wallet");
		expect(walletRes.status).toBe(200);
		expect(walletSpy).toHaveBeenCalledTimes(1);

		// POST /api/billing/orders/:orderId/sync guards: Origin, UUID param, RBAC, and dispatch
		const syncBadOrigin = await app.request(
			`/api/billing/orders/${opId}/sync`,
			{
				headers: { Origin: "https://evil.example" },
				method: "POST",
			}
		);
		expect(syncBadOrigin.status).toBe(403);

		const syncBadId = await app.request("/api/billing/orders/not-a-uuid/sync", {
			method: "POST",
		});
		expect(syncBadId.status).toBe(400);

		const syncSpy = spyOn(
			billingService,
			"syncOrganizationOrder"
		).mockResolvedValue({
			amountMinor: 1000,
			clawedBackCredits: 0,
			createdAt: new Date("2026-11-28T10:00:00.000Z"),
			credits: 100,
			currency: "usd",
			id: opId,
			packName: "Starter Pack",
			packSlug: "starter-100",
			paidAt: new Date("2026-11-28T10:01:00.000Z"),
			provider: "stripe",
			providerReceiptUrl: "https://pay.stripe.com/receipts/test",
			refundedCredits: 0,
			status: "paid",
			unrecoveredShortfallCredits: 0,
		});
		const syncOk = await app.request(`/api/billing/orders/${opId}/sync`, {
			method: "POST",
		});
		expect(syncOk.status).toBe(200);
		expect(syncSpy).toHaveBeenCalledWith("org_1", opId);
	});

	test("enforces platformAdminMiddleware, CSRF, JSON checks, and audit metadata on /api/admin/billing/*", async () => {
		const auditRecords: AuditLogRecord[] = [];
		const testApp = createApp();
		testApp.use(
			"/api/admin/*",
			createAccessAuditMiddleware({
				writeAuditLog: (record) => {
					auditRecords.push(record);
					return Promise.resolve();
				},
			})
		);
		testApp.route("/api/admin", adminRoutes);

		mockSession({ role: "user" });
		expect((await testApp.request("/api/admin/billing/packs")).status).toBe(
			403
		);

		mockSession({ activeOrganizationId: null, role: "admin" });
		const samplePack = {
			active: true,
			createdAt: new Date("2026-11-27T10:00:00.000Z"),
			credits: 500,
			description: "Growth pack",
			id: packId,
			name: "Growth Pack",
			prices: [
				{
					amountMinor: 4000,
					currency: "usd",
					id: "550e8400-e29b-41d4-a716-446655440011",
					providerPriceIds: {},
				},
			],
			slug: "growth-500",
			sortOrder: 10,
			updatedAt: new Date("2026-11-27T10:00:00.000Z"),
		};
		spyOn(billingService, "listAdminPacks").mockResolvedValue([samplePack]);
		spyOn(billingService, "createAdminPack").mockResolvedValue(samplePack);
		spyOn(billingService, "updateAdminPack").mockResolvedValue({
			...samplePack,
			active: false,
		});
		spyOn(billingService, "listAdminOrders").mockResolvedValue({
			items: [],
			pagination: {
				hasMore: false,
				limit: 25,
				page: 1,
				total: 0,
				totalPages: 0,
			},
		});

		expect((await testApp.request("/api/admin/billing/packs")).status).toBe(
			200
		);
		expect(
			(
				await testApp.request(
					"/api/admin/billing/orders?status=disputed&hasShortfall=true"
				)
			).status
		).toBe(200);

		const createdRes = await testApp.request("/api/admin/billing/packs", {
			body: JSON.stringify({
				credits: 500,
				name: "Growth Pack",
				prices: [{ amountMinor: 4000, currency: "usd" }],
				slug: "growth-500",
			}),
			headers: { "content-type": "application/json" },
			method: "POST",
		});
		expect(createdRes.status).toBe(201);

		const updatedRes = await testApp.request(
			`/api/admin/billing/packs/${packId}`,
			{
				body: JSON.stringify({ active: false }),
				headers: { "content-type": "application/json" },
				method: "PATCH",
			}
		);
		expect(updatedRes.status).toBe(200);

		const badOrigin = await testApp.request("/api/admin/billing/packs", {
			body: JSON.stringify({
				credits: 100,
				name: "Evil",
				prices: [{ amountMinor: 1000, currency: "usd" }],
				slug: "evil-pack",
			}),
			headers: {
				"content-type": "application/json",
				Origin: "https://evil.example",
			},
			method: "POST",
		});
		expect(badOrigin.status).toBe(403);

		const badContentType = await testApp.request("/api/admin/billing/packs", {
			body: "{}",
			headers: { "content-type": "text/plain" },
			method: "POST",
		});
		expect(badContentType.status).toBe(415);

		await Bun.sleep(10);
		expect(
			auditRecords.find((r) => r.action === "admin.billing.pack_create")
		).toMatchObject({
			entityId: packId,
			entityType: "billing_pack",
			organizationId: null,
		});
		expect(
			auditRecords.find((r) => r.action === "admin.billing.pack_update")
		).toMatchObject({
			entityId: packId,
			entityType: "billing_pack",
			organizationId: null,
		});
	});
});

describe.skipIf(!databaseUrl)("billing PostgreSQL integration", () => {
	test("handles multi-currency packs (USD + RUB), concurrent checkouts, integrity checks, out-of-order refunds, clawbacks, and org deletion", async () => {
		if (!databaseUrl) {
			throw new Error("WALLET_TEST_DATABASE_URL is required");
		}
		const { close, db: database } = createDbConnection(databaseUrl);
		const auditRecords: AuditLogRecord[] = [];
		const notifications: NotificationJobData[] = [];
		const wallet = createWalletService(database);
		let stripeSessionFetches = 0;
		const stripeSessionResponses = new Map<string, Record<string, unknown>>();
		const stripeProvider = createStripeBillingProvider({
			fetchImpl: (url) => {
				stripeSessionFetches += 1;
				const urlStr = String(url);
				for (const [sessionId, payload] of stripeSessionResponses.entries()) {
					if (urlStr.includes(sessionId)) {
						return Promise.resolve(Response.json(payload));
					}
				}
				return Promise.resolve(new Response("Not found", { status: 404 }));
			},
			secretKey: "sk_test_integration",
			supportedCurrencies: ["usd"],
			webhookSecret: "whsec_integration",
		});
		const rubProvider = createSampleRubProvider();
		const mockProvider = createMockBillingProvider("http://localhost:3000");

		const billing = createBillingService({
			appOrigin: "http://localhost:3000",
			database,
			notify: (data) => {
				notifications.push(data);
				return Promise.resolve();
			},
			providers: [mockProvider, rubProvider, stripeProvider],
			writeAuditLog: (record) => {
				auditRecords.push(record);
				return Promise.resolve();
			},
		});

		const orgId = crypto.randomUUID();
		const actorId = crypto.randomUUID();
		let createdPackId: string | null = null;
		const createdOrderIds: string[] = [];

		try {
			await database.insert(organization).values({
				id: orgId,
				name: "Billing Test Org",
			});
			await database.insert(user).values({
				email: `${actorId}@example.com`,
				id: actorId,
				name: "Billing Buyer",
			});

			const pack = await billing.createAdminPack({
				active: true,
				credits: 10,
				description: "Test pack",
				name: "Test 10 Pack",
				prices: [
					{ amountMinor: 1000, currency: "usd", providerPriceIds: {} },
					{ amountMinor: 90_000, currency: "rub", providerPriceIds: {} },
				],
				slug: `test-pack-${crypto.randomUUID().slice(0, 8)}`,
				sortOrder: 1,
			});
			createdPackId = pack.id;

			// Concurrent checkout calls with identical Idempotency-Key converge cleanly
			const operationId = crypto.randomUUID();
			const [firstCheckout, secondCheckout] = await Promise.all([
				billing.createCheckout({
					actorEmail: `${actorId}@example.com`,
					actorId,
					currency: "usd",
					operationId,
					organizationId: orgId,
					packId: pack.id,
					provider: "mock",
				}),
				billing.createCheckout({
					actorEmail: `${actorId}@example.com`,
					actorId,
					currency: "usd",
					operationId,
					organizationId: orgId,
					packId: pack.id,
					provider: "mock",
				}),
			]);
			expect(firstCheckout.orderId).toBe(secondCheckout.orderId);
			createdOrderIds.push(firstCheckout.orderId);

			// Checkout via custom RUB provider & fulfill via /webhooks/:provider handler
			const rubCheckout = await billing.createCheckout({
				actorEmail: `${actorId}@example.com`,
				actorId,
				currency: "rub",
				operationId: crypto.randomUUID(),
				organizationId: orgId,
				packId: pack.id,
				provider: "yookassa",
			});
			createdOrderIds.push(rubCheckout.orderId);
			expect(rubCheckout.currency).toBe("rub");
			expect(rubCheckout.amountMinor).toBe(90_000);
			expect(rubCheckout.provider).toBe("yookassa");

			const rubWebhookRes = await billing.handleProviderWebhook({
				headers: new Headers({ signature: "valid_rub_sig" }),
				providerName: "yookassa",
				rawBody: JSON.stringify({
					amountMinor: 90_000,
					eventId: "rub_evt_ok",
					orderId: rubCheckout.orderId,
					sessionId: `rub_cs_${rubCheckout.orderId}`,
				}),
			});
			expect(rubWebhookRes.eventType).toBe("checkout.completed");
			expect((await wallet.getWallet(orgId)).balance).toBe(10);

			// Out-of-order Stripe refund on a pending Stripe order returns retryable 503
			const stripeOrderId = crypto.randomUUID();
			createdOrderIds.push(stripeOrderId);
			await database.insert(billingOrder).values({
				actorId,
				amountMinor: 1000,
				credits: 10,
				currency: "usd",
				id: stripeOrderId,
				operationId: crypto.randomUUID(),
				organizationId: orgId,
				organizationNameSnapshot: "Billing Test Org",
				packId: pack.id,
				packName: pack.name,
				packSlug: pack.slug,
				provider: "stripe",
				providerSessionId: `cs_test_${stripeOrderId}`,
				status: "pending",
			});

			await expect(
				billing.applyRefundOrDispute({
					amountMinor: 1000,
					amountRefundedMinor: 1000,
					expectedProvider: "stripe",
					mode: "refund",
					orderId: stripeOrderId,
					providerEventId: "evt_ooo_refund",
				})
			).rejects.toMatchObject({ statusCode: 503 });

			// Amount mismatch on Stripe fulfillment refuses to credit and logs integrity_mismatch
			const mismatched = await billing.fulfillOrder({
				amountTotalMinor: 100,
				currency: "usd",
				expectedProvider: "stripe",
				orderId: stripeOrderId,
				organizationId: orgId,
				providerEventId: "evt_spoofed_amount",
				providerSessionId: `cs_test_${stripeOrderId}`,
			});
			expect(mismatched.applied).toBe(false);
			expect(mismatched.integrityMismatch).toBe("amount_mismatch");
			expect((await wallet.getWallet(orgId)).balance).toBe(10);
			expect(
				auditRecords.find(
					(r) => r.action === "billing.order.integrity_mismatch"
				)
			).toBeDefined();

			// Provider-backed sync: unpaid complete session stays pending; paid session fulfills idempotently + attaches receipt
			stripeSessionResponses.set(`cs_test_${stripeOrderId}`, {
				amount_total: 1000,
				currency: "usd",
				id: `cs_test_${stripeOrderId}`,
				metadata: { orderId: stripeOrderId, organizationId: orgId },
				mode: "payment",
				payment_status: "unpaid",
				status: "complete",
				url: null,
			});
			const stillPending = await billing.syncOrganizationOrder(
				orgId,
				stripeOrderId
			);
			expect(stillPending.status).toBe("pending");
			expect((await wallet.getWallet(orgId)).balance).toBe(10);

			stripeSessionResponses.set(`cs_test_${stripeOrderId}`, {
				amount_total: 1000,
				currency: "usd",
				id: `cs_test_${stripeOrderId}`,
				metadata: { orderId: stripeOrderId, organizationId: orgId },
				mode: "payment",
				payment_intent: {
					id: "pi_sync_fulfilled",
					latest_charge: {
						receipt_url: "https://pay.stripe.com/receipts/synced_order",
					},
				},
				payment_status: "paid",
				status: "complete",
				url: null,
			});
			const syncedPaid = await billing.syncOrganizationOrder(
				orgId,
				stripeOrderId
			);
			expect(syncedPaid.status).toBe("paid");
			expect(syncedPaid.providerReceiptUrl).toBe(
				"https://pay.stripe.com/receipts/synced_order"
			);
			expect((await wallet.getWallet(orgId)).balance).toBe(20);

			// Subsequent sync on already-paid order short-circuits without hitting Stripe
			const fetchesBeforeRepeatSync = stripeSessionFetches;
			const repeatedSync = await billing.syncOrganizationOrder(
				orgId,
				stripeOrderId
			);
			expect(repeatedSync.status).toBe("paid");
			expect(stripeSessionFetches).toBe(fetchesBeforeRepeatSync);

			// Expired Stripe session is canceled by syncOrganizationOrder
			const expiredStripeOrderId = crypto.randomUUID();
			createdOrderIds.push(expiredStripeOrderId);
			await database.insert(billingOrder).values({
				actorId,
				amountMinor: 1000,
				credits: 10,
				currency: "usd",
				id: expiredStripeOrderId,
				operationId: crypto.randomUUID(),
				organizationId: orgId,
				organizationNameSnapshot: "Billing Test Org",
				packId: pack.id,
				packName: pack.name,
				packSlug: pack.slug,
				provider: "stripe",
				providerSessionId: `cs_expired_${expiredStripeOrderId}`,
				status: "pending",
			});
			stripeSessionResponses.set(`cs_expired_${expiredStripeOrderId}`, {
				id: `cs_expired_${expiredStripeOrderId}`,
				status: "expired",
				url: null,
			});
			const syncedExpired = await billing.syncOrganizationOrder(
				orgId,
				expiredStripeOrderId
			);
			expect(syncedExpired.status).toBe("canceled");

			// P0 regression: syncing a pending Stripe order whose charge is ALREADY refunded grants 0 net credits
			const preRefundedOrderId = crypto.randomUUID();
			createdOrderIds.push(preRefundedOrderId);
			await database.insert(billingOrder).values({
				actorId,
				amountMinor: 1000,
				credits: 10,
				currency: "usd",
				id: preRefundedOrderId,
				operationId: crypto.randomUUID(),
				organizationId: orgId,
				organizationNameSnapshot: "Billing Test Org",
				packId: pack.id,
				packName: pack.name,
				packSlug: pack.slug,
				provider: "stripe",
				providerSessionId: `cs_prerefunded_${preRefundedOrderId}`,
				status: "pending",
			});
			stripeSessionResponses.set(`cs_prerefunded_${preRefundedOrderId}`, {
				amount_total: 1000,
				currency: "usd",
				id: `cs_prerefunded_${preRefundedOrderId}`,
				metadata: { orderId: preRefundedOrderId, organizationId: orgId },
				mode: "payment",
				payment_intent: {
					id: "pi_prerefunded_1",
					latest_charge: {
						amount: 1000,
						amount_refunded: 1000,
						disputed: false,
						refunded: true,
					},
				},
				payment_status: "paid",
				status: "complete",
				url: null,
			});
			const syncedPreRefunded = await billing.syncOrganizationOrder(
				orgId,
				preRefundedOrderId
			);
			expect(syncedPreRefunded.status).toBe("refunded");
			expect(syncedPreRefunded.refundedCredits).toBe(10);
			expect(syncedPreRefunded.clawedBackCredits).toBe(10);
			expect(syncedPreRefunded.unrecoveredShortfallCredits).toBe(0);
			expect((await wallet.getWallet(orgId)).balance).toBe(20);

			// P1 regression: late verified Stripe webhook recovers a retention-canceled order safely
			const lateRecovered = await billing.fulfillOrder({
				amountTotalMinor: 1000,
				currency: "usd",
				expectedProvider: "stripe",
				orderId: expiredStripeOrderId,
				organizationId: orgId,
				providerEventId: "evt_late_recovered",
				providerSessionId: `cs_expired_${expiredStripeOrderId}`,
			});
			expect(lateRecovered.applied).toBe(true);
			expect(lateRecovered.order?.status).toBe("paid");
			expect((await wallet.getWallet(orgId)).balance).toBe(30);

			// Pay mock order twice — wallet credited once (30 + 10 = 40)
			const firstPay = await billing.runMockOrderAction({
				action: "pay",
				orderId: firstCheckout.orderId,
				organizationId: orgId,
			});
			const secondPay = await billing.runMockOrderAction({
				action: "pay",
				orderId: firstCheckout.orderId,
				organizationId: orgId,
			});
			expect(firstPay.applied).toBe(true);
			expect(secondPay.applied).toBe(false);
			expect((await wallet.getWallet(orgId)).balance).toBe(40);
			expect(notifications).toHaveLength(4);

			// Spend 33 credits (11 brief runs * 3 = 33) -> 7 remaining before dispute test
			await Promise.all(
				Array.from({ length: 11 }, () =>
					wallet.chargeWorkspaceBrief({
						actorId,
						operationId: crypto.randomUUID(),
						organizationId: orgId,
					})
				)
			);
			expect((await wallet.getWallet(orgId)).balance).toBe(7);

			// Dispute claws back 7 credits, records 3 shortfall, and remains terminal on later refund
			const dispute = await billing.runMockOrderAction({
				action: "dispute",
				orderId: firstCheckout.orderId,
				organizationId: orgId,
			});
			expect(dispute.applied).toBe(true);
			expect((await wallet.getWallet(orgId)).balance).toBe(0);

			const laterRefund = await billing.runMockOrderAction({
				action: "refund",
				orderId: firstCheckout.orderId,
				organizationId: orgId,
			});
			expect(laterRefund.applied).toBe(false);

			const updatedOrder = await billing.getOrganizationOrder(
				orgId,
				firstCheckout.orderId
			);
			expect(updatedOrder.status).toBe("disputed");
			expect(updatedOrder.clawedBackCredits).toBe(7);
			expect(updatedOrder.unrecoveredShortfallCredits).toBe(3);

			// walletService.reverseCharge must NOT reverse a refund_clawback entry
			const [clawbackRow] = await database
				.select({ id: walletEntry.id })
				.from(walletEntry)
				.where(
					and(
						eq(walletEntry.organizationId, orgId),
						eq(walletEntry.kind, "refund_clawback")
					)
				)
				.limit(1);
			if (!clawbackRow) {
				throw new Error("Expected refund_clawback wallet_entry row");
			}
			await expect(
				wallet.reverseCharge({
					entryId: clawbackRow.id,
					organizationId: orgId,
					reason: "Should fail",
				})
			).rejects.toMatchObject({ statusCode: 404 });

			// Deleting organization preserves billing_order with organizationId = null
			await database.delete(organization).where(eq(organization.id, orgId));
			const [survivingOrder] = await database
				.select()
				.from(billingOrder)
				.where(eq(billingOrder.id, firstCheckout.orderId));
			expect(survivingOrder?.organizationId).toBeNull();
			expect(survivingOrder?.organizationNameSnapshot).toBe("Billing Test Org");
		} finally {
			try {
				await Promise.all(
					createdOrderIds.map((id) =>
						database.delete(billingOrder).where(eq(billingOrder.id, id))
					)
				);
				if (createdPackId) {
					await database
						.delete(billingPack)
						.where(eq(billingPack.id, createdPackId));
				}
				await database.delete(organization).where(eq(organization.id, orgId));
				await database.delete(user).where(eq(user.id, actorId));
			} finally {
				await close();
			}
		}
	});
});
