import { getServerSideSitemap } from "next-sitemap";
import { publicWebEnv } from "@/env";
import { DEFAULT_LOCALE, LOCALES } from "@/i18n/locales";
import { buildLocalizedPath } from "@/i18n/routing";

export const dynamic = "force-static";

export function GET() {
	const alternateRefs = [
		...LOCALES.map((locale) => ({
			href: new URL(buildLocalizedPath(locale), publicWebEnv.appUrl).href,
			hrefIsAbsolute: true,
			hreflang: locale,
		})),
		{
			href: new URL(buildLocalizedPath(DEFAULT_LOCALE), publicWebEnv.appUrl)
				.href,
			hrefIsAbsolute: true,
			hreflang: "x-default",
		},
	];

	return getServerSideSitemap(
		LOCALES.map((locale) => ({
			alternateRefs,
			loc: new URL(buildLocalizedPath(locale), publicWebEnv.appUrl).href,
		}))
	);
}
