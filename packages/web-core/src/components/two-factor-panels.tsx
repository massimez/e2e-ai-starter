"use client";

import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { Check, Copy, KeyRound } from "lucide-react";
import { type FormEvent, useId } from "react";

const NON_DIGIT_REGEX = /\D+/gu;

export interface EnrollmentState {
	backupCodes: string[];
	secret: string;
	totpURI: string;
}

export interface TwoFactorLabels {
	authenticatorUriCopied: string;
	backupCodesCopied: string;
	backupCodesDescription: string;
	backupCodesTitle: string;
	cancel: string;
	codeLengthError: string;
	continueButton: string;
	copyAllCodes: string;
	copyError: string;
	copyKey: string;
	copyUri: string;
	currentPassword: string;
	description: string;
	disableButton: string;
	disableDescription: string;
	disabled: string;
	disabledSuccess: string;
	disableError: string;
	disabling: string;
	enableButton: string;
	enableDescription: string;
	enabled: string;
	enabledSuccess: string;
	invalidCodeError: string;
	manageButton: string;
	openAuthenticatorLink: string;
	preparingSetup: string;
	regenerateCodesButton: string;
	regeneratedSuccess: string;
	regenerateError: string;
	savedCodesButton: string;
	setupKeyCopied: string;
	setupStartedInfo: string;
	startSetupError: string;
	step1Description: string;
	step1Title: string;
	step2Label: string;
	title: string;
	verificationFailedError: string;
	verifyAndEnable: string;
	verifying: string;
}

export const DEFAULT_TWO_FACTOR_LABELS: TwoFactorLabels = {
	authenticatorUriCopied: "Authenticator URI copied.",
	backupCodesCopied: "Backup codes copied.",
	backupCodesDescription:
		"Save these one-time recovery codes somewhere secure. Each code can only be used once.",
	backupCodesTitle: "Recovery backup codes",
	cancel: "Cancel",
	codeLengthError: "Enter the 6-digit code from your authenticator app.",
	continueButton: "Continue",
	copyAllCodes: "Copy all codes",
	copyError: "Could not copy to clipboard.",
	copyKey: "Copy key",
	copyUri: "Copy URI",
	currentPassword: "Current password",
	description: "Add an authenticator app code (TOTP) as a second sign-in step.",
	disableButton: "Disable 2FA",
	disableDescription:
		"Confirm your current password to regenerate backup codes or disable two-factor authentication.",
	disabled: "Disabled",
	disabledSuccess: "Two-factor authentication disabled.",
	disableError: "Could not disable 2FA.",
	disabling: "Disabling...",
	enableButton: "Enable 2FA",
	enabled: "Enabled",
	enableDescription:
		"Confirm your current password to generate a new authenticator setup key.",
	enabledSuccess: "Two-factor authentication enabled.",
	invalidCodeError: "Invalid verification code.",
	manageButton: "Manage",
	openAuthenticatorLink: "Open in authenticator app",
	preparingSetup: "Preparing setup...",
	regenerateCodesButton: "Regenerate backup codes",
	regeneratedSuccess: "New backup codes generated.",
	regenerateError: "Could not regenerate backup codes.",
	savedCodesButton: "I've saved these codes",
	setupKeyCopied: "Setup key copied.",
	setupStartedInfo:
		"Add the setup key to your authenticator app, then verify a 6-digit code.",
	startSetupError: "Could not start 2FA setup.",
	step1Description:
		"Add this setup key to your authenticator app (1Password, Google Authenticator, Authy, etc.).",
	step1Title: "Step 1: Add to your authenticator app",
	step2Label: "Step 2: Enter the 6-digit verification code",
	title: "Two-Factor Authentication",
	verificationFailedError: "Verification failed.",
	verifyAndEnable: "Verify and enable",
	verifying: "Verifying...",
};

export function isSafeOtpAuthUri(uri: string): boolean {
	try {
		return new URL(uri).protocol === "otpauth:";
	} catch {
		return false;
	}
}

export function extractTotpSecret(totpURI: string): string {
	if (!isSafeOtpAuthUri(totpURI)) {
		return "";
	}
	try {
		return new URL(totpURI).searchParams.get("secret") ?? "";
	} catch {
		return "";
	}
}

