import { expect, test } from "bun:test";
import robots from "../src/app/robots";
import { GET } from "../src/app/sitemap.xml/route";
import { publicWebEnv } from "../src/env";
import { DEFAULT_LOCALE, LOCALES } from "../src/i18n/locales";
import {
	buildLocalizedPath,
	PUBLIC_LOCALIZED_PATHS,
} from "../src/i18n/routing";

test("sitemap publishes localized public homepages with default / and hreflang alternates", async () => {
	const response = await GET();
	const xml = await response.text();
	const locations = [...xml.matchAll(/<loc>(?<location>[^<]+)<\/loc>/gu)].map(
		(match) => match.groups?.location
	);

	expect(response.status).toBe(200);
	expect(response.headers.get("content-type")).toContain("xml");
	expect(locations).toEqual(
		PUBLIC_LOCALIZED_PATHS.flatMap((path) =>
			LOCALES.map(
				(locale) =>
					new URL(buildLocalizedPath(locale, path), publicWebEnv.appUrl).href
			)
		)
	);
	for (const path of PUBLIC_LOCALIZED_PATHS) {
		for (const locale of LOCALES) {
			const { href } = new URL(
				buildLocalizedPath(locale, path),
				publicWebEnv.appUrl
			);
			expect(xml).toContain(`hreflang="${locale}" href="${href}"`);
		}
		expect(xml).toContain(
			`hreflang="x-default" href="${new URL(buildLocalizedPath(DEFAULT_LOCALE, path), publicWebEnv.appUrl).href}"`
		);
	}
	expect(xml).not.toContain("<lastmod>");
	expect(robots().sitemap).toBe(
		new URL("/sitemap.xml", publicWebEnv.appUrl).href
	);
});
