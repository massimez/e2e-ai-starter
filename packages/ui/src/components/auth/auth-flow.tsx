"use client";

import { ArrowLeft } from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { AuthFeedbackContext } from "./auth-feedback";
import {
	type AuthFlowProps,
	type AuthTranslationOverride,
	type AuthTranslations,
	getCachedLocaleTranslations,
	isSupportedAuthLocale,
	loadLocaleTranslations,
	mergeAuthTranslations,
	resolveInitialView,
	VIEW_CAPTCHA_ACTION,
	type ViewType,
} from "./auth-modal-types";
import { AuthHeadingLevelContext, AuthSurfaceContext } from "./auth-surface";
import { SignIn } from "./sign-in";
import enTranslations from "./translations/en.json";
import type { TurnstileHandle } from "./turnstile-widget";
import { useAuthModalActions } from "./use-auth-modal-actions";

const LazySignUp = lazy(() =>
	import("./sign-up").then((m) => ({ default: m.SignUp }))
);
const LazyForgetPassword = lazy(() =>
	import("./forget-password").then((m) => ({ default: m.ForgetPassword }))
);
const LazyResetPasswordOtp = lazy(() =>
	import("./reset-password-otp").then((m) => ({ default: m.ResetPasswordOtp }))
);
const LazyOtpVerification = lazy(() =>
	import("./otp-verification").then((m) => ({ default: m.OtpVerification }))
);
const LazyTwoFactorChallenge = lazy(() =>
	import("./two-factor-challenge").then((m) => ({
		default: m.TwoFactorChallenge,
	}))
);
const LazyTurnstileWidget = lazy(() =>
	import("./turnstile-widget").then((m) => ({ default: m.TurnstileWidget }))
);

export type {
	AuthFlowProps,
	AuthModalClient,
	AuthTranslationOverride,
} from "./auth-modal-types";

function createAuthViewRenderer({
	allowSignUp,
	captchaSlot,
	googleAuthEnabled,
	handleSendResetCode,
	handleSignIn,
	handleSignUp,
	handleSocialLogin,
	otpProps,
	resetPasswordProps,
	setView,
	translations,
	twoFactorProps,
	view,
}: {
	allowSignUp: boolean;
	captchaSlot: React.JSX.Element | null;
	googleAuthEnabled: boolean;
	handleSendResetCode: (email: string) => Promise<void>;
	handleSignIn: ReturnType<typeof useAuthModalActions>["handleSignIn"];
	handleSignUp: ReturnType<typeof useAuthModalActions>["handleSignUp"];
	handleSocialLogin: (provider: string) => Promise<void>;
	otpProps: ReturnType<typeof useAuthModalActions>["otpProps"];
	resetPasswordProps: ReturnType<
		typeof useAuthModalActions
	>["resetPasswordProps"];
	setView: React.Dispatch<React.SetStateAction<ViewType>>;
	translations: AuthTranslations;
	twoFactorProps: ReturnType<typeof useAuthModalActions>["twoFactorProps"];
	view: ViewType;
}) {
	const renderActiveView = () => {
		const socialHandler = googleAuthEnabled ? handleSocialLogin : undefined;
		switch (view) {
			case "signUp":
				if (!allowSignUp) {
					break;
				}
				return (
					<Suspense fallback={null}>
						<LazySignUp
							captchaSlot={captchaSlot}
							onClickCreateAccount={handleSignUp}
							onClickSignIn={() => setView("signIn")}
							onSocialLoginClick={socialHandler}
							translations={translations.signUp}
						/>
					</Suspense>
				);
			case "forgetPassword":
				return (
					<Suspense fallback={null}>
						<LazyForgetPassword
							captchaSlot={captchaSlot}
							openSignIn={() => setView("signIn")}
							sentResetCode={handleSendResetCode}
							translations={translations.forgetPassword}
						/>
					</Suspense>
				);
			case "resetPasswordOtp":
				if (resetPasswordProps) {
					return (
						<Suspense fallback={null}>
							<LazyResetPasswordOtp
								{...resetPasswordProps}
								captchaSlot={captchaSlot}
							/>
						</Suspense>
					);
				}
				return (
					<Suspense fallback={null}>
						<LazyForgetPassword
							captchaSlot={captchaSlot}
							openSignIn={() => setView("signIn")}
							sentResetCode={handleSendResetCode}
							translations={translations.forgetPassword}
						/>
					</Suspense>
				);
			case "verificationOtp":
				if (otpProps) {
					return (
						<Suspense fallback={null}>
							<LazyOtpVerification {...otpProps} captchaSlot={captchaSlot} />
						</Suspense>
					);
				}
				break;
			case "twoFactorOtp":
				if (twoFactorProps) {
					return (
						<Suspense fallback={null}>
							<LazyTwoFactorChallenge {...twoFactorProps} />
						</Suspense>
					);
				}
				break;
			default:
				break;
		}
		return (
			<SignIn
				captchaSlot={captchaSlot}
				onForgetPasswordClick={() => {
					setView("forgetPassword");
					return Promise.resolve();
				}}
				onLoginClick={handleSignIn}
				onSignUpClick={
					allowSignUp
						? () => {
								setView("signUp");
								return Promise.resolve();
							}
						: undefined
				}
				onSocialLoginClick={socialHandler}
				translations={translations.signIn}
			/>
		);
	};
	return { renderActiveView };
}

