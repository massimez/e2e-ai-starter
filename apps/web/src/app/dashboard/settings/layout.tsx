import type { ReactNode } from "react";
import { SettingsNav } from "@/components/settings-nav";
import { IntlScope } from "@/i18n/intl-scope";

export default function SettingsLayout({ children }: { children: ReactNode }) {
	return (
		<div className="mx-auto w-full max-w-6xl space-y-7 px-4 py-8 sm:px-6 sm:py-10">
			<SettingsNav scope="workspace" />

			<div className="w-full">
				<IntlScope namespaces={["WorkspaceSettings"]}>{children}</IntlScope>
			</div>
		</div>
	);
}
