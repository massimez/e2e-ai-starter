import { describe, expect, test } from "bun:test";
import {
	buildCookieConsentHeader,
	COOKIE_CONSENT_MAX_AGE_SECONDS,
	COOKIE_CONSENT_NAME,
	parseCookieConsent,
} from "./cookie-consent";

describe("cookie consent helpers", () => {
	test("parses only valid consent choices", () => {
		expect(parseCookieConsent("all")).toBe("all");
		expect(parseCookieConsent("essential")).toBe("essential");
		expect(parseCookieConsent("")).toBeNull();
		expect(parseCookieConsent("custom")).toBeNull();
		expect(parseCookieConsent(undefined)).toBeNull();
	});

	test("builds SameSite=Lax cookie header with Secure flag on HTTPS", () => {
		expect(buildCookieConsentHeader("essential", false)).toBe(
			`${COOKIE_CONSENT_NAME}=essential; Path=/; Max-Age=${COOKIE_CONSENT_MAX_AGE_SECONDS}; SameSite=Lax`
		);
		expect(buildCookieConsentHeader("all", true)).toBe(
			`${COOKIE_CONSENT_NAME}=all; Path=/; Max-Age=${COOKIE_CONSENT_MAX_AGE_SECONDS}; SameSite=Lax; Secure`
		);
	});
});
