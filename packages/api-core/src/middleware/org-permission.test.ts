import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { Hono } from "hono";
import { auth } from "../lib/auth";
import type { AppEnv } from "../lib/create-hono-app";
import { hasAnyOrgPermission, hasOrgPermission } from "./org-permission";

describe("organization permission middleware", () => {
	afterEach(() => {
		mock.restore();
	});

	test("hasOrgPermission enforces Better Auth dynamic RBAC and caches repeated checks", async () => {
		const permApp = new Hono<AppEnv>()
			.use("*", async (c, next) => {
				c.set("user", { id: "user_1" } as never);
				c.set("session", { activeOrganizationId: "org_1" } as never);
				await next();
			})
			.get(
				"/protected",
				hasOrgPermission("storage:read"),
				hasOrgPermission("storage:read"),
				(c) => c.json({ ok: true })
			);

		const permSpy = spyOn(auth.api, "hasPermission").mockResolvedValue({
			error: null,
			success: true,
		});
		const allowedRes = await permApp.request("/protected");
		expect(allowedRes.status).toBe(200);
		expect(permSpy).toHaveBeenCalledTimes(1);

		permSpy.mockResolvedValueOnce({ error: null, success: false });
		const deniedRes = await permApp.request("/protected");
		expect(deniedRes.status).toBe(403);
	});
});

test("permission names must match declared resource/action pairs", () => {
	// @ts-expect-error Unknown resource.
	hasOrgPermission("storag:read");
	// @ts-expect-error Valid action on a different resource.
	hasAnyOrgPermission(["ai:read", "storage:execute"]);
	expect(hasAnyOrgPermission(["ai:execute", "billing:read"])).toBeFunction();
});
