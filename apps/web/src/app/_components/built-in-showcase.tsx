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
import { useTranslations } from "next-intl";
import { useState } from "react";

type ShowcaseId = "ai" | "auth" | "billing" | "admin" | "storage";

interface ShowcaseItem {
	href: string;
	icon: typeof Bot;
	id: ShowcaseId;
	url: string;
}

const SHOWCASE_ITEMS: readonly ShowcaseItem[] = [
	{
		href: "/dashboard/ai",
		icon: Bot,
		id: "ai",
		url: "localhost:3000/dashboard/ai",
	},
	{
		href: "/dashboard/settings/members",
		icon: KeyRound,
		id: "auth",
		url: "localhost:3000/dashboard/settings/members",
	},
	{
		href: "/dashboard/settings/billing",
		icon: CreditCard,
		id: "billing",
		url: "localhost:3000/dashboard/settings/billing",
	},
	{
		href: "/admin",
		icon: ShieldCheck,
		id: "admin",
		url: "localhost:3000/admin",
	},
	{
		href: "/dashboard/files",
		icon: HardDrive,
		id: "storage",
		url: "localhost:3000/dashboard/files",
	},
];

const BULLET_KEYS = ["bullet1", "bullet2", "bullet3"] as const;

function ShowcasePreviewCanvas({ id }: { id: ShowcaseId }) {
	const t = useTranslations("Home");

	if (id === "ai") {
		return (
			<div className="flex flex-col gap-4 p-6 text-xs">
				<div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
					<div className="flex items-center gap-2" dir="ltr">
						<span className="rounded bg-white/10 px-2 py-0.5 font-mono text-[11px] text-zinc-200">
							workspace-assistant
						</span>
						<span className="text-zinc-500">google/gemini-3.5-flash-lite</span>
					</div>
					<span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
						{t("showcase.preview.ai.badge")}
					</span>
				</div>

				<div className="ms-auto max-w-[80%] rounded-lg bg-white/10 px-3.5 py-2.5 text-zinc-100">
					{t("showcase.preview.ai.prompt")}
				</div>

				<div className="space-y-2.5 rounded-lg border border-white/10 bg-white/[0.03] p-3.5 text-zinc-300">
					<div className="flex items-center gap-2 font-mono text-[10px] text-zinc-400">
						<span className="size-1.5 rounded-full bg-zinc-200" />
						<span>{t("showcase.preview.ai.toolMeta")}</span>
					</div>
					<p className="leading-relaxed">
						{t.rich("showcase.preview.ai.response", {
							fn: (chunks) => (
								<code className="text-zinc-100" dir="ltr">
									{chunks}
								</code>
							),
							sql: (chunks) => (
								<code className="text-zinc-100" dir="ltr">
									{chunks}
								</code>
							),
							tbl: (chunks) => (
								<code className="text-zinc-100" dir="ltr">
									{chunks}
								</code>
							),
						})}
					</p>
					<div
						className="flex flex-wrap gap-2 pt-1 font-mono text-[10px]"
						dir="ltr"
					>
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
		const members = [
			{
				email: "admin@acme.example",
				isCodeScope: false,
				role: t("showcase.preview.auth.ownerRole"),
				scope: t("showcase.preview.auth.ownerScope"),
			},
			{
				email: "maya@acme.example",
				isCodeScope: true,
				role: t("showcase.preview.auth.analystRole"),
				scope: "ai:read, knowledge:read, storage:read",
			},
			{
				email: "ops@acme.example",
				isCodeScope: true,
				role: t("showcase.preview.auth.billingRole"),
				scope: "billing:manage, wallet:read",
			},
		];

		return (
			<div className="space-y-4 p-6 text-xs">
				<div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
					<span className="font-medium text-zinc-100">
						{t("showcase.preview.auth.header")}
					</span>
					<span
						className="rounded bg-white/10 px-2 py-0.5 font-mono text-[10px] text-zinc-200"
						dir="ltr"
					>
						dynamicAccessControl: true
					</span>
				</div>
				<div className="divide-y divide-white/10 rounded-lg border border-white/10">
					{members.map((member) => (
						<div
							className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
							key={member.email}
						>
							<div>
								<p className="font-medium text-zinc-100" dir="ltr">
									{member.email}
								</p>
								<p
									className="font-mono text-[10px] text-zinc-400"
									dir={member.isCodeScope ? "ltr" : undefined}
								>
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
		const entries = [
			{ amount: "+5,000", event: "purchase", ref: "pack_growth_usd" },
			{
				amount: "-150",
				event: "workspace_brief",
				ref: t("showcase.preview.billing.idempotentRef"),
			},
			{
				amount: "0",
				event: "refund_clawback",
				ref: "shortfall_guard_ready",
			},
		];

		return (
			<div className="space-y-4 p-6 text-xs">
				<div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
					<div>
						<p className="text-zinc-400">
							{t("showcase.preview.billing.balanceLabel")}
						</p>
						<p className="font-mono text-lg font-semibold text-zinc-100">
							{t("showcase.preview.billing.balanceValue")}
						</p>
					</div>
					<span className="rounded-full bg-white/10 px-2.5 py-1 font-mono text-[10px] text-zinc-200">
						{t("showcase.preview.billing.adapterBadge")}
					</span>
				</div>
				<div className="divide-y divide-white/10 rounded-lg border border-white/10 font-mono text-[11px]">
					{entries.map((entry) => (
						<div
							className="flex items-center justify-between px-3.5 py-2.5"
							key={entry.event}
						>
							<div className="flex items-center gap-2.5">
								<span className="text-zinc-200" dir="ltr">
									{entry.event}
								</span>
								<span className="text-zinc-500">{entry.ref}</span>
							</div>
							<span
								className={
									entry.amount.startsWith("+")
										? "text-emerald-300"
										: "text-zinc-300"
								}
								dir="ltr"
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
		const stats = [
			{
				key: "trigger",
				label: t("showcase.preview.admin.triggerLabel"),
				value: t("showcase.preview.admin.triggerValue"),
			},
			{
				key: "retention",
				label: t("showcase.preview.admin.retentionLabel"),
				value: t("showcase.preview.admin.retentionValue"),
			},
			{
				key: "export",
				label: t("showcase.preview.admin.exportLabel"),
				value: t("showcase.preview.admin.exportValue"),
			},
		];

		return (
			<div className="space-y-4 p-6 text-xs">
				<div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
					<span className="font-medium text-zinc-100">
						{t("showcase.preview.admin.header")}
					</span>
					<span
						className="rounded bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] text-amber-300"
						dir="ltr"
					>
						user.role === &quot;admin&quot;
					</span>
				</div>
				<div className="grid grid-cols-3 gap-2.5">
					{stats.map((stat) => (
						<div
							className="rounded-lg border border-white/10 bg-white/[0.03] p-3"
							key={stat.key}
						>
							<p className="text-[10px] text-zinc-400">{stat.label}</p>
							<p className="mt-1 font-mono text-xs font-semibold text-zinc-100">
								{stat.value}
							</p>
						</div>
					))}
				</div>
				<div className="rounded-lg border border-white/10 bg-white/[0.02] px-3.5 py-2.5 font-mono text-[11px] text-zinc-300">
					<div>{t("showcase.preview.admin.auditGrant")}</div>
					<div className="mt-1 text-zinc-500">
						{t.rich("showcase.preview.admin.auditProtected", {
							trigger: (chunks) => <span dir="ltr">{chunks}</span>,
						})}
					</div>
				</div>
			</div>
		);
	}

	const rows = [
		{
			file: "q4-security-policy.pdf",
			meta: t("showcase.preview.storage.file1Meta"),
			status: t("showcase.preview.storage.statusIndexed"),
		},
		{
			file: "onboarding-handbook.md",
			meta: t("showcase.preview.storage.file2Meta"),
			status: t("showcase.preview.storage.statusIndexed"),
		},
		{
			file: "retention-queue (03:00 UTC)",
			meta: t("showcase.preview.storage.cronMeta"),
			status: t("showcase.preview.storage.statusScheduled"),
		},
	];

	return (
		<div className="space-y-4 p-6 text-xs">
			<div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
				<span className="font-medium text-zinc-100">
					{t("showcase.preview.storage.header")}
				</span>
				<span className="font-mono text-[10px] text-zinc-400">
					{t("showcase.preview.storage.headerBadge")}
				</span>
			</div>
			<div className="divide-y divide-white/10 rounded-lg border border-white/10 font-mono text-[11px]">
				{rows.map((row) => (
					<div
						className="flex items-center justify-between gap-2 px-3.5 py-2.5"
						key={row.file}
					>
						<div>
							<p className="text-zinc-100" dir="ltr">
								{row.file}
							</p>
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
	const t = useTranslations("Home");
	const [activeId, setActiveId] = useState<ShowcaseId>("ai");

	const activeItem =
		SHOWCASE_ITEMS.find((item) => item.id === activeId) ?? SHOWCASE_ITEMS[0];

	if (!activeItem) {
		return null;
	}

	return (
		<div className="grid items-center gap-10 lg:grid-cols-[minmax(0,0.42fr)_minmax(0,1fr)] lg:gap-12">
			<div
				aria-label={t("showcase.tablistLabel")}
				className="flex flex-col"
				role="tablist"
			>
				{SHOWCASE_ITEMS.map((item) => {
					const Icon = item.icon;
					const isActive = item.id === activeItem.id;
					return (
						<div
							className={`border-s-2 py-3.5 ps-5 transition-colors ${
								isActive ? "border-foreground" : "border-border/60"
							}`}
							key={item.id}
						>
							<button
								aria-controls={`showcase-panel-${item.id}`}
								aria-selected={isActive}
								className={`focus-visible:ring-ring flex w-full items-center gap-3 rounded-sm text-start text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none ${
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
								<span>{t(`showcase.tabs.${item.id}.label`)}</span>
							</button>

							{isActive ? (
								<ul className="text-muted-foreground mt-3 space-y-2 ps-7 text-xs leading-relaxed">
									{BULLET_KEYS.map((bulletKey) => (
										<li className="flex items-start gap-2" key={bulletKey}>
											<Check
												aria-hidden="true"
												className="text-foreground mt-0.5 size-3.5 shrink-0"
											/>
											<span>{t(`showcase.tabs.${item.id}.${bulletKey}`)}</span>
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
								<span className="truncate" dir="ltr">
									{activeItem.url}
								</span>
								<ArrowUpRight
									aria-hidden="true"
									className="size-3 shrink-0 rtl:-scale-x-100"
								/>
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
					{t.rich("showcase.liveRoutesNote", {
						code: (chunks) => (
							<code className="text-foreground font-mono" dir="ltr">
								{chunks}
							</code>
						),
						href: activeItem.href,
					})}
				</p>
			</div>
		</div>
	);
}
