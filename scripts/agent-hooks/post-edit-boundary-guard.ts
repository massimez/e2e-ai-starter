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

const IMPORT_STATEMENT_PATTERN =
	/^\s*(?:import|export)\s+(?<typeOnly>type\s+)?[\s\S]*?\bfrom\s+["'](?<specifier>[^"']+)["']/gmu;
const DYNAMIC_IMPORT_PATTERN =
	/\bimport\(\s*["'](?<specifier>[^"']+)["']\s*\)/gu;
const NEXT_CONFIG_PATTERN = /^apps\/web\/next\.config\.(?:js|mjs|ts|cjs)$/u;
const NEXT_API_REWRITE_PATTERN = /rewrites\s*\([\s\S]*?\/api\//u;

const NON_API_WORKSPACE_PREFIXES: readonly string[] = [
	"apps/web/",
	"apps/worker/",
	"packages/ai-core/",
	"packages/db/",
	"packages/shared/",
	"packages/ui/",
];

const FORBIDDEN_SHARED_IMPORTS: readonly string[] = [
	"@workspace/db",
	"@workspace/ai-core",
	"@workspace/api",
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

function collectImports(source: string): ParsedImport[] {
	const imports: ParsedImport[] = [];

	for (const match of source.matchAll(IMPORT_STATEMENT_PATTERN)) {
		const specifier = match.groups?.specifier;
		if (specifier) {
			imports.push({
				isTypeOnly: Boolean(match.groups?.typeOnly),
				specifier,
			});
		}
	}

	for (const match of source.matchAll(DYNAMIC_IMPORT_PATTERN)) {
		const specifier = match.groups?.specifier;
		if (specifier) {
			imports.push({
				isTypeOnly: false,
				specifier,
			});
		}
	}

	return imports;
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
		const isApiImport =
			imp.specifier === "@workspace/api" ||
			imp.specifier.startsWith("@workspace/api/");
		if (!isApiImport) {
			continue;
		}

		const allowedTypeOnlyHc =
			normalized.startsWith("apps/web/") &&
			imp.specifier === "@workspace/api/hc" &&
			imp.isTypeOnly;

		if (!allowedTypeOnlyHc) {
			return {
				file: normalized,
				reason: `Package boundary violation: \`${normalized}\` imports \`${imp.specifier}\`. Only \`import type\` from \`@workspace/api/hc\` is allowed in \`apps/web\`. Move shared contracts to \`@workspace/shared/*\`.`,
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
		const isForbidden = FORBIDDEN_SHARED_IMPORTS.some((prefix) =>
			imp.specifier.startsWith(prefix)
		);
		if (isForbidden) {
			return {
				file: normalized,
				reason: `Leaf package violation: \`packages/shared\` must not import \`${imp.specifier}\`.`,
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
	const imports = collectImports(source);

	const apiViolation = checkApiImportBoundary(normalized, imports);
	if (apiViolation) {
		return apiViolation;
	}

	const sharedViolation = checkSharedLeafBoundary(normalized, imports);
	if (sharedViolation) {
		return sharedViolation;
	}

	if (
		NEXT_CONFIG_PATTERN.test(normalized) &&
		NEXT_API_REWRITE_PATTERN.test(source)
	) {
		return {
			file: normalized,
			reason:
				"Next.js proxy boundary violation: do not proxy `/api/*` via `next.config` `rewrites()`. Use `apps/web/src/app/api/[...path]/route.ts` (see `docs/DECISIONS.md` D1).",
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
