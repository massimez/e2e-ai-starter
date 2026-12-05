"use client";

import {
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from "@workspace/ui/components/tabs";
import { useLocale, useTranslations } from "next-intl";
import { useSyncExternalStore } from "react";
import { getLocaleDirection } from "@/i18n/locales";

const DOLLAR = "$";
const DESKTOP_TABS_QUERY = "(min-width: 48rem)";

function subscribeToDesktopTabs(onChange: () => void) {
	const query = window.matchMedia(DESKTOP_TABS_QUERY);
	query.addEventListener("change", onChange);
	return () => query.removeEventListener("change", onChange);
}

function getDesktopTabsSnapshot() {
	return window.matchMedia(DESKTOP_TABS_QUERY).matches;
}

type RepoFileId =
	| "agents-md"
	| "api-rules"
	| "rag-solution"
	| "pre-tool-guard"
	| "boundary-guard"
	| "mcp-json";

interface NumberedLine {
	num: number;
	text: string;
}

interface RepoFileEntry {
	id: RepoFileId;
	label: string;
	lines: readonly NumberedLine[];
	path: string;
}

function toNumberedLines(
	startLine: number,
	rawLines: readonly string[]
): readonly NumberedLine[] {
	const result: NumberedLine[] = [];
	let current = startLine;
	for (const text of rawLines) {
		result.push({ num: current, text });
		current += 1;
	}
	return result;
}

const REPO_FILES: readonly RepoFileEntry[] = [
	{
		id: "agents-md",
		label: "AGENTS.md",
		lines: toNumberedLines(1, [
			"# Repository & Engineering Guidelines",
			"",
			"## Project Structure & Module Organization",
			"",
			"This is a Bun workspaces monorepo using Turborepo:",
			"- `packages/shared`: Leaf shared package (`@workspace/shared`)",
			"- `apps/api`: Hono API on Bun (Port 3001). Better Auth, tenant",
			"  isolation, auditMiddleware, private S3/R2, Stripe + wallet,",
			"  Mastra `/api/ai/*`, and type-only RPC via `@workspace/api/hc`.",
			"- `apps/web`: Next.js 16 App Router (Port 3000), streaming",
			"  `/api/[...path]` proxy, and isolated `apps/web/.env`.",
			"- `apps/worker`: Standalone BullMQ worker (Port 3002 probes)",
			"  for email, notification, knowledge-index, and retention.",
			"- `packages/ai-core`: Mastra agents, hybrid Postgres RAG",
			"  (`halfvec` HNSW + `tsvector` GIN + RRF), and `mastra` memory.",
			"",
			"## Build, Test, and Development Commands",
			"bun install && bun run db:migrate && bun run db:seed && bun run dev",
			"bun run fix && bun run check && bun run check-types && bun run test",
		]),
		path: "AGENTS.md",
	},
	{
		id: "api-rules",
		label: "api-security-and-tenancy.md",
		lines: toNumberedLines(1, [
			"---",
			"paths:",
			'  - "apps/api/**"',
			"---",
			"",
			"# API Security, Tenancy & Architecture Rules",
			"",
			"## 3-Scope Auth Boundary",
			"Every route in `apps/api/src/modules/` must match one scope:",
			"- Account (`/api/notifications/*`): `authMiddleware` only.",
			"- Tenant (`/api/{organizations,storage,ai,wallet,billing}/*`):",
			"  `authMiddleware` + `tenantBoundaryMiddleware` + `hasOrgPermission`.",
			"- Backoffice (`/api/admin/*`): `authMiddleware` +",
			"  `platformAdminMiddleware`. Check `user.role`, NEVER `member.role`.",
			"",
			"## Tenant Data Isolation",
			"- Read org via `requireActiveOrgId(c)` or `getActiveOrgContext(c)`.",
			"- Scope queries with `scopedWhere(table, orgId)` or `withOrg(...)`.",
		]),
		path: ".agents/rules/api-security-and-tenancy.md",
	},
	{
		id: "rag-solution",
		label: "mastra-schema-vs-drizzle-rag.md",
		lines: toNumberedLines(1, [
			"# Mastra `mastra` Schema vs Drizzle `public` RAG Schema",
			"",
			"- Symptom: `drizzle-kit` proposes dropping Mastra memory tables,",
			"  or RAG fails with pgvector dimension mismatch errors.",
			"- Root Cause: PostgreSQL ownership is split across two schemas:",
			"  - `public` (Drizzle): app tables + `knowledge_documents` &",
			"    `knowledge_chunks` (`halfvec(768)` HNSW + `tsvector` GIN).",
			"  - `mastra` (`@mastra/pg`): Mastra memory (`PostgresStore`).",
			"- Solution:",
			'  - Keep `schemaFilter: ["public"]` in `drizzle.config.ts`.',
			"  - Keep `MASTRA_EMBEDDING_DIMENSIONS=768`.",
			"  - Run `bun run eval:rag` after any RAG pipeline change.",
		]),
		path: "docs/solutions/mastra-schema-vs-drizzle-rag.md",
	},
	{
		id: "pre-tool-guard",
		label: "pre-tool-guard.ts",
		lines: toNumberedLines(16, [
			"const DESTRUCTIVE_BASH_RULES = [",
			"  {",
			"    pattern: /\\bgit\\s+push\\b[^\\n]*(?:\\s--force\\b|\\s-f\\b)/iu,",
			'    reason: "Blocked `git push --force`.",',
			"  },",
			"  {",
			"    pattern: /\\bdrizzle-kit\\s+push\\b[^\\n]*--force\\b/iu,",
			'    reason: "Blocked `drizzle-kit push --force`. Use db:generate.",',
			"  },",
			"  {",
			"    pattern: /\\b(?:drop\\s+(?:database|schema)|truncate\\s+table)\\b/iu,",
			'    reason: "Blocked destructive SQL (`DROP` or `TRUNCATE`).",',
			"  },",
			"];",
			"",
			"if (filePath && isProtectedEnvPath(filePath)) {",
			"  return {",
			"    allow: false,",
			`    reason: \`Blocked ${DOLLAR}{toolName} on secret env file.\`,`,
			"  };",
			"}",
		]),
		path: "scripts/agent-hooks/pre-tool-guard.ts",
	},
	{
		id: "boundary-guard",
		label: "post-edit-boundary-guard.ts",
		lines: toNumberedLines(82, [
			"function checkApiImportBoundary(",
			"  normalized: string,",
			"  imports: readonly ParsedImport[]",
			") {",
			"  for (const imp of imports) {",
			"    const isApiImport =",
			'      imp.specifier === "@workspace/api" ||',
			'      imp.specifier.startsWith("@workspace/api/");',
			"    if (!isApiImport) continue;",
			"",
			"    const allowedTypeOnlyHc =",
			'      normalized.startsWith("apps/web/") &&',
			'      imp.specifier === "@workspace/api/hc" &&',
			"      imp.isTypeOnly;",
			"",
			"    if (!allowedTypeOnlyHc) {",
			"      return {",
			"        file: normalized,",
			`        reason: \`Package boundary violation: ${DOLLAR}{normalized}\`,`,
			"      };",
			"    }",
			"  }",
			"  return null;",
			"}",
		]),
		path: "scripts/agent-hooks/post-edit-boundary-guard.ts",
	},
	{
		id: "mcp-json",
		label: ".mcp.json",
		lines: toNumberedLines(1, [
			"{",
			'  "mcpServers": {',
			'    "context7": {',
			'      "type": "http",',
			'      "url": "https://mcp.context7.com/mcp"',
			"    },",
			'    "mastra": {',
			'      "command": "bunx",',
			'      "args": ["@mastra/mcp-docs-server"]',
			"    }",
			"  }",
			"}",
		]),
		path: ".mcp.json",
	},
];

export function AgentSetupViewer() {
	const t = useTranslations("Home");
	const dir = getLocaleDirection(useLocale());
	const isDesktop = useSyncExternalStore(
		subscribeToDesktopTabs,
		getDesktopTabsSnapshot,
		() => false
	);

	return (
		<div className="border-border/80 bg-muted/40 rounded-2xl border p-1.5 shadow-xs">
			<Tabs
				className="border-border/70 bg-card grid gap-0 overflow-hidden rounded-xl border md:h-[480px] md:grid-cols-[270px_minmax(0,1fr)]"
				defaultValue="agents-md"
				dir={dir}
				orientation={isDesktop ? "vertical" : "horizontal"}
			>
				<TabsList
					aria-label={t("agentSetup.viewer.tablistLabel")}
					className="border-border/70 bg-muted/20 flex h-auto w-auto items-stretch justify-start gap-1.5 overflow-x-auto rounded-none border-b p-2.5 md:flex-col md:gap-1 md:overflow-x-visible md:overflow-y-auto md:border-e md:border-b-0 md:p-3"
				>
					{REPO_FILES.map((file) => (
						<TabsTrigger
							className="data-[state=active]:bg-muted/80 hover:bg-muted/40 hover:text-foreground flex shrink-0 flex-col items-start gap-0.5 rounded-lg px-3 py-2 text-start whitespace-normal data-[state=active]:shadow-none md:w-full md:shrink md:py-2.5"
							key={file.id}
							value={file.id}
						>
							<span className="flex items-center gap-2 font-mono text-xs font-medium">
								<span
									aria-hidden="true"
									className="size-1.5 shrink-0 rounded-full bg-current"
								/>
								<span className="whitespace-nowrap md:truncate" dir="ltr">
									{file.label}
								</span>
							</span>
							<span className="text-muted-foreground hidden ps-3.5 text-[11px] leading-snug md:block">
								{t(`agentSetup.viewer.subtitles.${file.id}`)}
							</span>
						</TabsTrigger>
					))}
				</TabsList>

				{REPO_FILES.map((file) => (
					<TabsContent
						className="flex min-h-0 min-w-0 flex-col bg-zinc-950 text-zinc-100 focus-visible:ring-inset data-[state=inactive]:hidden"
						forceMount
						key={file.id}
						value={file.id}
					>
						<div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-2.5">
							<code className="font-mono text-xs text-zinc-200" dir="ltr">
								{file.path}
							</code>
							<span className="text-xs text-zinc-400">
								{t(`agentSetup.viewer.subtitles.${file.id}`)}
							</span>
						</div>

						<div
							className="dark-scrollbar h-[360px] min-h-0 flex-1 overflow-auto p-4 font-mono text-xs leading-6 md:h-auto"
							dir="ltr"
						>
							<pre className="m-0">
								<code>
									{file.lines.map((entry) => (
										<span className="flex gap-4 whitespace-pre" key={entry.num}>
											<span
												aria-hidden="true"
												className="w-6 shrink-0 text-right text-zinc-600 select-none"
											>
												{entry.num}
											</span>
											<span className="text-zinc-200">{entry.text || " "}</span>
										</span>
									))}
								</code>
							</pre>
						</div>
					</TabsContent>
				))}
			</Tabs>
		</div>
	);
}
