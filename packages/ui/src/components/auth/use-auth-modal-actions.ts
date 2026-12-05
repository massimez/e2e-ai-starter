"use client";

import { type RefObject, useState } from "react";
import { resolveSameOriginUrl } from "../../lib/utils";
import {
	type AuthErrorLike,
	type AuthModalClient,
	formatAuthError,
	type ViewType,
} from "./auth-modal-types";
import type { OtpVerificationProps } from "./otp-verification";
import type { ResetPasswordOtpProps } from "./reset-password-otp";
import defaultTranslations from "./translations.json";
import type {
	TurnstileHandle,
	TurnstileTranslations,
} from "./turnstile-widget";
import type { TwoFactorChallengeProps } from "./two-factor-challenge";

function isTwoFactorRedirectPayload(data: unknown): boolean {
	return (
		typeof data === "object" &&
		data !== null &&
		(data as { twoFactorRedirect?: unknown }).twoFactorRedirect === true
	);
}

interface UseAuthModalActionsParams {
	authClient: AuthModalClient;
	captchaTranslations: TurnstileTranslations;
	isOpenRef: RefObject<boolean>;
	locale?: string;
	onPasswordResetSuccess?: () => void;
	onSignInSuccess?: () => Promise<void> | void;
	onSignUpSuccess?: () => Promise<void> | void;
	redirectTo?: string;
	setView: (view: ViewType) => void;
	socialRedirectTo?: string;
	toast: {
		success: (message: string) => void;
		error: (message: string) => void;
		info: (message: string) => void;
	};
	translations: typeof defaultTranslations.en;
	turnstileRef: RefObject<TurnstileHandle | null>;
	turnstileSiteKey?: string;
	view: ViewType;
}

function createPasswordResetHandler({
	authClient,
	feedback,
	getAuthErrorMessage,
	onPasswordResetSuccess,
	resetCaptcha,
	setResetPasswordProps,
	setView,
	toast,
	translations,
	tryAcquireCaptchaOptions,
}: {
	authClient: AuthModalClient;
	feedback: typeof defaultTranslations.en.feedback;
	getAuthErrorMessage: (error: AuthErrorLike, fallback: string) => string;
	onPasswordResetSuccess: (() => void) | undefined;
	resetCaptcha: () => void;
	setResetPasswordProps: React.Dispatch<
		React.SetStateAction<ResetPasswordOtpProps | null>
	>;
	setView: (view: ViewType) => void;
	toast: {
		success: (message: string) => void;
		error: (message: string) => void;
		info: (message: string) => void;
	};
	translations: typeof defaultTranslations.en;
	tryAcquireCaptchaOptions: (
		forceRefresh?: boolean
	) => Promise<{ headers?: Record<string, string> } | null>;
}) {
	return async (email: string) => {
		const captchaOptions = await tryAcquireCaptchaOptions();
		if (!captchaOptions) {
			return;
		}

		const { error } = await authClient.forgetPassword.emailOtp(
			{ email },
			captchaOptions.headers ? captchaOptions : undefined
		);

		if (error) {
			resetCaptcha();
			toast.error(getAuthErrorMessage(error, feedback.send_reset_failed));
			return;
		}

		toast.success(translations.notifications.reset_otp_sent);

		setResetPasswordProps({
			email,
			translations: translations.resetPasswordOtp,
			handleResetPassword: async (
				resetEmail: string,
				otp: string,
				newPassword: string
			) => {
				const { error: resetError } = await authClient.emailOtp.resetPassword({
					email: resetEmail,
					otp,
					password: newPassword,
				});

				if (resetError) {
					toast.error(getAuthErrorMessage(resetError, feedback.reset_failed));
					return;
				}

				toast.success(translations.notifications.password_reset_success);
				setResetPasswordProps(null);
				setView("signIn");
				onPasswordResetSuccess?.();
			},
			onResendOtp: async () => {
				const resendOptions = await tryAcquireCaptchaOptions();
				if (!resendOptions) {
					return;
				}

				const { error: resendError } = await authClient.forgetPassword.emailOtp(
					{ email },
					resendOptions.headers ? resendOptions : undefined
				);
				resetCaptcha();
				if (resendError) {
					toast.error(getAuthErrorMessage(resendError, feedback.resend_failed));
				} else {
					toast.success(translations.notifications.otp_resent);
				}
			},
		});
		setView("resetPasswordOtp");
	};
}

