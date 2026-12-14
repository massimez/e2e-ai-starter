import { closeDb } from "@workspace/db";
import {
	createServiceLifecycle,
	registerShutdownSignals,
} from "@workspace/shared/lifecycle";
import { defaultLogger, logInfo, logWarning } from "@workspace/shared/logger";
import { withTimeout } from "@workspace/shared/queues";
import { createAppModule } from "./app";
import { env } from "./env";

const appModule = createAppModule();
appModule.registerHooks();

const server = Bun.serve({
	fetch(req, bunServer) {
		if (!lifecycle.isReady()) {
			return Response.json(
				{ service: "api", status: "draining" },
				{ status: 503 }
			);
		}
		const remoteAddress = bunServer.requestIP(req)?.address ?? null;
		return appModule.app.fetch(req, { remoteAddress });
	},
	idleTimeout: 120,
	port: env.PORT,
});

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
	steps: appModule.buildShutdownSteps({
		beforeStop: { http: drainHttp },
		afterClose: { database: closeDb },
	}),
});
registerShutdownSignals(lifecycle);

logInfo("APIServer", `Listening on http://localhost:${server.port}`, {
	env: env.NODE_ENV,
	healthUrl: `http://localhost:${server.port}/api/health`,
});

await appModule.start();
lifecycle.markReady();
