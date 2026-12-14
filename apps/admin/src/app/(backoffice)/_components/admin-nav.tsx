"use client";

import { cn } from "@workspace/ui/lib/utils";
import {
	Activity,
	Building2,
	CreditCard,
	LayoutGrid,
	ScrollText,
	Settings,
	Users,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const ADMIN_NAV_ITEMS = [
	{ href: "/", icon: LayoutGrid, label: "Overview" },
	{ href: "/users", icon: Users, label: "Users" },
	{ href: "/organizations", icon: Building2, label: "Organizations" },
	{ href: "/billing", icon: CreditCard, label: "Billing" },
	{ href: "/audit", icon: ScrollText, label: "Audit Logs" },
	{ href: "/system", icon: Activity, label: "System" },
	{ href: "/settings", icon: Settings, label: "Settings" },
] as const;

export function AdminNav() {
	const pathname = usePathname();

	return (
		<div className="border-border/50 flex border-b pb-1">
			<nav
				aria-label="Platform backoffice navigation"
				className="-mb-px flex gap-1.5 overflow-x-auto sm:gap-2"
			>
				{ADMIN_NAV_ITEMS.map((item) => {
					const Icon = item.icon;
					const isActive =
						item.href === "/"
							? pathname === "/"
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
							{item.label}
						</Link>
					);
				})}
			</nav>
		</div>
	);
}
