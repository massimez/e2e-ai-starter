import type { Worker } from "bullmq";

export interface RegisteredCustomWorker {
	label: string;
	worker: Worker;
}

/**
 * Project-owned BullMQ worker registration hook.
 *
 * Add custom processors under `apps/worker/src/processors/` and register them
 * here using `createWorker(...)` from `../lib/redis` so `apps/worker/src/index.ts`
 * stays untouched for upstream starter-kit merges.
 */
export function registerCustomWorkers(): RegisteredCustomWorker[] {
	return [];
}