function createPasswordSignInHandler({
	authClient,
	feedback,
	getAuthErrorMessage,
	handleVerification,
	onSignInSuccess,
	resetCaptcha,
	startTwoFactorChallenge,
	toast,
	translations,
	tryAcquireCaptchaOptions,
}: {
	authClient: AuthModalClient;
	feedback: typeof defaultTranslations.en.feedback;
	getAuthErrorMessage: (error: AuthErrorLike, fallback: string) => string;
	handleVerification: ({
		email,
		origin,
		password,
		onVerificationSuccess,
	}: {
		email: string;
		origin: "signIn" | "signUp";
		password: string;
		onVerificationSuccess?: () => Promise<void> | void;
	}) => void;
	onSignInSuccess: (() => Promise<void> | void) | undefined;
	resetCaptcha: () => void;
	startTwoFactorChallenge: (onSuccess?: () => Promise<void> | void) => void;
	toast: {
		success: (message: string) => void;
		error: (message: string) => void;
		info: (message: string) => void;
	};
	translations: typeof defaultTranslations.en;
	tryAcquireCaptchaOptions: (
		forceRefresh?: boolean
	) => Promise<{ headers?: Record<string, string> } | null>;
}) {
	return async (email: string, password: string) => {
		const captchaOptions = await tryAcquireCaptchaOptions();
		if (!captchaOptions) {
			return;
		}

		await authClient.signIn.email(
			{ email, password },
			{
				...captchaOptions,
				onSuccess: (ctx) => {
					if (isTwoFactorRedirectPayload(ctx?.data)) {
						startTwoFactorChallenge(onSignInSuccess);
						return;
					}
					toast.success(translations.notifications.signed_in);
					if (onSignInSuccess) {
						Promise.resolve(onSignInSuccess()).catch((error: unknown) => {
							console.error(error);
						});
					}
				},
				onError: async (ctx) => {
					if (ctx.error.code === "EMAIL_NOT_VERIFIED") {
						const resendOptions = await tryAcquireCaptchaOptions(true);
						if (!resendOptions) {
							return;
						}

						const { error: otpError } =
							await authClient.emailOtp.sendVerificationOtp(
								{ email, type: "email-verification" },
								resendOptions.headers ? resendOptions : undefined
							);
						if (otpError) {
							resetCaptcha();
							toast.error(
								getAuthErrorMessage(otpError, feedback.send_code_failed)
							);
							return;
						}
						handleVerification({
							email,
							origin: "signIn",
							password,
							onVerificationSuccess: onSignInSuccess,
						});
					} else {
						resetCaptcha();
						toast.error(getAuthErrorMessage(ctx.error, feedback.signin_failed));
					}
				},
			}
		);
	};
}

function createEmailVerificationHandler({
	authClient,
	feedback,
	getAuthErrorMessage,
	locale,
	resetCaptcha,
	setOtpProps,
	setVerificationOrigin,
	setView,
	startTwoFactorChallenge,
	toast,
	translations,
	tryAcquireCaptchaOptions,
}: {
	authClient: AuthModalClient;
	feedback: typeof defaultTranslations.en.feedback;
	getAuthErrorMessage: (error: AuthErrorLike, fallback: string) => string;
	locale: string | undefined;
	resetCaptcha: () => void;
	setOtpProps: React.Dispatch<
		React.SetStateAction<OtpVerificationProps | null>
	>;
	setVerificationOrigin: React.Dispatch<
		React.SetStateAction<"signIn" | "signUp">
	>;
	setView: (view: ViewType) => void;
	startTwoFactorChallenge: (onSuccess?: () => Promise<void> | void) => void;
	toast: {
		success: (message: string) => void;
		error: (message: string) => void;
		info: (message: string) => void;
	};
	translations: typeof defaultTranslations.en;
	tryAcquireCaptchaOptions: (
		forceRefresh?: boolean
	) => Promise<{ headers?: Record<string, string> } | null>;
}) {
	return ({
		email,
		origin,
		password,
		onVerificationSuccess,
	}: {
		email: string;
		origin: "signIn" | "signUp";
		password: string;
		onVerificationSuccess?: () => Promise<void> | void;
	}) => {
		setVerificationOrigin(origin);
		setOtpProps({
			title: translations.otpVerification.title,
			description: translations.otpVerification.description.replace(
				"{email}",
				`\u2066${email}\u2069`
			),
			length: 6,
			locale,
			translations: translations.otpVerification,
			onSubmit: async (otp: string) => {
				const { error } = await authClient.emailOtp.verifyEmail({
					email,
					otp,
				});

				if (error) {
					const message = getAuthErrorMessage(
						error,
						feedback.verification_failed
					);
					toast.error(message);
					return { error: message };
				}

				toast.success(translations.notifications.email_verified);
				const captchaOptions = await tryAcquireCaptchaOptions();
				if (!captchaOptions) {
					setView("signIn");
					return;
				}

				const signInRes = await authClient.signIn.email(
					{ email, password },
					captchaOptions.headers ? captchaOptions : undefined
				);
				if (signInRes.error) {
					resetCaptcha();
					const message = getAuthErrorMessage(
						signInRes.error,
						feedback.automatic_signin_failed
					);
					toast.error(message);
					setView("signIn");
					return;
				}

				if (isTwoFactorRedirectPayload(signInRes.data)) {
					startTwoFactorChallenge(onVerificationSuccess);
					return;
				}

				await onVerificationSuccess?.();
			},
			onResend: async () => {
				const captchaOptions = await tryAcquireCaptchaOptions();
				if (!captchaOptions) {
					return null;
				}

				const { error } = await authClient.emailOtp.sendVerificationOtp(
					{ email, type: "email-verification" },
					captchaOptions.headers ? captchaOptions : undefined
				);

				resetCaptcha();

				if (error) {
					toast.error(getAuthErrorMessage(error, feedback.resend_failed));
					return null;
				}

				toast.success(translations.notifications.verification_resent);
				return { status: 200, statusText: "OK" };
			},
		});
		setView("verificationOtp");
	};
}

