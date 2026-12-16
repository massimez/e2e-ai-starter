import type { ReactNode } from "react";
import { IntlScope } from "@/i18n/intl-scope";
import { WorkspaceSettingsMenu } from "./_components/workspace-settings-menu";

export default function SettingsLayout({ children }: { children: ReactNode }) {
	return (
		<IntlScope namespaces={["WorkspaceSettings"]}>
			<div className="mx-auto grid w-full max-w-6xl items-start gap-5 px-4 py-5 sm:px-6 xl:grid-cols-[15rem_minmax(0,1fr)] xl:gap-8 xl:py-8">
				<WorkspaceSettingsMenu />
				<div className="min-w-0">{children}</div>
			</div>
		</IntlScope>
	);
}
