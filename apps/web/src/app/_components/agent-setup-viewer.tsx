"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

const DOLLAR = "$";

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
	startLine: number;
	totalLines: number;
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
			"bun install && bun run db:push && bun run db:seed && bun run dev",
			"bun run fix && bun run check && bun run check-types && bun run test",
		]),
		path: "AGENTS.md",
		startLine: 1,
		totalLines: 52,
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
		startLine: 1,
		totalLines: 28,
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
		startLine: 1,
		totalLines: 12,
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
		startLine: 16,
		totalLines: 154,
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
		startLine: 82,
		totalLines: 209,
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
		startLine: 1,
		totalLines: 12,
	},
];

export function AgentSetupViewer() {
	const t = useTranslations("Home");
	const [selectedId, setSelectedId] = useState<RepoFileId>(
		REPO_FILES[0]?.id ?? "agents-md"
	);

	const activeFile =
		REPO_FILES.find((file) => file.id === selectedId) ?? REPO_FILES[0];

	if (!activeFile) {
		return null;
	}

	const activeSubtitle = t(`agentSetup.viewer.subtitles.${activeFile.id}`);

	return (
		<div className="border-border/80 bg-muted/40 rounded-2xl border p-1.5 shadow-xs">
			<div className="border-border/70 bg-card grid overflow-hidden rounded-xl border md:h-[480px] md:grid-cols-[270px_minmax(0,1fr)]">
				<div
					aria-label={t("agentSetup.viewer.tablistLabel")}
					className="border-border/70 bg-muted/20 flex flex-row gap-1.5 overflow-x-auto border-b p-2.5 md:flex-col md:gap-1 md:overflow-x-visible md:overflow-y-auto md:border-e md:border-b-0 md:p-3"
					role="tablist"
				>
					{REPO_FILES.map((file) => {
						const isActive = file.id === activeFile.id;
						return (
							<button
								aria-controls={`repo-file-panel-${file.id}`}
								aria-selected={isActive}
								className={`focus-visible:ring-ring flex shrink-0 flex-col gap-0.5 rounded-lg px-3 py-2 text-start transition-colors focus-visible:ring-2 focus-visible:outline-none md:w-full md:shrink md:py-2.5 ${
									isActive
										? "bg-muted/80 text-foreground"
										: "text-muted-foreground hover:bg-muted/40 hover:text-foreground"
								}`}
								id={`repo-file-tab-${file.id}`}
								key={file.id}
								onClick={() => setSelectedId(file.id)}
								role="tab"
								type="button"
							>
								<span className="flex items-center gap-2 font-mono text-xs font-medium">
									<span
										aria-hidden="true"
										className={`size-1.5 shrink-0 rounded-full ${
											isActive ? "bg-foreground" : "bg-muted-foreground/40"
										}`}
									/>
									<span className="whitespace-nowrap md:truncate" dir="ltr">
										{file.label}
									</span>
								</span>
								<span className="text-muted-foreground hidden ps-3.5 text-[11px] leading-snug md:block">
									{t(`agentSetup.viewer.subtitles.${file.id}`)}
								</span>
							</button>
						);
					})}
				</div>

				<div
					aria-labelledby={`repo-file-tab-${activeFile.id}`}
					className="flex min-h-0 min-w-0 flex-col bg-zinc-950 text-zinc-100"
					id={`repo-file-panel-${activeFile.id}`}
					role="tabpanel"
				>
					<div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-2.5">
						<code className="font-mono text-xs text-zinc-200" dir="ltr">
							{activeFile.path}
						</code>
						<span className="text-xs text-zinc-400">{activeSubtitle}</span>
					</div>

					<div
						className="dark-scrollbar h-[360px] min-h-0 flex-1 overflow-auto p-4 font-mono text-xs leading-6 md:h-auto"
						dir="ltr"
						key={activeFile.id}
					>
						<pre className="m-0">
							<code>
								{activeFile.lines.map((entry) => (
									<div
										className="flex gap-4 whitespace-pre"
										key={`${activeFile.id}-${entry.num}`}
									>
										<span className="w-6 shrink-0 text-right text-zinc-600 select-none">
											{entry.num}
										</span>
										<span className="text-zinc-200">{entry.text || " "}</span>
									</div>
								))}
							</code>
						</pre>
					</div>

					<div className="shrink-0 border-t border-white/10 px-4 py-2 text-[11px] text-zinc-500">
						{t("agentSetup.viewer.showingLines", {
							end: activeFile.startLine + activeFile.lines.length - 1,
							path: activeFile.path,
							start: activeFile.startLine,
							total: activeFile.totalLines,
						})}
					</div>
				</div>
			</div>
		</div>
	);
}
