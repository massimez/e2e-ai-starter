import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import apiPackage from "../apps/api/package.json";
import workerPackage from "../apps/worker/package.json";
import {
	buildBrandConfigSource,
	deriveTemplateTargets,
	parseCliArgs,
	renderServiceWorkerSource,
	renderTemplateEnv,
	toProjectSlug,
} from "./setup";

test.each([
	["api", apiPackage.scripts.dev],
	["worker", workerPackage.scripts.dev],
])("%s dev loads the root environment in a fresh checkout", (app, dev) => {
	const root = mkdtempSync(join(tmpdir(), "starter-env-"));
	try {
		const cwd = join(root, "apps", app);
		mkdirSync(join(cwd, "src"), { recursive: true });
		const sentinel = crypto.randomUUID();
		writeFileSync(join(root, ".env"), `STARTER_SMOKE_VALUE=${sentinel}\n`);
		writeFileSync(
			join(cwd, "package.json"),
			JSON.stringify({ scripts: { dev } })
		);
		writeFileSync(
			join(cwd, "src/index.ts"),
			`process.exit(process.env.STARTER_SMOKE_VALUE === ${JSON.stringify(sentinel)} ? 0 : 1);`
		);
		const result = Bun.spawnSync([process.execPath, "run", "dev"], {
			cwd,
			timeout: 3000,
		});
		expect(result.exitCode).toBe(0);
	} finally {
		rmSync(root, { recursive: true });
	}
});

describe("template setup helpers", () => {
	test("toProjectSlug normalizes display names into valid package/infra slugs", () => {
		expect(toProjectSlug("Acme Cloud App")).toBe("acme-cloud-app");
		expect(toProjectSlug("123-Workspace")).toBe("app-123-workspace");
		expect(toProjectSlug("---")).toBe("my-app");
	});

	test("deriveTemplateTargets computes consistent database, bucket, and prefix names", () => {
		const targets = deriveTemplateTargets({
			name: "Acme Workspace",
			secret: "a".repeat(64),
		});

		expect(targets).toEqual({
			bucketName: "acme-workspace-uploads",
			dbName: "acme_workspace_db",
			name: "Acme Workspace",
			redisPrefix: "acme-workspace",
			secret: "a".repeat(64),
			slug: "acme-workspace",
		});
	});

	test("buildBrandConfigSource updates canonical BRAND_CONFIG fields cleanly", () => {
		const targets = deriveTemplateTargets({
			name: "Acme App",
			secret: "b".repeat(64),
			slug: "acme-app",
		});
		const source = buildBrandConfigSource(targets);

		expect(source).toContain("export const BRAND_CONFIG = {");
		expect(source).toContain('name: "Acme App"');
		expect(source).toContain('defaultDatabaseName: "acme_app_db"');
		expect(source).toContain('defaultBucketName: "acme-app-uploads"');
		expect(source).toContain('defaultRedisPrefix: "acme-app"');
	});

	test("renderServiceWorkerSource updates the offline cache prefix to the project slug", () => {
		const sample = [
			'const OFFLINE_PAGE = "/offline.html";',
			'const OFFLINE_CACHE_PREFIX = "e2e-ai-starter-offline-";',
			'const OFFLINE_CACHE = OFFLINE_CACHE_PREFIX + "v1";',
		].join("\n");
		const targets = deriveTemplateTargets({
			name: "Acme App",
			secret: "c".repeat(64),
			slug: "acme-app",
		});

		const rendered = renderServiceWorkerSource(sample, targets);
		expect(rendered).toContain(
			'const OFFLINE_CACHE_PREFIX = "acme-app-offline-";'
		);
		expect(rendered).toContain(
			'const OFFLINE_CACHE = OFFLINE_CACHE_PREFIX + "v1";'
		);
	});

	test("renderTemplateEnv substitutes project database, secret, bucket, prefix, and email", () => {
		const sample = [
			'DATABASE_URL="postgresql://postgres:postgres@localhost:5432/starter_db"',
			'BETTER_AUTH_SECRET="default_development_secret_key_32_characters_minimum"',
			'REDIS_PREFIX="starter"',
			'S3_BUCKET="starter-uploads"',
			'EMAIL_FROM="e2e-ai-starter <noreply@example.com>"',
		].join("\n");

		const targets = deriveTemplateTargets({
			name: "Acme App",
			secret: "f".repeat(64),
			slug: "acme-app",
		});
		const rendered = renderTemplateEnv(sample, targets);

		expect(rendered).toContain(
			'DATABASE_URL="postgresql://postgres:postgres@localhost:5432/acme_app_db"'
		);
		expect(rendered).toContain('POSTGRES_DB="acme_app_db"');
		expect(rendered).toContain(`BETTER_AUTH_SECRET="${"f".repeat(64)}"`);
		expect(rendered).toContain('REDIS_PREFIX="acme-app"');
		expect(rendered).toContain('S3_BUCKET="acme-app-uploads"');
		expect(rendered).toContain('EMAIL_FROM="Acme App <noreply@example.com>"');
	});

	test("parseCliArgs reads name, slug, and boolean flags", () => {
		expect(
			parseCliArgs([
				"--name",
				"Nova SaaS",
				"--slug=nova-saas",
				"--yes",
				"--dry-run",
				"--force-env",
			])
		).toEqual({
			dryRun: true,
			forceEnv: true,
			name: "Nova SaaS",
			slug: "nova-saas",
			yes: true,
		});
	});
});
