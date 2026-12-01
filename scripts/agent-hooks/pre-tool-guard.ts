import { basename } from "node:path";

export interface HookPayload {
	tool_input?: Record<string, unknown>;
	tool_name?: string;
}

export interface GuardDecision {
	allow: boolean;
	reason?: string;
}

const ENV_FILE_PATTERN = /^\.env(?:\..+)?$/iu;
const ENV_EXAMPLE_PATTERN = /^\.env(?:\..+)?\.example$/iu;

const DESTRUCTIVE_BASH_RULES: readonly {
	pattern: RegExp;
	reason: string;
}[] = [
	{
		pattern: /\brm\s+-[a-z]*r[a-z]*f[a-z]*\s+(?:\/|~|\.\.?|\*)(?:\s|$)/iu,
		reason:
			"Blocked destructive recursive delete (`rm -rf` on root, home, or workspace).",
	},
	{
		pattern: /\brm\s+-[a-z]*f[a-z]*r[a-z]*\s+(?:\/|~|\.\.?|\*)(?:\s|$)/iu,
		reason:
			"Blocked destructive recursive delete (`rm -fr` on root, home, or workspace).",
	},
	{
		pattern: /\bgit\s+push\b[^\n]*(?:\s--force\b|\s-f\b)/iu,
		reason:
			"Blocked `git push --force` / `-f`. Use `--force-with-lease` only when explicitly requested.",
	},
	{
		pattern: /\bgit\s+reset\s+--hard\b/iu,
		reason:
			"Blocked `git reset --hard` to prevent discarding uncommitted work.",
	},
	{
		pattern: /\bgit\s+clean\s+-[a-z]*f[a-z]*d/iu,
		reason: "Blocked `git clean -fd` to prevent deleting untracked files.",
	},
	{
		pattern:
			/\bdocker\s+(?:compose\s+down\s+[^\n]*(?:-v|--volumes)\b|volume\s+rm\b|system\s+prune\b)/iu,
		reason: "Blocked destructive Docker volume/prune command.",
	},
	{
		pattern: /\bdrizzle-kit\s+push\b[^\n]*--force\b/iu,
		reason:
			"Blocked `drizzle-kit push --force`. Generate and review SQL migrations with `bun run db:generate`.",
	},
	{
		pattern: /\b(?:drop\s+(?:database|schema)|truncate\s+table)\b/iu,
		reason:
			"Blocked destructive SQL statement (`DROP DATABASE/SCHEMA` or `TRUNCATE TABLE`).",
	},
];

const ENV_EXFIL_BASH_PATTERNS: readonly RegExp[] = [
	/\b(?:cat|head|tail|less|more|sed|awk|grep|rg|bat|nl|source)\b[^\n]*?(?:^|[\s/"'])\.env(?:\.(?!example\b)[a-z0-9_-]+)?(?=$|[\s"'`;&|])/iu,
	/(?:^|[;&|]\s*)\.\s+[^\n]*?\.env(?:\.(?!example\b)[a-z0-9_-]+)?(?=$|[\s"'`;&|])/iu,
	/\b(?:printenv|export\s+-p)\b/iu,
];

function extractFilePath(input: Record<string, unknown>): string {
	if (typeof input.file_path === "string") {
		return input.file_path;
	}
	if (typeof input.path === "string") {
		return input.path;
	}
	return "";
}

export function isProtectedEnvPath(filePath: string): boolean {
	const name = basename(filePath.trim());
	if (!ENV_FILE_PATTERN.test(name)) {
		return false;
	}
	return !ENV_EXAMPLE_PATTERN.test(name);
}

export function evaluateBashCommand(command: string): GuardDecision {
	for (const rule of DESTRUCTIVE_BASH_RULES) {
		if (rule.pattern.test(command)) {
			return { allow: false, reason: rule.reason };
		}
	}

	for (const pattern of ENV_EXFIL_BASH_PATTERNS) {
		if (pattern.test(command)) {
			return {
				allow: false,
				reason:
					"Blocked reading or printing secret environment files (`.env*`). Inspect `.env.example` or `apps/web/.env.example` instead.",
			};
		}
	}

	return { allow: true };
}

export function evaluatePreToolUse(payload: HookPayload): GuardDecision {
	const toolName = payload.tool_name ?? "";
	const input = payload.tool_input ?? {};

	if (toolName === "Bash") {
		const command = typeof input.command === "string" ? input.command : "";
		return evaluateBashCommand(command);
	}

	if (
		toolName === "Read" ||
		toolName === "Edit" ||
		toolName === "Write" ||
		toolName === "MultiEdit"
	) {
		const filePath = extractFilePath(input);
		if (filePath && isProtectedEnvPath(filePath)) {
			return {
				allow: false,
				reason: `Blocked ${toolName} on secret env file (${basename(filePath)}). Use \`.env.example\` or \`apps/web/.env.example\` instead.`,
			};
		}
	}

	return { allow: true };
}

async function main(): Promise<void> {
	const raw = await new Response(Bun.stdin.stream()).text();
	if (!raw.trim()) {
		process.exit(0);
	}

	let payload: HookPayload;
	try {
		payload = JSON.parse(raw) as HookPayload;
	} catch {
		process.exit(0);
	}

	const decision = evaluatePreToolUse(payload);
	if (!decision.allow) {
		console.error(`[agent-guard] ${decision.reason}`);
		process.exit(2);
	}
}

if (import.meta.main) {
	await main();
}
