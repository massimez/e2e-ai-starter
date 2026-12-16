"use client";

import {
	ChevronDown,
	type LucideIcon,
	ShieldCheck,
	UserRound,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

const accountNav = [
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

export function AccountSettingsNav() {
	const t = useTranslations("Shell");
	const pathname = usePathname();
	const items = accountNav.map(({ href, icon, labelKey }) => ({
		href,
		icon,
		label: t(labelKey),
		active:
			pathname === href ||
			pathname.startsWith(`${href}/`) ||
			(pathname === "/settings/account" &&
				href === "/settings/account/profile"),
	}));
	return (
		<SettingsMenu
			groups={[{ key: "account", items }]}
			label={t("settingsNav.labels.account")}
			scope="account"
		/>
	);
}

interface MenuItem {
	active: boolean;
	danger?: boolean;
	href: string;
	icon: LucideIcon;
	label: string;
	summary?: ReactNode;
}

export function SettingsMenu({
	groups,
	label,
	scope,
}: {
	groups: { key: string; items: MenuItem[] }[];
	label: string;
	scope: "workspace" | "account";
}) {
	const [open, setOpen] = useState(false);
	const active = groups
		.flatMap((group) => group.items)
		.find((item) => item.active);
	const id = `${scope}-settings-links`;
	return (
		<nav
			aria-label={label}
			className="min-w-0 xl:sticky xl:top-20 xl:max-h-[calc(100svh-6rem)] xl:overflow-y-auto xl:border-e xl:pe-4"
		>
			<button
				aria-controls={id}
				aria-expanded={open}
				className="bg-card flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border px-3 text-sm font-medium xl:hidden"
				onClick={() => setOpen(!open)}
				type="button"
			>
				{active?.label ?? label}
				<ChevronDown
					aria-hidden="true"
					className="size-4 transition-transform in-aria-expanded:rotate-180"
				/>
			</button>
			<div className={open ? "block" : "hidden xl:block"} id={id}>
				{groups.map((group) =>
					group.items.length ? (
						<ul
							className="border-t py-2 xl:first:border-t-0 xl:first:pt-0"
							key={group.key}
						>
							{group.items.map(
								({
									href,
									icon: Icon,
									label: itemLabel,
									active: isActive,
									danger,
									summary,
								}) => (
									<li key={href}>
										<Link
											aria-current={isActive ? "page" : undefined}
											className="hover:bg-muted focus-visible:outline-ring text-foreground/85 hover:text-foreground flex min-h-11 items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm font-medium focus-visible:outline-2 focus-visible:-outline-offset-2 aria-[current=page]:bg-violet-100/70 aria-[current=page]:text-violet-700 xl:min-h-9 dark:aria-[current=page]:bg-violet-400/15 dark:aria-[current=page]:text-violet-200"
											href={href}
											onNavigate={() => setOpen(false)}
										>
											<Icon
												aria-hidden="true"
												className={
													danger
														? "text-destructive size-3.5 shrink-0"
														: "size-3.5 shrink-0"
												}
											/>
											<span className="min-w-0">
												{itemLabel}
												{!!summary && (
													<span className="text-muted-foreground block text-xs leading-4 font-normal">
														{summary}
													</span>
												)}
											</span>
										</Link>
									</li>
								)
							)}
						</ul>
					) : null
				)}
			</div>
		</nav>
	);
}
