import { type CoreServices, createCoreApiApp } from "@workspace/api-core";
import { type WalletService, walletService } from "@workspace/api-core/wallet";
import { drizzleAiRepository } from "./modules/ai/repository";
import { type AiRouteService, createAiRoutes } from "./modules/ai/route";
import { createAiService } from "./modules/ai/service";

interface ApiServices {
	ai?: AiRouteService;
	aiWallet?: Pick<
		WalletService,
		"getAiChargeStatus" | "chargeWorkspaceBrief" | "reverseCharge"
	>;
	core?: Partial<CoreServices>;
}

export function createApiApp({
	core,
	aiWallet = walletService,
	ai = createAiService(drizzleAiRepository, aiWallet),
}: ApiServices = {}) {
	return createCoreApiApp(core).route("/ai", createAiRoutes(ai, aiWallet));
}

export type AppType = ReturnType<typeof createApiApp>;
