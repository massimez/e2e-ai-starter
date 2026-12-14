import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { createDbConnection } from "@workspace/db";
import {
	billingOrder,
	billingPack,
	organization,
	user,
	walletEntry,
} from "@workspace/db/schema";
import type { NotificationJobData } from "@workspace/shared/queues";
import { and, eq } from "drizzle-orm";
import { createCoreApiApp } from "../../core-app";
import { createApp } from "../../http/app";
import type { AuditLogRecord } from "../../lib/audit";
import { auth } from "../../lib/auth";
import {
	createAccessAuditMiddleware,
	drainAuditLogs,
} from "../../middleware/audit";
import { adminRoutes } from "../admin/route";
import { createWalletService, walletService } from "../wallet/service";
import { createSampleRubProvider } from "./billing-test-fixtures";
import {
	createMockBillingProvider,
	createStripeBillingProvider,
} from "./providers";
import { billingService, createBillingService } from "./service";

const app = createCoreApiApp();
const databaseUrl = process.env.WALLET_TEST_DATABASE_URL;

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

afterEach(() => mock.restore());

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
			limits: {
				lowBalanceThreshold: null,
				monthlySpendLimit: null,
				monthlySpent: 0,
			},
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

		await drainAuditLogs();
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
