import { SESSION_COOKIE_NAMES } from "@workspace/web-core/security";
import { cookies, headers } from "next/headers";
import { hasLocale } from "next-intl";
import { getRequestConfig } from "next-intl/server";
import { getServerSession } from "@/lib/auth-server";
import { DEFAULT_LOCALE, LOCALE_COOKIE, LOCALES } from "./locales";
import { loadMessages } from "./messages";
import { isAppLocale, matchAcceptLanguage, URL_LOCALE_HEADER } from "./routing";

export default getRequestConfig(async ({ requestLocale }) => {
	const [requested, store, requestHeaders] = await Promise.all([
		requestLocale,
		cookies(),
		headers(),
	]);
	const explicitLocale = isAppLocale(requested) ? requested : undefined;
	const headerLocale = requestHeaders.get(URL_LOCALE_HEADER);
	const urlLocale =
		explicitLocale ?? (isAppLocale(headerLocale) ? headerLocale : undefined);
	const cookieValue = store.get(LOCALE_COOKIE)?.value;
	const preference = hasLocale(LOCALES, cookieValue) ? cookieValue : undefined;
	const accountLocale =
		!(urlLocale || preference) &&
		SESSION_COOKIE_NAMES.some((name) => store.get(name)?.value)
			? (await getServerSession())?.user.locale
			: undefined;
	const validAccountLocale = hasLocale(LOCALES, accountLocale)
		? accountLocale
		: undefined;
	const acceptedLocale =
		urlLocale || preference || validAccountLocale
			? undefined
			: matchAcceptLanguage(requestHeaders.get("accept-language"));
	const locale =
		urlLocale ??
		preference ??
		validAccountLocale ??
		acceptedLocale ??
		DEFAULT_LOCALE;
	return {
		locale,
		messages: { Shell: await loadMessages("Shell", locale) },
		timeZone: "UTC",
	};
});