function useAuthTranslations(
	locale: string | undefined,
	override: AuthTranslationOverride | undefined
): AuthTranslations {
	const [loadedLocale, setLoadedLocale] = useState<{
		base: AuthTranslations;
		locale: string;
	} | null>(null);

	useEffect(() => {
		if (!locale || locale === "en" || !isSupportedAuthLocale(locale)) {
			return;
		}
		let cancelled = false;
		void loadLocaleTranslations(locale).then((base) => {
			if (!cancelled) {
				setLoadedLocale({ base, locale });
			}
		});
		return () => {
			cancelled = true;
		};
	}, [locale]);

	return useMemo(() => {
		if (loadedLocale && loadedLocale.locale === locale) {
			return mergeAuthTranslations(loadedLocale.base, override);
		}
		return getCachedLocaleTranslations(locale, override);
	}, [loadedLocale, locale, override]);
}

export function useAuthFlowController({
	active = true,
	allowSignUp = true,
	authClient,
	cspNonce,
	defaultView = "signIn",
	googleAuthEnabled = true,
	locale,
	onPasswordResetSuccess,
	onSignInSuccess,
	onSignUpSuccess,
	redirectTo,
	socialRedirectTo,
	toast,
	translations: translationsProp,
	turnstileSiteKey,
}: Omit<AuthFlowProps, "headingLevel">) {
	const translations = useAuthTranslations(locale, translationsProp);
	const captchaTranslations = translations.captcha ?? enTranslations.captcha;
	const initialView = resolveInitialView(defaultView, allowSignUp);

	const [view, setView] = useState<ViewType>(initialView);
	const turnstileRef = useRef<TurnstileHandle>(null);
	const isOpenRef = useRef(active);
	const previousActiveRef = useRef(active);

	const {
		clearPendingFlows,
		handleSendResetCode,
		handleSignIn,
		handleSignUp,
		handleSocialLogin,
		otpProps,
		resetPasswordProps,
		twoFactorProps,
		verificationOrigin,
	} = useAuthModalActions({
		authClient,
		captchaTranslations,
		isOpenRef,
		locale,
		onPasswordResetSuccess,
		onSignInSuccess,
		onSignUpSuccess,
		redirectTo,
		setView,
		socialRedirectTo,
		toast,
		translations,
		turnstileRef,
		turnstileSiteKey,
		view,
	});

	useEffect(() => {
		isOpenRef.current = active;
		const wasActive = previousActiveRef.current;
		previousActiveRef.current = active;
		if (active && !wasActive) {
			setView(initialView);
		} else if (!active && wasActive) {
			clearPendingFlows();
		}
	}, [active, clearPendingFlows, initialView]);

	const handleBack = (onExitSignIn?: () => void) => {
		if (view === "signIn") {
			onExitSignIn?.();
		} else if (view === "signUp" || view === "forgetPassword") {
			setView("signIn");
		} else if (view === "resetPasswordOtp") {
			setView("forgetPassword");
		} else if (view === "verificationOtp") {
			setView(allowSignUp ? verificationOrigin : "signIn");
		} else if (view === "twoFactorOtp") {
			setView("signIn");
		}
	};

	const captchaSlot =
		active && turnstileSiteKey ? (
			<Suspense fallback={null}>
				<LazyTurnstileWidget
					action={VIEW_CAPTCHA_ACTION[view]}
					key={view}
					language={locale}
					nonce={cspNonce}
					ref={turnstileRef}
					siteKey={turnstileSiteKey}
					translations={captchaTranslations}
				/>
			</Suspense>
		) : null;

	const { renderActiveView } = createAuthViewRenderer({
		allowSignUp,
		captchaSlot,
		googleAuthEnabled,
		handleSendResetCode,
		handleSignIn,
		handleSignUp,
		handleSocialLogin,
		otpProps,
		resetPasswordProps,
		setView,
		translations,
		twoFactorProps,
		view,
	});

	return {
		clearPendingFlows,
		handleBack,
		renderActiveView,
		translations,
		view,
	};
}

export function AuthFlow({
	headingLevel = "h1",
	...controllerProps
}: AuthFlowProps) {
	const { handleBack, renderActiveView, translations, view } =
		useAuthFlowController(controllerProps);
	const containerRef = useRef<HTMLDivElement>(null);
	const previousViewRef = useRef<ViewType>(view);

	useEffect(() => {
		if (previousViewRef.current !== view) {
			previousViewRef.current = view;
			containerRef.current?.focus();
		}
	}, [view]);

	return (
		<AuthSurfaceContext value="inline">
			<AuthHeadingLevelContext value={headingLevel}>
				<AuthFeedbackContext value={translations.feedback}>
					<div
						className="space-y-4 outline-none"
						ref={containerRef}
						tabIndex={-1}
					>
						{view === "signIn" ? null : (
							<button
								className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 text-sm transition-colors"
								onClick={() => handleBack()}
								type="button"
							>
								<ArrowLeft
									aria-hidden="true"
									className="size-4 rtl:rotate-180"
								/>
								<span>{translations.feedback.back}</span>
							</button>
						)}
						{renderActiveView()}
					</div>
				</AuthFeedbackContext>
			</AuthHeadingLevelContext>
		</AuthSurfaceContext>
	);
}
