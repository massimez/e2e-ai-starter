import { APP_CONFIG } from "@workspace/shared/config";
import { GitHubIcon } from "@workspace/ui/components/icons/brands";
import Link from "next/link";
import { BrandMark } from "@/components/brand-mark";

const FOOTER_COLUMNS = [
	{
		heading: "Workspace",
		links: [
			{ href: "/dashboard", label: "Dashboard" },
			{ href: "/dashboard/ai", label: "AI & hybrid RAG" },
			{ href: "/dashboard/files", label: "Private storage" },
			{ href: "/dashboard/settings/billing", label: "Credit billing" },
		],
	},
	{
		heading: "Platform",
		links: [
			{ href: "/dashboard/settings/members", label: "Members & RBAC" },
			{ href: "/admin", label: "Admin console" },
			{ href: "/admin/audit", label: "Audit log" },
			{ href: "/onboarding", label: "Onboarding" },
		],
	},
	{
		heading: "Resources",
		links: [
			{ href: "/#agent-setup", label: "AI setup" },
			{ href: "/#faq", label: "FAQ" },
			{ href: "/settings/account", label: "Account settings" },
		],
	},
] as const;

export function SiteFooter() {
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
							A multi-tenant AI monorepo your coding agent already knows. MIT
							licensed, built for production workspaces.
						</p>
					</div>

					<nav
						aria-label="Footer navigation"
						className="grid grid-cols-2 gap-8 sm:grid-cols-3"
					>
						{FOOTER_COLUMNS.map((column) => (
							<div className="space-y-3" key={column.heading}>
								<p className="text-muted-foreground/80 font-mono text-[11px] font-medium tracking-wider uppercase">
									{column.heading}
								</p>
								<ul className="space-y-2 text-xs">
									{column.links.map((link) => (
										<li key={link.href}>
											<Link
												className="text-muted-foreground hover:text-foreground focus-visible:ring-ring rounded-sm transition-colors focus-visible:ring-2 focus-visible:outline-none"
												href={link.href}
											>
												{link.label}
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
						Ship what you build. MIT open source.
					</p>

					<div className="flex items-center gap-4">
						<a
							className="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex items-center gap-1.5 rounded-sm font-mono text-[11px] transition-colors focus-visible:ring-2 focus-visible:outline-none"
							href="/api/health/ready"
						>
							<span
								aria-hidden="true"
								className="size-1.5 rounded-full bg-emerald-500"
							/>
							<span className="sr-only" />
						</a>
						<a
							aria-label="GitHub (opens in a new tab)"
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
