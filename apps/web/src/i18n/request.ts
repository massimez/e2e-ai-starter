import { cookies, headers } from "next/headers";
import { hasLocale } from "next-intl";
import { getRequestConfig } from "next-intl/server";
import { getServerSession } from "@/lib/auth-server";
import { SESSION_COOKIE_NAMES } from "@/lib/session-cookie";
import {
	type AppLocale,
	DEFAULT_LOCALE,
	LOCALE_COOKIE,
	LOCALES,
} from "./locales";
import { loadMessages } from "./messages";

function matchAcceptLanguage(header: string | null): AppLocale | undefined {
	if (!header) {
		return undefined;
	}
	const candidates: Array<{ locale: AppLocale; order: number; q: number }> = [];
	const parts = header.split(",");
	for (let index = 0; index < parts.length; index += 1) {
		const part = parts[index]?.trim();
		if (!part) {
			continue;
		}
		const [rawTag, ...params] = part.split(";");
		const primary = rawTag?.trim().toLowerCase().split("-")[0];
		if (!(primary && hasLocale(LOCALES, primary))) {
			continue;
		}
		let q = 1;
		for (const param of params) {
			const [rawKey, rawValue] = param.split("=");
			if (rawKey?.trim().toLowerCase() === "q" && rawValue !== undefined) {
				const parsed = Number.parseFloat(rawValue.trim());
				if (Number.isFinite(parsed)) {
					q = parsed;
				}
				break;
			}
		}
		if (q <= 0) {
			continue;
		}
		candidates.push({ locale: primary, order: index, q });
	}
	candidates.sort((a, b) => b.q - a.q || a.order - b.order);
	return candidates[0]?.locale;
}

export default getRequestConfig(async () => {
	const [store, requestHeaders] = await Promise.all([cookies(), headers()]);
	const cookieValue = store.get(LOCALE_COOKIE)?.value;
	const preference = hasLocale(LOCALES, cookieValue) ? cookieValue : undefined;
	const accountLocale =
		!preference && SESSION_COOKIE_NAMES.some((name) => store.get(name)?.value)
			? (await getServerSession())?.user.locale
			: undefined;
	const validAccountLocale = hasLocale(LOCALES, accountLocale)
		? accountLocale
		: undefined;
	const acceptedLocale =
		preference || validAccountLocale
			? undefined
			: matchAcceptLanguage(requestHeaders.get("accept-language"));
	const locale =
		preference ?? validAccountLocale ?? acceptedLocale ?? DEFAULT_LOCALE;
	return {
		locale,
		messages: { Shell: await loadMessages("Shell", locale) },
		timeZone: "UTC",
	};
});
