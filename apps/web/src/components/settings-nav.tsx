"use client";

import { cn } from "@workspace/ui/lib/utils";
import {
	Activity,
	AlertTriangle,
	Bell,
	Building,
	Building2,
	CreditCard,
	LayoutGrid,
	ScrollText,
	ShieldCheck,
	UserRound,
	Users,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";

const workspaceNav = [
	{
		href: "/settings/workspace",
		icon: LayoutGrid,
		labelKey: "settingsNav.workspace.overview",
	},
	{
		href: "/settings/workspace/general",
		icon: Building,
		labelKey: "settingsNav.workspace.general",
	},
	{
		href: "/settings/workspace/members",
		icon: Users,
		labelKey: "settingsNav.workspace.members",
	},
	{
		href: "/settings/workspace/roles",
		icon: ShieldCheck,
		labelKey: "settingsNav.workspace.roles",
	},
	{
		href: "/settings/workspace/notifications",
		icon: Bell,
		labelKey: "settingsNav.workspace.notifications",
	},
	{
		href: "/settings/workspace/billing",
		icon: CreditCard,
		labelKey: "settingsNav.workspace.billing",
	},
	{
		href: "/settings/workspace/advanced",
		icon: AlertTriangle,
		labelKey: "settingsNav.workspace.advanced",
	},
] as const;

const accountNav = [
	{
		href: "/settings/account",
		icon: LayoutGrid,
		labelKey: "settingsNav.account.overview",
	},
	{
		href: "/settings/account/profile",
		icon: UserRound,
		labelKey: "settingsNav.account.profile",
	},
	{
		href: "/settings/account/security",
		icon: ShieldCheck,
		labelKey: "settingsNav.account.security",
	},
] as const;

const adminNav = [
	{
		href: "/admin",
		icon: LayoutGrid,
		labelKey: "settingsNav.admin.overview",
	},
	{
		href: "/admin/users",
		icon: Users,
		labelKey: "settingsNav.admin.users",
	},
	{
		href: "/admin/organizations",
		icon: Building2,
		labelKey: "settingsNav.admin.organizations",
	},
	{
		href: "/admin/billing",
		icon: CreditCard,
		labelKey: "settingsNav.admin.billing",
	},
	{
		href: "/admin/audit",
		icon: ScrollText,
		labelKey: "settingsNav.admin.audit",
	},
	{
		href: "/admin/system",
		icon: Activity,
		labelKey: "settingsNav.admin.system",
	},
] as const;

const ROOT_SCOPE_HREFS = new Set([
	"/admin",
	"/settings/account",
	"/settings/workspace",
]);

const NAV_CONFIG = {
	account: { items: accountNav, labelKey: "settingsNav.labels.account" },
	admin: { items: adminNav, labelKey: "settingsNav.labels.admin" },
	workspace: { items: workspaceNav, labelKey: "settingsNav.labels.workspace" },
} as const;

export function SettingsNav({
	scope,
}: {
	scope: "workspace" | "account" | "admin";
}) {
	const t = useTranslations("Shell");
	const { items: navItems, labelKey } = NAV_CONFIG[scope];
	const pathname = usePathname();

	return (
		<div className="border-border/50 flex border-b pb-1">
			<nav
				aria-label={t(labelKey)}
				className="-mb-px flex gap-1.5 overflow-x-auto sm:gap-2"
			>
				{navItems.map((item) => {
					const Icon = item.icon;
					const isActive = ROOT_SCOPE_HREFS.has(item.href)
						? pathname === item.href
						: pathname === item.href || pathname.startsWith(`${item.href}/`);

					return (
						<Link
							aria-current={isActive ? "page" : undefined}
							className={cn(
								"flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-xs font-medium whitespace-nowrap transition-all duration-200 sm:text-sm",
								isActive
									? "border-primary text-foreground font-semibold"
									: "text-muted-foreground hover:border-border/80 hover:text-foreground border-transparent"
							)}
							href={item.href}
							key={item.href}
						>
							<Icon
								aria-hidden="true"
								className={cn(
									"h-4 w-4 transition-colors",
									isActive ? "text-primary" : "text-muted-foreground"
								)}
							/>
							{t(item.labelKey)}
						</Link>
					);
				})}
			</nav>
		</div>
	);
}
