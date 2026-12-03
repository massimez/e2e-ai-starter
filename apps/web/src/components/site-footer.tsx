import { APP_CONFIG } from "@workspace/shared/config";
import { GitHubIcon } from "@workspace/ui/components/icons/brands";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { BrandMark } from "@/components/brand-mark";

const FOOTER_COLUMNS = [
	{
		headingKey: "footer.columns.workspace",
		links: [
			{ href: "/dashboard", labelKey: "footer.links.dashboard" },
			{ href: "/dashboard/ai", labelKey: "footer.links.aiRag" },
			{ href: "/dashboard/files", labelKey: "footer.links.privateStorage" },
			{
				href: "/dashboard/settings/billing",
				labelKey: "footer.links.creditBilling",
			},
		],
	},
	{
		headingKey: "footer.columns.platform",
		links: [
			{
				href: "/dashboard/settings/members",
				labelKey: "footer.links.membersRbac",
			},
			{ href: "/admin", labelKey: "footer.links.adminConsole" },
			{ href: "/admin/audit", labelKey: "footer.links.auditLog" },
			{ href: "/onboarding", labelKey: "footer.links.onboarding" },
		],
	},
	{
		headingKey: "footer.columns.resources",
		links: [
			{ href: "/#agent-setup", labelKey: "footer.links.aiSetup" },
			{ href: "/#faq", labelKey: "footer.links.faq" },
			{ href: "/settings/account", labelKey: "footer.links.accountSettings" },
		],
	},
] as const;

export async function SiteFooter() {
	const t = await getTranslations("Shell");

	return (
		<footer className="border-border/70 bg-muted/20 text-muted-foreground w-full border-t">
			<div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
				<div className="grid gap-10 py-12 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,2fr)] lg:gap-12">
					<div className="max-w-xs space-y-3">
						<Link
							className="text-foreground focus-visible:ring-ring inline-flex items-center gap-2 rounded-sm text-sm font-semibold tracking-tight focus-visible:ring-2 focus-visible:outline-none"
							href="/"
						>
							<BrandMark />
							<span>{APP_CONFIG.name}</span>
						</Link>
						<p className="text-muted-foreground text-xs leading-relaxed">
							{t("footer.tagline")}
						</p>
					</div>

					<nav
						aria-label={t("footer.navLabel")}
						className="grid grid-cols-2 gap-8 sm:grid-cols-3"
					>
						{FOOTER_COLUMNS.map((column) => (
							<div className="space-y-3" key={column.headingKey}>
								<p className="text-muted-foreground/80 font-mono text-[11px] font-medium tracking-wider uppercase">
									{t(column.headingKey)}
								</p>
								<ul className="space-y-2 text-xs">
									{column.links.map((link) => (
										<li key={link.href}>
											<Link
												className="text-muted-foreground hover:text-foreground focus-visible:ring-ring rounded-sm transition-colors focus-visible:ring-2 focus-visible:outline-none"
												href={link.href}
											>
												{t(link.labelKey)}
											</Link>
										</li>
									))}
								</ul>
							</div>
						))}
					</nav>
				</div>

				<div className="border-border/60 flex flex-col gap-3 border-t py-4 text-xs sm:flex-row sm:items-center sm:justify-between">
					<p className="text-muted-foreground font-mono text-[11px]">
						{t("footer.colophon")}
					</p>

					<div className="flex items-center gap-4">
						<a
							aria-label={t("footer.healthCheck")}
							className="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex items-center gap-1.5 rounded-sm font-mono text-[11px] transition-colors focus-visible:ring-2 focus-visible:outline-none"
							href="/api/health/ready"
						>
							<span
								aria-hidden="true"
								className="size-1.5 rounded-full bg-emerald-500"
							/>
							<span className="sr-only">{t("footer.healthCheck")}</span>
						</a>
						<a
							aria-label={t("footer.githubLabel")}
							className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring inline-flex size-8 items-center justify-center rounded-md transition-colors focus-visible:ring-2 focus-visible:outline-none"
							href="https://github.com"
							rel="noopener noreferrer"
							target="_blank"
						>
							<GitHubIcon aria-hidden="true" className="size-4" />
						</a>
					</div>
				</div>
			</div>
		</footer>
	);
}
