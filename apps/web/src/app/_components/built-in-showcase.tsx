"use client";

import {
	ArrowUpRight,
	Bot,
	Check,
	CreditCard,
	HardDrive,
	KeyRound,
	ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";

type ShowcaseId = "ai" | "auth" | "billing" | "admin" | "storage";

interface ShowcaseItem {
	bullets: readonly string[];
	href: string;
	icon: typeof Bot;
	id: ShowcaseId;
	label: string;
	url: string;
}

const SHOWCASE_ITEMS: readonly ShowcaseItem[] = [
	{
		bullets: [
			"Gemini, OpenAI, Anthropic, and OpenRouter via Mastra router",
			"Hybrid halfvec(768) HNSW + tsvector GIN fused with SQL RRF",
			"Inline file citations, section reads, and bun run eval:rag",
		],
		href: "/dashboard/ai",
		icon: Bot,
		id: "ai",
		label: "AI chat & hybrid RAG",
		url: "localhost:3000/dashboard/ai",
	},
	{
		bullets: [
			"Email OTP, password, TOTP 2FA, and optional Google OAuth",
			"Better Auth organizations with native dynamic RBAC roles",
			"Atomic ownership transfer and 3-scope auth boundaries",
		],
		href: "/dashboard/settings/members",
		icon: KeyRound,
		id: "auth",
		label: "Sign-in & dynamic RBAC",
		url: "localhost:3000/dashboard/settings/members",
	},
	{
		bullets: [
			"Multi-currency credit packs via Stripe or local mock adapter",
			"Append-only wallet_entry ledger for metered AI workloads",
			"Idempotent webhooks, refund clawbacks, and shortfall tracking",
		],
		href: "/dashboard/settings/billing",
		icon: CreditCard,
		id: "billing",
		label: "Credit billing & wallet",
		url: "localhost:3000/dashboard/settings/billing",
	},
	{
		bullets: [
			"Isolated /admin console guarded by user.role, never member.role",
			"PostgreSQL audit_log_immutability_trigger with CSV/JSON export",
			"User, organization, workspace credit, and system health controls",
		],
		href: "/admin",
		icon: ShieldCheck,
		id: "admin",
		label: "Platform admin",
		url: "localhost:3000/admin",
	},
	{
		bullets: [
			"Presigned S3/R2 PUT uploads with HeadObject MIME/size checks",
			"Row-locked org quotas, SVG XSS rejection, and private downloads",
			"BullMQ async RAG indexing, Resend email, Web Push, retention cron",
		],
		href: "/dashboard/files",
		icon: HardDrive,
		id: "storage",
		label: "Private storage & queues",
		url: "localhost:3000/dashboard/files",
	},
];

function ShowcasePreviewCanvas({ id }: { id: ShowcaseId }) {
	if (id === "ai") {
		return (
			<div className="flex flex-col gap-4 p-6 text-xs">
				<div className="flex items-center justify-between border-b border-white/10 pb-3">
					<div className="flex items-center gap-2">
						<span className="rounded bg-white/10 px-2 py-0.5 font-mono text-[11px] text-zinc-200">
							workspace-assistant
						</span>
						<span className="text-zinc-500">google/gemini-3.5-flash-lite</span>
					</div>
					<span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
						org_acme · RRF hybrid
					</span>
				</div>

				<div className="ml-auto max-w-[80%] rounded-lg bg-white/10 px-3.5 py-2.5 text-zinc-100">
					Summarize our retention window for audit logs and check if deleted
					orgs keep billing records.
				</div>

				<div className="space-y-2.5 rounded-lg border border-white/10 bg-white/[0.03] p-3.5 text-zinc-300">
					<div className="flex items-center gap-2 font-mono text-[10px] text-zinc-400">
						<span className="size-1.5 rounded-full bg-zinc-200" />
						<span>
							workspaceKnowledgeTool · 2 passages · halfvec + tsvector RRF
						</span>
					</div>
					<p className="leading-relaxed">
						Audit logs default to a 365-day retention window with a 30-day
						enforced floor via{" "}
						<code className="text-zinc-100">prune_expired_audit_logs</code> [1].
						Organization deletion erases AI memory and cascades workspace tables
						while retaining <code className="text-zinc-100">billing_order</code>{" "}
						rows via <code className="text-zinc-100">ON DELETE SET NULL</code>{" "}
						[2].
					</p>
					<div className="flex flex-wrap gap-2 pt-1 font-mono text-[10px]">
						<span className="rounded border border-white/10 bg-white/5 px-2 py-0.5 text-zinc-300">
							[1] DATA-LIFECYCLE.md §2
						</span>
						<span className="rounded border border-white/10 bg-white/5 px-2 py-0.5 text-zinc-300">
							[2] DATA-LIFECYCLE.md §3
						</span>
					</div>
				</div>
			</div>
		);
	}

	if (id === "auth") {
		return (
			<div className="space-y-4 p-6 text-xs">
				<div className="flex items-center justify-between border-b border-white/10 pb-3">
					<span className="font-medium text-zinc-100">
						Acme Workspace · Members & Dynamic Roles
					</span>
					<span className="rounded bg-white/10 px-2 py-0.5 font-mono text-[10px] text-zinc-200">
						dynamicAccessControl: true
					</span>
				</div>
				<div className="divide-y divide-white/10 rounded-lg border border-white/10">
					{[
						{
							email: "admin@acme.example",
							role: "owner",
							scope: "All workspace resources + ownership transfer",
						},
						{
							email: "maya@acme.example",
							role: "ai-analyst (custom)",
							scope: "ai:read, knowledge:read, storage:read",
						},
						{
							email: "ops@acme.example",
							role: "billing-admin (custom)",
							scope: "billing:manage, wallet:read",
						},
					].map((member) => (
						<div
							className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
							key={member.email}
						>
							<div>
								<p className="font-medium text-zinc-100">{member.email}</p>
								<p className="font-mono text-[10px] text-zinc-400">
									{member.scope}
								</p>
							</div>
							<span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 font-mono text-[10px] text-zinc-200">
								{member.role}
							</span>
						</div>
					))}
				</div>
			</div>
		);
	}

	if (id === "billing") {
		return (
			<div className="space-y-4 p-6 text-xs">
				<div className="flex items-center justify-between border-b border-white/10 pb-3">
					<div>
						<p className="text-zinc-400">Workspace wallet balance</p>
						<p className="font-mono text-lg font-semibold text-zinc-100">
							4,850 credits
						</p>
					</div>
					<span className="rounded-full bg-white/10 px-2.5 py-1 font-mono text-[10px] text-zinc-200">
						Stripe + mock adapter
					</span>
				</div>
				<div className="divide-y divide-white/10 rounded-lg border border-white/10 font-mono text-[11px]">
					{[
						{ amount: "+5,000", event: "purchase", ref: "pack_growth_usd" },
						{
							amount: "-150",
							event: "workspace_brief",
							ref: "op_9f3c2a · idempotent",
						},
						{
							amount: "0",
							event: "refund_clawback",
							ref: "shortfall_guard_ready",
						},
					].map((entry) => (
						<div
							className="flex items-center justify-between px-3.5 py-2.5"
							key={entry.ref}
						>
							<div className="flex items-center gap-2.5">
								<span className="text-zinc-200">{entry.event}</span>
								<span className="text-zinc-500">{entry.ref}</span>
							</div>
							<span
								className={
									entry.amount.startsWith("+")
										? "text-emerald-300"
										: "text-zinc-300"
								}
							>
								{entry.amount}
							</span>
						</div>
					))}
				</div>
			</div>
		);
	}

	if (id === "admin") {
		return (
			<div className="space-y-4 p-6 text-xs">
				<div className="flex items-center justify-between border-b border-white/10 pb-3">
					<span className="font-medium text-zinc-100">
						Platform Backoffice · Immutable Audit Stream
					</span>
					<span className="rounded bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] text-amber-300">
						user.role === &quot;admin&quot;
					</span>
				</div>
				<div className="grid grid-cols-3 gap-2.5">
					{[
						{ label: "Audit trigger", value: "Append-only" },
						{ label: "Retention floor", value: "30 days min" },
						{ label: "Export format", value: "CSV / JSON" },
					].map((stat) => (
						<div
							className="rounded-lg border border-white/10 bg-white/[0.03] p-3"
							key={stat.label}
						>
							<p className="text-[10px] text-zinc-400">{stat.label}</p>
							<p className="mt-1 font-mono text-xs font-semibold text-zinc-100">
								{stat.value}
							</p>
						</div>
					))}
				</div>
				<div className="rounded-lg border border-white/10 bg-white/[0.02] px-3.5 py-2.5 font-mono text-[11px] text-zinc-300">
					<div>audit.org.credits.grant · org_acme · +1,000 credits</div>
					<div className="mt-1 text-zinc-500">
						protected by public.audit_log_immutability_trigger
					</div>
				</div>
			</div>
		);
	}

	return (
		<div className="space-y-4 p-6 text-xs">
			<div className="flex items-center justify-between border-b border-white/10 pb-3">
				<span className="font-medium text-zinc-100">
					Private S3/R2 Storage & Knowledge Indexing
				</span>
				<span className="font-mono text-[10px] text-zinc-400">
					If-None-Match: * · SVG blocked
				</span>
			</div>
			<div className="divide-y divide-white/10 rounded-lg border border-white/10 font-mono text-[11px]">
				{[
					{
						file: "q4-security-policy.pdf",
						meta: "1.8 MB · 42 halfvec chunks",
						status: "indexed",
					},
					{
						file: "onboarding-handbook.md",
						meta: "84 KB · 11 halfvec chunks",
						status: "indexed",
					},
					{
						file: "retention-queue (03:00 UTC)",
						meta: "BullMQ cron · expired tokens & logs",
						status: "scheduled",
					},
				].map((row) => (
					<div
						className="flex items-center justify-between gap-2 px-3.5 py-2.5"
						key={row.file}
					>
						<div>
							<p className="text-zinc-100">{row.file}</p>
							<p className="text-[10px] text-zinc-500">{row.meta}</p>
						</div>
						<span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-300">
							{row.status}
						</span>
					</div>
				))}
			</div>
		</div>
	);
}

export function BuiltInShowcase() {
	const [activeId, setActiveId] = useState<ShowcaseId>("ai");

	const activeItem =
		SHOWCASE_ITEMS.find((item) => item.id === activeId) ?? SHOWCASE_ITEMS[0];

	if (!activeItem) {
		return null;
	}

	return (
		<div className="grid items-center gap-10 lg:grid-cols-[minmax(0,0.42fr)_minmax(0,1fr)] lg:gap-12">
			<div
				aria-label="Built-in workspace features"
				className="flex flex-col"
				role="tablist"
			>
				{SHOWCASE_ITEMS.map((item) => {
					const Icon = item.icon;
					const isActive = item.id === activeItem.id;
					return (
						<div
							className={`border-l-2 py-3.5 pl-5 transition-colors ${
								isActive ? "border-foreground" : "border-border/60"
							}`}
							key={item.id}
						>
							<button
								aria-controls={`showcase-panel-${item.id}`}
								aria-selected={isActive}
								className={`focus-visible:ring-ring flex w-full items-center gap-3 rounded-sm text-left text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none ${
									isActive
										? "text-foreground"
										: "text-muted-foreground hover:text-foreground"
								}`}
								id={`showcase-tab-${item.id}`}
								onClick={() => setActiveId(item.id)}
								role="tab"
								type="button"
							>
								<Icon
									aria-hidden="true"
									className={`size-4 shrink-0 ${
										isActive ? "text-foreground" : "text-muted-foreground"
									}`}
								/>
								<span>{item.label}</span>
							</button>

							{isActive ? (
								<ul className="text-muted-foreground mt-3 space-y-2 pl-7 text-xs leading-relaxed">
									{item.bullets.map((bullet) => (
										<li className="flex items-start gap-2" key={bullet}>
											<Check
												aria-hidden="true"
												className="text-foreground mt-0.5 size-3.5 shrink-0"
											/>
											<span>{bullet}</span>
										</li>
									))}
								</ul>
							) : null}
						</div>
					);
				})}
			</div>

			<div
				aria-labelledby={`showcase-tab-${activeItem.id}`}
				className="space-y-3"
				id={`showcase-panel-${activeItem.id}`}
				role="tabpanel"
			>
				<div className="border-border/80 bg-muted/40 rounded-2xl border p-1.5 shadow-xs">
					<div className="overflow-hidden rounded-xl border border-white/10 bg-zinc-950 shadow-sm">
						<div className="flex items-center justify-between gap-2 border-b border-white/10 bg-zinc-900/80 px-3 py-2.5 sm:gap-3 sm:px-4">
							<div
								aria-hidden="true"
								className="flex shrink-0 items-center gap-1.5"
							>
								<span className="size-2.5 rounded-full bg-zinc-700" />
								<span className="size-2.5 rounded-full bg-zinc-700" />
								<span className="size-2.5 rounded-full bg-zinc-700" />
							</div>
							<Link
								className="focus-visible:ring-ring inline-flex min-w-0 items-center gap-1 rounded-md bg-zinc-950/90 px-2.5 py-1 font-mono text-[11px] text-zinc-400 transition-colors hover:text-zinc-100 focus-visible:ring-2 focus-visible:outline-none sm:px-3"
								href={activeItem.href}
							>
								<span className="truncate">{activeItem.url}</span>
								<ArrowUpRight aria-hidden="true" className="size-3 shrink-0" />
							</Link>
							<div className="hidden sm:block sm:w-10" />
						</div>

						<div
							className="dark-scrollbar h-[320px] overflow-y-auto"
							key={activeItem.id}
						>
							<ShowcasePreviewCanvas id={activeItem.id} />
						</div>
					</div>
				</div>

				<p className="text-muted-foreground text-center text-xs">
					Live routes wired in this monorepo. Click the address bar to open{" "}
					<code className="text-foreground font-mono">{activeItem.href}</code>.
				</p>
			</div>
		</div>
	);
}
