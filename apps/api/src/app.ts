import {
	type CoreServices,
	composeModules,
	createCoreModule,
} from "@workspace/api-core";
import { type AiModuleOptions, createAiModule } from "./modules/ai/module";
import { knowledgeModule } from "./modules/knowledge/module";

export interface ApiServices extends AiModuleOptions {
	core?: Partial<CoreServices>;
}

/**
 * Composes core platform routes and project feature modules with unified
 * hook registration, startup, and phased graceful shutdown.
 *
 * Routed modules are mounted via static `.route()` chaining so Hono RPC
 * (`hc<AppType>`) preserves complete end-to-end route type inference.
 */
export function createAppModule(services: ApiServices = {}) {
	const core = createCoreModule(services.core);
	const ai = createAiModule({
		ai: services.ai,
		aiWallet: services.aiWallet,
	});

	return {
		...composeModules([core, ai, knowledgeModule]),
		app: core.app.route(ai.prefix, ai.routes),
	};
}

export function createApiApp(services: ApiServices = {}) {
	return createAppModule(services).app;
}

export type AppModule = ReturnType<typeof createAppModule>;
export type AppType = ReturnType<typeof createApiApp>;
