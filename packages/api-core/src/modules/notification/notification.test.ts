import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { db } from "@workspace/db";
import { decryptSecretValue, isEncryptedValue } from "@workspace/shared/crypto";
import { Hono } from "hono";
import { env } from "../../env";
import type { AppEnv } from "../../http/context";
import { notificationQueue } from "./queue";
import {
	drizzleNotificationRepository,
	type NotificationDedupeEntry,
} from "./repository";
import { notificationRoutes } from "./route";
import {
	createNotificationService,
	notificationService,
	pushEndpointResolver,
} from "./service";

function createQueryChain<T>(result: T) {
	return {
		from: () => ({ where: () => Promise.resolve(result) }),
	};
}

function createNotificationTestApp(userId = "user_owner") {
	return new Hono<AppEnv>()
		.use("*", async (c, next) => {
			c.set("user", {
				email: "owner@example.com",
				id: userId,
				name: "Owner",
			} as never);
			c.set("session", {
				activeOrganizationId: "org_1",
				id: "sess_1",
				userId,
			} as never);
			await next();
		})
		.route("/notifications", notificationRoutes);
}

describe("notification routes and fan-out controls", () => {
	afterEach(() => {
		mock.restore();
	});

	test("reports push registration only for the current account", async () => {
		const endpoint = "https://fcm.googleapis.com/fcm/send/test";
		const lookup = spyOn(
			drizzleNotificationRepository,
			"hasPushSubscription"
		).mockImplementation((userId) => Promise.resolve(userId === "user_owner"));
		const request = {
			body: JSON.stringify({ endpoint }),
			headers: { "content-type": "application/json" },
			method: "POST",
		};
		const owner = await createNotificationTestApp().request(
			"/notifications/push/status",
			request
		);
		const nextUser = await createNotificationTestApp("user_next").request(
			"/notifications/push/status",
			request
		);
		expect(await owner.json()).toMatchObject({ data: { subscribed: true } });
		expect(await nextUser.json()).toMatchObject({
			data: { subscribed: false },
		});
		expect(lookup.mock.calls).toEqual([
			["user_owner", endpoint],
			["user_next", endpoint],
		]);
	});

	test("rejects non-UUID notification ID before invoking service", async () => {
		const markSpy = spyOn(notificationService, "markAsRead");
		const app = createNotificationTestApp();

		const res = await app.request("/notifications/not-a-uuid/read", {
			method: "PATCH",
		});

		expect(res.status).toBe(400);
		expect(markSpy).not.toHaveBeenCalled();
	});

	test("lists paginated notifications with validated limit/offset params", async () => {
		const getSpy = spyOn(
			notificationService,
			"getUserNotifications"
		).mockResolvedValue({
			items: [],
			pagination: {
				hasMore: true,
				limit: 10,
				offset: 20,
				total: 35,
			},
			unreadCount: 4,
		});

		const app = createNotificationTestApp();
		const res = await app.request(
			"/notifications?limit=10&offset=20&unreadOnly=true"
		);

		expect(res.status).toBe(200);
		expect(getSpy).toHaveBeenCalledWith("user_owner", {
			limit: 10,
			offset: 20,
			unreadOnly: "true",
		});
	});

	test("returns 404 when markAsRead finds no matching user-owned row", async () => {
		spyOn(notificationService, "markAsRead").mockResolvedValue(null);
		const app = createNotificationTestApp();

		const res = await app.request(
			"/notifications/11111111-1111-4111-8111-111111111111/read",
			{ method: "PATCH" }
		);

		expect(res.status).toBe(404);
	});

	test("validates preference category and Web Push HTTPS subscription URLs", async () => {
		const saveSpy = spyOn(
			notificationService,
			"savePushSubscription"
		).mockResolvedValue({ id: "sub_1" } as never);
		const app = createNotificationTestApp();

		const badPrefRes = await app.request("/notifications/preferences", {
			body: JSON.stringify({
				category: "invalid_category",
				channel: "email",
				enabled: true,
			}),
			headers: { "content-type": "application/json" },
			method: "PATCH",
		});
		expect(badPrefRes.status).toBe(400);

		const validPushRes = await app.request("/notifications/push/subscribe", {
			body: JSON.stringify({
				endpoint: "https://push.example.com/v1/abc",
				keys: {
					auth: "auth-token",
					p256dh: "public-key",
				},
			}),
			headers: { "content-type": "application/json" },
			method: "POST",
		});
		expect(validPushRes.status).toBe(201);
		expect(saveSpy).toHaveBeenCalledTimes(1);

		const ssrfEndpoints = [
			"http://push.example.com/v1/abc",
			"https://localhost/push",
			"https://127.0.0.1/push",
			"https://169.254.169.254/latest/meta-data",
			"https://[::1]/push",
			"https://user:pass@push.example.com/v1/abc",
			"https://push.example.com:8443/v1/abc",
			"https://push.internal/v1/abc",
		];

		const rejectedResponses = await Promise.all(
			ssrfEndpoints.map((endpoint) =>
				app.request("/notifications/push/subscribe", {
					body: JSON.stringify({
						endpoint,
						keys: { auth: "auth-token", p256dh: "public-key" },
					}),
					headers: { "content-type": "application/json" },
					method: "POST",
				})
			)
		);
		for (const rejected of rejectedResponses) {
			expect(rejected.status).toBe(400);
		}
		expect(saveSpy).toHaveBeenCalledTimes(1);
	});

	test("savePushSubscription rejects hostnames resolving to private or metadata IPs", async () => {
		spyOn(pushEndpointResolver, "lookup").mockResolvedValueOnce([
			{ address: "169.254.169.254", family: 4 },
		]);

		await expect(
			notificationService.savePushSubscription("user_1", {
				endpoint: "https://rebind.example.com/v1/sub",
				keys: { auth: "auth-token", p256dh: "public-key" },
			})
		).rejects.toThrow("restricted network address");

		spyOn(pushEndpointResolver, "lookup").mockResolvedValueOnce([
			{ address: "10.0.0.5", family: 4 },
		]);

		await expect(
			notificationService.savePushSubscription("user_1", {
				endpoint: "https://internal-dns.example.com/v1/sub",
				keys: { auth: "auth-token", p256dh: "public-key" },
			})
		).rejects.toMatchObject({
			code: "BLOCKED_PUSH_ENDPOINT",
			field: "endpoint",
			path: ["endpoint"],
		});
	});

	test("savePushSubscription encrypts push keys at rest and omits keys from returned record", async () => {
		spyOn(pushEndpointResolver, "lookup").mockResolvedValueOnce([
			{ address: "93.184.216.34", family: 4 },
		]);

		let persistedKeys: { auth: string; p256dh: string } | undefined;
		const testService = createNotificationService({
			...drizzleNotificationRepository,
			upsertPushSubscription: (params) => {
				persistedKeys = params.input.keys;
				return Promise.resolve({
					createdAt: params.updatedAt,
					endpoint: params.input.endpoint,
					id: "sub_enc_1",
					updatedAt: params.updatedAt,
					userAgent: params.input.userAgent ?? null,
					userId: params.userId,
				});
			},
		});

		const saved = await testService.savePushSubscription("user_1", {
			endpoint: "https://push.example.com/v1/enc",
			keys: { auth: "plain-auth", p256dh: "plain-p256dh" },
		});

		expect(persistedKeys).toBeDefined();
		expect(isEncryptedValue(persistedKeys?.auth)).toBe(true);
		expect(isEncryptedValue(persistedKeys?.p256dh)).toBe(true);
		expect(
			decryptSecretValue(persistedKeys?.auth ?? "", env.ENCRYPTION_SECRET)
		).toBe("plain-auth");
		expect(
			decryptSecretValue(persistedKeys?.p256dh ?? "", env.ENCRYPTION_SECRET)
		).toBe("plain-p256dh");
		expect("keys" in (saved ?? {})).toBe(false);
	});

	test("sendToOrganizationAdmins deduplicates and fans out to owners and roles with notification:manage", async () => {
		let selectCall = 0;
		spyOn(db, "select").mockImplementation((() => {
			selectCall += 1;
			if (selectCall === 1) {
				return createQueryChain([
					{ role: "owner", userId: "user_1" },
					{ role: "admin, member", userId: "user_2" },
					{ role: "admin", userId: "user_1" },
					{ role: "ops-lead", userId: "user_3" },
					{ role: "viewer", userId: "user_4" },
				]);
			}
			return createQueryChain([
				{
					permission: JSON.stringify({ notification: ["read", "manage"] }),
					role: "ops-lead",
				},
			]);
		}) as never);

		const addBulkSpy = spyOn(notificationQueue, "addBulk").mockResolvedValue(
			[] as never
		);

		await notificationService.sendToOrganizationAdmins("org_1", {
			category: "security",
			content: "Ownership changed",
			title: "Security Notice",
			type: "ownership_transfer",
		});

		expect(addBulkSpy).toHaveBeenCalledTimes(1);
		const jobs = addBulkSpy.mock.calls[0]?.[0] as Array<{
			data: { organizationId?: string; userId: string };
		}>;
		expect(jobs.map((j) => j.data.userId)).toEqual([
			"user_1",
			"user_2",
			"user_3",
		]);
		expect(jobs.every((j) => j.data.organizationId === "org_1")).toBe(true);
	});
});

