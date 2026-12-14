"use client";

import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { type FormEvent, type ReactNode, useId, useRef, useState } from "react";
import { useAuthFeedback } from "./auth-feedback";
import {
	AuthFormError,
	AuthSubmitButton,
	EMAIL_PATTERN,
	PasswordField,
	SocialAuthDivider,
} from "./auth-form-primitives";
import type { AuthTranslations } from "./auth-modal-types";
import {
	AuthDescription,
	AuthFooter,
	AuthHeader,
	AuthTitle,
} from "./auth-surface";

export const SignIn = ({
	captchaSlot,
	onLoginClick,
	onSocialLoginClick,
	onSignUpClick,
	onForgetPasswordClick,
	translations,
}: {
	captchaSlot?: ReactNode;
	onLoginClick: (email: string, password: string) => Promise<void>;
	onSocialLoginClick?: (name: string) => Promise<void>;
	onSignUpClick?: () => Promise<void>;
	onForgetPasswordClick: () => Promise<void>;
	translations: AuthTranslations["signIn"];
}) => {
	const emailId = useId();
	const feedback = useAuthFeedback();
	const passwordId = useId();
	const errorId = useId();
	const emailRef = useRef<HTMLInputElement>(null);
	const passwordRef = useRef<HTMLInputElement>(null);
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [loading, setLoading] = useState(false);
	const [formError, setFormError] = useState<string | null>(null);
	const [errorField, setErrorField] = useState<"email" | "password" | null>(
		null
	);

	const clearError = () => {
		if (formError) {
			setFormError(null);
			setErrorField(null);
		}
	};

	const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
		e.preventDefault();
		const trimmedEmail = email.trim();
		if (!EMAIL_PATTERN.test(trimmedEmail)) {
			setFormError(feedback.invalid_email);
			setErrorField("email");
			emailRef.current?.focus();
			return;
		}
		if (!password) {
			setFormError(feedback.password_required);
			setErrorField("password");
			passwordRef.current?.focus();
			return;
		}

		setFormError(null);
		setErrorField(null);
		setLoading(true);
		try {
			await onLoginClick(trimmedEmail, password);
		} finally {
			setLoading(false);
		}
	};

	const handleSocial = async (provider: string) => {
		if (!onSocialLoginClick || loading) {
			return;
		}
		setFormError(null);
		setLoading(true);
		try {
			await onSocialLoginClick(provider);
		} finally {
			setLoading(false);
		}
	};

	return (
		<div className="flex flex-col gap-5">
			<AuthHeader className="space-y-1.5 text-center sm:text-center">
				<AuthTitle className="text-center text-2xl font-semibold tracking-tight">
					{translations.title}
				</AuthTitle>
				<AuthDescription className="text-muted-foreground text-center text-sm">
					{translations.subtitle}
				</AuthDescription>
			</AuthHeader>

			<SocialAuthDivider
				dividerLabel={translations.email_or}
				googleLabel={translations.google_continue}
				loading={loading}
				onSocialClick={onSocialLoginClick ? handleSocial : undefined}
			/>

			{/* Email/Password Form */}
			<form className="space-y-4" noValidate onSubmit={handleSubmit}>
				<div className="space-y-1.5">
					<Label className="text-sm font-medium" htmlFor={emailId}>
						{translations.email_label}
					</Label>
					<Input
						aria-describedby={errorField === "email" ? errorId : undefined}
						aria-invalid={errorField === "email" ? true : undefined}
						autoComplete="email"
						className="h-11"
						dir="ltr"
						id={emailId}
						onChange={(e) => {
							setEmail(e.target.value);
							clearError();
						}}
						placeholder={translations.email_placeholder}
						ref={emailRef}
						required
						type="email"
						value={email}
					/>
				</div>

				<PasswordField
					aria-describedby={errorField === "password" ? errorId : undefined}
					aria-invalid={errorField === "password" ? true : undefined}
					autoComplete="current-password"
					id={passwordId}
					label={translations.password_label}
					labelAccessory={
						<button
							className="text-muted-foreground hover:text-foreground text-xs font-medium underline underline-offset-4 transition-colors"
							onClick={() => {
								void onForgetPasswordClick();
							}}
							type="button"
						>
							{translations.forgot_password}
						</button>
					}
					onChange={(e) => {
						setPassword(e.target.value);
						clearError();
					}}
					placeholder={translations.password_placeholder}
					ref={passwordRef}
					required
					value={password}
				/>

				<AuthFormError error={formError} id={errorId} />

				{captchaSlot}

				<div className="pt-1">
					<AuthSubmitButton label={translations.submit} loading={loading} />
				</div>
			</form>

			{onSignUpClick ? (
				<AuthFooter className="border-border/60 flex justify-center border-t pt-4 sm:justify-center">
					<div className="text-muted-foreground text-center text-sm">
						{translations.no_account}{" "}
						<button
							className="text-foreground hover:text-primary font-medium underline underline-offset-4 transition-colors"
							onClick={() => {
								void onSignUpClick();
							}}
							type="button"
						>
							{translations.register}
						</button>
					</div>
				</AuthFooter>
			) : null}
		</div>
	);
};
