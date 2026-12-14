import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { createApp } from "../../../http/app";
import type { AuditLogRecord } from "../../../lib/audit";
import { auth } from "../../../lib/auth/index";
import {
	createAccessAuditMiddleware,
	drainAuditLogs,
} from "../../../middleware/audit";
import { adminRoutes } from "../route";
import {
	DEFAULT_PLATFORM_SETTINGS,
	updatePlatformSettingsSchema,
} from "./schema";
import { platformSettingsService } from "./service";

function createAdminSession() {
	return {
		session: {
			activeOrganizationId: null,
			createdAt: new Date(),
			expiresAt: new Date(Date.now() + 60_000),
			id: "sess_admin_1",
			impersonatedBy: null,
			ipAddress: "127.0.0.1",
			token: "token_admin_1",
			updatedAt: new Date(),
			userAgent: "bun-test",
			userId: "usr_admin_1",
		},
		user: {
			banned: false,
			createdAt: new Date(),
			email: "admin@example.com",
			emailVerified: true,
			id: "usr_admin_1",
			image: null,
			name: "Platform Admin",
			role: "admin",
			twoFactorEnabled: true,
			updatedAt: new Date(),
		},
	};
}

describe("admin global platform settings", () => {
	afterEach(() => {
		mock.restore();
	});

	test("validates platform settings schema bounds", () => {
		expect(updatePlatformSettingsSchema.safeParse({}).success).toBe(false);
		expect(
			updatePlatformSettingsSchema.safeParse({ lowBalanceCooldownHours: 0 })
				.success
		).toBe(false);
		expect(
			updatePlatformSettingsSchema.safeParse({ workspaceBriefCreditCost: 0 })
				.success
		).toBe(false);
		expect(
			updatePlatformSettingsSchema.parse({
				defaultLowBalanceThreshold: 10,
				defaultMonthlySpendLimit: 500,
				workspaceBriefCreditCost: 5,
			})
		).toEqual({
			defaultLowBalanceThreshold: 10,
			defaultMonthlySpendLimit: 500,
			workspaceBriefCreditCost: 5,
		});
	});

	test("reads and updates global settings with audit logging", async () => {
		const auditRecords: AuditLogRecord[] = [];
		spyOn(auth.api, "getSession").mockResolvedValue(
			createAdminSession() as never
		);
		spyOn(platformSettingsService, "getSettings").mockResolvedValue({
			...DEFAULT_PLATFORM_SETTINGS,
			updatedAt: null,
			updatedBy: null,
		});
		spyOn(platformSettingsService, "updateSettings").mockResolvedValue({
			...DEFAULT_PLATFORM_SETTINGS,
			defaultMonthlySpendLimit: 250,
			updatedAt: new Date("2026-12-14T12:00:00.000Z"),
			updatedBy: "usr_admin_1",
			workspaceBriefCreditCost: 5,
		});

		const app = createApp();
		app.use(
			"/api/admin/*",
			createAccessAuditMiddleware({
				writeAuditLog: (record) => {
					auditRecords.push(record);
					return Promise.resolve();
				},
			})
		);
		app.route("/api/admin", adminRoutes);

		const getRes = await app.request("/api/admin/settings");
		expect(getRes.status).toBe(200);
		expect(await getRes.json()).toMatchObject({
			data: { workspaceBriefCreditCost: 3 },
		});

		const patchRes = await app.request("/api/admin/settings", {
			body: JSON.stringify({
				defaultMonthlySpendLimit: 250,
				workspaceBriefCreditCost: 5,
			}),
			headers: { "content-type": "application/json" },
			method: "PATCH",
		});
		expect(patchRes.status).toBe(200);
		expect(await patchRes.json()).toMatchObject({
			data: {
				defaultMonthlySpendLimit: 250,
				workspaceBriefCreditCost: 5,
			},
		});

		await drainAuditLogs();
		expect(
			auditRecords.find((r) => r.action === "admin.settings.update")
		).toMatchObject({
			details: {
				defaultMonthlySpendLimit: 250,
				workspaceBriefCreditCost: 5,
			},
			entityId: "default",
			entityType: "platform_settings",
		});
	});
});