export function TwoFactorVerifyPanel({
	copiedKey,
	enrollment,
	isSubmitting,
	labels,
	onCancel,
	onCodeChange,
	onCopy,
	onSubmit,
	totpCode,
}: {
	copiedKey: string | null;
	enrollment: EnrollmentState;
	isSubmitting: boolean;
	labels: TwoFactorLabels;
	onCancel: () => void;
	onCodeChange: (value: string) => void;
	onCopy: (value: string, successMessage: string, key: string) => void;
	onSubmit: (event: FormEvent) => void;
	totpCode: string;
}) {
	const codeId = useId();
	return (
		<div className="space-y-5 p-5">
			<div className="bg-muted/40 border-border space-y-3 rounded-lg border p-4">
				<div className="flex items-center gap-2 text-sm font-medium">
					<KeyRound aria-hidden="true" className="text-primary size-4" />
					{labels.step1Title}
				</div>
				<p className="text-muted-foreground text-xs leading-relaxed">
					{labels.step1Description}
				</p>
				{enrollment.secret ? (
					<div className="flex flex-wrap items-center gap-2">
						<code
							className="bg-background border-border rounded border px-2.5 py-1.5 font-mono text-xs tracking-wider select-all"
							dir="ltr"
						>
							{enrollment.secret}
						</code>
						<Button
							onClick={() =>
								onCopy(enrollment.secret, labels.setupKeyCopied, "secret")
							}
							size="sm"
							type="button"
							variant="outline"
						>
							{copiedKey === "secret" ? (
								<Check aria-hidden="true" className="me-1.5 size-3.5" />
							) : (
								<Copy aria-hidden="true" className="me-1.5 size-3.5" />
							)}
							{labels.copyKey}
						</Button>
					</div>
				) : null}
				{isSafeOtpAuthUri(enrollment.totpURI) ? (
					<div className="flex flex-wrap items-center gap-2">
						<a
							className="text-primary text-xs font-medium underline underline-offset-4"
							href={enrollment.totpURI}
						>
							{labels.openAuthenticatorLink}
						</a>
						<Button
							onClick={() =>
								onCopy(enrollment.totpURI, labels.authenticatorUriCopied, "uri")
							}
							size="sm"
							type="button"
							variant="ghost"
						>
							{copiedKey === "uri" ? (
								<Check aria-hidden="true" className="me-1.5 size-3.5" />
							) : (
								<Copy aria-hidden="true" className="me-1.5 size-3.5" />
							)}
							{labels.copyUri}
						</Button>
					</div>
				) : null}
			</div>

			<form className="space-y-3" onSubmit={onSubmit}>
				<div className="max-w-xs space-y-2">
					<Label htmlFor={codeId}>{labels.step2Label}</Label>
					<Input
						autoComplete="one-time-code"
						dir="ltr"
						id={codeId}
						inputMode="numeric"
						maxLength={6}
						onChange={(event) =>
							onCodeChange(event.target.value.replaceAll(NON_DIGIT_REGEX, ""))
						}
						placeholder="123456"
						required
						value={totpCode}
					/>
				</div>
				<div className="flex items-center gap-2">
					<Button
						disabled={isSubmitting || totpCode.length !== 6}
						size="sm"
						type="submit"
					>
						{isSubmitting ? labels.verifying : labels.verifyAndEnable}
					</Button>
					<Button
						disabled={isSubmitting}
						onClick={onCancel}
						size="sm"
						type="button"
						variant="ghost"
					>
						{labels.cancel}
					</Button>
				</div>
			</form>
		</div>
	);
}

