import {
	afterEach,
	beforeEach,
	describe,
	expect,
	mock,
	spyOn,
	test,
} from "bun:test";
import { auth, drainAuditLogs, redis } from "@workspace/api-core";
import {
	createTestSession,
	describeTenantRoute,
	stubService,
} from "@workspace/api-core/testing";
import { walletService } from "@workspace/api-core/wallet";
import { db } from "@workspace/db";
import { createApiApp, createAppModule } from "./app";
import { aiService } from "./modules/ai/service";

const walletOperationId = "550e8400-e29b-41d4-a716-446655440000";
const billableJsonHeaders = {
	"content-type": "application/json",
	"Idempotency-Key": walletOperationId,
};

function mockSession(organizationId = "org_1", userId = "user_1") {
	const session = createTestSession(organizationId);
	session.session.userId = userId;
	session.user.id = userId;
	spyOn(auth.api, "getSession").mockResolvedValue(session);
}

describe("project API composition", () => {
	const app = createApiApp({
		ai: stubService(aiService, {
			listAiAgents: () => ({
				agents: [],
				configured: false,
				defaultAgentId: "workspace-assistant",
				model: "test/model",
				provider: {
					id: "test",
					label: "Test",
					apiKeyEnvVars: [],
					supported: false,
				},
				semanticRecall: false,
			}),
		}),
	});
	beforeEach(() => {
		spyOn(redis, "eval").mockResolvedValue([1, 60]);
		spyOn(db, "insert").mockImplementation((() => ({
			values: async () => [],
		})) as never);
	});
	afterEach(async () => {
		try {
			await drainAuditLogs();
		} finally {
			mock.restore();
		}
	});

	test("keeps AI service overrides local to each app", async () => {
		mockSession();
		spyOn(auth.api, "hasPermission").mockResolvedValue({
			error: null,
			success: true,
		});
		const withThreadCount = (total: number) =>
			createApiApp({
				ai: stubService(aiService, {
					listAiThreads: async () => ({ hasMore: false, threads: [], total }),
				}),
			});
		const first = withThreadCount(1);
		const second = withThreadCount(2);
		const responses = await Promise.all([
			first.request("/api/ai/threads"),
			second.request("/api/ai/threads"),
		]);
		const payloads = await Promise.all(
			responses.map((response) => response.json())
		);
		expect(payloads).toMatchObject([
			{ data: { total: 1 } },
			{ data: { total: 2 } },
		]);
	});

	test("scopes wallet reads to the active workspace and keeps the response private", async () => {
		mockSession("org_active");
		spyOn(auth.api, "hasPermission").mockResolvedValue({
			error: null,
			success: true,
		});
		const getWallet = spyOn(walletService, "getWallet").mockResolvedValue({
			balance: 2,
			entries: [],
			limits: {
				lowBalanceThreshold: null,
				monthlySpendLimit: null,
				monthlySpent: 0,
			},
			prices: { workspace_brief: 3 },
		});
		const path = "/api/organizations/current/wallet";
		const mismatched = await app.request(path, {
			headers: { "x-organization-id": "org_other" },
		});
		expect(mismatched.status).toBe(403);
		expect(getWallet).not.toHaveBeenCalled();

		const response = await app.request(path);
		expect(response.status).toBe(200);
		expect(response.headers.get("Cache-Control")).toBe("no-store");
		expect(getWallet).toHaveBeenCalledWith("org_active");
	});

	test("workspace membership alone cannot grant credits", async () => {
		mockSession();
		const grant = spyOn(walletService, "grantCredits").mockRejectedValue(
			new Error("Unexpected grant")
		);
		const response = await app.request(
			"/api/admin/organizations/org_1/wallet/grants",
			{
				body: JSON.stringify({ credits: 1, reason: "Test" }),
				headers: billableJsonHeaders,
				method: "POST",
			}
		);
		expect(response.status).toBe(403);
		expect(grant).not.toHaveBeenCalled();
	});

	test("requires AI execution permission and scopes charge status to the active actor", async () => {
		mockSession("org_active", "user_active");
		const permission = spyOn(auth.api, "hasPermission").mockResolvedValue({
			error: null,
			success: false,
		});
		const getStatus = mock(async () => ({
			requestId: null,
			status: "not_recorded" as const,
		}));
		const statusApp = createApiApp({
			aiWallet: stubService(walletService, { getAiChargeStatus: getStatus }),
		});
		const path = `/api/ai/operations/${walletOperationId}`;
		expect((await statusApp.request(path)).status).toBe(403);
		expect(getStatus).not.toHaveBeenCalled();
		permission.mockResolvedValue({ error: null, success: true });
		const response = await statusApp.request(path);
		expect(response.status).toBe(200);
		expect(response.headers.get("Cache-Control")).toBe("no-store");
		expect(getStatus).toHaveBeenCalledWith({
			actorId: "user_active",
			operationId: walletOperationId,
			organizationId: "org_active",
		});
	});

	test("composes core, ai, and knowledge modules with phased shutdown", () => {
		const appModule = createAppModule();
		expect(appModule.modules.map((mod) => mod.name)).toEqual([
			"core",
			"ai",
			"knowledge",
		]);

		const steps = appModule.buildShutdownSteps({
			beforeStop: { http: () => undefined },
			afterClose: { database: () => undefined },
		});
		expect(steps.map((phase) => Object.keys(phase).sort())).toEqual([
			["http", "knowledge"],
			["knowledge"],
			["ai", "core"],
			["database"],
		]);
	});

	describeTenantRoute({
		path: "/api/ai/agents",
		permission: "ai:read",
		request: (path, headers) => app.request(path, { headers }),
	});
});
