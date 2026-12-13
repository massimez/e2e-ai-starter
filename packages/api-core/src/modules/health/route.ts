import { db } from "@workspace/db";
import { checkReadiness } from "@workspace/shared/lifecycle";
import { sql } from "drizzle-orm";
import {
	createErrorResponse,
	createSuccessResponse,
} from "../../lib/create-hono-app";
import { redis } from "../../lib/redis/client";
import { createPublicRouter } from "../../lib/scoped-routers";

function buildLivenessPayload() {
	return createSuccessResponse({
		service: "api",
		status: "ok" as const,
		timestamp: new Date().toISOString(),
		uptime: process.uptime(),
	});
}

export const healthRoutes = createPublicRouter()
	// Liveness probe (Kubernetes / ECS / Docker healthcheck)
	.get("/", (c) => c.json(buildLivenessPayload()))
	.get("/live", (c) => c.json(buildLivenessPayload()))
	// Readiness probe (verifies database & Redis connectivity)
	.get("/ready", async (c) => {
		const { checks, isHealthy } = await checkReadiness(
			() => db.execute(sql`SELECT 1`),
			() => redis.ping()
		);

		const data = {
			checks,
			service: "api",
			status: isHealthy ? ("ok" as const) : ("degraded" as const),
			timestamp: new Date().toISOString(),
		};

		if (!isHealthy) {
			return c.json(
				{
					...createErrorResponse(
						"ServiceUnavailable",
						"One or more dependencies are unhealthy"
					),
					data,
				},
				503
			);
		}

		return c.json(createSuccessResponse(data), 200);
	});