export function TwoFactorBackupCodesPanel({
	backupCodes,
	copiedKey,
	labels,
	onCopy,
	onDone,
}: {
	backupCodes: string[];
	copiedKey: string | null;
	labels: TwoFactorLabels;
	onCopy: (value: string, successMessage: string, key: string) => void;
	onDone: () => void;
}) {
	return (
		<div className="space-y-4 p-5">
			<div className="space-y-1">
				<p className="text-sm font-medium">{labels.backupCodesTitle}</p>
				<p className="text-muted-foreground text-xs">
					{labels.backupCodesDescription}
				</p>
			</div>
			<div className="bg-muted/40 border-border grid grid-cols-2 gap-2 rounded-lg border p-3 font-mono text-xs sm:grid-cols-3">
				{backupCodes.map((code) => (
					<span
						className="bg-background rounded px-2 py-1 text-center select-all"
						dir="ltr"
						key={code}
					>
						{code}
					</span>
				))}
			</div>
			<div className="flex flex-wrap items-center gap-2">
				<Button
					onClick={() =>
						onCopy(
							backupCodes.join("\n"),
							labels.backupCodesCopied,
							"backup-codes"
						)
					}
					size="sm"
					type="button"
					variant="outline"
				>
					{copiedKey === "backup-codes" ? (
						<Check aria-hidden="true" className="me-1.5 size-3.5" />
					) : (
						<Copy aria-hidden="true" className="me-1.5 size-3.5" />
					)}
					{labels.copyAllCodes}
				</Button>
				<Button onClick={onDone} size="sm" type="button">
					{labels.savedCodesButton}
				</Button>
			</div>
		</div>
	);
}

export function DisableTwoFactorForm({
	handleDisable,
	handleRegenerateBackupCodes,
	isSubmitting,
	labels,
	password,
	passwordId,
	resetFlow,
	setPassword,
}: {
	handleDisable: (event: FormEvent) => Promise<void>;
	handleRegenerateBackupCodes: () => Promise<void>;
	isSubmitting: boolean;
	labels: TwoFactorLabels;
	password: string;
	passwordId: string;
	resetFlow: () => void;
	setPassword: React.Dispatch<React.SetStateAction<string>>;
}) {
	return (
		<form className="space-y-4 p-5" onSubmit={handleDisable}>
			<p className="text-muted-foreground text-sm">
				{labels.disableDescription}
			</p>
			<div className="max-w-sm space-y-2">
				<Label htmlFor={passwordId}>{labels.currentPassword}</Label>
				<Input
					autoComplete="current-password"
					id={passwordId}
					onChange={(event) => setPassword(event.target.value)}
					required
					type="password"
					value={password}
				/>
			</div>
			<div className="flex flex-wrap items-center gap-2">
				<Button
					disabled={isSubmitting || !password}
					onClick={() => void handleRegenerateBackupCodes()}
					size="sm"
					type="button"
					variant="outline"
				>
					{labels.regenerateCodesButton}
				</Button>
				<Button
					disabled={isSubmitting || !password}
					size="sm"
					type="submit"
					variant="destructive"
				>
					{isSubmitting ? labels.disabling : labels.disableButton}
				</Button>
				<Button
					disabled={isSubmitting}
					onClick={resetFlow}
					size="sm"
					type="button"
					variant="ghost"
				>
					{labels.cancel}
				</Button>
			</div>
		</form>
	);
}

export function EnableTwoFactorForm({
	handleStartEnrollment,
	isSubmitting,
	labels,
	password,
	passwordId,
	resetFlow,
	setPassword,
}: {
	handleStartEnrollment: (event: FormEvent) => Promise<void>;
	isSubmitting: boolean;
	labels: TwoFactorLabels;
	password: string;
	passwordId: string;
	resetFlow: () => void;
	setPassword: React.Dispatch<React.SetStateAction<string>>;
}) {
	return (
		<form className="space-y-4 p-5" onSubmit={handleStartEnrollment}>
			<p className="text-muted-foreground text-sm">
				{labels.enableDescription}
			</p>
			<div className="max-w-sm space-y-2">
				<Label htmlFor={passwordId}>{labels.currentPassword}</Label>
				<Input
					autoComplete="current-password"
					id={passwordId}
					onChange={(event) => setPassword(event.target.value)}
					required
					type="password"
					value={password}
				/>
			</div>
			<div className="flex items-center gap-2">
				<Button disabled={isSubmitting || !password} size="sm" type="submit">
					{isSubmitting ? labels.preparingSetup : labels.continueButton}
				</Button>
				<Button
					disabled={isSubmitting}
					onClick={resetFlow}
					size="sm"
					type="button"
					variant="ghost"
				>
					{labels.cancel}
				</Button>
			</div>
		</form>
	);
}
