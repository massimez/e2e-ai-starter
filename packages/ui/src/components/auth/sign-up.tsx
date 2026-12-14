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

function SignUpFields({
	captchaSlot,
	clearError,
	email,
	emailId,
	emailRef,
	errorField,
	errorId,
	firstName,
	firstNameId,
	firstNameRef,
	formError,
	handleSubmit,
	lastName,
	lastNameId,
	lastNameRef,
	loading,
	password,
	passwordId,
	passwordRef,
	setEmail,
	setFirstName,
	setLastName,
	setPassword,
	translations,
}: {
	captchaSlot: ReactNode;
	clearError: () => void;
	email: string;
	emailId: string;
	emailRef: React.RefObject<HTMLInputElement | null>;
	errorField: "firstName" | "lastName" | "email" | "password" | null;
	errorId: string;
	firstName: string;
	firstNameId: string;
	firstNameRef: React.RefObject<HTMLInputElement | null>;
	formError: string | null;
	handleSubmit: (e: FormEvent<HTMLFormElement>) => Promise<void>;
	lastName: string;
	lastNameId: string;
	lastNameRef: React.RefObject<HTMLInputElement | null>;
	loading: boolean;
	password: string;
	passwordId: string;
	passwordRef: React.RefObject<HTMLInputElement | null>;
	setEmail: React.Dispatch<React.SetStateAction<string>>;
	setFirstName: React.Dispatch<React.SetStateAction<string>>;
	setLastName: React.Dispatch<React.SetStateAction<string>>;
	setPassword: React.Dispatch<React.SetStateAction<string>>;
	translations: AuthTranslations["signUp"];
}) {
	return (
		<form className="space-y-4" noValidate onSubmit={handleSubmit}>
			<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
				<div className="space-y-1.5">
					<Label className="text-sm font-medium" htmlFor={firstNameId}>
						{translations.first_name_label}
					</Label>
					<Input
						aria-describedby={errorField === "firstName" ? errorId : undefined}
						aria-invalid={errorField === "firstName" ? true : undefined}
						autoComplete="given-name"
						className="h-11"
						id={firstNameId}
						onChange={(e) => {
							setFirstName(e.target.value);
							clearError();
						}}
						placeholder={translations.first_name_placeholder}
						ref={firstNameRef}
						required
						value={firstName}
					/>
				</div>
				<div className="space-y-1.5">
					<Label className="text-sm font-medium" htmlFor={lastNameId}>
						{translations.last_name_label}
					</Label>
					<Input
						aria-describedby={errorField === "lastName" ? errorId : undefined}
						aria-invalid={errorField === "lastName" ? true : undefined}
						autoComplete="family-name"
						className="h-11"
						id={lastNameId}
						onChange={(e) => {
							setLastName(e.target.value);
							clearError();
						}}
						placeholder={translations.last_name_placeholder}
						ref={lastNameRef}
						required
						value={lastName}
					/>
				</div>
			</div>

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
				autoComplete="new-password"
				hint={translations.password_hint}
				id={passwordId}
				label={translations.password_label}
				minLength={8}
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

			<div className="space-y-3 pt-1">
				<AuthSubmitButton label={translations.submit} loading={loading} />
				<p className="text-muted-foreground text-center text-xs leading-relaxed text-balance">
					{translations.terms}{" "}
					<a
						className="text-foreground hover:text-primary whitespace-nowrap underline underline-offset-4 transition-colors"
						href="/terms"
						rel="noopener noreferrer"
						target="_blank"
					>
						{translations.terms_link}
					</a>
					{" · "}
					<a
						className="text-foreground hover:text-primary whitespace-nowrap underline underline-offset-4 transition-colors"
						href="/privacy"
						rel="noopener noreferrer"
						target="_blank"
					>
						{translations.privacy_link}
					</a>
				</p>
			</div>
		</form>
	);
}

export const SignUp = ({
	captchaSlot,
	onClickCreateAccount,
	onClickSignIn,
	onSocialLoginClick,
	translations,
}: {
	captchaSlot?: ReactNode;
	onClickCreateAccount: (signUpData: {
		firstName: string;
		lastName: string;
		email: string;
		password: string;
		name: string;
	}) => Promise<void>;
	onClickSignIn: () => void;
	onSocialLoginClick?: (name: string) => Promise<void>;
	translations: AuthTranslations["signUp"];
}) => {
	const firstNameId = useId();
	const lastNameId = useId();
	const emailId = useId();
	const feedback = useAuthFeedback();
	const passwordId = useId();
	const errorId = useId();
	const firstNameRef = useRef<HTMLInputElement>(null);
	const lastNameRef = useRef<HTMLInputElement>(null);
	const emailRef = useRef<HTMLInputElement>(null);
	const passwordRef = useRef<HTMLInputElement>(null);

	const [firstName, setFirstName] = useState("");
	const [lastName, setLastName] = useState("");
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [loading, setLoading] = useState(false);
	const [formError, setFormError] = useState<string | null>(null);
	const [errorField, setErrorField] = useState<
		"firstName" | "lastName" | "email" | "password" | null
	>(null);

	const clearError = () => {
		if (formError) {
			setFormError(null);
			setErrorField(null);
		}
	};

	const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
		e.preventDefault();
		const trimmedFirst = firstName.trim();
		const trimmedLast = lastName.trim();
		const trimmedEmail = email.trim();

		if (!trimmedFirst) {
			setFormError(feedback.name_required);
			setErrorField("firstName");
			firstNameRef.current?.focus();
			return;
		}
		if (!trimmedLast) {
			setFormError(feedback.name_required);
			setErrorField("lastName");
			lastNameRef.current?.focus();
			return;
		}
		if (!EMAIL_PATTERN.test(trimmedEmail)) {
			setFormError(feedback.invalid_email);
			setErrorField("email");
			emailRef.current?.focus();
			return;
		}
		if (password.length < 8) {
			setFormError(feedback.password_too_short);
			setErrorField("password");
			passwordRef.current?.focus();
			return;
		}

		setFormError(null);
		setErrorField(null);
		setLoading(true);
		try {
			await onClickCreateAccount({
				email: trimmedEmail,
				password,
				firstName: trimmedFirst,
				lastName: trimmedLast,
				name: `${trimmedFirst} ${trimmedLast}`,
			});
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

			{/* Sign Up Form */}
			<SignUpFields
				captchaSlot={captchaSlot}
				clearError={clearError}
				email={email}
				emailId={emailId}
				emailRef={emailRef}
				errorField={errorField}
				errorId={errorId}
				firstName={firstName}
				firstNameId={firstNameId}
				firstNameRef={firstNameRef}
				formError={formError}
				handleSubmit={handleSubmit}
				lastName={lastName}
				lastNameId={lastNameId}
				lastNameRef={lastNameRef}
				loading={loading}
				password={password}
				passwordId={passwordId}
				passwordRef={passwordRef}
				setEmail={setEmail}
				setFirstName={setFirstName}
				setLastName={setLastName}
				setPassword={setPassword}
				translations={translations}
			/>

			<AuthFooter className="border-border/60 flex justify-center border-t pt-4 sm:justify-center">
				<div className="text-muted-foreground text-center text-sm">
					{translations.has_account}{" "}
					<button
						className="text-foreground hover:text-primary font-medium underline underline-offset-4 transition-colors"
						onClick={() => onClickSignIn()}
						type="button"
					>
						{translations.sign_in}
					</button>
				</div>
			</AuthFooter>
		</div>
	);
};
