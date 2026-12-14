export const COOKIE_CONSENT_NAME = "cookie_consent";
export const COOKIE_CONSENT_MAX_AGE_SECONDS = 180 * 24 * 60 * 60; // 180 days
export const COOKIE_CONSENT_CHANGE_EVENT = "cookie-consent-change";
export const COOKIE_CONSENT_OPEN_EVENT = "cookie-consent-open";

export type CookieConsentChoice = "essential" | "all";

export function parseCookieConsent(
	value: string | null | undefined
): CookieConsentChoice | null {
	if (value === "essential" || value === "all") {
		return value;
	}
	return null;
}

export function buildCookieConsentHeader(
	choice: CookieConsentChoice,
	isSecure: boolean
): string {
	const parts = [
		`${COOKIE_CONSENT_NAME}=${choice}`,
		"Path=/",
		`Max-Age=${COOKIE_CONSENT_MAX_AGE_SECONDS}`,
		"SameSite=Lax",
	];
	if (isSecure) {
		parts.push("Secure");
	}
	return parts.join("; ");
}

export function readClientCookieConsent(): CookieConsentChoice | null {
	if (typeof document === "undefined") {
		return null;
	}
	for (const part of document.cookie.split(";")) {
		const [rawKey, ...rest] = part.trim().split("=");
		if (rawKey === COOKIE_CONSENT_NAME) {
			return parseCookieConsent(rest.join("="));
		}
	}
	return null;
}

export function saveClientCookieConsent(choice: CookieConsentChoice): void {
	if (typeof document === "undefined") {
		return;
	}
	const isSecure =
		typeof window !== "undefined" && window.location.protocol === "https:";
	// biome-ignore lint/suspicious/noDocumentCookie: first-party preference cookie read by SSR layout to prevent banner flash
	document.cookie = buildCookieConsentHeader(choice, isSecure);
	window.dispatchEvent(
		new CustomEvent<CookieConsentChoice>(COOKIE_CONSENT_CHANGE_EVENT, {
			detail: choice,
		})
	);
}

export function openCookieConsentBanner(): void {
	if (typeof window === "undefined") {
		return;
	}
	window.dispatchEvent(new Event(COOKIE_CONSENT_OPEN_EVENT));
}
