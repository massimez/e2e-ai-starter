import { resolvePublicAppOrigin } from "@workspace/web-core/env";

/**
 * Browser-safe environment values inlined via static `process.env.NEXT_PUBLIC_*` reads.
 * Kept Zod-free so Client Components never pull Zod into browser chunks.
 */
export const publicWebEnv = {
	apiUrl: process.env.NEXT_PUBLIC_API_URL || "",
	appUrl: resolvePublicAppOrigin(
		process.env.NEXT_PUBLIC_APP_URL,
		"http://localhost:3000"
	),
	googleAuthEnabled: process.env.NEXT_PUBLIC_GOOGLE_AUTH_ENABLED === "true",
	turnstileSiteKey: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || "",
	vapidPublicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "",
} as const;
