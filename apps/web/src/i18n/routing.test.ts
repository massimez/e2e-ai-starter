import { describe, expect, test } from "bun:test";
import {
	buildLocalizedPath,
	getLocaleFromPathname,
	matchAcceptLanguage,
	replacePathnameLocale,
	resolvePreferredLocale,
} from "./routing";

describe("i18n routing helpers", () => {
	test("extracts leading locale segment only for valid locales", () => {
		expect(getLocaleFromPathname("/en")).toBe("en");
		expect(getLocaleFromPathname("/fr")).toBe("fr");
		expect(getLocaleFromPathname("/ar")).toBe("ar");
		expect(getLocaleFromPathname("/fr/pricing")).toBe("fr");
		expect(getLocaleFromPathname("/dashboard")).toBeUndefined();
		expect(getLocaleFromPathname("/dashboard/en")).toBeUndefined();
		expect(getLocaleFromPathname("/de")).toBeUndefined();
		expect(getLocaleFromPathname("/")).toBeUndefined();
	});

	test("replaces locale segment on localized public paths and ignores app paths", () => {
		expect(replacePathnameLocale("/", "fr")).toBe("/fr");
		expect(replacePathnameLocale("/", "en")).toBe("/");
		expect(replacePathnameLocale("/fr", "en")).toBe("/");
		expect(replacePathnameLocale("/fr/pricing", "ar")).toBe("/ar/pricing");
		expect(replacePathnameLocale("/ar/docs/getting-started", "en")).toBe(
			"/docs/getting-started"
		);
		expect(replacePathnameLocale("/dashboard", "fr")).toBeNull();
		expect(replacePathnameLocale("/settings/account", "ar")).toBeNull();
	});

	test("resolves preferred locale from cookie, accept-language, then default", () => {
		expect(
			resolvePreferredLocale({
				acceptLanguage: "ar-SA,ar;q=0.9",
				cookieLocale: "fr",
			})
		).toBe("fr");
		expect(
			resolvePreferredLocale({
				acceptLanguage: "de-DE,de;q=0.9,ar-MA;q=0.8,fr;q=0.7",
				cookieLocale: "invalid",
			})
		).toBe("ar");
		expect(
			resolvePreferredLocale({
				acceptLanguage: "es-ES,es;q=0.9",
			})
		).toBe("en");
	});

	test("matches accept-language quality weights", () => {
		expect(matchAcceptLanguage("en;q=0.5,fr-CA;q=0.9")).toBe("fr");
		expect(matchAcceptLanguage("ar;q=0,fr;q=0.8")).toBe("fr");
		expect(matchAcceptLanguage(null)).toBeUndefined();
	});

	test("builds localized public paths using as-needed prefixes", () => {
		expect(buildLocalizedPath("en")).toBe("/");
		expect(buildLocalizedPath("en", "/")).toBe("/");
		expect(buildLocalizedPath("en", "#faq")).toBe("/#faq");
		expect(buildLocalizedPath("en", "/pricing")).toBe("/pricing");
		expect(buildLocalizedPath("fr")).toBe("/fr");
		expect(buildLocalizedPath("fr", "/")).toBe("/fr");
		expect(buildLocalizedPath("ar", "#faq")).toBe("/ar#faq");
		expect(buildLocalizedPath("fr", "/pricing")).toBe("/fr/pricing");
	});
});
