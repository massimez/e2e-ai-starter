import type { Agent } from "@mastra/core/agent";
import type { Memory } from "@mastra/memory";

export interface CustomMastraContext {
	appName?: string;
	memory: Memory | undefined;
	model: string;
}

export interface CustomMastraRegistrations {
	agents?: Record<string, Agent>;
	tools?: Record<string, never>;
	workflows?: Record<string, never>;
}

/**
 * Project-owned Mastra registration hook.
 *
 * Register child-project agents, tools, and workflows here so
 * `packages/ai-core/src/runtime.ts` stays clean for upstream starter merges.
 */
export function createCustomMastraRegistrations(
	_context: CustomMastraContext
): CustomMastraRegistrations {
	return {};
}
