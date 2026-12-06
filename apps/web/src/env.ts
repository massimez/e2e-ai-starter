import { optionalUrlSchema } from "@workspace/web-core/env-server";
import { z } from "zod";

const serverWebEnvSchema = z.object({
	INTERNAL_API_URL: optionalUrlSchema,
	NEXT_PUBLIC_API_URL: optionalUrlSchema,
	NEXT_PUBLIC_APP_URL: optionalUrlSchema,
	NEXT_PUBLIC_GOOGLE_AUTH_ENABLED: z
		.enum(["true", "false"])
		.optional()
		.default("false"),
	NEXT_PUBLIC_STORAGE_ORIGIN: optionalUrlSchema,
	NEXT_PUBLIC_TURNSTILE_SITE_KEY: z.string().trim().optional().default(""),
	NEXT_PUBLIC_VAPID_PUBLIC_KEY: z.string().optional().default(""),
});

export type ServerWebEnv = z.infer<typeof serverWebEnvSchema>;

export function parseServerWebEnv(
	input: Record<string, string | undefined> = process.env
): ServerWebEnv {
	return serverWebEnvSchema.parse(input);
}

export {
	getInternalApiUrl,
	parsePublicAppOrigin,
} from "@workspace/web-core/env";
export { publicWebEnv } from "./public-env";
