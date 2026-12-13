import { expect, mock, test } from "bun:test";
import { EventEmitter } from "node:events";
import { createWorkerShutdown } from "./worker-shutdown";

test.each([
	["never connected", true],
	["ready", false],
	["active", false],
] as const)("worker shutdown after %s", async (state, force) => {
	const close = mock((_force?: boolean) => Promise.resolve());
	const worker = Object.assign(new EventEmitter(), { close });
	const shutdown = createWorkerShutdown(worker);
	if (state !== "never connected") {
		worker.emit(state);
	}
	await shutdown();
	expect(close).toHaveBeenCalledWith(force);
});
