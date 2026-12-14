import { APP_CONFIG } from "@workspace/shared/config";
import { BrandMark } from "@workspace/ui/components/brand-mark";
import { GitHubIcon } from "@workspace/ui/components/icons/brands";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { CookiePreferencesButton } from "@/components/cookie-preferences-button";
import { buildLocalizedPath, isPublicLocalizedPath } from "@/i18n/routing";

const FOOTER_COLUMNS = [
	{
		headingKey: "footer.columns.workspace",
		links: [
			{ href: "/dashboard", labelKey: "footer.links.dashboard" },
			{ href: "/dashboard/ai", labelKey: "footer.links.aiRag" },
			{ href: "/dashboard/files", labelKey: "footer.links.privateStorage" },
			{
				href: "/settings/workspace/billing",
				labelKey: "footer.links.creditBilling",
			},
		],
	},
	{
		headingKey: "footer.columns.platform",
		links: [
			{
				href: "/settings/workspace/members",
				labelKey: "footer.links.membersRbac",
			},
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
	{
		headingKey: "footer.columns.legal",
		links: [
			{ href: "/terms", labelKey: "footer.links.terms" },
			{ href: "/privacy", labelKey: "footer.links.privacy" },
			{ href: "/cookies", labelKey: "footer.links.cookies" },
			{ href: "/contact", labelKey: "footer.links.contact" },
		],
	},
] as const;

export async function SiteFooter() {
	const [locale, t] = await Promise.all([
		getLocale(),
		getTranslations("Shell"),
	]);
	const homeHref = buildLocalizedPath(locale);
	const resolveFooterHref = (href: string) => {
		if (href.startsWith("/#")) {
			return `${homeHref}${href.slice(1)}`;
		}
		if (isPublicLocalizedPath(href)) {
			return buildLocalizedPath(locale, href);
		}
		return href;
	};

	return (
		<footer className="border-border/70 bg-muted/20 text-muted-foreground w-full border-t">
			<div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
				<div className="grid gap-10 py-12 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,2fr)] lg:gap-12">
					<div className="max-w-xs space-y-3">
						<Link
							className="text-foreground focus-visible:ring-ring inline-flex items-center gap-2 rounded-sm text-sm font-semibold tracking-tight focus-visible:ring-2 focus-visible:outline-none"
							href={homeHref}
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
						className="grid grid-cols-2 gap-8 sm:grid-cols-4"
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
												href={resolveFooterHref(link.href)}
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
						<CookiePreferencesButton label={t("footer.cookiePreferences")} />
						{APP_CONFIG.repositoryUrl ? (
							<a
								aria-label={t("footer.githubLabel")}
								className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring inline-flex size-8 items-center justify-center rounded-md transition-colors focus-visible:ring-2 focus-visible:outline-none"
								href={APP_CONFIG.repositoryUrl}
								rel="noopener noreferrer"
								target="_blank"
							>
								<GitHubIcon aria-hidden="true" className="size-4" />
							</a>
						) : null}
					</div>
				</div>
			</div>
		</footer>
	);
}
