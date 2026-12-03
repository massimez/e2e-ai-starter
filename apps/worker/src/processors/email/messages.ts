import { type AppLocale, DEFAULT_LOCALE } from "@workspace/shared/locales";
import { createTranslator } from "use-intl/core";
import ar from "./_messages/ar.json";
import en from "./_messages/en.json";
import fr from "./_messages/fr.json";

const catalogs = { ar, en, fr } satisfies Record<AppLocale, typeof en>;

export function createEmailTranslator(locale: AppLocale = DEFAULT_LOCALE) {
	return createTranslator({ locale, messages: catalogs[locale] });
}
