import {
	afterEach,
	beforeEach,
	describe,
	expect,
	mock,
	spyOn,
	test,
} from "bun:test";
import { auth } from "../lib/auth";
import { redis } from "../lib/redis/client";
import {
	hasOrgPermission,
	requireOrgOwner,
} from "../middleware/org-permission";
import { billingRoutes } from "../modules/billing/route";
import { billingService } from "../modules/billing/service";
import { notificationRoutes } from "../modules/notification/route";
import { notificationService } from "../modules/notification/service";
import { drizzleOrganizationRepository } from "../modules/organization/repository";
import { organizationRoutes } from "../modules/organization/route";
import {
	createTestSession,
	describeTenantRoute,
} from "../testing/tenant-authorization";
import { createApp } from "./app";
import { createPublicRouter, createTenantRouter } from "./routers";

const app = createApp()
	.route("/billing", billingRoutes)
	.route("/organizations", organizationRoutes)
	.route(
		"/public",
		createPublicRouter().get("/", (c) => c.text("ok"))
	)
	.route("/notifications", notificationRoutes)
	.route(
		"/tenant",
		createTenantRouter()
			.get("/owner/:orgId", requireOrgOwner(), (c) => c.json(c.var.actor))
			.get("/:organizationId", hasOrgPermission("storage:read"), (c) =>
				c.json(c.var.actor)
			)
			.get("/", hasOrgPermission("storage:read"), (c) => c.json(c.var.actor))
	);

describe("scoped routers", () => {
	beforeEach(() => {
		spyOn(redis, "eval").mockResolvedValue([1, 60]);
	});
	afterEach(() => mock.restore());

	test("only public routes allow anonymous access", async () => {
		spyOn(auth.api, "getSession").mockResolvedValue(null);
		expect((await app.request("/public")).status).toBe(200);
		expect((await app.request("/notifications")).status).toBe(401);
	});

	test("account discovery works without an active organization", async () => {
		spyOn(auth.api, "getSession").mockResolvedValue(createTestSession(null));
		const list = spyOn(
			drizzleOrganizationRepository,
			"findUserOrganizations"
		).mockResolvedValue([]);
		expect((await app.request("/organizations")).status).toBe(200);
		expect(list).toHaveBeenCalledWith("user_test");
		expect((await app.request("/organizations/current")).status).toBe(400);
	});

	test.each(["POST", "DELETE"])(
		"%s unsubscribe uses the signed-in account without a workspace",
		async (method) => {
			spyOn(auth.api, "getSession").mockResolvedValue(createTestSession(null));
			const unsubscribe = spyOn(
				notificationService,
				"deletePushSubscription"
			).mockResolvedValue({ success: true });
			const endpoint = "https://example.com/push";
			const response = await app.request("/notifications/push/unsubscribe", {
				body: JSON.stringify({ endpoint, userId: "other" }),
				headers: { "content-type": "application/json" },
				method,
			});
			expect(response.status).toBe(200);
			expect(unsubscribe).toHaveBeenCalledTimes(1);
			expect(unsubscribe).toHaveBeenCalledWith("user_test", endpoint);
		}
	);

	test.each([
		["user_test", "org_other"],
		["other", "org_1"],
	] as const)(
		"rejects a prefilled actor %s/%s that conflicts with the verified session",
		async (userId, organizationId) => {
			spyOn(auth.api, "getSession").mockResolvedValue(
				createTestSession("org_1")
			);
			const check = spyOn(auth.api, "hasPermission").mockResolvedValue({
				error: null,
				success: true,
			});
			const scoped = createApp()
				.use("*", async (c, next) => {
					c.set("actor", { userId, organizationId });
					await next();
				})
				.route(
					"/",
					createTenantRouter().get(
						"/data",
						hasOrgPermission("storage:read"),
						(c) => c.json(c.var.actor)
					)
				);
			expect((await scoped.request("/data")).status).toBe(401);
			expect(check).not.toHaveBeenCalled();
		}
	);

	test("conflicting session and user IDs fail before permission or owner checks", async () => {
		const identity = createTestSession("org_1");
		identity.session.userId = "other";
		spyOn(auth.api, "getSession").mockResolvedValue(identity);
		const check = spyOn(auth.api, "hasPermission").mockResolvedValue({
			error: null,
			success: true,
		});
		expect((await app.request("/tenant")).status).toBe(401);
		expect((await app.request("/tenant/owner/org_1")).status).toBe(401);
		expect(check).not.toHaveBeenCalled();
	});

	test("a blank organization keeps the missing-organization error contract", async () => {
		spyOn(auth.api, "getSession").mockResolvedValue(createTestSession("   "));
		const res = await app.request("/tenant");
		expect(res.status).toBe(400);
		expect(await res.json()).toMatchObject({
			success: false,
			error: { issues: [{ code: "MISSING_ORG_ID", path: ["organizationId"] }] },
		});
	});

	test("tenant actors come from the session", async () => {
		spyOn(auth.api, "getSession").mockResolvedValue(createTestSession("org_1"));
		spyOn(auth.api, "hasPermission").mockResolvedValue({
			error: null,
			success: true,
		});
		expect((await app.request("/tenant/org_other")).status).toBe(403);
		expect((await app.request("/tenant/owner/org_other")).status).toBe(403);
		expect(auth.api.hasPermission).not.toHaveBeenCalled();
		expect((await app.request("/tenant/org_1")).status).toBe(200);
		expect(await (await app.request("/tenant?userId=other")).json()).toEqual({
			organizationId: "org_1",
			userId: "user_test",
		});
	});

	describeTenantRoute({
		path: "/tenant",
		permission: "storage:read",
		request: (path, headers) => app.request(path, { headers }),
	});

	describe("billing", () => {
		beforeEach(() => {
			spyOn(billingService, "getCatalog").mockResolvedValue({
				enabled: false,
				hasMockProvider: false,
				packs: [],
				providers: [],
			});
		});
		describeTenantRoute({
			path: "/billing/catalog",
			permission: "billing:read",
			request: (path, headers) => app.request(path, { headers }),
		});
	});
});
