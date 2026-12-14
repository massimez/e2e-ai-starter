import { defineModule } from "@workspace/api-core";
import { registerTenantCleanupHook } from "@workspace/api-core/hooks";
import { type WalletService, walletService } from "@workspace/api-core/wallet";
import { drizzleAiRepository } from "./repository";
import { type AiRouteService, createAiRoutes } from "./route";
import { cleanupTenantAiMemory } from "./runtime";
import { closeAiRuntime, createAiService } from "./service";

export interface AiModuleOptions {
	ai?: AiRouteService;
	aiWallet?: Pick<
		WalletService,
		| "assertWithinAiBudget"
		| "chargeWorkspaceBrief"
		| "getAiChargeStatus"
		| "recordAiUsage"
		| "reverseCharge"
	>;
}

/**
 * Self-contained AI feature module: routes, service wiring, tenant memory
 * cleanup hook, and Mastra runtime shutdown.
 */
export function createAiModule({
	aiWallet = walletService,
	ai = createAiService(drizzleAiRepository, aiWallet),
}: AiModuleOptions = {}) {
	return defineModule({
		name: "ai",
		prefix: "/ai",
		routes: createAiRoutes(ai, aiWallet),
		registerHooks: () => {
			registerTenantCleanupHook("mastra-ai-memory", async (params) => {
				await cleanupTenantAiMemory(params.organizationId, params.userIds, {
					deleteOrganizationKnowledge: params.deleteOrganizationKnowledge,
				});
			});
		},
		shutdown: {
			close: closeAiRuntime,
		},
	});
}
