/**
 * Project-specific branding and infrastructure defaults.
 * Written by `bun run setup` and owned by downstream projects so
 * upstream updates to `config.ts` stay conflict-free.
 */
export const BRAND_CONFIG = {
	contactEmail: "privacy@example.com",
	defaultBucketName: "starter-uploads",
	defaultDatabaseName: "starter_db",
	defaultFromEmail: "noreply@example.com",
	defaultRedisPrefix: "starter",
	legalEntityAddress: "Configure your legal address in brand.ts",
	legalEntityName: "E2E AI Starter",
	description:
		"Dedicated Hono API on Bun, BullMQ workers, hybrid Postgres RAG with evals, credit-ledger Stripe billing, dynamic RBAC, and ISO 27001-aligned audit controls, shipped with coding-agent rules and boundary hooks.",
	keywords: [
		"nextjs",
		"nextjs-16",
		"react-19",
		"hono",
		"bun",
		"turborepo",
		"mastra",
		"ai-agents",
		"hybrid-rag",
		"better-auth",
		"drizzle-orm",
		"postgresql",
		"pgvector",
		"bullmq",
		"redis",
		"stripe",
		"credit-billing",
		"multi-tenant",
		"rbac",
		"coding-agents",
		"mcp",
		"tailwind-css",
		"typescript",
	],
	name: "E2E AI Starter",
	repositoryUrl: "" as string,
	tagline: "Production Multi-Tenant AI SaaS Monorepo",
} as const;
