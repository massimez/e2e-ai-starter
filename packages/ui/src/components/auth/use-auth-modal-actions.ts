"use client";

import { type RefObject, useCallback, useState } from "react";
import { resolveSameOriginUrl } from "../../lib/utils";
import {
	type AuthErrorLike,
	type AuthModalClient,
	type AuthTranslations,
	formatAuthError,
	isSupportedAuthLocale,
	type ViewType,
} from "./auth-modal-types";
import type { OtpVerificationProps } from "./otp-verification";
import type { ResetPasswordOtpProps } from "./reset-password-otp";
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

interface ToastAdapter {
	error: (message: string) => void;
	info: (message: string) => void;
	success: (message: string) => void;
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
	toast: ToastAdapter;
	translations: AuthTranslations;
	turnstileRef: RefObject<TurnstileHandle | null>;
	turnstileSiteKey?: string;
	view: ViewType;
}

interface PendingOtpFlow {
	email: string;
	origin: "signIn" | "signUp";
	password: string;
}

function createCaptchaActions({
	captchaTranslations,
	isOpenRef,
	toast,
	turnstileRef,
	turnstileSiteKey,
}: Pick<
	UseAuthModalActionsParams,
	| "captchaTranslations"
	| "isOpenRef"
	| "toast"
	| "turnstileRef"
	| "turnstileSiteKey"
>) {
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

type AuthActionContext = ReturnType<typeof createAuthActionContext>;

function buildResetPasswordProps(
	actions: AuthActionContext,
	email: string,
	onComplete: () => void
): ResetPasswordOtpProps {
	const {
		authClient,
		feedback,
		getAuthErrorMessage,
		resetCaptcha,
		setView,
		toast,
		translations,
		tryAcquireCaptchaOptions,
	} = actions;

	return {
		email,
		translations: translations.resetPasswordOtp,
		handleResetPassword: async (
			resetEmail: string,
			otp: string,
			newPassword: string
		) => {
			try {
				const { error } = await authClient.emailOtp.resetPassword({
					email: resetEmail,
					otp,
					password: newPassword,
				});
				if (error) {
					toast.error(getAuthErrorMessage(error, feedback.reset_failed));
					return;
				}
				toast.success(translations.notifications.password_reset_success);
				onComplete();
				setView("signIn");
			} catch (error) {
				toast.error(
					getAuthErrorMessage(error as AuthErrorLike, feedback.reset_failed)
				);
			}
		},
		onResendOtp: async () => {
			const resendOptions = await tryAcquireCaptchaOptions();
			if (!resendOptions) {
				return;
			}
			try {
				const { error } = await authClient.forgetPassword.emailOtp(
					{ email },
					resendOptions.headers ? resendOptions : undefined
				);
				resetCaptcha();
				if (error) {
					toast.error(getAuthErrorMessage(error, feedback.resend_failed));
				} else {
					toast.success(translations.notifications.otp_resent);
				}
			} catch (error) {
				resetCaptcha();
				toast.error(
					getAuthErrorMessage(error as AuthErrorLike, feedback.resend_failed)
				);
			}
		},
	};
}

function createOtpSubmitHandler(
	actions: AuthActionContext,
	flow: PendingOtpFlow,
	{
		onSuccess,
		startTwoFactorChallenge,
	}: {
		onSuccess: (() => Promise<void> | void) | undefined;
		startTwoFactorChallenge: (origin: "signIn" | "signUp") => void;
	}
) {
	const {
		authClient,
		feedback,
		getAuthErrorMessage,
		resetCaptcha,
		setView,
		toast,
		translations,
		tryAcquireCaptchaOptions,
	} = actions;

	return async (otp: string) => {
		try {
			const { error } = await authClient.emailOtp.verifyEmail({
				email: flow.email,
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
				{ email: flow.email, password: flow.password },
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
				startTwoFactorChallenge(flow.origin);
				return;
			}
			await onSuccess?.();
		} catch (error) {
			resetCaptcha();
			const message = getAuthErrorMessage(
				error as AuthErrorLike,
				feedback.verification_failed
			);
			toast.error(message);
			return { error: message };
		}
	};
}

function createOtpResendHandler(actions: AuthActionContext, email: string) {
	const {
		authClient,
		feedback,
		getAuthErrorMessage,
		resetCaptcha,
		toast,
		translations,
		tryAcquireCaptchaOptions,
	} = actions;

	return async () => {
		const captchaOptions = await tryAcquireCaptchaOptions();
		if (!captchaOptions) {
			return null;
		}
		try {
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
		} catch (error) {
			resetCaptcha();
			toast.error(
				getAuthErrorMessage(error as AuthErrorLike, feedback.resend_failed)
			);
			return null;
		}
	};
}

function buildOtpProps(
	actions: AuthActionContext,
	flow: PendingOtpFlow,
	{
		locale,
		onSuccess,
		startTwoFactorChallenge,
	}: {
		locale: string | undefined;
		onSuccess: (() => Promise<void> | void) | undefined;
		startTwoFactorChallenge: (origin: "signIn" | "signUp") => void;
	}
): OtpVerificationProps {
	return {
		title: actions.translations.otpVerification.title,
		description: actions.translations.otpVerification.description.replace(
			"{email}",
			`\u2066${flow.email}\u2069`
		),
		length: 6,
		locale,
		translations: actions.translations.otpVerification,
		onSubmit: createOtpSubmitHandler(actions, flow, {
			onSuccess,
			startTwoFactorChallenge,
		}),
		onResend: createOtpResendHandler(actions, flow.email),
	};
}

function buildTwoFactorProps(
	actions: AuthActionContext,
	onSuccess: (() => Promise<void> | void) | undefined,
	onClear: () => void
): TwoFactorChallengeProps | null {
	const { authClient, feedback, getAuthErrorMessage, toast, translations } =
		actions;
	const twoFactorClient = authClient.twoFactor;
	if (!twoFactorClient) {
		return null;
	}

	const finishTwoFactorSignIn = () => {
		onClear();
		toast.success(translations.notifications.signed_in);
		if (onSuccess) {
			Promise.resolve(onSuccess()).catch((error: unknown) => {
				console.error(error);
			});
		}
	};

	return {
		onVerifyBackupCode: twoFactorClient.verifyBackupCode
			? async (code: string, trustDevice: boolean) => {
					try {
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
					} catch (error) {
						const message = getAuthErrorMessage(
							error as AuthErrorLike,
							feedback.invalid_backup_code
						);
						toast.error(message);
						return { error: message };
					}
				}
			: undefined,
		onVerifyTotp: async (code: string, trustDevice: boolean) => {
			try {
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
			} catch (error) {
				const message = getAuthErrorMessage(
					error as AuthErrorLike,
					feedback.invalid_code
				);
				toast.error(message);
				return { error: message };
			}
		},
		otpTranslations: translations.otpVerification,
		translations: translations.twoFactor,
	};
}

function createPasswordSignInHandler(
	actions: AuthActionContext,
	{
		onSignInSuccess,
		startEmailVerification,
		startTwoFactorChallenge,
	}: {
		onSignInSuccess: (() => Promise<void> | void) | undefined;
		startEmailVerification: (flow: PendingOtpFlow) => void;
		startTwoFactorChallenge: (origin: "signIn" | "signUp") => void;
	}
) {
	const {
		authClient,
		feedback,
		getAuthErrorMessage,
		resetCaptcha,
		toast,
		translations,
		tryAcquireCaptchaOptions,
	} = actions;

	return async (email: string, password: string) => {
		const captchaOptions = await tryAcquireCaptchaOptions();
		if (!captchaOptions) {
			return;
		}
		try {
			await authClient.signIn.email(
				{ email, password },
				{
					...captchaOptions,
					onSuccess: (ctx) => {
						if (isTwoFactorRedirectPayload(ctx?.data)) {
							startTwoFactorChallenge("signIn");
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
							startEmailVerification({ email, origin: "signIn", password });
						} else {
							resetCaptcha();
							toast.error(
								getAuthErrorMessage(ctx.error, feedback.signin_failed)
							);
						}
					},
				}
			);
		} catch (error) {
			resetCaptcha();
			toast.error(
				getAuthErrorMessage(error as AuthErrorLike, feedback.signin_failed)
			);
		}
	};
}

function createSignUpAndSocialActions(
	options: UseAuthModalActionsParams,
	actions: AuthActionContext,
	startEmailVerification: (flow: PendingOtpFlow) => void
) {
	const { authClient, locale, redirectTo, socialRedirectTo, toast, view } =
		options;
	const {
		feedback,
		getAuthErrorMessage,
		resetCaptcha,
		tryAcquireCaptchaOptions,
	} = actions;

	const handleSocialLogin = async (provider: string) => {
		const rawTarget =
			socialRedirectTo ??
			(view === "signIn" && redirectTo === "/onboarding"
				? "/dashboard"
				: redirectTo);
		try {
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
		} catch (error) {
			toast.error(
				getAuthErrorMessage(
					error as AuthErrorLike,
					feedback.social_signin_failed
				)
			);
		}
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
		try {
			await authClient.signUp.email(
				{
					email: data.email,
					password: data.password,
					firstName: trimmedFirst,
					lastName: trimmedLast,
					name: `${trimmedFirst} ${trimmedLast}`,
					...(isSupportedAuthLocale(locale) ? { locale } : {}),
				},
				{
					...captchaOptions,
					onSuccess: () => {
						startEmailVerification({
							email: data.email,
							origin: "signUp",
							password: data.password,
						});
					},
					onError: (ctx) => {
						resetCaptcha();
						toast.error(getAuthErrorMessage(ctx.error, feedback.signup_failed));
					},
				}
			);
		} catch (error) {
			resetCaptcha();
			toast.error(
				getAuthErrorMessage(error as AuthErrorLike, feedback.signup_failed)
			);
		}
	};
	return { handleSignUp, handleSocialLogin };
}

function createSendResetCodeHandler(
	actionContext: AuthActionContext,
	onResetOtpSent: (email: string) => void
) {
	return async (email: string) => {
		const captchaOptions = await actionContext.tryAcquireCaptchaOptions();
		if (!captchaOptions) {
			return;
		}
		try {
			const { error } = await actionContext.authClient.forgetPassword.emailOtp(
				{ email },
				captchaOptions.headers ? captchaOptions : undefined
			);
			if (error) {
				actionContext.resetCaptcha();
				actionContext.toast.error(
					actionContext.getAuthErrorMessage(
						error,
						actionContext.feedback.send_reset_failed
					)
				);
				return;
			}
			actionContext.toast.success(
				actionContext.translations.notifications.reset_otp_sent
			);
			onResetOtpSent(email);
		} catch (error) {
			actionContext.resetCaptcha();
			actionContext.toast.error(
				actionContext.getAuthErrorMessage(
					error as AuthErrorLike,
					actionContext.feedback.send_reset_failed
				)
			);
		}
	};
}

function buildPendingFlowProps(
	actionContext: AuthActionContext,
	{
		clearResetEmail,
		clearTwoFactorOrigin,
		locale,
		onPasswordResetSuccess,
		onSignInSuccess,
		onSignUpSuccess,
		pendingOtp,
		pendingResetEmail,
		pendingTwoFactorOrigin,
		startTwoFactorChallenge,
	}: {
		clearResetEmail: () => void;
		clearTwoFactorOrigin: () => void;
		locale: string | undefined;
		onPasswordResetSuccess: (() => void) | undefined;
		onSignInSuccess: (() => Promise<void> | void) | undefined;
		onSignUpSuccess: (() => Promise<void> | void) | undefined;
		pendingOtp: PendingOtpFlow | null;
		pendingResetEmail: string | null;
		pendingTwoFactorOrigin: "signIn" | "signUp" | null;
		startTwoFactorChallenge: (origin: "signIn" | "signUp") => void;
	}
) {
	return {
		otpProps: pendingOtp
			? buildOtpProps(actionContext, pendingOtp, {
					locale,
					onSuccess:
						pendingOtp.origin === "signUp" ? onSignUpSuccess : onSignInSuccess,
					startTwoFactorChallenge,
				})
			: null,
		resetPasswordProps: pendingResetEmail
			? buildResetPasswordProps(actionContext, pendingResetEmail, () => {
					clearResetEmail();
					onPasswordResetSuccess?.();
				})
			: null,
		twoFactorProps: pendingTwoFactorOrigin
			? buildTwoFactorProps(
					actionContext,
					pendingTwoFactorOrigin === "signUp"
						? onSignUpSuccess
						: onSignInSuccess,
					clearTwoFactorOrigin
				)
			: null,
	};
}

export function useAuthModalActions(options: UseAuthModalActionsParams) {
	const {
		locale,
		onPasswordResetSuccess,
		onSignInSuccess,
		onSignUpSuccess,
		setView,
	} = options;

	const [pendingOtp, setPendingOtp] = useState<PendingOtpFlow | null>(null);
	const [pendingResetEmail, setPendingResetEmail] = useState<string | null>(
		null
	);
	const [pendingTwoFactorOrigin, setPendingTwoFactorOrigin] = useState<
		"signIn" | "signUp" | null
	>(null);

	const actionContext = createAuthActionContext(options);

	const startTwoFactorChallenge = (origin: "signIn" | "signUp") => {
		if (!actionContext.authClient.twoFactor) {
			actionContext.toast.error(actionContext.feedback.two_factor_unavailable);
			return;
		}
		setPendingTwoFactorOrigin(origin);
		setView("twoFactorOtp");
	};

	const startEmailVerification = (flow: PendingOtpFlow) => {
		setPendingOtp(flow);
		setView("verificationOtp");
	};

	const handleSignIn = createPasswordSignInHandler(actionContext, {
		onSignInSuccess,
		startEmailVerification,
		startTwoFactorChallenge,
	});

	const { handleSignUp, handleSocialLogin } = createSignUpAndSocialActions(
		options,
		actionContext,
		startEmailVerification
	);

	const handleSendResetCode = createSendResetCodeHandler(
		actionContext,
		(email) => {
			setPendingResetEmail(email);
			setView("resetPasswordOtp");
		}
	);

	const clearPendingFlows = useCallback(() => {
		setPendingOtp(null);
		setPendingResetEmail(null);
		setPendingTwoFactorOrigin(null);
	}, []);

	const pendingProps = buildPendingFlowProps(actionContext, {
		clearResetEmail: () => setPendingResetEmail(null),
		clearTwoFactorOrigin: () => setPendingTwoFactorOrigin(null),
		locale,
		onPasswordResetSuccess,
		onSignInSuccess,
		onSignUpSuccess,
		pendingOtp,
		pendingResetEmail,
		pendingTwoFactorOrigin,
		startTwoFactorChallenge,
	});

	return {
		clearPendingFlows,
		handleSendResetCode,
		handleSignIn,
		handleSignUp,
		handleSocialLogin,
		...pendingProps,
		verificationOrigin: pendingOtp?.origin ?? "signUp",
	};
}
