import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { Hono } from "hono";
import type { AppEnv } from "../http/context";
import { auth } from "../lib/auth";
import { createTestSession } from "../testing/tenant-authorization";
import { hasAnyOrgPermission, hasOrgPermission } from "./org-permission";

function authenticatedRouter() {
	const { user, session } = createTestSession("org_1");
	return new Hono<AppEnv>().use("*", async (c, next) => {
		c.set("user", user);
		c.set("session", session);
		await next();
	});
}

describe("organization permission middleware", () => {
	afterEach(() => {
		mock.restore();
	});

	test("hasOrgPermission enforces Better Auth dynamic RBAC and caches repeated checks", async () => {
		const permApp = authenticatedRouter().get(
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

	test.each([
		[true, false, 200, 1],
		[false, true, 200, 2],
		[false, false, 403, 2],
	] as const)(
		"checks alternatives in order (%s, %s)",
		async (first, second, status, calls) => {
			const check = spyOn(auth.api, "hasPermission")
				.mockResolvedValueOnce({ error: null, success: first })
				.mockResolvedValueOnce({ error: null, success: second });
			const app = authenticatedRouter().get(
				"/",
				hasAnyOrgPermission(["ai:read", "billing:read"]),
				(c) => c.text("ok")
			);
			expect((await app.request("/")).status).toBe(status);
			expect(check).toHaveBeenCalledTimes(calls);
			expect(check.mock.calls[0]?.[0]?.body.permissions).toEqual({
				ai: ["read"],
			});
			if (calls === 2) {
				expect(check.mock.calls[1]?.[0]?.body.permissions).toEqual({
					billing: ["read"],
				});
			}
		}
	);

	test("a cached alternative avoids additional permission checks", async () => {
		const check = spyOn(auth.api, "hasPermission").mockResolvedValue({
			error: null,
			success: true,
		});
		const app = authenticatedRouter().get(
			"/",
			hasOrgPermission("billing:read"),
			hasAnyOrgPermission(["ai:read", "billing:read"]),
			(c) => c.text("ok")
		);
		expect((await app.request("/")).status).toBe(200);
		expect(check).toHaveBeenCalledTimes(1);
	});

	test("permission provider errors deny access", async () => {
		const check = spyOn(auth.api, "hasPermission").mockRejectedValue(
			new Error("offline")
		);
		const app = authenticatedRouter().get(
			"/",
			hasOrgPermission("storage:read"),
			(c) => c.text("ok")
		);
		expect((await app.request("/")).status).toBe(403);
		expect(check).toHaveBeenCalledTimes(1);
	});

	test.each([
		"storage:read:extra",
		"storage:read:",
		":read",
		"storage:",
		"storage: read",
	])(
		"rejects invalid permission %s before any provider call",
		async (permission) => {
			const check = spyOn(auth.api, "hasPermission").mockResolvedValue({
				error: null,
				success: true,
			});
			// @ts-expect-error Exercise untyped JavaScript callers.
			const guard = hasAnyOrgPermission(["ai:read", permission]);
			const app = authenticatedRouter().get("/", guard, (c) => c.text("ok"));
			const res = await app.request("/");
			expect(res.status).toBe(400);
			expect(await res.json()).toMatchObject({
				error: { issues: [{ code: "INVALID_PERMISSION" }] },
			});
			expect(check).not.toHaveBeenCalled();
		}
	);
});

test("permission names must match declared resource/action pairs", () => {
	// @ts-expect-error Unknown resource.
	hasOrgPermission("storag:read");
	// @ts-expect-error Valid action on a different resource.
	hasAnyOrgPermission(["ai:read", "storage:execute"]);
	expect(hasAnyOrgPermission(["ai:execute", "billing:read"])).toBeFunction();
});
