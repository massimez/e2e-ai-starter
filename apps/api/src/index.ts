import { closeCoreApiResources } from "@workspace/api-core";
import { closeDb } from "@workspace/db";
import {
	createServiceLifecycle,
	registerShutdownSignals,
} from "@workspace/shared/lifecycle";
import { defaultLogger, logInfo, logWarning } from "@workspace/shared/logger";
import { withTimeout } from "@workspace/shared/queues";
import { createApiApp } from "./app";
import { env } from "./env";
import { registerAiCoreHooks } from "./modules/ai/register";
import { closeAiRuntime } from "./modules/ai/service";
import { drainKnowledgeWork } from "./modules/knowledge/extract";
import {
	startKnowledgeSweeper,
	stopKnowledgeSweeper,
} from "./modules/knowledge/sweeper";

registerAiCoreHooks();
const app = createApiApp();

const server = Bun.serve({
	fetch(req, bunServer) {
		if (!lifecycle.isReady()) {
			return Response.json(
				{ service: "api", status: "draining" },
				{ status: 503 }
			);
		}
		const remoteAddress = bunServer.requestIP(req)?.address ?? null;
		return app.fetch(req, { remoteAddress });
	},
	idleTimeout: 120,
	port: env.PORT,
});

logInfo("APIServer", `Listening on http://localhost:${server.port}`, {
	env: env.NODE_ENV,
	healthUrl: `http://localhost:${server.port}/api/health`,
});

startKnowledgeSweeper();

async function drainHttp(): Promise<void> {
	try {
		await withTimeout(server.stop(false), 3000);
	} catch (error) {
		logWarning("APIServer", "HTTP drain failed, forcing socket close", {
			error: error instanceof Error ? error.message : String(error),
		});
		await server.stop(true);
	}
}

const lifecycle = createServiceLifecycle({
	service: "APIServer",
	logger: defaultLogger,
	timeoutMs: 10_000,
	steps: [
		{
			http: drainHttp,
			sweeper: () =>
				withTimeout(
					stopKnowledgeSweeper(),
					3000,
					"Knowledge sweep drain timed out"
				),
		},
		{
			knowledge: () =>
				withTimeout(
					drainKnowledgeWork(3000),
					3000,
					"Knowledge work drain timed out"
				),
		},
		{ core: () => closeCoreApiResources(3000), ai: closeAiRuntime },
		{ database: closeDb },
	],
});
registerShutdownSignals(lifecycle);
lifecycle.markReady();
