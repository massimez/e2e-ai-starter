import { describe, expect, mock, test } from "bun:test";
import { createNotificationRoutes } from "../modules/notification/route";
import { notificationService } from "../modules/notification/service";
import { createStorageRoutes } from "../modules/storage/route";
import { storageService } from "../modules/storage/service";
import { createTestSession } from "../testing/tenant-authorization";
import { stubService } from "../testing/test-app";
import type { RequestProviders } from "./context";
import { createRouter } from "./routers";

function setup(organizationId: string | null, grant = false) {
	const resolveSession = mock(() =>
		Promise.resolve(createTestSession(organizationId))
	);
	const hasPermission = mock(() => Promise.resolve(grant));
	const checkRateLimit = mock(
		(_actor: string, operation: string, _limit: number, _seconds: number) =>
			Promise.resolve({
				success: operation !== "storage:index",
				remaining: 0,
				reset: Date.now() / 1000 + 30,
			})
	);
	const providers: RequestProviders = {
		resolveSession,
		hasPermission,
		checkRateLimit,
		isOrgOwner: () => Promise.resolve(false),
	};
	const notifications = createNotificationRoutes(
		stubService(notificationService, {
			getUnreadCount: () => Promise.resolve(0),
			getPreferences: () => Promise.resolve([]),
			hasPushSubscription: () => Promise.resolve(false),
		})
	);
	const app = createRouter()
		.use("*", async (c, next) => {
			c.set("providers", providers);
			await next();
		})
		.basePath("/api")
		.route("/storage", createStorageRoutes(stubService(storageService)))
		.route("/notifications", notifications);
	return { app, resolveSession, hasPermission, checkRateLimit };
}

describe("storage route groups", () => {
	test.each([
		["POST", "/presign", "create"],
		["POST", "/commit", "create"],
		["GET", "", "read"],
		["GET", "/usage", "read"],
		["DELETE", "", "delete"],
		["GET", "/folders", "read"],
		["POST", "/folders", "create"],
		["PATCH", "/folders/item", "update"],
		["DELETE", "/folders/item", "delete"],
		["PATCH", "/files/item", "update"],
		["POST", "/files/item/reindex", "create"],
		["GET", "/files/item/url", "read"],
		["GET", "/files/item", "read"],
		["DELETE", "/files/item", "delete"],
	] as const)(
		"%s /api/storage%s checks storage:%s before validation",
		async (method, path, action) => {
			const { app, resolveSession, hasPermission, checkRateLimit } =
				setup("org_test");
			const response = await app.request(`/api/storage${path}`, { method });
			expect(response.status).toBe(403);
			expect(resolveSession).toHaveBeenCalledTimes(1);
			expect(checkRateLimit).toHaveBeenCalledTimes(1);
			expect(hasPermission).toHaveBeenCalledTimes(1);
			expect(hasPermission).toHaveBeenCalledWith(
				"org_test",
				`storage:${action}`,
				expect.any(Headers)
			);
		}
	);

	test("reindexing keeps its additional limit after authorization", async () => {
		const { app, checkRateLimit } = setup("org_test", true);
		const response = await app.request("/api/storage/files/item/reindex", {
			method: "POST",
		});
		expect(response.status).toBe(429);
		expect(checkRateLimit.mock.calls).toEqual([
			[
				"user:user_test:tenant:org_test",
				"POST:/api/storage/files/item/reindex",
				120,
				60,
			],
			["user:user_test:tenant:org_test", "storage:index", 15, 60],
		]);
	});
});

test.each([
	["GET", "/unread-count"],
	["GET", "/preferences"],
	["POST", "/push/status"],
] as const)(
	"%s /api/notifications%s runs one account rate limit without a tenant",
	async (method, path) => {
		const { app, resolveSession, hasPermission, checkRateLimit } = setup(null);
		const response = await app.request(`/api/notifications${path}`, {
			method,
			headers: { "content-type": "application/json" },
			body:
				method === "POST"
					? JSON.stringify({ endpoint: "https://example.com/push" })
					: undefined,
		});
		expect(response.status).toBe(200);
		expect(resolveSession).toHaveBeenCalledTimes(1);
		expect(hasPermission).not.toHaveBeenCalled();
		expect(checkRateLimit.mock.calls).toEqual([
			[
				"user:user_test:tenant:personal",
				`${method}:/api/notifications${path}`,
				120,
				60,
			],
		]);
	}
);
