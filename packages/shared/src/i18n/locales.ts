import { z } from "zod";

export const LOCALES = ["en", "fr", "ar"] as const;
export const DEFAULT_LOCALE = "en";
export const LOCALE_COOKIE = "app-locale";
export const localeSchema = z.enum(LOCALES);

export type AppLocale = (typeof LOCALES)[number];

export function getLocaleDirection(locale: AppLocale) {
	return locale === "ar" ? "rtl" : "ltr";
}
