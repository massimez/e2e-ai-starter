import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { createInterface } from "node:readline/promises";

const ROOT_DIR = resolve(import.meta.dirname, "..");

const BRAND_CONFIG_PATH = resolve(
	ROOT_DIR,
	"packages/shared/src/config/brand.ts"
);
const PACKAGE_JSON_PATH = resolve(ROOT_DIR, "package.json");
const ICON_SVG_PATH = resolve(ROOT_DIR, "apps/web/src/app/icon.svg");
const ADMIN_ICON_SVG_PATH = resolve(ROOT_DIR, "apps/admin/src/app/icon.svg");
const SERVICE_WORKER_PATH = resolve(ROOT_DIR, "apps/web/public/sw.js");
const ENV_EXAMPLE_PATH = resolve(ROOT_DIR, ".env.example");
const ENV_PATH = resolve(ROOT_DIR, ".env");
const WEB_ENV_EXAMPLE_PATH = resolve(ROOT_DIR, "apps/web/.env.example");
const WEB_ENV_PATH = resolve(ROOT_DIR, "apps/web/.env");
const ADMIN_ENV_EXAMPLE_PATH = resolve(ROOT_DIR, "apps/admin/.env.example");
const ADMIN_ENV_PATH = resolve(ROOT_DIR, "apps/admin/.env");

const LEADING_LOWER_LETTER_REGEX = /^[a-z]/u;
const VALID_SLUG_REGEX = /^[a-z][a-z0-9-]{1,39}$/u;
const NON_ALNUM_REGEX = /[^a-z0-9]+/gu;
const EDGE_HYPHEN_REGEX = /^-+|-+$/gu;
const SVG_TITLE_REGEX = /<title>.*?<\/title>/su;
const SW_CACHE_PREFIX_REGEX = /^const OFFLINE_CACHE_PREFIX = "[^"]+";$/mu;
const DATABASE_URL_LINE_REGEX = /^DATABASE_URL=.*$/mu;
const AUTH_SECRET_LINE_REGEX = /^BETTER_AUTH_SECRET=.*$/mu;
const REDIS_PREFIX_LINE_REGEX = /^REDIS_PREFIX=.*$/mu;
const S3_BUCKET_LINE_REGEX = /^S3_BUCKET=.*$/mu;
const EMAIL_FROM_LINE_REGEX = /^EMAIL_FROM=.*$/mu;

export interface SetupOptions {
	dryRun: boolean;
	forceEnv: boolean;
	name?: string;
	slug?: string;
	yes: boolean;
}

export interface TemplateTargets {
	bucketName: string;
	dbName: string;
	name: string;
	redisPrefix: string;
	secret: string;
	slug: string;
}

export function toProjectSlug(input: string, fallback = "my-app"): string {
	const cleaned = input
		.trim()
		.toLowerCase()
		.replace(NON_ALNUM_REGEX, "-")
		.replace(EDGE_HYPHEN_REGEX, "")
		.slice(0, 40)
		.replace(EDGE_HYPHEN_REGEX, "");

	if (VALID_SLUG_REGEX.test(cleaned)) {
		return cleaned;
	}
	if (
		cleaned &&
		!LEADING_LOWER_LETTER_REGEX.test(cleaned) &&
		cleaned.length < 36
	) {
		const prefixed = `app-${cleaned}`.replace(EDGE_HYPHEN_REGEX, "");
		if (VALID_SLUG_REGEX.test(prefixed)) {
			return prefixed;
		}
	}
	return fallback;
}

export function deriveTemplateTargets(params: {
	name: string;
	secret?: string;
	slug?: string;
}): TemplateTargets {
	const trimmedName = params.name.trim() || "my-app";
	const slug = params.slug
		? toProjectSlug(params.slug)
		: toProjectSlug(trimmedName);
	const dbPrefix = slug.replaceAll("-", "_");
	const secret = params.secret ?? randomBytes(32).toString("hex");

	return {
		bucketName: `${slug}-uploads`,
		dbName: `${dbPrefix}_db`,
		name: trimmedName,
		redisPrefix: slug,
		secret,
		slug,
	};
}

