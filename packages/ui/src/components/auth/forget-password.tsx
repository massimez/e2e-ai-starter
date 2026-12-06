"use client";

import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { type FormEvent, type ReactNode, useId, useRef, useState } from "react";
import { useAuthFeedback } from "./auth-feedback";
import {
	AuthFormError,
	AuthSubmitButton,
	EMAIL_PATTERN,
} from "./auth-form-primitives";
import type { AuthTranslations } from "./auth-modal-types";
import {
	AuthDescription,
	AuthFooter,
	AuthHeader,
	AuthTitle,
} from "./auth-surface";

export const ForgetPassword = ({
	captchaSlot,
	sentResetCode,
	openSignIn,
	translations,
}: {
	captchaSlot?: ReactNode;
	sentResetCode: (email: string) => Promise<void>;
	openSignIn: () => void;
	translations: AuthTranslations["forgetPassword"];
}) => {
	const emailId = useId();
	const feedback = useAuthFeedback();
	const errorId = useId();
	const emailRef = useRef<HTMLInputElement>(null);
	const [email, setEmail] = useState("");
	const [loading, setLoading] = useState(false);
	const [formError, setFormError] = useState<string | null>(null);

	const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
		e.preventDefault();
		const trimmedEmail = email.trim();
		if (!EMAIL_PATTERN.test(trimmedEmail)) {
			setFormError(feedback.invalid_email);
			emailRef.current?.focus();
			return;
		}

		setFormError(null);
		setLoading(true);
		try {
			await sentResetCode(trimmedEmail);
		} finally {
			setLoading(false);
		}
	};

	return (
		<div className="flex flex-col gap-6">
			<AuthHeader className="space-y-2 text-center">
				<AuthTitle className="text-2xl font-semibold">
					{translations.title}
				</AuthTitle>
				<AuthDescription className="sr-only">
					{translations.submit}
				</AuthDescription>
			</AuthHeader>

			<form className="space-y-4" noValidate onSubmit={handleSubmit}>
				<div className="space-y-2">
					<Label className="text-sm font-medium" htmlFor={emailId}>
						{translations.email_label}
					</Label>
					<Input
						aria-describedby={formError ? errorId : undefined}
						aria-invalid={formError ? true : undefined}
						autoComplete="email"
						className="h-12"
						dir="ltr"
						id={emailId}
						onChange={(e) => {
							setEmail(e.target.value);
							if (formError) {
								setFormError(null);
							}
						}}
						placeholder={translations.email_label}
						ref={emailRef}
						required
						type="email"
						value={email}
					/>
				</div>

				<AuthFormError error={formError} id={errorId} />

				{captchaSlot}

				<AuthSubmitButton label={translations.submit} loading={loading} />
			</form>

			<AuthFooter className="flex justify-center sm:justify-center">
				<div className="text-center text-sm">
					{translations.remember_password}{" "}
					<button
						className="font-medium underline hover:no-underline"
						onClick={() => openSignIn()}
						type="button"
					>
						{translations.sign_in}
					</button>
				</div>
			</AuthFooter>
		</div>
	);
};
