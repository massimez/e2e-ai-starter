type ShutdownTask = () => void | Promise<void>;
export type ShutdownPhase = Record<string, ShutdownTask>;

export interface ApiModule {
	readonly name: string;
	/** Runs after the HTTP server starts listening (e.g., background sweepers). */
	readonly onStart?: () => void | Promise<void>;
	/** Runs synchronously before the server starts (e.g., registering core hooks). */
	readonly registerHooks?: () => void;
	/** Ordered graceful shutdown hooks mapped to service lifecycle phases. */
	readonly shutdown?: {
		/** Close runtime clients/resources before final infrastructure (e.g., DB) closes. */
		readonly close?: ShutdownTask;
		/** Wait for in-flight background work to finish after stop signals have run. */
		readonly drain?: ShutdownTask;
		/** Stop accepting new background work (runs alongside HTTP server draining). */
		readonly stop?: ShutdownTask;
	};
}

export interface RoutedApiModule<
	TPrefix extends `/${string}` = `/${string}`,
	TRoutes = unknown,
> extends ApiModule {
	readonly prefix: TPrefix;
	readonly routes: TRoutes;
}

/**
 * Defines a self-contained API feature module while preserving literal route
 * prefixes and exact Hono sub-app types for static `.route()` RPC inference.
 */
export function defineModule<TPrefix extends `/${string}`, TRoutes>(
	module: RoutedApiModule<TPrefix, TRoutes>
): RoutedApiModule<TPrefix, TRoutes>;
export function defineModule(module: ApiModule): ApiModule;
export function defineModule(module: ApiModule): ApiModule {
	return module;
}

function addPhaseTask(phase: ShutdownPhase, key: string, task: ShutdownTask) {
	if (Object.hasOwn(phase, key)) {
		throw new Error(`Duplicate shutdown task name: "${key}"`);
	}
	phase[key] = task;
}

/**
 * Validates module uniqueness up front and returns unified hook registration,
 * sequential startup, and phased graceful shutdown helpers.
 */
export function composeModules<const TModules extends readonly ApiModule[]>(
	modules: TModules
) {
	const seen = new Set<string>();
	for (const mod of modules) {
		if (seen.has(mod.name)) {
			throw new Error(`Duplicate API module name: "${mod.name}"`);
		}
		seen.add(mod.name);
	}

	return {
		modules,
		registerHooks() {
			for (const mod of modules) {
				mod.registerHooks?.();
			}
		},
		async start() {
			for (const mod of modules) {
				// biome-ignore lint/performance/noAwaitInLoops: modules start in declared dependency order
				await mod.onStart?.();
			}
		},
		buildShutdownSteps(
			options: {
				readonly afterClose?: ShutdownPhase;
				readonly beforeStop?: ShutdownPhase;
			} = {}
		): ShutdownPhase[] {
			const stopPhase: ShutdownPhase = { ...options.beforeStop };
			const drainPhase: ShutdownPhase = {};
			const closePhase: ShutdownPhase = {};

			for (const mod of modules) {
				if (mod.shutdown?.stop) {
					addPhaseTask(stopPhase, mod.name, mod.shutdown.stop);
				}
				if (mod.shutdown?.drain) {
					addPhaseTask(drainPhase, mod.name, mod.shutdown.drain);
				}
				if (mod.shutdown?.close) {
					addPhaseTask(closePhase, mod.name, mod.shutdown.close);
				}
			}

			const phases: ShutdownPhase[] = [stopPhase, drainPhase, closePhase];
			if (options.afterClose) {
				phases.push({ ...options.afterClose });
			}
			return phases.filter((phase) => Object.keys(phase).length > 0);
		},
	};
}
