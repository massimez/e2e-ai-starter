import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { SOURCE_FILE } from "./agent-hooks/post-edit-boundary-guard";

const jsxTranspiler = new Bun.Transpiler({ loader: "tsx" });
const transpiler = new Bun.Transpiler({ loader: "ts" });
const databaseImport = /^(?:@workspace\/db|drizzle-orm)(?:\/|$)/u;
const repositoryImport = /\/(?:[^/]+[.-])?repository(?:\/|$)/u;
const testModule = /\.(?:spec|test)$/u;
const aiImplementation =
	/^apps\/api\/src\/modules\/ai\/(?:service|runtime|chat|threads|workspace-brief)$/u;
const exportedActorEnvDirect =
	/\bexport\s+(?:default\s+)?(?:(?:const|let|var)\s+\w+\s*=\s*new\s+Hono<\s*ActorEnv<|function\s+\w+[^{]*\{\s*return\s*(?:\(\s*)?new\s+Hono<\s*ActorEnv<)/u;
const actorEnvDeclaration =
	/\b(?:const|let|var)\s+(?<varName>\w+)\s*=\s*new\s+Hono<\s*ActorEnv<|\bfunction\s+(?<fnName>\w+)[^{]*\{\s*return\s*(?:\(\s*)?new\s+Hono<\s*ActorEnv</gu;

function importTarget(file: string, path: string) {
	if (path.startsWith(".")) {
		return posix.join(posix.dirname(file), path).replace(SOURCE_FILE, "");
	}
	if (file.startsWith("apps/api/") && path.startsWith("@/")) {
		return posix.join("apps/api/src", path.slice(2)).replace(SOURCE_FILE, "");
	}
	return path;
}

function forbiddenImports(file: string, source: string) {
	const violations: string[] = [];
	const modulePath = file.replace(SOURCE_FILE, "");
	const compiler = file.endsWith("x") ? jsxTranspiler : transpiler;
	for (const { path } of compiler.scanImports(source)) {
		const target = importTarget(file, path);
		if (target === "apps/api/src/index" || target === "@workspace/api") {
			violations.push(`${file} imports the server entry point from ${path}`);
		}
		if (
			target === "bun:test" ||
			testModule.test(target) ||
			target === "@workspace/api-core/testing" ||
			target.startsWith("@workspace/api-core/testing/") ||
			target === "packages/api-core/src/testing" ||
			target.startsWith("packages/api-core/src/testing/")
		) {
			violations.push(`${file} imports test helpers from ${path}`);
		}
		if (
			modulePath.endsWith("/route") &&
			(repositoryImport.test(target) ||
				(databaseImport.test(target) &&
					file !== "packages/api-core/src/modules/health/route.ts"))
		) {
			violations.push(
				`${file} must delegate persistence to a service instead of importing ${path}`
			);
		}
		if (
			modulePath === "apps/api/src/modules/ai/route" &&
			aiImplementation.test(target)
		) {
			violations.push(
				`${file} must receive AI services through createAiRoutes instead of importing ${path}`
			);
		}
		if (
			file.startsWith("apps/api/src/") &&
			file !== "apps/api/src/index.ts" &&
			!modulePath.endsWith("/module") &&
			target === "@workspace/api-core/hooks"
		) {
			violations.push(
				`${file} must register core hooks inside a feature module.ts, not ${path}`
			);
		}
	}
	if (exportedActorEnvDirect.test(source)) {
		violations.push(
			`${file} must keep ActorEnv sub-routers file-private instead of exporting them`
		);
	} else {
		for (const match of source.matchAll(actorEnvDeclaration)) {
			const name = match.groups?.varName ?? match.groups?.fnName;
			if (
				name &&
				new RegExp(`\\bexport\\s*\\{[^}]*\\b${name}\\b`, "u").test(source)
			) {
				violations.push(
					`${file} must keep ActorEnv sub-router "${name}" file-private instead of exporting it`
				);
			}
		}
	}
	return violations;
}

const root = join(import.meta.dir, "..");
test("API production modules respect route, startup and test boundaries", () => {
	const violations: string[] = [];
	for (const workspace of ["apps/api", "packages/api-core"]) {
		const src = join(root, workspace, "src");
		for (const name of readdirSync(src, {
			recursive: true,
			encoding: "utf8",
		})) {
			const file = posix.join(workspace, "src", name.replaceAll("\\", "/"));
			if (
				!SOURCE_FILE.test(file) ||
				testModule.test(file.replace(SOURCE_FILE, "")) ||
				file.startsWith("packages/api-core/src/testing/")
			) {
				continue;
			}
			violations.push(
				...forbiddenImports(file, readFileSync(join(root, file), "utf8"))
			);
		}
	}
	expect(violations).toEqual([]);
});

test("the published RPC entry point emits no runtime code", () => {
	const manifest = JSON.parse(
		readFileSync(join(root, "apps/api/package.json"), "utf8")
	);
	const entry = manifest.exports["./hc"];
	expect(entry.import).toBe(entry.types);
	const source = readFileSync(join(root, "apps/api", entry.import), "utf8");
	expect(transpiler.transformSync(source).trim()).toBe("");
});

test("type imports and comments do not introduce runtime dependencies", () => {
	expect(
		forbiddenImports(
			"apps/api/src/modules/ai/route.ts",
			`
 import type { createAiService } from "./service";
 // import { db } from "@workspace/db";
 `
		)
	).toEqual([]);
});

test.each([
	[
		"apps/api/src/modules/ai/route.ts",
		'import { aiService } from "./service";',
	],
	[
		"apps/api/src/modules/ai/route.ts",
		'const runtime = import("@/modules/ai/runtime.ts");',
	],
	[
		"apps/api/src/app.ts",
		'import { registerTenantCleanupHook } from "@workspace/api-core/hooks";',
	],
	[
		"packages/api-core/src/modules/storage/route.ts",
		'import { db } from "@workspace/db";',
	],
	["apps/api/src/modules/example/route.ts", 'export * from "./repository";'],
	[
		"apps/api/src/modules/ai/service.ts",
		'import "@workspace/api-core/testing";',
	],
	[
		"apps/api/src/modules/ai/route.ts",
		"export const threads = new Hono<ActorEnv<TenantActor>>();",
	],
	[
		"apps/api/src/modules/ai/route.ts",
		"const threads = new Hono<ActorEnv<TenantActor>>(); export { threads };",
	],
	[
		"apps/api/src/modules/ai/route.ts",
		'import { getAiThread } from "./threads";',
	],
	[
		"apps/api/src/modules/ai/route.ts",
		'import { createAiChatResponse } from "@/modules/ai/chat";',
	],
	[
		"apps/api/src/modules/ai/route.ts",
		'export { runWorkspaceBrief } from "./workspace-brief";',
	],
	[
		"apps/api/src/modules/ai/service.ts",
		'import { registerKnowledgeIndexer } from "@workspace/api-core/hooks";',
	],
	["apps/api/src/app.ts", 'import "./index";'],
	[
		"apps/api/src/modules/example/route.tsx",
		'import { db } from "@workspace/db";',
	],
	[
		"apps/api/src/modules/example/route.ts",
		'import "./example.repository.js";',
	],
	[
		"apps/api/src/modules/example/service.ts",
		'import { mock } from "bun:test";',
	],
	["packages/api-core/src/http/app.ts", 'import "./app.test";'],
])("rejects a production bypass in %s (%s)", (file, source) => {
	expect(forbiddenImports(file, source)).toHaveLength(1);
});
