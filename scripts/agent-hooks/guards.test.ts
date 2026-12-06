import { describe, expect, test } from "bun:test";
import { checkPackageBoundaries } from "./post-edit-boundary-guard";
import {
	evaluateBashCommand,
	evaluatePreToolUse,
	isProtectedEnvPath,
} from "./pre-tool-guard";

describe("pre-tool-guard", () => {
	test("protects .env files while allowing .env.example templates", () => {
		expect(isProtectedEnvPath(".env")).toBe(true);
		expect(isProtectedEnvPath("apps/web/.env")).toBe(true);
		expect(isProtectedEnvPath("/repo/.env.local")).toBe(true);
		expect(isProtectedEnvPath(".env.production")).toBe(true);

		expect(isProtectedEnvPath(".env.example")).toBe(false);
		expect(isProtectedEnvPath("apps/web/.env.example")).toBe(false);
		expect(isProtectedEnvPath("apps/api/src/env.ts")).toBe(false);
	});

	test("blocks destructive bash commands and .env secret reads", () => {
		expect(evaluateBashCommand("rm -rf /").allow).toBe(false);
		expect(evaluateBashCommand("rm -fr .").allow).toBe(false);
		expect(evaluateBashCommand("git push origin main --force").allow).toBe(
			false
		);
		expect(evaluateBashCommand("git reset --hard HEAD~1").allow).toBe(false);
		expect(evaluateBashCommand("docker compose down -v").allow).toBe(false);
		expect(evaluateBashCommand("bunx drizzle-kit push --force").allow).toBe(
			false
		);
		expect(evaluateBashCommand("cat .env").allow).toBe(false);
		expect(evaluateBashCommand("grep SECRET apps/web/.env").allow).toBe(false);
		expect(evaluateBashCommand("printenv").allow).toBe(false);
	});

	test("allows safe bash commands and .env.example inspection", () => {
		expect(evaluateBashCommand("bun run check").allow).toBe(true);
		expect(evaluateBashCommand("git status").allow).toBe(true);
		expect(evaluateBashCommand("cat .env.example").allow).toBe(true);
		expect(evaluateBashCommand("cp .env.example .env").allow).toBe(true);
		expect(evaluateBashCommand("rm -rf .next/cache").allow).toBe(true);
	});

	test("blocks Read/Edit/Write on protected env files", () => {
		expect(
			evaluatePreToolUse({
				tool_input: { file_path: "/repo/apps/web/.env" },
				tool_name: "Read",
			}).allow
		).toBe(false);

		expect(
			evaluatePreToolUse({
				tool_input: { file_path: "/repo/apps/web/.env.example" },
				tool_name: "Read",
			}).allow
		).toBe(true);
	});
});

describe("post-edit-boundary-guard", () => {
	test("allows import type from @workspace/api/hc in apps/web", () => {
		const violation = checkPackageBoundaries(
			"apps/web/src/lib/api-client.ts",
			'import type { AppType } from "@workspace/api/hc";\n'
		);
		expect(violation).toBeNull();
	});

	test("blocks runtime imports from @workspace/api outside apps/api", () => {
		expect(
			checkPackageBoundaries(
				"apps/web/src/lib/bad.ts",
				'import { app } from "@workspace/api/app";\n'
			)
		).not.toBeNull();

		expect(
			checkPackageBoundaries(
				"packages/ai-core/src/bad.ts",
				'import type { AppType } from "@workspace/api/hc";\n'
			)
		).not.toBeNull();

		expect(
			checkPackageBoundaries(
				"apps/worker/src/bad.ts",
				'const mod = await import("@workspace/api/lib/email");\n'
			)
		).not.toBeNull();
	});

	test("blocks non-leaf imports inside packages/shared", () => {
		expect(
			checkPackageBoundaries(
				"packages/shared/src/bad.ts",
				'import { db } from "@workspace/db";\n'
			)
		).not.toBeNull();
	});

	test("blocks /api/ rewrites in apps/web and apps/admin next.config.ts", () => {
		const webViolation = checkPackageBoundaries(
			"apps/web/next.config.ts",
			'export default { async rewrites() { return [{ source: "/api/:path*", destination: "http://localhost:3001/api/:path*" }]; } };'
		);
		expect(webViolation).not.toBeNull();
		expect(webViolation?.reason).toContain(
			"apps/web/src/app/api/[...path]/route.ts"
		);

		const adminViolation = checkPackageBoundaries(
			"apps/admin/next.config.ts",
			'export default { async rewrites() { return [{ source: "/api/:path*", destination: "http://localhost:3001/api/:path*" }]; } };'
		);
		expect(adminViolation).not.toBeNull();
		expect(adminViolation?.reason).toContain(
			"apps/admin/src/app/api/[...path]/route.ts"
		);
	});

	test("blocks @workspace/api-core imports outside apps/api and enforces @workspace/ui presentational rules", () => {
		expect(
			checkPackageBoundaries(
				"apps/admin/src/lib/bad.ts",
				'import { env } from "@workspace/api-core/env";\n'
			)
		).not.toBeNull();
		expect(
			checkPackageBoundaries(
				"packages/web-core/src/bad.ts",
				'import type { AppEnv } from "@workspace/api-core";\n'
			)
		).not.toBeNull();
		expect(
			checkPackageBoundaries(
				"packages/shared/src/bad.ts",
				'import { buildBaseSecurityHeaders } from "@workspace/web-core/security";\n'
			)
		).not.toBeNull();
		expect(
			checkPackageBoundaries(
				"packages/ui/src/components/bad.tsx",
				'import Link from "next/link";\n'
			)
		).not.toBeNull();
		expect(
			checkPackageBoundaries(
				"packages/web-core/src/api-client.ts",
				'import type { AppType } from "@workspace/api/hc";\n'
			)
		).toBeNull();
		expect(isProtectedEnvPath("apps/admin/.env")).toBe(true);
		expect(isProtectedEnvPath("apps/admin/.env.example")).toBe(false);
	});
});
