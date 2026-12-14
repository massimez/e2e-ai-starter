import { expect, mock, test } from "bun:test";
import { createRouter, type RequestProviders } from "@workspace/api-core";
import { createTestSession } from "@workspace/api-core/testing";
import { createAiRoutes } from "./route";

test.each([
	["GET", "/agents", "ai:read"],
	["GET", "/threads", "ai:read"],
	["GET", "/threads/thread_1", "ai:read"],
	["DELETE", "/threads/thread_1", "ai:execute"],
	["GET", "/operations/invalid", "ai:execute"],
	["POST", "/chat", "ai:execute"],
	["POST", "/workflows/workspace-brief", "ai:execute"],
] as const)(
	"%s /ai%s checks %s before validation or service calls",
	async (method, path, permission) => {
		const resolveSession = mock(() =>
			Promise.resolve(createTestSession("org_test"))
		);
		const hasPermission = mock(() => Promise.resolve(false));
		const providers: RequestProviders = {
			resolveSession,
			hasPermission,
			isOrgOwner: () => Promise.resolve(false),
			checkRateLimit: () =>
				Promise.resolve({ success: true, remaining: 1, reset: 0 }),
		};
		const unexpected = mock((): never => {
			throw new Error("Unexpected service call");
		});
		const routes = createAiRoutes(
			{
				createAiChatResponse: unexpected,
				deleteAiThread: unexpected,
				getAiThread: unexpected,
				listAiAgents: unexpected,
				listAiThreads: unexpected,
				runWorkspaceBrief: unexpected,
			},
			{ getAiChargeStatus: unexpected }
		);
		const app = createRouter()
			.use("*", async (c, next) => {
				c.set("providers", providers);
				await next();
			})
			.route("/ai", routes);
		const response = await app.request(`/ai${path}`, { method });
		expect(response.status).toBe(403);
		expect(resolveSession).toHaveBeenCalledTimes(1);
		expect(hasPermission).toHaveBeenCalledTimes(1);
		expect(hasPermission).toHaveBeenCalledWith(
			"org_test",
			permission,
			expect.any(Headers)
		);
		expect(unexpected).not.toHaveBeenCalled();
	}
);