function createTwoFactorChallengeStarter({
	authClient,
	feedback,
	getAuthErrorMessage,
	setTwoFactorProps,
	setView,
	toast,
	translations,
}: {
	authClient: AuthModalClient;
	feedback: typeof defaultTranslations.en.feedback;
	getAuthErrorMessage: (error: AuthErrorLike, fallback: string) => string;
	setTwoFactorProps: React.Dispatch<
		React.SetStateAction<TwoFactorChallengeProps | null>
	>;
	setView: (view: ViewType) => void;
	toast: {
		success: (message: string) => void;
		error: (message: string) => void;
		info: (message: string) => void;
	};
	translations: typeof defaultTranslations.en;
}) {
	return (onSuccess?: () => Promise<void> | void) => {
		const twoFactorClient = authClient.twoFactor;
		if (!twoFactorClient) {
			toast.error(feedback.two_factor_unavailable);
			return;
		}

		const finishTwoFactorSignIn = () => {
			setTwoFactorProps(null);
			toast.success(translations.notifications.signed_in);
			if (onSuccess) {
				Promise.resolve(onSuccess()).catch((error: unknown) => {
					console.error(error);
				});
			}
		};

		setTwoFactorProps({
			onVerifyBackupCode: twoFactorClient.verifyBackupCode
				? async (code: string, trustDevice: boolean) => {
						const res = await twoFactorClient.verifyBackupCode?.({
							code,
							trustDevice,
						});
						if (res?.error) {
							const message = getAuthErrorMessage(
								res.error,
								feedback.invalid_backup_code
							);
							toast.error(message);
							return { error: message };
						}
						finishTwoFactorSignIn();
					}
				: undefined,
			onVerifyTotp: async (code: string, trustDevice: boolean) => {
				const { error } = await twoFactorClient.verifyTotp({
					code,
					trustDevice,
				});
				if (error) {
					const message = getAuthErrorMessage(error, feedback.invalid_code);
					toast.error(message);
					return { error: message };
				}
				finishTwoFactorSignIn();
			},
			otpTranslations: translations.otpVerification,
			translations: translations.twoFactor,
		});
		setView("twoFactorOtp");
	};
}

function createCaptchaActions({
	captchaTranslations,
	isOpenRef,
	toast,
	turnstileRef,
	turnstileSiteKey,
}: {
	captchaTranslations: TurnstileTranslations;
	isOpenRef: React.RefObject<boolean>;
	toast: {
		success: (message: string) => void;
		error: (message: string) => void;
		info: (message: string) => void;
	};
	turnstileRef: React.RefObject<TurnstileHandle | null>;
	turnstileSiteKey?: string;
}) {
	const resetCaptcha = () => {
		if (turnstileSiteKey && turnstileRef.current) {
			turnstileRef.current.reset();
		}
	};

	const tryAcquireCaptchaOptions = async (
		forceRefresh = false
	): Promise<{ headers?: Record<string, string> } | null> => {
		if (!turnstileSiteKey) {
			return {};
		}
		const widget = turnstileRef.current;
		if (!widget) {
			if (isOpenRef.current) {
				toast.error(captchaTranslations.unavailable);
			}
			return null;
		}
		try {
			if (forceRefresh) {
				widget.reset();
			}
			const token = await widget.getToken();
			return { headers: { "x-captcha-response": token } };
		} catch {
			if (isOpenRef.current) {
				console.error("Could not acquire captcha token");
				toast.error(captchaTranslations.unavailable);
			}
			return null;
		}
	};
	return { resetCaptcha, tryAcquireCaptchaOptions };
}

interface AuthActionContext {
	feedback: typeof defaultTranslations.en.feedback;
	getAuthErrorMessage: (error: AuthErrorLike, fallback: string) => string;
	resetCaptcha: () => void;
	tryAcquireCaptchaOptions: ReturnType<
		typeof createCaptchaActions
	>["tryAcquireCaptchaOptions"];
}

