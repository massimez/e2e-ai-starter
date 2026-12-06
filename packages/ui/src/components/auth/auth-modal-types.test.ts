import { expect, test } from "bun:test";
import {
	formatAuthError,
	loadLocaleTranslations,
	resolveInitialView,
} from "./auth-modal-types";

test("maps auth error codes and uses localized fallbacks for unknown errors", async () => {
	const { captcha, feedback } = await loadLocaleTranslations("ar");
	expect(
		formatAuthError(
			{ code: "INVALID_EMAIL_OR_PASSWORD", message: "Raw auth error" },
			feedback.signin_failed,
			feedback,
			captcha
		)
	).toBe(feedback.invalid_credentials);
	expect(
		formatAuthError(
			{ code: "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE" },
			feedback.signin_failed,
			feedback,
			captcha
		)
	).toBe(feedback.too_many_attempts);
	expect(
		formatAuthError(
			{ code: "ACCOUNT_TEMPORARILY_LOCKED" },
			feedback.signin_failed,
			feedback,
			captcha
		)
	).toBe(feedback.too_many_attempts);
	expect(
		formatAuthError(
			{ code: "OTP_HAS_EXPIRED" },
			feedback.verification_failed,
			feedback,
			captcha
		)
	).toBe(feedback.otp_expired);
	expect(
		formatAuthError(
			{ code: "BANNED_USER" },
			feedback.signin_failed,
			feedback,
			captcha
		)
	).toBe(feedback.account_banned);
	expect(
		formatAuthError(
			{ code: "PASSWORD_TOO_LONG" },
			feedback.signup_failed,
			feedback,
			captcha
		)
	).toBe(feedback.password_too_long);
	expect(
		formatAuthError(
			{ message: "Raw auth error" },
			feedback.signin_failed,
			feedback,
			captcha
		)
	).toBe(feedback.signin_failed);
	expect(await loadLocaleTranslations("__proto__")).toEqual(
		await loadLocaleTranslations("en")
	);
});

test("merges partial translation overrides while preserving default sections", async () => {
	const merged = await loadLocaleTranslations("en", {
		notifications: {
			signed_in: "Signed in to Platform Backoffice.",
		},
		signIn: {
			title: "Administrator Sign In",
		},
	});
	const defaults = await loadLocaleTranslations("en");

	expect(merged.signIn.title).toBe("Administrator Sign In");
	expect(merged.signIn.submit).toBe(defaults.signIn.submit);
	expect(merged.notifications.signed_in).toBe(
		"Signed in to Platform Backoffice."
	);
	expect(merged.twoFactor).toEqual(defaults.twoFactor);
	expect(merged.feedback).toEqual(defaults.feedback);
});

test("resolveInitialView coerces signUp to signIn when allowSignUp is false", () => {
	expect(resolveInitialView("signUp", false)).toBe("signIn");
	expect(resolveInitialView("signUp", true)).toBe("signUp");
	expect(resolveInitialView("forgetPassword", false)).toBe("forgetPassword");
});
