import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { AppError, type AuditLogRecord, auth } from "@workspace/api-core";
import * as logger from "@workspace/shared/logger";
import { env } from "../../env";
import * as aiRuntime from "./runtime";
import { createAiService } from "./service";

const sampleBriefResult = {
	generatedAt: "2026-11-27T12:00:00.000Z",
	highlights: ["Healthy workspace"],
	metrics: {
		committedUploadCount: 1,
		memberCount: 2,
		organizationId: "org_1",
		organizationName: "Acme",
		organizationSlug: "acme",
		recentFileNames: [],
		roleBreakdown: { member: 1, owner: 1 },
		storageCurrentUsageBytes: 100,
		storageLimitBytes: 1000,
		userRole: "member",
	},
	recommendedActions: [],
	risks: [],
	summary: "Summary text",
};

function setupBriefTestEnv(
	startImpl: () => Promise<{ error?: Error; result?: unknown; status: string }>
) {
	const previousKey = env.GOOGLE_GENERATIVE_AI_API_KEY;
	env.GOOGLE_GENERATIVE_AI_API_KEY = "test-wallet-key";
	const start = mock(startImpl);
	spyOn(auth.api, "hasPermission").mockResolvedValue({
		error: null,
		success: true,
	});
	spyOn(aiRuntime, "ensureStorageInitialized").mockResolvedValue(undefined);
	spyOn(aiRuntime, "getAiRuntime").mockReturnValue({
		mastra: {
			getWorkflowById: () => ({
				createRun: async () => ({ start }),
			}),
		},
	} as unknown as ReturnType<typeof aiRuntime.getAiRuntime>);
	const repository = {
		findMemberRole: async () => "member",
	};
	return {
		cleanup: () => {
			env.GOOGLE_GENERATIVE_AI_API_KEY = previousKey;
		},
		repository,
		start,
	};
}

afterEach(() => mock.restore());

describe("runWorkspaceBrief wallet integration", () => {
	test("rejects an unfunded workspace summary before starting workflow work", async () => {
		const { cleanup, repository, start } = setupBriefTestEnv(async () => ({
			result: sampleBriefResult,
			status: "success",
		}));
		try {
			const error = new AppError("Insufficient credits", 402);
			const chargeWorkspaceBrief = mock(() => Promise.reject(error));
			const reverseCharge = mock();
			const service = createAiService(repository, {
				chargeWorkspaceBrief,
				reverseCharge,
			});

			await expect(
				service.runWorkspaceBrief({
					input: { modelId: "google/gemini-3.5-flash-lite" },
					operationId: crypto.randomUUID(),
					organizationId: "org_1",
					userId: "user_1",
				})
			).rejects.toBe(error);
			expect(start).not.toHaveBeenCalled();
			expect(reverseCharge).not.toHaveBeenCalled();
		} finally {
			cleanup();
		}
	});

	test("keeps a successful summary charge and restores a failed one once", async () => {
		const entryId = crypto.randomUUID();
		const chargeWorkspaceBrief = mock(async () => entryId);
		const reverseCharge = mock(async () => ({
			applied: true,
			credits: 3,
			entryId: crypto.randomUUID(),
		}));

		let shouldFail = false;
		const { cleanup, repository } = setupBriefTestEnv(async () =>
			shouldFail
				? { error: new Error("Provider failed"), status: "failed" }
				: { result: sampleBriefResult, status: "success" }
		);
		try {
			const service = createAiService(repository, {
				chargeWorkspaceBrief,
				reverseCharge,
			});
			const operationId = crypto.randomUUID();

			const brief = await service.runWorkspaceBrief({
				input: { modelId: "google/gemini-3.5-flash-lite" },
				operationId,
				organizationId: "org_1",
				userId: "user_1",
			});
			expect(brief.summary).toBe("Summary text");
			expect(chargeWorkspaceBrief).toHaveBeenCalledWith({
				actorId: "user_1",
				operationId,
				organizationId: "org_1",
			});
			expect(reverseCharge).not.toHaveBeenCalled();

			shouldFail = true;
			await expect(
				service.runWorkspaceBrief({
					input: { modelId: "google/gemini-3.5-flash-lite" },
					operationId: crypto.randomUUID(),
					organizationId: "org_1",
					userId: "user_1",
				})
			).rejects.toMatchObject({ code: "AI_WORKFLOW_FAILED" });
			expect(reverseCharge).toHaveBeenCalledTimes(1);
			expect(reverseCharge).toHaveBeenCalledWith({
				entryId,
				organizationId: "org_1",
				reason: "Workspace summary failed",
			});
		} finally {
			cleanup();
		}
	});

	test.each(["failed", "thrown"])(
		"sanitizes %s workflow errors and reverses the charge",
		async (mode) => {
			const log = spyOn(logger, "logError").mockImplementation(() => undefined);
			const error = Object.assign(
				new Error("private prompt", { cause: new Error("private document") }),
				{ statusCode: 429 }
			);
			const { cleanup, repository } = setupBriefTestEnv(() => {
				if (mode === "thrown") {
					return Promise.reject(error);
				}
				return Promise.resolve({ status: "failed", error });
			});
			const reverseCharge = mock(async () => ({
				applied: true,
				credits: 3,
				entryId: crypto.randomUUID(),
			}));
			try {
				const service = createAiService(repository, {
					chargeWorkspaceBrief: async () => "charge",
					reverseCharge,
				});
				await expect(
					service.runWorkspaceBrief({
						input: { modelId: "google/gemini-3.5-flash-lite" },
						operationId: crypto.randomUUID(),
						organizationId: "org_1",
						userId: "user_1",
					})
				).rejects.toMatchObject({
					code: "AI_WORKFLOW_FAILED",
					statusCode: 429,
				});
				expect(log).toHaveBeenCalledWith(
					"AIService:WorkspaceBrief",
					"Workspace brief failed",
					expect.any(Object)
				);
				expect(reverseCharge).toHaveBeenCalledTimes(1);
			} finally {
				cleanup();
			}
		}
	);

	test("writes an immutable audit record if compensating reversal fails", async () => {
		const entryId = crypto.randomUUID();
		const operationId = crypto.randomUUID();
		const auditRecords: AuditLogRecord[] = [];
		const { cleanup, repository } = setupBriefTestEnv(async () => ({
			error: new Error("Provider failed"),
			status: "failed",
		}));
		try {
			const service = createAiService(
				repository,
				{
					chargeWorkspaceBrief: () => Promise.resolve(entryId),
					reverseCharge: () => Promise.reject(new Error("DB connection lost")),
				},
				(record) => {
					auditRecords.push(record);
					return Promise.resolve();
				}
			);

			await expect(
				service.runWorkspaceBrief({
					input: { modelId: "google/gemini-3.5-flash-lite" },
					operationId,
					organizationId: "org_1",
					requestId: "req_123",
					userId: "user_1",
				})
			).rejects.toMatchObject({ code: "AI_WORKFLOW_FAILED" });

			expect(auditRecords).toHaveLength(1);
			expect(auditRecords[0]).toMatchObject({
				action: "ai.workspace_brief.reversal_failed",
				details: {
					chargeEntryId: entryId,
					operationId,
					requestId: "req_123",
					reversalFailed: true,
				},
				entityId: entryId,
				entityType: "wallet_entry",
				organizationId: "org_1",
				userId: "user_1",
			});
		} finally {
			cleanup();
		}
	});
});