function createSignUpAndSocialActions(
	options: UseAuthModalActionsParams,
	{
		feedback,
		getAuthErrorMessage,
		resetCaptcha,
		tryAcquireCaptchaOptions,
		handleVerification,
	}: Pick<
		AuthActionContext,
		| "feedback"
		| "getAuthErrorMessage"
		| "resetCaptcha"
		| "tryAcquireCaptchaOptions"
	> & { handleVerification: ReturnType<typeof createEmailVerificationHandler> }
) {
	const {
		authClient,
		locale,
		onSignUpSuccess,
		redirectTo,
		socialRedirectTo,
		toast,
		view,
	} = options;
	const handleSocialLogin = async (provider: string) => {
		const rawTarget =
			socialRedirectTo ??
			(view === "signIn" && redirectTo === "/onboarding"
				? "/dashboard"
				: redirectTo);
		await authClient.signIn.social(
			{
				provider,
				callbackURL: resolveSameOriginUrl(rawTarget, window.location.href),
			},
			{
				onError: (ctx) => {
					toast.error(
						getAuthErrorMessage(ctx.error, feedback.social_signin_failed)
					);
				},
			}
		);
	};

	const handleSignUp = async (data: {
		email: string;
		password: string;
		firstName: string;
		lastName: string;
	}) => {
		const captchaOptions = await tryAcquireCaptchaOptions();
		if (!captchaOptions) {
			return;
		}

		const trimmedFirst = data.firstName.trim();
		const trimmedLast = data.lastName.trim();
		await authClient.signUp.email(
			{
				email: data.email,
				password: data.password,
				firstName: trimmedFirst,
				lastName: trimmedLast,
				name: `${trimmedFirst} ${trimmedLast}`,
				...(locale && Object.hasOwn(defaultTranslations, locale)
					? { locale }
					: {}),
			},
			{
				...captchaOptions,
				onSuccess: () => {
					handleVerification({
						email: data.email,
						origin: "signUp",
						password: data.password,
						onVerificationSuccess: onSignUpSuccess,
					});
				},
				onError: (ctx) => {
					resetCaptcha();
					toast.error(getAuthErrorMessage(ctx.error, feedback.signup_failed));
				},
			}
		);
	};
	return { handleSignUp, handleSocialLogin };
}

function createAuthActionContext(options: UseAuthModalActionsParams) {
	const { authClient, captchaTranslations, setView, toast, translations } =
		options;
	const { feedback } = translations;
	const getAuthErrorMessage = (error: AuthErrorLike, fallback: string) =>
		formatAuthError(error, fallback, feedback, captchaTranslations);

	const { resetCaptcha, tryAcquireCaptchaOptions } =
		createCaptchaActions(options);

	return {
		authClient,
		feedback,
		getAuthErrorMessage,
		resetCaptcha,
		setView,
		toast,
		translations,
		tryAcquireCaptchaOptions,
	};
}

export function useAuthModalActions(options: UseAuthModalActionsParams) {
	const { locale, onPasswordResetSuccess, onSignInSuccess } = options;

	const [verificationOrigin, setVerificationOrigin] = useState<
		"signIn" | "signUp"
	>("signUp");
	const [otpProps, setOtpProps] = useState<OtpVerificationProps | null>(null);
	const [resetPasswordProps, setResetPasswordProps] =
		useState<ResetPasswordOtpProps | null>(null);
	const [twoFactorProps, setTwoFactorProps] =
		useState<TwoFactorChallengeProps | null>(null);

	const actionContext = createAuthActionContext(options);
	const startTwoFactorChallenge = createTwoFactorChallengeStarter({
		...actionContext,
		setTwoFactorProps,
	});

	const handleVerification = createEmailVerificationHandler({
		...actionContext,
		locale,
		setOtpProps,
		setVerificationOrigin,
		startTwoFactorChallenge,
	});

	const handleSignIn = createPasswordSignInHandler({
		...actionContext,
		handleVerification,
		onSignInSuccess,
		startTwoFactorChallenge,
	});

	const { handleSignUp, handleSocialLogin } = createSignUpAndSocialActions(
		options,
		{ ...actionContext, handleVerification }
	);

	const handleSendResetCode = createPasswordResetHandler({
		...actionContext,
		onPasswordResetSuccess,
		setResetPasswordProps,
	});

	const clearPendingFlows = () => {
		setOtpProps(null);
		setResetPasswordProps(null);
		setTwoFactorProps(null);
	};

	return {
		clearPendingFlows,
		handleSendResetCode,
		handleSignIn,
		handleSignUp,
		handleSocialLogin,
		otpProps,
		resetPasswordProps,
		twoFactorProps,
		verificationOrigin,
	};
}
