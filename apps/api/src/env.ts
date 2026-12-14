import { aiEnvFields } from "@workspace/ai-core/contracts";
import { parseCoreApiEnv } from "@workspace/api-core/env";
import { z } from "zod";

const aiApiEnvSchema = z.object({
	...aiEnvFields,
	MASTRA_DB_SCHEMA: z.string().trim().min(1).default("mastra"),
});

export function parseApiEnv(
	input: Record<string, string | undefined> = process.env
) {
	const coreEnv = parseCoreApiEnv(input);
	const parsedAi = aiApiEnvSchema.safeParse(input);

	if (!parsedAi.success) {
		console.error(
			"Invalid API environment variables:\n",
			JSON.stringify(z.treeifyError(parsedAi.error), null, 2)
		);
		throw new Error("Invalid API environment variables");
	}

	return {
		...coreEnv,
		...parsedAi.data,
	};
}

export const env = parseApiEnv(process.env);
