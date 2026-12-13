import type { Logger } from "../logging/logger";
import { withTimeout } from "../queues/queues";

type Cleanup = () => void | Promise<void>;
type Phase = Record<string, Cleanup>;

/** Run each phase in order. Independent tasks within a phase settle together. */
export async function runShutdownSteps(...phases: Phase[]): Promise<void> {
	const failures: Error[] = [];
	for (const phase of phases) {
		// biome-ignore lint/performance/noAwaitInLoops: later phases close resources used by earlier ones
		await Promise.all(
			Object.entries(phase).map(async ([name, close]) => {
				try {
					await close();
				} catch (cause) {
					failures.push(new Error(`Shutdown failed for ${name}`, { cause }));
				}
			})
		);
	}
	if (failures.length) {
		throw new AggregateError(
			failures,
			failures.map((error) => error.message).join(", ")
		);
	}
}

interface LifecycleOptions {
	logger: Pick<Logger, "logError" | "logInfo">;
	service: string;
	steps: Phase[];
	timeoutMs: number;
}

export function createServiceLifecycle({
	logger,
	service,
	timeoutMs,
	steps,
}: LifecycleOptions) {
	let ready = false;
	let pending: Promise<number> | undefined;

	async function drain(signal: string) {
		logger.logInfo(service, "Draining service", { signal });
		try {
			await withTimeout(
				runShutdownSteps(...steps),
				timeoutMs,
				`Shutdown exceeded ${timeoutMs}ms`
			);
			logger.logInfo(service, "Shutdown complete");
			return 0;
		} catch (error) {
			logger.logError(service, error, { signal, timeoutMs });
			return 1;
		}
	}

	function shutdown(signal: string) {
		ready = false;
		pending ??= drain(signal);
		return pending;
	}

	return {
		isReady: () => ready,
		markReady() {
			if (!pending) {
				ready = true;
			}
		},
		shutdown,
	};
}

export function registerShutdownSignals(
	lifecycle: ReturnType<typeof createServiceLifecycle>
) {
	const stop = (signal: string) => {
		void lifecycle.shutdown(signal).then((code) => process.exit(code));
	};
	process.on("SIGINT", stop);
	process.on("SIGTERM", stop);
}

/** Run both dependency probes concurrently, including synchronous connection errors. */
export async function checkReadiness(
	database: () => PromiseLike<unknown>,
	redis: () => PromiseLike<unknown>,
	timeoutMs = 3000
) {
	const [dbResult, redisResult] = await Promise.allSettled([
		withTimeout(Promise.resolve().then(database), timeoutMs),
		withTimeout(Promise.resolve().then(redis), timeoutMs),
	]);
	const checks = {
		database: dbResult.status === "fulfilled" ? "healthy" : "unhealthy",
		redis:
			redisResult.status === "fulfilled" && redisResult.value === "PONG"
				? "healthy"
				: "unhealthy",
	} as const;
	return {
		checks,
		isHealthy: checks.database === "healthy" && checks.redis === "healthy",
	};
}
