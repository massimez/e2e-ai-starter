import { describe, expect, mock, test } from "bun:test";
import { createTenantRouter } from "../http/routers";
import { requireOrgOwner } from "../middleware/org-permission";
import { createTestApp, stubService } from "./test-app";

const actor = { userId: "alice", organizationId: "org_a" };
const usagePath = "/api/storage/usage";

describe("isolated test applications", () => {
	test("concurrent requests use only their own actors, services and permissions", async () => {
		const getStorageUsage = mock((_organizationId: string) =>
			Promise.resolve({
				availableSpace: 100,
				currentUsage: 0,
				formattedCurrentUsage: "0 B",
				formattedStorageLimit: "100 B",
				storageLimit: 100,
				usagePercent: 0,
			})
		);
		const allowed = createTestApp({
			actor,
			permissions: ["storage:read"],
			services: { storage: { getStorageUsage } },
		});
		const denied = createTestApp({
			actor: { userId: "bob", organizationId: "org_b" },
			permissions: ["storage:create"],
		});
		const [first, second, third] = await Promise.all([
			allowed.request(usagePath),
			denied.request(usagePath),
			allowed.request(usagePath, { headers: { "x-organization-id": "org_b" } }),
		]);
		expect([first.status, second.status, third.status]).toEqual([
			200, 403, 403,
		]);
		expect(getStorageUsage.mock.calls).toEqual([["org_a"]]);
	});
	test("account routes work without a tenant and reject banned or anonymous callers", async () => {
		const path = "/api/notifications/unread-count";
		const getUnreadCount = mock((userId: string) =>
			Promise.resolve(userId === "alice" ? 4 : 0)
		);
		const account = createTestApp({
			actor: { userId: "alice" },
			services: { notifications: { getUnreadCount } },
		});
		expect(await (await account.request(path)).json()).toEqual({
			success: true,
			data: { unreadCount: 4 },
		});
		expect((await account.request(usagePath)).status).toBe(400);
		expect((await createTestApp().request(path)).status).toBe(401);
		expect(
			(await createTestApp({ actor: { ...actor, banned: true } }).request(path))
				.status
		).toBe(423);
	});
	test("project routes inherit the server-side owner check", async () => {
		const projects = createTenantRouter().get("/", requireOrgOwner(), (c) =>
			c.json(c.var.actor)
		);
		const member = createTestApp({ actor }).route("/projects", projects);
		const owner = createTestApp({ actor: { ...actor, owner: true } }).route(
			"/projects",
			projects
		);
		expect((await member.request("/api/projects")).status).toBe(403);
		expect(await (await owner.request("/api/projects")).json()).toEqual(actor);
	});

	test("unconfigured methods cannot fall through to real storage", async () => {
		const app = createTestApp({ actor, permissions: ["storage:read"] });
		expect((await app.request(usagePath)).status).toBe(500);
	});
});

test("a partial service stub never calls the original implementation", () => {
	const original = mock(() => "live");
	const service = { read: original, write: original };
	const stub = stubService(service, { read: mock(() => "stub") });
	expect(stub.read()).toBe("stub");
	expect(() => stub.write()).toThrow("Missing service stub for write");
	expect(Object.getOwnPropertyDescriptor(stub, "write")).toBeUndefined();
	expect(Object.keys(stub)).toEqual(["read"]);
	Reflect.set(stub, "read", () => "changed");
	expect(service.read).toBe(original);
	expect(original).not.toHaveBeenCalled();
});
