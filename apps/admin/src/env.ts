import { optionalUrlSchema } from "@workspace/web-core/env-server";
import { z } from "zod";

const serverAdminEnvSchema = z.object({
	INTERNAL_API_URL: optionalUrlSchema,
	NEXT_PUBLIC_API_URL: optionalUrlSchema,
	NEXT_PUBLIC_APP_URL: optionalUrlSchema,
	NEXT_PUBLIC_STORAGE_ORIGIN: optionalUrlSchema,
	NEXT_PUBLIC_TURNSTILE_SITE_KEY: z.string().trim().optional().default(""),
});

export type ServerAdminEnv = z.infer<typeof serverAdminEnvSchema>;

export function parseServerAdminEnv(
	input: Record<string, string | undefined> = process.env
): ServerAdminEnv {
	return serverAdminEnvSchema.parse(input);
}

export {
	getInternalApiUrl,
	parsePublicAppOrigin,
} from "@workspace/web-core/env";
export { publicAdminEnv } from "./public-env";
