import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import type { TenantMismatchSecurityEvent } from "../lib/tenant";
import { createTenantBoundaryMiddleware } from "./tenant-boundary";

const TENANT_A = "org_tenant_a";
const TENANT_B = "org_tenant_b";

function createTenantApp(
	mismatches: TenantMismatchSecurityEvent[] = [],
	activeOrganizationId: string | null = TENANT_A
) {
	return new Hono()
		.use("*", async (c, next) => {
			c.set("session" as never, { activeOrganizationId } as never);
			await next();
		})
		.use(
			"*",
			createTenantBoundaryMiddleware({
				onMismatch: (_c, event) => {
					mismatches.push(event);
				},
			})
		)
		.all("/records/:id", (c) => c.json({ ok: true }));
}

describe("tenant boundary middleware", () => {
	test("allows requests that do not override organizationId", async () => {
		const res = await createTenantApp().request("/records/1");
		expect(res.status).toBe(200);
	});

	test("allows requests whose organizationId matches the session", async () => {
		const res = await createTenantApp().request(
			`/records/1?organizationId=${TENANT_A}`
		);
		expect(res.status).toBe(200);
	});

	test.each([
		["query", `/records/1?organizationId=${TENANT_B}`, {}],
		["query", `/records/1?orgId=${TENANT_B}`, {}],
		["header", "/records/1", { headers: { "x-organization-id": TENANT_B } }],
	] as const)(
		"rejects cross-tenant organizationId in %s",
		async (source, path, init) => {
			const mismatches: TenantMismatchSecurityEvent[] = [];
			const res = await createTenantApp(mismatches).request(path, init);
			const body = (await res.json()) as {
				error: { issues: Array<{ code: string }> };
			};

			expect(res.status).toBe(403);
			expect(body.error.issues[0]?.code).toBe("CROSS_TENANT_ACCESS_DENIED");
			expect(mismatches).toEqual([
				{
					reason: "CROSS_TENANT_MISMATCH",
					source,
					attemptedOrganizationId: TENANT_B,
					activeOrganizationId: TENANT_A,
				},
			]);
		}
	);

	test("does not inspect request bodies and leaves them readable downstream", async () => {
		const app = new Hono()
			.use("*", async (c, next) => {
				c.set("session" as never, { activeOrganizationId: TENANT_A } as never);
				await next();
			})
			.use("*", createTenantBoundaryMiddleware())
			.post("/records", async (c) => c.json(await c.req.json()));

		const res = await app.request("/records", {
			body: JSON.stringify({ name: "ok", organizationId: TENANT_A }),
			headers: { "content-type": "application/json" },
			method: "POST",
		});

		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ name: "ok", organizationId: TENANT_A });
	});

	test("defers to auth/membership middleware when there is no active org", async () => {
		const res = await createTenantApp([], null).request(
			`/records/1?organizationId=${TENANT_B}`
		);
		expect(res.status).toBe(200);
	});
});
