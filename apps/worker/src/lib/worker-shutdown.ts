interface ClosableWorker {
	close: (force?: boolean) => Promise<void>;
	once: (event: "ready" | "active", listener: () => void) => unknown;
}

export function createWorkerShutdown(worker: ClosableWorker) {
	// A never-connected worker can hang waiting for its first Redis connection.
	// An active job may precede the deferred ready event. Drain in either case.
	let shouldDrain = false;
	const markStarted = () => {
		shouldDrain = true;
	};
	worker.once("ready", markStarted);
	worker.once("active", markStarted);

	return () => worker.close(!shouldDrain);
}
