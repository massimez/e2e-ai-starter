import {
	type ActorEnv,
	createSuccessResponse,
	createTenantRouter,
	jsonValidator,
	paramValidator,
	queryValidator,
	type TenantActor,
} from "@workspace/api-core";
import {
	hasOrgPermission,
	rateLimiter,
	requireJsonContentType,
	requireNonImpersonatedSession,
	requireTrustedOrigin,
} from "@workspace/api-core/middleware";
import {
	requireWalletOperationId,
	type WalletService,
	walletOperationParamSchema,
} from "@workspace/api-core/wallet";
import { Hono } from "hono";
import {
	aiChatRequestSchema,
	aiThreadIdParamSchema,
	listAiThreadsQuerySchema,
	workspaceBriefRequestSchema,
} from "./schema";
import type { createAiService } from "./service";

export type AiRouteService = Omit<
	ReturnType<typeof createAiService>,
	"cleanupTenantAiMemory" | "closeAiRuntime"
>;

function createThreadRoutes(aiService: AiRouteService) {
	return new Hono<ActorEnv<TenantActor>>()
		.get(
			"/",
			hasOrgPermission("ai:read"),
			queryValidator(listAiThreadsQuerySchema),
			async (c) => {
				const { organizationId, userId } = c.var.actor;
				const query = c.req.valid("query");
				const result = await aiService.listAiThreads({
					limit: query.limit,
					organizationId,
					page: query.page,
					userId,
				});
				return c.json(createSuccessResponse(result));
			}
		)
		.get(
			"/:id",
			hasOrgPermission("ai:read"),
			paramValidator(aiThreadIdParamSchema),
			async (c) => {
				const { organizationId, userId } = c.var.actor;
				const { id } = c.req.valid("param");
				const result = await aiService.getAiThread({
					headers: c.req.raw.headers,
					organizationId,
					threadId: id,
					userId,
				});
				c.header("Cache-Control", "no-store");
				return c.json(createSuccessResponse(result));
			}
		)
		.delete(
			"/:id",
			hasOrgPermission("ai:execute"),
			requireNonImpersonatedSession,
			requireTrustedOrigin,
			paramValidator(aiThreadIdParamSchema),
			async (c) => {
				const { organizationId, userId } = c.var.actor;
				const { id } = c.req.valid("param");
				const result = await aiService.deleteAiThread({
					organizationId,
					threadId: id,
					userId,
				});
				return c.json(createSuccessResponse(result));
			}
		);
}

export function createAiRoutes(
	aiService: AiRouteService,
	walletService: Pick<WalletService, "getAiChargeStatus">
) {
	return createTenantRouter()
		.use("*", rateLimiter(60_000, 120, { identity: "actor" }))
		.route("/threads", createThreadRoutes(aiService))
		.get("/agents", hasOrgPermission("ai:read"), (c) => {
			const agents = aiService.listAiAgents();
			return c.json(createSuccessResponse(agents));
		})
		.get(
			"/operations/:operationId",
			hasOrgPermission("ai:execute"),
			paramValidator(walletOperationParamSchema),
			async (c) => {
				const { organizationId, userId } = c.var.actor;
				const { operationId } = c.req.valid("param");
				c.header("Cache-Control", "no-store");
				return c.json(
					createSuccessResponse(
						await walletService.getAiChargeStatus({
							actorId: userId,
							operationId,
							organizationId,
						})
					)
				);
			}
		)
		.post(
			"/chat",
			hasOrgPermission("ai:execute"),
			rateLimiter(60_000, 30, { identity: "actor", operation: "ai:chat" }),
			requireNonImpersonatedSession,
			requireTrustedOrigin,
			requireJsonContentType,
			jsonValidator(aiChatRequestSchema),
			async (c) => {
				const { organizationId, userId } = c.var.actor;
				const input = c.req.valid("json");
				return await aiService.createAiChatResponse({
					abortSignal: c.req.raw.signal,
					headers: c.req.raw.headers,
					input,
					organizationId,
					requestId: c.get("requestId"),
					userId,
				});
			}
		)
		.post(
			"/workflows/workspace-brief",
			hasOrgPermission("ai:execute"),
			rateLimiter(60_000, 15, {
				identity: "actor",
				operation: "ai:workflow:workspace-brief",
			}),
			requireNonImpersonatedSession,
			requireTrustedOrigin,
			requireJsonContentType,
			jsonValidator(workspaceBriefRequestSchema),
			async (c) => {
				const { organizationId, userId } = c.var.actor;
				const input = c.req.valid("json");
				const result = await aiService.runWorkspaceBrief({
					headers: c.req.raw.headers,
					input,
					operationId: requireWalletOperationId(
						c.req.header("Idempotency-Key")
					),
					organizationId,
					requestId: c.get("requestId"),
					userId,
				});
				return c.json(createSuccessResponse(result));
			}
		);
}
