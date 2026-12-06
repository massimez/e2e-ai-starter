import { APP_CONFIG } from "@workspace/shared/config";
import { BrandMark } from "@workspace/ui/components/brand-mark";
import Link from "next/link";
import type { ReactNode } from "react";

interface AppHeaderProps {
	actions?: ReactNode;
	brandHref?: string;
	leadingActions?: ReactNode;
	nav?: ReactNode;
}

/** Shared top navigation bar so web and admin keep identical height and branding. */
export function AppHeader({
	actions,
	brandHref = "/",
	leadingActions,
	nav,
}: AppHeaderProps) {
	return (
		<header className="border-border/70 bg-background/95 sticky top-0 z-40 w-full border-b backdrop-blur-xs">
			<div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
				<div className="flex min-w-0 items-center gap-4 sm:gap-6">
					<Link
						className="text-foreground flex min-w-0 items-center gap-2.5 text-base font-semibold tracking-tight"
						href={brandHref}
					>
						<BrandMark className="h-7 w-7" />
						<span className="truncate">{APP_CONFIG.name}</span>
					</Link>
					{nav}
				</div>

				<div className="flex shrink-0 items-center gap-2">
					{leadingActions}
					{actions}
				</div>
			</div>
		</header>
	);
}
