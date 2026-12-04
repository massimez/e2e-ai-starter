import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import type { AuditLogRecord } from "../lib/audit";
import type { AppEnv } from "../lib/create-hono-app";
import { createAccessAuditMiddleware, drainAuditLogs } from "./audit";

describe("access audit middleware", () => {
	test("records write mutations and 403 denials while ignoring benign GETs", async () => {
		const recorded: AuditLogRecord[] = [];
		const app = new Hono<AppEnv>()
			.use("*", async (c, next) => {
				c.set("user", { id: "user_1" } as never);
				c.set("session", { activeOrganizationId: "org_1" } as never);
				await next();
			})
			.use(
				"*",
				createAccessAuditMiddleware({
					scope: "api",
					writeAuditLog: (record) => {
						recorded.push(record);
						return Promise.resolve();
					},
				})
			)
			.get("/api/health", (c) => c.json({ ok: true }))
			.get("/api/forbidden", (c) => c.json({ ok: false }, 403))
			.post("/api/storage/12345678-1234-4234-8234-123456789012", (c) =>
				c.json({ ok: true }, 201)
			);

		await app.request("/api/health");
		await drainAuditLogs();
		expect(recorded).toHaveLength(0);

		await app.request("/api/forbidden");
		await app.request("/api/storage/12345678-1234-4234-8234-123456789012", {
			method: "POST",
		});
		await drainAuditLogs();

		expect(recorded).toHaveLength(2);
		expect(recorded[0]?.action).toBe("security.access_denied");
		expect(recorded[1]?.action).toBe("api.storage.create");
		expect(recorded[1]?.entityId).toBe("12345678-1234-4234-8234-123456789012");
		expect(recorded[1]?.organizationId).toBe("org_1");
		expect(recorded[1]?.userId).toBe("user_1");
	});

	test("records session.impersonatedBy in audit log details when present", async () => {
		const recorded: AuditLogRecord[] = [];
		const app = new Hono<AppEnv>()
			.use("*", async (c, next) => {
				c.set("user", { id: "target_user" } as never);
				c.set("session", {
					activeOrganizationId: "org_1",
					impersonatedBy: "admin_support_7",
				} as never);
				await next();
			})
			.use(
				"*",
				createAccessAuditMiddleware({
					scope: "api",
					writeAuditLog: (record) => {
						recorded.push(record);
						return Promise.resolve();
					},
				})
			)
			.post("/api/organizations/current", (c) => c.json({ ok: true }));

		await app.request("/api/organizations/current", { method: "POST" });
		await drainAuditLogs();

		expect(recorded).toHaveLength(1);
		expect(recorded[0]?.details?.impersonatedBy).toBe("admin_support_7");
	});

	test("resolves authenticated actor and active organization on /api/auth/* routes without authMiddleware", async () => {
		const recorded: AuditLogRecord[] = [];
		let signedOut = false;
		const app = new Hono<AppEnv>()
			.use(
				"*",
				createAccessAuditMiddleware({
					resolveSession: () => {
						if (signedOut) {
							return Promise.resolve(null);
						}
						return Promise.resolve({
							session: {
								activeOrganizationId: "org_tenant_1",
								userId: "usr_tenant_1",
							},
							user: { id: "usr_tenant_1" },
						});
					},
					scope: "app",
					writeAuditLog: (record) => {
						recorded.push(record);
						return Promise.resolve();
					},
				})
			)
			.post("/api/auth/organization/invite-member", (c) => c.json({ ok: true }))
			.post("/api/auth/sign-out", (c) => {
				signedOut = true;
				return c.json({ ok: true });
			});

		await app.request("/api/auth/organization/invite-member", {
			headers: { cookie: "better-auth.session_token=valid" },
			method: "POST",
		});
		await app.request("/api/auth/sign-out", {
			headers: { cookie: "better-auth.session_token=valid" },
			method: "POST",
		});
		await drainAuditLogs();

		expect(recorded).toHaveLength(2);
		expect(recorded[0]?.userId).toBe("usr_tenant_1");
		expect(recorded[0]?.organizationId).toBe("org_tenant_1");
		expect(recorded[1]?.userId).toBe("usr_tenant_1");
		expect(recorded[1]?.organizationId).toBe("org_tenant_1");
	});

	test("pre-captures stop-impersonating actor, skips double lookup on 401, and avoids org pollution on /api/admin/*", async () => {
		const recorded: AuditLogRecord[] = [];
		let resolverCalls = 0;
		let impersonationStopped = false;

		const app = new Hono<AppEnv>()
			.use(
				"*",
				createAccessAuditMiddleware({
					resolveSession: () => {
						resolverCalls += 1;
						if (impersonationStopped) {
							return Promise.resolve(null);
						}
						return Promise.resolve({
							session: {
								activeOrganizationId: "org_customer",
								impersonatedBy: "usr_superadmin",
								userId: "usr_customer",
							},
							user: { id: "usr_customer" },
						});
					},
					scope: "app",
					writeAuditLog: (record) => {
						recorded.push(record);
						return Promise.resolve();
					},
				})
			)
			.post("/api/auth/admin/stop-impersonating", (c) => {
				impersonationStopped = true;
				c.set("auditMeta", {
					action: "admin.user.impersonate_stop",
					entityType: "user",
					organizationId: null,
				});
				return c.json({ ok: true });
			})
			.get("/api/protected-401", (c) => {
				// Simulate authMiddleware rejecting with 401 after setting session/user to null
				c.set("session", null);
				c.set("user", null);
				return c.json({ error: "Unauthorized" }, 401);
			})
			.post("/api/admin/users/usr_target/ban", (c) => {
				c.set("user", { id: "usr_superadmin" } as never);
				c.set("session", {
					activeOrganizationId: "org_operator_personal",
					userId: "usr_superadmin",
				} as never);
				c.set("auditMeta", {
					action: "admin.user.ban",
					details: { reason: "Abuse" },
					entityId: "usr_target",
					entityType: "user",
					organizationId: null,
				});
				return c.json({ ok: true });
			});

		await app.request("/api/auth/admin/stop-impersonating", {
			headers: { cookie: "better-auth.session_token=imp" },
			method: "POST",
		});
		expect(resolverCalls).toBe(1);

		await app.request("/api/protected-401", {
			headers: { cookie: "better-auth.session_token=stale" },
			method: "GET",
		});
		await app.request("/api/admin/users/usr_target/ban", { method: "POST" });
		await drainAuditLogs();

		// 401 after authMiddleware must NOT call resolveSession a second time
		expect(resolverCalls).toBe(1);
		expect(recorded).toHaveLength(3);

		// stop-impersonating keeps pre-captured actor & impersonatedBy
		expect(recorded[0]?.action).toBe("admin.user.impersonate_stop");
		expect(recorded[0]?.userId).toBe("usr_customer");
		expect(recorded[0]?.details?.impersonatedBy).toBe("usr_superadmin");
		expect(recorded[0]?.organizationId).toBeNull();

		// /api/admin/* uses explicit auditMeta and does NOT inherit operator's activeOrganizationId
		expect(recorded[2]?.action).toBe("admin.user.ban");
		expect(recorded[2]?.entityId).toBe("usr_target");
		expect(recorded[2]?.organizationId).toBeNull();
		expect(recorded[2]?.details?.reason).toBe("Abuse");
	});

	test("enforces maxPendingWrites backpressure cap when audit writes stall", async () => {
		let releaseFirstWrite: (() => void) | undefined;
		const recorded: AuditLogRecord[] = [];
		const app = new Hono<AppEnv>()
			.use(
				"*",
				createAccessAuditMiddleware({
					maxPendingWrites: 1,
					scope: "api",
					writeAuditLog: async (record) => {
						if (!releaseFirstWrite) {
							await new Promise<void>((resolve) => {
								releaseFirstWrite = resolve;
							});
						}
						recorded.push(record);
					},
				})
			)
			.post("/api/items", (c) => c.json({ ok: true }));

		// First write stays in flight; second write hits maxPendingWrites cap and is dropped
		await app.request("/api/items", { method: "POST" });
		await app.request("/api/items", { method: "POST" });
		releaseFirstWrite?.();
		await drainAuditLogs();

		expect(recorded).toHaveLength(1);
	});
});
