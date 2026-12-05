import { closeCoreApiResources } from "@workspace/api-core";
import { closeDb } from "@workspace/db";
import { logError, logInfo, logWarning } from "@workspace/shared/logger";
import { withTimeout } from "@workspace/shared/queues";
import { app } from "./app";
import { env } from "./env";
import { closeAiRuntime } from "./modules/ai/service";
import { drainKnowledgeWork } from "./modules/knowledge/extract";
import {
	startKnowledgeSweeper,
	stopKnowledgeSweeper,
} from "./modules/knowledge/sweeper";

const server = Bun.serve({
	fetch(req, bunServer) {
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

let isShuttingDown = false;

async function shutdown(signal: string): Promise<void> {
	if (isShuttingDown) {
		return;
	}
	isShuttingDown = true;

	logInfo("APIServer", `Received ${signal}, shutting down gracefully...`);

	const forceExitTimer = setTimeout(() => {
		logError(
			"APIServer",
			new Error("Graceful shutdown timed out after 10s, forcing exit")
		);
		process.exit(1);
	}, 10_000);
	if (typeof forceExitTimer.unref === "function") {
		forceExitTimer.unref();
	}

	try {
		try {
			await withTimeout(server.stop(false), 3000);
		} catch (stopError) {
			logWarning(
				"APIServer",
				"Graceful HTTP drain timed out; forcing socket close",
				{
					error:
						stopError instanceof Error ? stopError.message : String(stopError),
				}
			);
			await server.stop(true);
		}
		stopKnowledgeSweeper();
		await Promise.allSettled([
			closeCoreApiResources(3000),
			withTimeout(
				drainKnowledgeWork(3000),
				3000,
				"Knowledge work drain timed out"
			),
		]);
		await Promise.allSettled([closeAiRuntime(), closeDb()]);
		clearTimeout(forceExitTimer);
		logInfo("APIServer", "Shutdown complete");
		process.exit(0);
	} catch (error) {
		clearTimeout(forceExitTimer);
		logError("APIServer", error);
		process.exit(1);
	}
}

process.once("SIGTERM", () => {
	void shutdown("SIGTERM");
});
process.once("SIGINT", () => {
	void shutdown("SIGINT");
});