export function buildBrandConfigSource(targets: TemplateTargets): string {
	const serializedName = JSON.stringify(targets.name);
	const serializedBucket = JSON.stringify(targets.bucketName);
	const serializedDb = JSON.stringify(targets.dbName);
	const serializedPrefix = JSON.stringify(targets.redisPrefix);

	return `/**
 * Project-specific branding and infrastructure defaults.
 * Written by \`bun run setup\` and owned by downstream projects so
 * upstream updates to \`config.ts\` stay conflict-free.
 */
export const BRAND_CONFIG = {
	defaultBucketName: ${serializedBucket},
	defaultDatabaseName: ${serializedDb},
	defaultFromEmail: "noreply@example.com",
	defaultRedisPrefix: ${serializedPrefix},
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
	name: ${serializedName},
	repositoryUrl: "" as string,
	tagline: "Production Multi-Tenant AI SaaS Monorepo",
} as const;
`;
}

export function renderServiceWorkerSource(
	source: string,
	targets: TemplateTargets
): string {
	const serializedPrefix = JSON.stringify(`${targets.slug}-offline-`);
	return source.replace(
		SW_CACHE_PREFIX_REGEX,
		() => `const OFFLINE_CACHE_PREFIX = ${serializedPrefix};`
	);
}

export function renderTemplateEnv(
	envExample: string,
	targets: TemplateTargets
): string {
	const dbLine = `POSTGRES_DB="${targets.dbName}"`;
	const safeFromName = targets.name.replaceAll('"', "");
	let next = envExample
		.replace(
			DATABASE_URL_LINE_REGEX,
			() =>
				`DATABASE_URL="postgresql://postgres:postgres@localhost:5432/${targets.dbName}"\n${dbLine}`
		)
		.replace(
			AUTH_SECRET_LINE_REGEX,
			() => `BETTER_AUTH_SECRET="${targets.secret}"`
		)
		.replace(
			REDIS_PREFIX_LINE_REGEX,
			() => `REDIS_PREFIX="${targets.redisPrefix}"`
		)
		.replace(S3_BUCKET_LINE_REGEX, () => `S3_BUCKET="${targets.bucketName}"`)
		.replace(
			EMAIL_FROM_LINE_REGEX,
			() => `EMAIL_FROM="${safeFromName} <noreply@example.com>"`
		);

	if (!next.includes("POSTGRES_DB=")) {
		next = `${next.trimEnd()}\n${dbLine}\n`;
	}

	return next;
}

export function parseCliArgs(argv: readonly string[]): SetupOptions {
	const options: SetupOptions = {
		dryRun: false,
		forceEnv: false,
		yes: false,
	};

	let i = 0;
	while (i < argv.length) {
		const arg = argv[i];
		if (!arg) {
			i += 1;
			continue;
		}
		if (arg === "--yes" || arg === "-y") {
			options.yes = true;
		} else if (arg === "--dry-run") {
			options.dryRun = true;
		} else if (arg === "--force-env") {
			options.forceEnv = true;
		} else if (arg === "--name" && argv[i + 1]) {
			options.name = argv[i + 1];
			i += 1;
		} else if (arg.startsWith("--name=")) {
			options.name = arg.slice("--name=".length);
		} else if (arg === "--slug" && argv[i + 1]) {
			options.slug = argv[i + 1];
			i += 1;
		} else if (arg.startsWith("--slug=")) {
			options.slug = arg.slice("--slug=".length);
		}
		i += 1;
	}

	return options;
}

async function resolveInteractiveInput(
	options: SetupOptions,
	defaultName: string
): Promise<{ name: string; slug: string }> {
	if (options.yes || !process.stdin.isTTY || options.name) {
		const name = options.name?.trim() || defaultName;
		const slug = options.slug?.trim() || toProjectSlug(name);
		return { name, slug };
	}

	const rl = createInterface({
		input: process.stdin,
		output: process.stdout,
	});
	try {
		const answeredName = await rl.question(`Project name (${defaultName}): `);
		const name = answeredName.trim() || defaultName;
		const suggestedSlug = toProjectSlug(name);
		const answeredSlug = await rl.question(
			`Package/resource slug (${suggestedSlug}): `
		);
		const slug = toProjectSlug(answeredSlug.trim() || suggestedSlug);
		return { name, slug };
	} finally {
		rl.close();
	}
}

function logEnvStatus(
	written: boolean,
	targetPath: string,
	sourceDescription: string
): void {
	console.log(
		written
			? `Generated ${targetPath} ${sourceDescription}.`
			: `Kept existing ${targetPath} (pass --force-env to regenerate).`
	);
}

