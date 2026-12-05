import { expect, test } from "bun:test";
import { formatAuthError, getLocaleTranslations } from "./auth-modal-types";

test("maps auth error codes and uses localized fallbacks for unknown errors", () => {
	const { captcha, feedback } = getLocaleTranslations("ar", undefined);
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
	expect(getLocaleTranslations("__proto__", undefined)).toEqual(
		getLocaleTranslations("en", undefined)
	);
});
