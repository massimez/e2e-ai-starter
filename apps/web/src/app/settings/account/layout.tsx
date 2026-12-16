import type { ReactNode } from "react";
import { AccountSettingsNav } from "@/components/settings-nav";
import { IntlScope } from "@/i18n/intl-scope";

export default function AccountSettingsLayout({
	children,
}: {
	children: ReactNode;
}) {
	return (
		<div className="mx-auto grid w-full max-w-6xl items-start gap-5 px-4 py-5 sm:px-6 xl:grid-cols-[15rem_minmax(0,1fr)] xl:gap-8 xl:py-8">
			<AccountSettingsNav />
			<IntlScope namespaces={["AccountSettings"]}>
				<div className="min-w-0">{children}</div>
			</IntlScope>
		</div>
	);
}