async function writeTemplateEnvFiles(params: {
	adminEnvExampleRaw: string;
	nextEnv: string;
	shouldWriteAdminEnv: boolean;
	shouldWriteEnv: boolean;
	shouldWriteWebEnv: boolean;
	webEnvExampleRaw: string;
}): Promise<void> {
	if (params.shouldWriteEnv) {
		await writeFile(ENV_PATH, params.nextEnv, "utf8");
	}
	if (params.shouldWriteWebEnv) {
		await writeFile(WEB_ENV_PATH, params.webEnvExampleRaw, "utf8");
	}
	if (params.shouldWriteAdminEnv) {
		await writeFile(ADMIN_ENV_PATH, params.adminEnvExampleRaw, "utf8");
	}
	logEnvStatus(
		params.shouldWriteEnv,
		".env",
		"with fresh BETTER_AUTH_SECRET and project defaults"
	);
	logEnvStatus(
		params.shouldWriteWebEnv,
		"apps/web/.env",
		"from apps/web/.env.example"
	);
	logEnvStatus(
		params.shouldWriteAdminEnv,
		"apps/admin/.env",
		"from apps/admin/.env.example"
	);
}

async function main(): Promise<void> {
	const options = parseCliArgs(process.argv.slice(2));
	const defaultName = toProjectSlug(basename(ROOT_DIR), "my-app");
	const { name, slug } = await resolveInteractiveInput(options, defaultName);
	const targets = deriveTemplateTargets({ name, slug });

	const packageJson = JSON.parse(
		await readFile(PACKAGE_JSON_PATH, "utf8")
	) as Record<string, unknown>;
	packageJson.name = targets.slug;
	const nextPackageJson = `${JSON.stringify(packageJson, null, 2)}\n`;

	const escapedSvgTitle = targets.name
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;");
	const nextIconSvg = (await readFile(ICON_SVG_PATH, "utf8")).replace(
		SVG_TITLE_REGEX,
		() => `<title>${escapedSvgTitle}</title>`
	);
	const nextServiceWorker = renderServiceWorkerSource(
		await readFile(SERVICE_WORKER_PATH, "utf8"),
		targets
	);
	const nextBrandConfig = buildBrandConfigSource(targets);
	const [envExampleRaw, webEnvExampleRaw, adminEnvExampleRaw] =
		await Promise.all([
			readFile(ENV_EXAMPLE_PATH, "utf8"),
			readFile(WEB_ENV_EXAMPLE_PATH, "utf8"),
			readFile(ADMIN_ENV_EXAMPLE_PATH, "utf8"),
		]);
	const nextEnv = renderTemplateEnv(envExampleRaw, targets);
	const shouldWriteEnv = options.forceEnv || !existsSync(ENV_PATH);
	const shouldWriteWebEnv = options.forceEnv || !existsSync(WEB_ENV_PATH);
	const shouldWriteAdminEnv = options.forceEnv || !existsSync(ADMIN_ENV_PATH);

	if (options.dryRun) {
		console.log("Dry run summary:");
		console.log(
			JSON.stringify(
				{
					...targets,
					writeAdminEnv: shouldWriteAdminEnv,
					writeEnv: shouldWriteEnv,
					writeWebEnv: shouldWriteWebEnv,
				},
				null,
				2
			)
		);
		return;
	}

	await writeFile(PACKAGE_JSON_PATH, nextPackageJson, "utf8");
	await writeFile(BRAND_CONFIG_PATH, nextBrandConfig, "utf8");
	await writeFile(ICON_SVG_PATH, nextIconSvg, "utf8");
	if (existsSync(ADMIN_ICON_SVG_PATH)) {
		await writeFile(ADMIN_ICON_SVG_PATH, nextIconSvg, "utf8");
	}
	await writeFile(SERVICE_WORKER_PATH, nextServiceWorker, "utf8");

	console.log(`Configured template for "${targets.name}" (${targets.slug}).`);
	await writeTemplateEnvFiles({
		adminEnvExampleRaw,
		nextEnv,
		shouldWriteAdminEnv,
		shouldWriteEnv,
		shouldWriteWebEnv,
		webEnvExampleRaw,
	});
	console.log(
		"Next: bun install && docker compose --project-directory . -f docker/docker-compose.yml up -d && bun run db:migrate && bun run dev"
	);
}

if (import.meta.main) {
	await main();
}
