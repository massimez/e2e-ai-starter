import { getLocale } from "next-intl/server";
import { buildLocalizedPath } from "@/i18n/routing";
import { AppHeader } from "./app-header";
import { HeaderAuth } from "./header-auth";

export async function SiteHeader() {
	const locale = await getLocale();
	return (
		<AppHeader
			actions={<HeaderAuth />}
			brandHref={buildLocalizedPath(locale)}
		/>
	);
}
