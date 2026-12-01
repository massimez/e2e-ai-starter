import { APP_CONFIG } from "@workspace/shared/config";
import { ArrowRight, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AgentSetupViewer } from "@/app/_components/agent-setup-viewer";
import { BuiltInShowcase } from "@/app/_components/built-in-showcase";
import { HeroPillCta } from "@/app/_components/hero-pill-cta";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

const HOME_TITLE = `${APP_CONFIG.name}: ${APP_CONFIG.tagline}`;
const HOME_DESCRIPTION = APP_CONFIG.description;

export const metadata: Metadata = {
	alternates: {
		canonical: "/",
	},
	description: HOME_DESCRIPTION,
	keywords: [...APP_CONFIG.keywords],
	openGraph: {
		description: HOME_DESCRIPTION,
		title: HOME_TITLE,
		type: "website",
		url: "/",
	},
	title: {
		absolute: HOME_TITLE,
	},
	twitter: {
		card: "summary_large_image",
		description: HOME_DESCRIPTION,
		title: HOME_TITLE,
	},
};

const AGENT_STATS = [
	{ label: "Path-scoped rules", value: "4" },
	{ label: "Curated skills", value: "20" },
	{ label: "Guard hooks", value: "2" },
	{ label: "Seeded fixes", value: "5" },
	{ label: "MCP servers", value: "2" },
] as const;

const FAQ_ITEMS = [
	{
		answer:
			"A TypeScript Turborepo monorepo for shipping multi-tenant B2B AI SaaS. It pairs Next.js 16, a dedicated Hono API on Bun, BullMQ background workers, Mastra AI with hybrid Postgres RAG, Stripe credit-ledger billing, Better Auth dynamic RBAC, and an isolated /admin console with pre-wired rules and hooks for AI coding agents.",
		question: `What is ${APP_CONFIG.name}?`,
	},
	{
		answer:
			"ShipFast focuses on solo single-tenant MVPs. MakerKit and supastarter focus on traditional B2B CRUD monoliths. Agentic Boilerplate generates a single Next.js CRUD app wired for coding agents. This monorepo ships both the coding-agent layer (rules, skills, MCP, boundary hooks) and the production AI runtime (dedicated Hono API, BullMQ worker, hybrid Postgres RAG with evals, credit wallet ledger, and immutable audit triggers).",
		question:
			"How is it different from ShipFast, supastarter, MakerKit, or Agentic Boilerplate?",
	},
	{
		answer:
			"Long LLM SSE streams, PDF parsing, batched embeddings, and scheduled retention jobs outgrow stateless serverless route handlers. Next.js forwards /api/* through a runtime streaming Route Handler proxy to apps/api with zero 30-second timeouts, while apps/worker handles async indexing, email, Web Push, and daily retention.",
		question:
			"Why run a dedicated Hono API and BullMQ worker alongside Next.js?",
	},
	{
		answer:
			"AGENTS.md and CLAUDE.md, 4 path-scoped workspace rules mirrored across .agents/rules, .claude/rules, and .cursor/rules, 20 stack skills, 2 executable hooks (pre-tool secret/bash protection and post-edit monorepo boundary enforcement), .mcp.json (Context7 + Mastra docs), architecture decision records in docs/DECISIONS.md, and seeded troubleshooting guides in docs/solutions/.",
		question: "What is in the AI setup?",
	},
	{
		answer:
			"Claude Code, Cursor, Windsurf, GitHub Copilot, OpenAI Codex, and Gemini CLI all load their native config files from this repository out of the box.",
		question: "Which AI coding agents does it work with?",
	},
	{
		answer:
			"The API populates Mastra RequestContext strictly server-side from the verified organization session; tools never accept organizationId from the LLM. Hybrid RAG queries filter knowledge_documents and knowledge_chunks by organizationId and deleted_at IS NULL in SQL, while Mastra memory is scoped to organizationId:userId in an isolated mastra schema and wiped by cleanupTenantAiMemory() on member or org deletion.",
		question: "How is tenant isolation enforced for RAG and AI memory?",
	},
	{
		answer:
			"Credit packs create immutable billing_order snapshots and append ledger rows to wallet_entry. Refunds post refund_clawback entries and track shortfalls when credits were already spent. billing_order survives user and org deletion via ON DELETE SET NULL for accounting disputes.",
		question: "How does credit billing handle refunds and org deletion?",
	},
	{
		answer:
			"We do not ship a 26-provider stack generator or a visual theme switcher. The stack is deliberately opinionated so dynamic RBAC, transactional RAG deletion, row-locked S3 quotas, credit clawbacks, and PostgreSQL audit immutability triggers stay tested together.",
		question: "What don't you have?",
	},
	{
		answer:
			'Yes. MIT licensed. Clone the repo, run bun run setup --name "My App" --slug my-app, boot Postgres/Redis/MinIO with docker compose up -d, and ship unlimited personal or commercial projects.',
		question: "Is it open source?",
	},
] as const;