describe("notification deduplication ledger", () => {
	afterEach(() => {
		mock.restore();
	});

	test("hasBeenSent and findSentDedupeKeys normalize keys and skip empty inputs", async () => {
		const hasBeenSentSpy = mock(async () => true);
		const findSentSpy = mock(async () => new Set(["low-balance:org_1"]));
		const service = createNotificationService({
			...drizzleNotificationRepository,
			findSentDedupeKeys: findSentSpy,
			hasBeenSent: hasBeenSentSpy,
		});

		expect(await service.hasBeenSent("user_1", "   ")).toBe(false);
		expect(hasBeenSentSpy).not.toHaveBeenCalled();

		expect(await service.hasBeenSent("user_1", " low-balance:org_1 ")).toBe(
			true
		);
		expect(hasBeenSentSpy).toHaveBeenCalledWith("user_1", "low-balance:org_1");

		expect(await service.findSentDedupeKeys("user_1", [" ", ""])).toEqual(
			new Set()
		);
		expect(findSentSpy).not.toHaveBeenCalled();

		const sent = await service.findSentDedupeKeys("user_1", [
			" low-balance:org_1 ",
			"other-key",
		]);
		expect(sent).toEqual(new Set(["low-balance:org_1"]));
		expect(findSentSpy).toHaveBeenCalledWith("user_1", [
			"low-balance:org_1",
			"other-key",
		]);
	});

	test("sendNotification claims dedupeKey once, skips duplicates, and passes idempotencyKey", async () => {
		const claimedKeys = new Set<string>();
		const claimSpy = mock(async (entries: readonly NotificationDedupeEntry[]) =>
			entries
				.filter((entry) => {
					const id = `${entry.userId}:${entry.dedupeKey}`;
					if (claimedKeys.has(id)) {
						return false;
					}
					claimedKeys.add(id);
					return true;
				})
				.map((entry) => ({
					dedupeKey: entry.dedupeKey,
					userId: entry.userId,
				}))
		);
		const addSpy = spyOn(notificationQueue, "add").mockResolvedValue({
			id: "job_1",
		} as never);

		const service = createNotificationService({
			...drizzleNotificationRepository,
			claimDedupeEntries: claimSpy,
		});

		const payload = {
			category: "billing" as const,
			content: "Workspace balance is low",
			organizationId: "org_1",
			title: "Low balance",
			type: "low_balance",
			userId: "user_1",
		};

		const first = await service.sendNotification(payload, {
			dedupeKey: "low-balance:org_1:2026-12-14",
			dedupeTtlMs: 86_400_000,
		});
		const second = await service.sendNotification(payload, {
			dedupeKey: "low-balance:org_1:2026-12-14",
			dedupeTtlMs: 86_400_000,
		});

		expect(first).toEqual({ deduplicated: false, enqueued: true });
		expect(second).toEqual({ deduplicated: true, enqueued: false });
		expect(addSpy).toHaveBeenCalledTimes(1);
		expect(addSpy.mock.calls[0]?.[1]).toMatchObject({
			idempotencyKey: "low-balance:org_1:2026-12-14",
			userId: "user_1",
		});
	});

	test("sendNotification releases claimed dedupeKey when queue enqueue fails", async () => {
		const releaseSpy = mock(async () => undefined);
		const service = createNotificationService({
			...drizzleNotificationRepository,
			claimDedupeEntries: mock(
				async (entries: readonly NotificationDedupeEntry[]) =>
					entries.map((entry) => ({
						dedupeKey: entry.dedupeKey,
						userId: entry.userId,
					}))
			),
			releaseDedupeEntries: releaseSpy,
		});
		spyOn(notificationQueue, "add").mockRejectedValue(
			new Error("Redis unavailable")
		);

		await expect(
			service.sendNotification(
				{
					category: "billing",
					content: "Low balance",
					title: "Alert",
					type: "low_balance",
					userId: "user_1",
				},
				{ dedupeKey: "low-balance:org_1" }
			)
		).rejects.toThrow("Redis unavailable");

		expect(releaseSpy).toHaveBeenCalledWith([
			{ dedupeKey: "low-balance:org_1", userId: "user_1" },
		]);
	});

	test("sendToOrganizationAdmins batch-deduplicates recipients and skips already-notified admins", async () => {
		const addBulkSpy = spyOn(notificationQueue, "addBulk").mockResolvedValue(
			[] as never
		);
		const service = createNotificationService({
			...drizzleNotificationRepository,
			claimDedupeEntries: mock(
				async (entries: readonly NotificationDedupeEntry[]) =>
					// Simulate user_1 already notified, only user_2 newly claimed
					entries
						.filter((entry) => entry.userId === "user_2")
						.map((entry) => ({
							dedupeKey: entry.dedupeKey,
							userId: entry.userId,
						}))
			),
			findOrganizationMembersAndRoles: mock(async () => ({
				customRoles: [],
				members: [
					{ role: "owner", userId: "user_1" },
					{ role: "admin", userId: "user_2" },
				],
			})),
		});

		await service.sendToOrganizationAdmins(
			"org_1",
			{
				category: "billing",
				content: "Credits running low",
				title: "Low credits",
				type: "low_balance",
			},
			{ dedupeKey: "low-balance:org_1:2026-12-14" }
		);

		expect(addBulkSpy).toHaveBeenCalledTimes(1);
		const jobs = addBulkSpy.mock.calls[0]?.[0] as Array<{
			data: { idempotencyKey?: string; userId: string };
		}>;
		expect(jobs).toHaveLength(1);
		expect(jobs[0]?.data).toMatchObject({
			idempotencyKey: "low-balance:org_1:2026-12-14",
			userId: "user_2",
		});
	});
});
