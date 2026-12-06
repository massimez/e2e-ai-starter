import { AppHeader as BaseAppHeader } from "@workspace/web-core/components/app-header";
import type { ReactNode } from "react";
import { LanguageSwitcher } from "./language-switcher";

interface AppHeaderProps {
	actions?: ReactNode;
	brandHref?: string;
	nav?: ReactNode;
}

/** Shared top navigation bar for `apps/web` with the locale switcher pre-wired. */
export function AppHeader({ actions, brandHref = "/", nav }: AppHeaderProps) {
	return (
		<BaseAppHeader
			actions={actions}
			brandHref={brandHref}
			leadingActions={<LanguageSwitcher />}
			nav={nav}
		/>
	);
}
