import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import type { Database } from "@workspace/db";
import { createApp } from "../../http/app";
import type { AuditLogRecord } from "../../lib/audit";
import { auth } from "../../lib/auth/index";
import {
	registerTenantCleanupHook,
	unregisterTenantCleanupHook,
} from "../../lib/hooks";
import { redis } from "../../lib/redis/client";
import {
	createAccessAuditMiddleware,
	drainAuditLogs,
} from "../../middleware/audit";
import { createAccountRoutes } from "./route";
import { createAccountService } from "./service";

function createTestUserSession(userId = "user_1") {
	return {
		session: {
			activeOrganizationId: "org_1",
			createdAt: new Date(),
			expiresAt: new Date(Date.now() + 60_000),
			id: "sess_1",
			impersonatedBy: null,
			ipAddress: "127.0.0.1",
			token: "tok_1",
			updatedAt: new Date(),
			userAgent: "bun-test",
			userId,
		},
		user: {
			banned: false,
			createdAt: new Date(),
			email: "alice@example.com",
			emailVerified: true,
			id: userId,
			image: null,
			name: "Alice",
			role: "user",
			twoFactorEnabled: false,
			updatedAt: new Date(),
		},
	};
}

describe("self-serve account deletion (GDPR Art. 17)", () => {
	afterEach(() => {
		unregisterTenantCleanupHook("test-account-cleanup");
		mock.restore();
	});

	test("blocks deletion when user is the sole owner of a workspace", async () => {
		let selectCall = 0;
		const deleteSpy = mock(() => ({ where: () => Promise.resolve() }));
		const fakeDb = {
			delete: deleteSpy,
			select: () => ({
				from: () => ({
					where: () => {
						selectCall += 1;
						if (selectCall === 1) {
							return Promise.resolve([
								{ organizationId: "org_1", role: "owner" },
							]);
						}
						return Promise.resolve([
							{ organizationId: "org_1", role: "owner", userId: "user_1" },
							{ organizationId: "org_1", role: "member", userId: "user_2" },
						]);
					},
				}),
			}),
		} as unknown as Database;

		const service = createAccountService(fakeDb);
		await expect(service.deleteCurrentAccount("user_1")).rejects.toMatchObject({
			code: "SOLE_OWNER_ORGANIZATION_EXISTS",
			statusCode: 409,
		});
		expect(deleteSpy).not.toHaveBeenCalled();
	});

	test("runs per-user tenant cleanup hooks and deletes user when no sole-owned workspaces remain", async () => {
		const cleanupCalls: Array<{
			deleteOrganizationKnowledge?: boolean;
			organizationId: string;
			userIds: readonly string[];
		}> = [];
		registerTenantCleanupHook("test-account-cleanup", async (params) => {
			await Promise.resolve();
			cleanupCalls.push(params);
		});

		let selectCall = 0;
		const deleteSpy = mock(() => ({ where: () => Promise.resolve() }));
		const fakeDb = {
			delete: deleteSpy,
			select: () => ({
				from: () => ({
					where: () => {
						selectCall += 1;
						if (selectCall === 1) {
							return Promise.resolve([
								{ organizationId: "org_1", role: "owner" },
								{ organizationId: "org_2", role: "member" },
							]);
						}
						return Promise.resolve([
							{ organizationId: "org_1", role: "owner", userId: "user_1" },
							{ organizationId: "org_1", role: "owner", userId: "user_2" },
						]);
					},
				}),
			}),
		} as unknown as Database;

		const service = createAccountService(fakeDb);
		const result = await service.deleteCurrentAccount("user_1");

		expect(result).toEqual({ deleted: true, userId: "user_1" });
		expect(cleanupCalls).toEqual([
			{
				deleteOrganizationKnowledge: false,
				organizationId: "org_1",
				userIds: ["user_1"],
			},
			{
				deleteOrganizationKnowledge: false,
				organizationId: "org_2",
				userIds: ["user_1"],
			},
		]);
		expect(deleteSpy).toHaveBeenCalledTimes(1);
	});

	test("DELETE /api/account requires confirmation literal DELETE", async () => {
		spyOn(redis, "eval").mockResolvedValue([1, 60]);
		spyOn(auth.api, "getSession").mockResolvedValue(
			createTestUserSession() as never
		);
		const deleteCurrentAccount = mock(async (userId: string) => ({
			deleted: true as const,
			userId,
		}));
		const app = createApp().route(
			"/api/account",
			createAccountRoutes({ deleteCurrentAccount })
		);

		const badRes = await app.request("/api/account", {
			body: JSON.stringify({ confirmation: "nope" }),
			headers: { "content-type": "application/json" },
			method: "DELETE",
		});
		expect(badRes.status).toBe(400);
		expect(deleteCurrentAccount).not.toHaveBeenCalled();

		const okRes = await app.request("/api/account", {
			body: JSON.stringify({ confirmation: "DELETE" }),
			headers: { "content-type": "application/json" },
			method: "DELETE",
		});
		expect(okRes.status).toBe(200);
		expect(okRes.headers.get("Cache-Control")).toBe("no-store");
		expect(deleteCurrentAccount).toHaveBeenCalledWith("user_1");
	});

	test("DELETE /api/account records audit log with null userId after deletion to avoid FK violation", async () => {
		spyOn(redis, "eval").mockResolvedValue([1, 60]);
		spyOn(auth.api, "getSession").mockResolvedValue(
			createTestUserSession("user_erased") as never
		);
		const auditRecords: AuditLogRecord[] = [];
		const deleteCurrentAccount = mock(async (userId: string) => ({
			deleted: true as const,
			userId,
		}));
		const app = createApp();
		app.use(
			"*",
			createAccessAuditMiddleware({
				writeAuditLog: (record) => {
					auditRecords.push(record);
					return Promise.resolve();
				},
			})
		);
		app.route("/api/account", createAccountRoutes({ deleteCurrentAccount }));

		const res = await app.request("/api/account", {
			body: JSON.stringify({ confirmation: "DELETE" }),
			headers: { "content-type": "application/json" },
			method: "DELETE",
		});
		expect(res.status).toBe(200);
		await drainAuditLogs();

		expect(auditRecords).toHaveLength(1);
		expect(auditRecords[0]).toMatchObject({
			action: "account.delete",
			entityId: "user_erased",
			entityType: "user",
			organizationId: null,
			userId: null,
		});
	});
});
