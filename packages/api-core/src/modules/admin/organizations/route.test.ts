import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { createApp } from "../../../http/app";
import type { AuditLogRecord } from "../../../lib/audit";
import { auth } from "../../../lib/auth/index";
import {
	createAccessAuditMiddleware,
	drainAuditLogs,
} from "../../../middleware/audit";
import { walletService } from "../../wallet/service";
import { adminRoutes } from "../route";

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

describe("admin organization AI usage and spend limits routes", () => {
	afterEach(() => {
		mock.restore();
	});

	test("reads organization AI usage and audits wallet spend-limit updates", async () => {
		const auditRecords: AuditLogRecord[] = [];
		spyOn(auth.api, "getSession").mockResolvedValue(
			createAdminSession() as never
		);
		spyOn(walletService, "getAiUsageSummary").mockResolvedValue({
			byModel: [
				{
					credits: 3,
					inputTokens: 120,
					model: "google/gemini-3.5-flash-lite",
					outputTokens: 80,
					requests: 2,
					totalTokens: 200,
				},
			],
			days: 30,
			limits: {
				lowBalanceThreshold: 10,
				monthlySpendLimit: 50,
				monthlySpent: 3,
			},
			totals: {
				credits: 3,
				inputTokens: 120,
				outputTokens: 80,
				requests: 2,
				totalTokens: 200,
			},
		});
		spyOn(walletService, "updateWalletLimits").mockResolvedValue({
			lowBalanceThreshold: 15,
			monthlySpendLimit: 100,
			monthlySpent: 3,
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

		const usageRes = await app.request(
			"/api/admin/organizations/org_1/ai-usage?days=30"
		);
		expect(usageRes.status).toBe(200);
		expect(await usageRes.json()).toMatchObject({
			data: {
				days: 30,
				totals: { credits: 3, requests: 2, totalTokens: 200 },
			},
		});

		const limitsRes = await app.request(
			"/api/admin/organizations/org_1/wallet/limits",
			{
				body: JSON.stringify({
					lowBalanceThreshold: 15,
					monthlySpendLimit: 100,
				}),
				headers: { "content-type": "application/json" },
				method: "PATCH",
			}
		);
		expect(limitsRes.status).toBe(200);

		await drainAuditLogs();
		expect(
			auditRecords.find(
				(r) => r.action === "admin.organization.wallet_limits_update"
			)
		).toMatchObject({
			details: { lowBalanceThreshold: 15, monthlySpendLimit: 100 },
			entityId: "org_1",
			organizationId: "org_1",
		});
	});
});
