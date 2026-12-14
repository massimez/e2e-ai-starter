import { getServerSideSitemap } from "next-sitemap";
import { publicWebEnv } from "@/env";
import { DEFAULT_LOCALE, LOCALES } from "@/i18n/locales";
import { buildLocalizedPath, PUBLIC_LOCALIZED_PATHS } from "@/i18n/routing";

export const dynamic = "force-static";

export function GET() {
	const entries = PUBLIC_LOCALIZED_PATHS.flatMap((path) => {
		const alternateRefs = [
			...LOCALES.map((locale) => ({
				href: new URL(buildLocalizedPath(locale, path), publicWebEnv.appUrl)
					.href,
				hrefIsAbsolute: true,
				hreflang: locale,
			})),
			{
				href: new URL(
					buildLocalizedPath(DEFAULT_LOCALE, path),
					publicWebEnv.appUrl
				).href,
				hrefIsAbsolute: true,
				hreflang: "x-default",
			},
		];

		return LOCALES.map((locale) => ({
			alternateRefs,
			loc: new URL(buildLocalizedPath(locale, path), publicWebEnv.appUrl).href,
		}));
	});

	return getServerSideSitemap(entries);
}
