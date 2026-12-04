import { BRAND_CONFIG } from "./brand";

/**
 * Canonical application branding and template defaults shared across
 * web, API, worker, and database workspaces without runtime dependencies.
 *
 * Edit project-specific branding in `./brand.ts` (or run `bun run setup`).
 */
export const APP_CONFIG = {
	...BRAND_CONFIG,
} as const;
