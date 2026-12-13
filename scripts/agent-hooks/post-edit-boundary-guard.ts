import { existsSync, readFileSync } from "node:fs";
import { relative, resolve } from "node:path";

export interface PostEditPayload {
	tool_input?: Record<string, unknown>;
	tool_name?: string;
}

export interface BoundaryViolation {
	file: string;
	reason: string;
}

interface ParsedImport {
	isTypeOnly: boolean;
	specifier: string;
}

export const SOURCE_FILE = /\.[cm]?[jt]sx?$/u;
const WORKSPACE_FILE = /^(?:apps|packages)\//u;
const TYPE_IMPORT_PATTERN =
	/^\s*(?:import|export)\s+type\s+[^;]*?\bfrom\s+["'](?<specifier>[^"']+)["']/gmu;
const NEXT_CONFIG_PATTERN =
	/^apps\/(?<app>web|admin)\/next\.config\.(?:js|mjs|ts|cjs)$/u;
const NEXT_API_REWRITE_PATTERN = /rewrites\s*\([\s\S]*?\/api\//u;

const NON_API_WORKSPACE_PREFIXES: readonly string[] = [
	"apps/admin/",
	"apps/web/",
	"apps/worker/",
	"packages/ai-core/",
	"packages/db/",
	"packages/shared/",
	"packages/ui/",
	"packages/web-core/",
];

const TYPE_ONLY_HC_PREFIXES: readonly string[] = [
	"apps/admin/",
	"apps/web/",
	"packages/web-core/",
];

const FORBIDDEN_UI_IMPORTS: readonly string[] = [
	"next",
	"hono/client",
	"better-auth/react",
	"@tanstack/react-query",
	"@workspace/api/hc",
];

function normalizeRepoPath(filePath: string, repoRoot: string): string {
	const abs = resolve(repoRoot, filePath);
	return relative(repoRoot, abs).replaceAll("\\", "/");
}

function extractFilePath(input: Record<string, unknown>): string {
	if (typeof input.file_path === "string") {
		return input.file_path;
	}
	if (typeof input.path === "string") {
		return input.path;
	}
	return "";
}

function collectImports(source: string, sourceFile: string): ParsedImport[] {
	const imports: ParsedImport[] = [];
	if (SOURCE_FILE.test(sourceFile)) {
		const transpiler = new Bun.Transpiler({
			loader: sourceFile.endsWith("x") ? "tsx" : "ts",
		});
		for (const { path } of transpiler.scanImports(source)) {
			imports.push({ isTypeOnly: false, specifier: path });
		}
	}

	for (const match of source.matchAll(TYPE_IMPORT_PATTERN)) {
		const specifier = match.groups?.specifier;
		if (specifier) {
			imports.push({
				isTypeOnly: true,
				specifier,
			});
		}
	}

	return imports;
}

function matchesSpecifierPrefix(specifier: string, prefix: string): boolean {
	return specifier === prefix || specifier.startsWith(`${prefix}/`);
}

function checkApiImportBoundary(
	normalized: string,
	imports: readonly ParsedImport[]
): BoundaryViolation | null {
	const isNonApiWorkspace = NON_API_WORKSPACE_PREFIXES.some((prefix) =>
		normalized.startsWith(prefix)
	);
	if (!isNonApiWorkspace) {
		return null;
	}

	for (const imp of imports) {
		const isApiImport = matchesSpecifierPrefix(imp.specifier, "@workspace/api");
		const isApiCoreImport = matchesSpecifierPrefix(
			imp.specifier,
			"@workspace/api-core"
		);
		if (!(isApiImport || isApiCoreImport)) {
			continue;
		}

		const allowedTypeOnlyHc =
			isApiImport &&
			TYPE_ONLY_HC_PREFIXES.some((prefix) => normalized.startsWith(prefix)) &&
			imp.specifier === "@workspace/api/hc" &&
			imp.isTypeOnly;

		if (!allowedTypeOnlyHc) {
			return {
				file: normalized,
				reason: `Package boundary violation: \`${normalized}\` imports \`${imp.specifier}\`. Only \`import type\` from \`@workspace/api/hc\` is allowed in \`apps/web\`, \`apps/admin\`, and \`packages/web-core\`. Move shared contracts to \`@workspace/shared/*\`.`,
			};
		}
	}

	return null;
}

function checkSharedLeafBoundary(
	normalized: string,
	imports: readonly ParsedImport[]
): BoundaryViolation | null {
	if (!normalized.startsWith("packages/shared/")) {
		return null;
	}

	for (const imp of imports) {
		if (
			imp.specifier.startsWith("@workspace/") &&
			!matchesSpecifierPrefix(imp.specifier, "@workspace/shared")
		) {
			return {
				file: normalized,
				reason: `Leaf package violation: \`packages/shared\` must not import \`${imp.specifier}\`.`,
			};
		}
	}

	return null;
}

function checkUiPresentationalBoundary(
	normalized: string,
	imports: readonly ParsedImport[]
): BoundaryViolation | null {
	if (!normalized.startsWith("packages/ui/")) {
		return null;
	}

	for (const imp of imports) {
		const isForbidden = FORBIDDEN_UI_IMPORTS.some((prefix) =>
			matchesSpecifierPrefix(imp.specifier, prefix)
		);
		if (isForbidden) {
			return {
				file: normalized,
				reason: `UI package boundary violation: \`packages/ui\` must remain presentational and must not import \`${imp.specifier}\`. Move Next.js, Auth, or API plumbing to \`@workspace/web-core\`.`,
			};
		}
	}

	return null;
}

export function checkPackageBoundaries(
	repoRelativePath: string,
	source: string
): BoundaryViolation | null {
	const normalized = repoRelativePath.replaceAll("\\", "/");
	const imports = collectImports(source, normalized);

	const workspace = normalized.split("/").slice(0, 2).join("/");
	for (const { specifier } of imports) {
		if (specifier.startsWith(".") && WORKSPACE_FILE.test(normalized)) {
			const target = normalizeRepoPath(
				resolve(normalized, "..", specifier),
				process.cwd()
			);
			if (!matchesSpecifierPrefix(target, workspace)) {
				return {
					file: normalized,
					reason: `Use a workspace export instead of ${specifier} in ${normalized}`,
				};
			}
		}
	}
	if (normalized.startsWith("packages/api-core/")) {
		const forbidden = imports.find(
			({ specifier }) =>
				matchesSpecifierPrefix(specifier, "@workspace/ai-core") ||
				matchesSpecifierPrefix(specifier, "@workspace/api")
		);
		if (forbidden) {
			return {
				file: normalized,
				reason: `Core API imports ${forbidden.specifier} in ${normalized}. Wire project dependencies in apps/api.`,
			};
		}
	}

	const apiViolation = checkApiImportBoundary(normalized, imports);
	if (apiViolation) {
		return apiViolation;
	}

	const sharedViolation = checkSharedLeafBoundary(normalized, imports);
	if (sharedViolation) {
		return sharedViolation;
	}

	const uiViolation = checkUiPresentationalBoundary(normalized, imports);
	if (uiViolation) {
		return uiViolation;
	}

	const nextConfigMatch = NEXT_CONFIG_PATTERN.exec(normalized);
	if (nextConfigMatch && NEXT_API_REWRITE_PATTERN.test(source)) {
		const appName = nextConfigMatch.groups?.app ?? "web";
		return {
			file: normalized,
			reason: `Next.js proxy boundary violation: do not proxy \`/api/*\` via \`next.config\` \`rewrites()\`. Use \`apps/${appName}/src/app/api/[...path]/route.ts\` (see \`docs/starter/DECISIONS.md\` D1).`,
		};
	}

	return null;
}

async function main(): Promise<void> {
	const raw = await new Response(Bun.stdin.stream()).text();
	if (!raw.trim()) {
		process.exit(0);
	}

	let payload: PostEditPayload;
	try {
		payload = JSON.parse(raw) as PostEditPayload;
	} catch {
		process.exit(0);
	}

	const filePath = extractFilePath(payload.tool_input ?? {});
	if (!filePath) {
		process.exit(0);
	}

	const repoRoot = process.env.CLAUDE_PROJECT_DIR || process.cwd();
	const absPath = resolve(repoRoot, filePath);
	if (!existsSync(absPath)) {
		process.exit(0);
	}

	const source = readFileSync(absPath, "utf8");
	const violation = checkPackageBoundaries(
		normalizeRepoPath(filePath, repoRoot),
		source
	);

	if (violation) {
		console.error(`[boundary-guard] ${violation.reason}`);
		process.exit(2);
	}
}

if (import.meta.main) {
	await main();
}