export default function HomePage() {
	return (
		<div className="bg-background flex min-h-screen flex-col">
			<SiteHeader />

			<main className="w-full flex-1" id="main-content">
				{/* Centered Editorial Hero */}
				<section className="relative overflow-hidden px-4 py-16 text-center sm:px-6 sm:py-32">
					<div
						aria-hidden="true"
						className="hero-arch-grid pointer-events-none absolute inset-0"
					/>
					<div
						aria-hidden="true"
						className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_50%_45%_at_50%_44%,color-mix(in_oklch,var(--foreground)_3%,transparent),transparent_72%)]"
					/>

					<div className="relative mx-auto max-w-4xl space-y-5 sm:space-y-6">
						<h1 className="text-4xl leading-[1.06] font-medium tracking-[-0.04em] text-balance sm:text-5xl lg:text-6xl">
							<span className="text-muted-foreground/70 block">
								Production AI SaaS.
							</span>
							<span className="text-foreground block">
								Built for teams and coding agents.
							</span>
						</h1>

						<p className="text-muted-foreground mx-auto max-w-xl text-sm leading-relaxed sm:text-lg">
							Next.js 16, Hono API on Bun, BullMQ workers, hybrid Postgres RAG,
							and Stripe credit billing. Shipped with the rules, skills, and
							guard hooks your coding agent needs.
						</p>

						<div className="flex flex-wrap items-center justify-center gap-4 pt-2 sm:gap-6 sm:pt-3">
							<HeroPillCta />
							<Link
								className="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex items-center gap-1.5 rounded-sm text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none"
								href="#agent-setup"
							>
								<span>Read the AI setup</span>
								<ArrowRight aria-hidden="true" className="size-4" />
							</Link>
						</div>
					</div>
				</section>

				{/* Section 2: Real Repo AI Setup Viewer */}
				<section
					aria-labelledby="agent-setup-heading"
					className="border-border/60 border-t px-4 py-14 sm:px-6 sm:py-28"
					id="agent-setup"
				>
					<div className="mx-auto max-w-6xl space-y-8 sm:space-y-12">
						<div className="mx-auto max-w-2xl space-y-3 text-center">
							<h2
								className="text-3xl leading-[1.1] font-medium tracking-[-0.035em] text-balance sm:text-4xl lg:text-5xl"
								id="agent-setup-heading"
							>
								<span className="text-muted-foreground/70">
									Your AI setup,{" "}
								</span>
								<span className="text-foreground whitespace-nowrap">
									already written.
								</span>
							</h2>
							<p className="text-muted-foreground text-sm leading-relaxed sm:text-base">
								These are the real files your coding agent reads before it
								writes code. Click one to read it.
							</p>
						</div>

						<dl className="mx-auto flex max-w-3xl flex-wrap items-start justify-center gap-x-7 gap-y-5 text-center sm:grid sm:grid-cols-5 sm:gap-x-4">
							{AGENT_STATS.map((stat) => (
								<div
									className="flex min-w-[96px] flex-col items-center gap-1 sm:min-w-0"
									key={stat.label}
								>
									<dt className="text-muted-foreground order-2 text-xs">
										{stat.label}
									</dt>
									<dd className="text-foreground order-1 text-3xl font-semibold tracking-[-0.03em] tabular-nums sm:text-4xl">
										{stat.value}
									</dd>
								</div>
							))}
						</dl>

						<AgentSetupViewer />
					</div>
				</section>

				{/* Section 3: Interactive Built-In Product Showcase */}
				<section
					aria-labelledby="built-in-heading"
					className="border-border/60 border-t px-4 py-14 sm:px-6 sm:py-28"
				>
					<div className="mx-auto max-w-6xl space-y-10 sm:space-y-14">
						<div className="mx-auto max-w-3xl text-center">
							<h2
								className="text-3xl leading-[1.1] font-medium tracking-[-0.035em] text-balance sm:text-4xl lg:text-5xl"
								id="built-in-heading"
							>
								<span className="text-muted-foreground/70">
									AI chat, RAG, billing, admin.{" "}
								</span>
								<span className="text-foreground whitespace-nowrap">
									Already built.
								</span>
							</h2>
						</div>

						<BuiltInShowcase />
					</div>
				</section>

				{/* Section 4: Editorial Split FAQ */}
				<section
					aria-labelledby="faq-heading"
					className="border-border/60 border-t px-4 py-14 sm:px-6 sm:py-28"
					id="faq"
				>
					<div className="mx-auto grid max-w-6xl gap-10 lg:grid-cols-[minmax(0,0.38fr)_minmax(0,1fr)] lg:gap-16">
						<div>
							<h2
								className="text-3xl leading-[1.08] font-semibold tracking-[-0.03em] sm:text-4xl lg:text-5xl"
								id="faq-heading"
							>
								<span className="text-muted-foreground/70 block">
									Questions.
								</span>
								<span className="text-foreground block">Short answers.</span>
							</h2>
						</div>

						<div className="border-border/70 divide-border/70 divide-y border-y">
							{FAQ_ITEMS.map((item) => (
								<details
									className="group"
									key={item.question}
									name="landing-faq"
								>
									<summary className="text-foreground focus-visible:ring-ring flex cursor-pointer list-none items-center justify-between gap-4 py-5 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none sm:text-[15px]">
										<span>{item.question}</span>
										<span
											aria-hidden="true"
											className="border-border/80 text-muted-foreground group-hover:border-foreground/40 group-hover:text-foreground inline-flex size-7 shrink-0 items-center justify-center rounded-full border transition-colors"
										>
											<Plus className="size-3.5 transition-transform duration-200 group-open:rotate-45" />
										</span>
									</summary>
									<p className="text-muted-foreground max-w-2xl pb-5 text-sm leading-relaxed">
										{item.answer}
									</p>
								</details>
							))}
						</div>
					</div>
				</section>
			</main>

			<SiteFooter />
		</div>
	);
}
