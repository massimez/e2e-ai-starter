import { type AppLocale, DEFAULT_LOCALE, LOCALES } from "./locales";

/**
 * Internal request header set exclusively by `src/proxy.ts` when a request
 * targets a localized public route (`/` for default locale, `/fr`, `/ar`).
 */
export const URL_LOCALE_HEADER = "x-url-locale";

export const PUBLIC_LOCALIZED_PATHS = [
	"/",
	"/terms",
	"/privacy",
	"/cookies",
	"/contact",
] as const;

const PUBLIC_LOCALIZED_PATH_SET = new Set<string>(PUBLIC_LOCALIZED_PATHS);

export function isPublicLocalizedPath(pathname: string): boolean {
	return PUBLIC_LOCALIZED_PATH_SET.has(pathname);
}

export function isAppLocale(
	value: string | null | undefined
): value is AppLocale {
	return (
		typeof value === "string" && (LOCALES as readonly string[]).includes(value)
	);
}

export function matchAcceptLanguage(
	header: string | null | undefined
): AppLocale | undefined {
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
		if (!isAppLocale(primary)) {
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

export function resolvePreferredLocale({
	acceptLanguage,
	cookieLocale,
}: {
	acceptLanguage?: string | null;
	cookieLocale?: string | null;
}): AppLocale {
	if (isAppLocale(cookieLocale)) {
		return cookieLocale;
	}
	return matchAcceptLanguage(acceptLanguage) ?? DEFAULT_LOCALE;
}

/**
 * Extracts a leading locale segment from a pathname (e.g. `/fr` or `/fr/pricing` -> `"fr"`).
 * Returns `undefined` for `/` and unprefixed app routes like `/dashboard` or `/settings`.
 */
export function getLocaleFromPathname(pathname: string): AppLocale | undefined {
	if (!pathname.startsWith("/")) {
		return undefined;
	}
	const [firstSegment] = pathname.slice(1).split("/");
	return isAppLocale(firstSegment) ? firstSegment : undefined;
}

/**
 * Maps a public localized pathname (`/` for default locale, or `/${locale}...`)
 * to the equivalent pathname in `nextLocale`.
 * Returns `null` for unprefixed app routes like `/dashboard/ai`.
 */
export function replacePathnameLocale(
	pathname: string,
	nextLocale: AppLocale
): string | null {
	if (isPublicLocalizedPath(pathname)) {
		return buildLocalizedPath(nextLocale, pathname);
	}
	const currentLocale = getLocaleFromPathname(pathname);
	if (!currentLocale) {
		return null;
	}
	const remainder = pathname.slice(currentLocale.length + 1);
	return buildLocalizedPath(nextLocale, remainder || "/");
}

/**
 * Builds a public localized URL using `as-needed` prefixes:
 * - Default locale (`en`): `/`, `/#faq`, `/pricing`
 * - Non-default locales (`fr`, `ar`): `/fr`, `/fr#faq`, `/fr/pricing`
 */
export function buildLocalizedPath(locale: AppLocale, path = "/"): string {
	const prefix = locale === DEFAULT_LOCALE ? "" : `/${locale}`;
	if (path === "/" || path === "") {
		return prefix || "/";
	}
	if (path.startsWith("#") || path.startsWith("?")) {
		return `${prefix || "/"}${path}`;
	}
	const normalized = path.startsWith("/") ? path : `/${path}`;
	return `${prefix}${normalized}`;
}
