import type { AuthHeadingLevel } from "./auth-surface";
import enTranslations from "./translations/en.json";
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

export type AuthTranslations = typeof enTranslations;
type AuthFeedback = AuthTranslations["feedback"];
export type AuthTranslationOverride = {
	[K in keyof AuthTranslations]?: Partial<AuthTranslations[K]>;
};

const SUPPORTED_AUTH_LOCALES = new Set(["en", "fr", "ar"]);
const loadedTranslationsCache = new Map<string, AuthTranslations>([
	["en", enTranslations],
]);

export function isSupportedAuthLocale(
	locale: string | undefined
): locale is "ar" | "en" | "fr" {
	return Boolean(locale && SUPPORTED_AUTH_LOCALES.has(locale));
}

export function mergeAuthTranslations(
	base: AuthTranslations,
	override: AuthTranslationOverride | undefined
): AuthTranslations {
	if (!override) {
		return base;
	}
	return {
		captcha: { ...base.captcha, ...override.captcha },
		feedback: { ...base.feedback, ...override.feedback },
		forgetPassword: { ...base.forgetPassword, ...override.forgetPassword },
		notifications: { ...base.notifications, ...override.notifications },
		otpVerification: {
			...base.otpVerification,
			...override.otpVerification,
		},
		resetPasswordOtp: {
			...base.resetPasswordOtp,
			...override.resetPasswordOtp,
		},
		signIn: { ...base.signIn, ...override.signIn },
		signUp: { ...base.signUp, ...override.signUp },
		twoFactor: { ...base.twoFactor, ...override.twoFactor },
	};
}

export function getCachedLocaleTranslations(
	locale: string | undefined,
	override: AuthTranslationOverride | undefined
): AuthTranslations {
	const base =
		(locale && loadedTranslationsCache.get(locale)) || enTranslations;
	return mergeAuthTranslations(base, override);
}

export async function loadLocaleTranslations(
	locale: string | undefined,
	override?: AuthTranslationOverride
): Promise<AuthTranslations> {
	if (!locale || locale === "en" || !isSupportedAuthLocale(locale)) {
		return mergeAuthTranslations(enTranslations, override);
	}
	const cached = loadedTranslationsCache.get(locale);
	if (cached) {
		return mergeAuthTranslations(cached, override);
	}
	let loaded: AuthTranslations;
	if (locale === "fr") {
		loaded = (await import("./translations/fr.json")).default;
	} else {
		loaded = (await import("./translations/ar.json")).default;
	}
	loadedTranslationsCache.set(locale, loaded);
	return mergeAuthTranslations(loaded, override);
}

export interface AuthFlowProps {
	active?: boolean;
	allowSignUp?: boolean;
	authClient: AuthModalClient;
	cspNonce?: string;
	defaultView?: ViewType;
	googleAuthEnabled?: boolean;
	headingLevel?: AuthHeadingLevel;
	locale?: string;
	onPasswordResetSuccess?: () => void;
	onSignInSuccess?: () => Promise<void> | void;
	onSignUpSuccess?: () => Promise<void> | void;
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

export interface AuthModalProviderProps
	extends Omit<AuthFlowProps, "active" | "headingLevel"> {
	onOpenChange: (open: boolean) => void;
	open: boolean;
}

export function resolveInitialView(
	defaultView: ViewType,
	allowSignUp: boolean
): ViewType {
	return !allowSignUp && defaultView === "signUp" ? "signIn" : defaultView;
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
