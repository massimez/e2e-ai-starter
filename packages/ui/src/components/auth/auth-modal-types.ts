import defaultTranslations from "./translations.json";
import type { TurnstileTranslations } from "./turnstile-widget";

export type ViewType =
	| "signIn"
	| "signUp"
	| "verificationOtp"
	| "twoFactorOtp"
	| "forgetPassword"
	| "resetPasswordOtp";

export const VIEW_CAPTCHA_ACTION: Record<ViewType, string> = {
	forgetPassword: "forget-password",
	resetPasswordOtp: "reset-password",
	signIn: "sign-in",
	signUp: "sign-up",
	twoFactorOtp: "two-factor",
	verificationOtp: "otp",
};

export interface AuthErrorLike {
	code?: string;
	message?: string;
	status?: number;
	statusText?: string;
}

export interface AuthResponseLike {
	data?: unknown;
	error?: AuthErrorLike | null;
}

export interface AuthRequestOptions {
	headers?: Record<string, string>;
	onError?: (ctx: { error: AuthErrorLike }) => Promise<void> | void;
	onSuccess?: (ctx: { data?: unknown }) => Promise<void> | void;
}

export interface AuthModalClient {
	emailOtp: {
		resetPassword: (input: {
			email: string;
			otp: string;
			password: string;
		}) => Promise<AuthResponseLike>;
		sendVerificationOtp: (
			input: {
				email: string;
				type: "email-verification" | "forget-password" | "sign-in";
			},
			options?: AuthRequestOptions
		) => Promise<AuthResponseLike>;
		verifyEmail: (input: {
			email: string;
			otp: string;
		}) => Promise<AuthResponseLike>;
	};
	forgetPassword: {
		emailOtp: (
			input: { email: string },
			options?: AuthRequestOptions
		) => Promise<AuthResponseLike>;
	};
	signIn: {
		email: (
			input: { email: string; password: string },
			options?: AuthRequestOptions
		) => Promise<AuthResponseLike>;
		social: (
			input: { provider: string; callbackURL?: string },
			options?: AuthRequestOptions
		) => Promise<AuthResponseLike>;
	};
	signUp: {
		email: (
			input: {
				email: string;
				firstName?: string;
				lastName?: string;
				locale?: string;
				name: string;
				password: string;
			},
			options?: AuthRequestOptions
		) => Promise<AuthResponseLike>;
	};
	twoFactor?: {
		verifyBackupCode?: (input: {
			code: string;
			trustDevice?: boolean;
		}) => Promise<AuthResponseLike>;
		verifyTotp: (input: {
			code: string;
			trustDevice?: boolean;
		}) => Promise<AuthResponseLike>;
	};
}

type AuthTranslations = typeof defaultTranslations.en;
type AuthFeedback = AuthTranslations["feedback"];
type AuthTranslationOverride = Omit<AuthTranslations, "feedback"> & {
	feedback?: Partial<AuthFeedback>;
};

export interface AuthModalProviderProps {
	authClient: AuthModalClient;
	cspNonce?: string;
	defaultView?: ViewType;
	googleAuthEnabled?: boolean;
	locale?: string;
	onOpenChange: (open: boolean) => void;
	onPasswordResetSuccess?: () => void;
	onSignInSuccess?: () => Promise<void> | void;
	onSignUpSuccess?: () => Promise<void> | void;
	open: boolean;
	redirectTo?: string;
	socialRedirectTo?: string;
	toast: {
		success: (message: string) => void;
		error: (message: string) => void;
		info: (message: string) => void;
	};
	translations?: AuthTranslationOverride;
	turnstileSiteKey?: string;
}

export function getLocaleTranslations(
	locale: string | undefined,
	override: AuthTranslationOverride | undefined
): AuthTranslations {
	const selected =
		locale && Object.hasOwn(defaultTranslations, locale)
			? defaultTranslations[locale as keyof typeof defaultTranslations]
			: defaultTranslations.en;
	return override
		? { ...override, feedback: { ...selected.feedback, ...override.feedback } }
		: selected;
}

export function formatAuthError(
	error: AuthErrorLike | null | undefined,
	fallback: string,
	feedback: AuthFeedback,
	captchaTranslations: TurnstileTranslations
): string {
	switch (error?.code) {
		case "VERIFICATION_FAILED":
		case "MISSING_RESPONSE":
			return captchaTranslations.failed;
		case "INVALID_EMAIL_OR_PASSWORD":
		case "INVALID_PASSWORD":
			return feedback.invalid_credentials;
		case "INVALID_EMAIL":
			return feedback.invalid_email;
		case "PASSWORD_TOO_SHORT":
			return feedback.password_too_short;
		case "PASSWORD_TOO_LONG":
			return feedback.password_too_long;
		case "BANNED_USER":
			return feedback.account_banned;
		case "INVALID_OTP":
		case "INVALID_CODE":
			return feedback.invalid_code;
		case "INVALID_BACKUP_CODE":
			return feedback.invalid_backup_code;
		case "OTP_EXPIRED":
		case "OTP_HAS_EXPIRED":
			return feedback.otp_expired;
		case "TOO_MANY_ATTEMPTS":
		case "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE":
		case "ACCOUNT_TEMPORARILY_LOCKED":
			return feedback.too_many_attempts;
		default:
			return error?.status === 429 ? feedback.too_many_attempts : fallback;
	}
}
