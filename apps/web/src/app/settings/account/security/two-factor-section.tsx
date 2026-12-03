"use client";

import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import {
	SettingsSection,
	SettingsSectionHeader,
} from "@workspace/ui/components/settings-shell";
import { Check, Copy, KeyRound, ShieldCheck, ShieldOff } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { authClient, useSession } from "@/lib/auth-client";

const NON_DIGIT_REGEX = /\D+/gu;
const WHITESPACE_REGEX = /\s+/gu;

interface EnrollmentState {
	backupCodes: string[];
	secret: string;
	totpURI: string;
}

function isSafeOtpAuthUri(uri: string): boolean {
	try {
		return new URL(uri).protocol === "otpauth:";
	} catch {
		return false;
	}
}

function extractTotpSecret(totpURI: string): string {
	if (!isSafeOtpAuthUri(totpURI)) {
		return "";
	}
	try {
		const parsed = new URL(totpURI);
		return parsed.searchParams.get("secret") ?? "";
	} catch {
		return "";
	}
}

function TwoFactorVerifyPanel({
	copiedKey,
	enrollment,
	isSubmitting,
	onCancel,
	onCodeChange,
	onCopy,
	onSubmit,
	totpCode,
}: {
	copiedKey: string | null;
	enrollment: EnrollmentState;
	isSubmitting: boolean;
	onCancel: () => void;
	onCodeChange: (value: string) => void;
	onCopy: (value: string, successMessage: string, key: string) => void;
	onSubmit: (event: React.FormEvent) => void;
	totpCode: string;
}) {
	const t = useTranslations("AccountSettings.security.twoFactor");
	const tCommon = useTranslations("AccountSettings.common");
	const codeId = useId();
	return (
		<div className="space-y-5 p-5">
			<div className="bg-muted/40 border-border space-y-3 rounded-lg border p-4">
				<div className="flex items-center gap-2 text-sm font-medium">
					<KeyRound className="text-primary size-4" />
					{t("step1Title")}
				</div>
				<p className="text-muted-foreground text-xs leading-relaxed">
					{t("step1Description")}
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
								onCopy(enrollment.secret, t("setupKeyCopied"), "secret")
							}
							size="sm"
							type="button"
							variant="outline"
						>
							{copiedKey === "secret" ? (
								<Check className="me-1.5 size-3.5" />
							) : (
								<Copy className="me-1.5 size-3.5" />
							)}
							{t("copyKey")}
						</Button>
					</div>
				) : null}
				{isSafeOtpAuthUri(enrollment.totpURI) ? (
					<div className="flex flex-wrap items-center gap-2">
						<a
							className="text-primary text-xs font-medium underline underline-offset-4"
							href={enrollment.totpURI}
						>
							{t("openAuthenticatorLink")}
						</a>
						<Button
							onClick={() =>
								onCopy(enrollment.totpURI, t("authenticatorUriCopied"), "uri")
							}
							size="sm"
							type="button"
							variant="ghost"
						>
							{copiedKey === "uri" ? (
								<Check className="me-1.5 size-3.5" />
							) : (
								<Copy className="me-1.5 size-3.5" />
							)}
							{t("copyUri")}
						</Button>
					</div>
				) : null}
			</div>

			<form className="space-y-3" onSubmit={onSubmit}>
				<div className="max-w-xs space-y-2">
					<Label htmlFor={codeId}>{t("step2Label")}</Label>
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
						{isSubmitting ? t("verifying") : t("verifyAndEnable")}
					</Button>
					<Button
						disabled={isSubmitting}
						onClick={onCancel}
						size="sm"
						type="button"
						variant="ghost"
					>
						{tCommon("cancel")}
					</Button>
				</div>
			</form>
		</div>
	);
}

function TwoFactorBackupCodesPanel({
	backupCodes,
	copiedKey,
	onCopy,
	onDone,
}: {
	backupCodes: string[];
	copiedKey: string | null;
	onCopy: (value: string, successMessage: string, key: string) => void;
	onDone: () => void;
}) {
	const t = useTranslations("AccountSettings.security.twoFactor");
	return (
		<div className="space-y-4 p-5">
			<div className="space-y-1">
				<p className="text-sm font-medium">{t("backupCodesTitle")}</p>
				<p className="text-muted-foreground text-xs">
					{t("backupCodesDescription")}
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
							t("backupCodesCopied"),
							"backup-codes"
						)
					}
					size="sm"
					type="button"
					variant="outline"
				>
					{copiedKey === "backup-codes" ? (
						<Check className="me-1.5 size-3.5" />
					) : (
						<Copy className="me-1.5 size-3.5" />
					)}
					{t("copyAllCodes")}
				</Button>
				<Button onClick={onDone} size="sm" type="button">
					{t("savedCodesButton")}
				</Button>
			</div>
		</div>
	);
}

export function TwoFactorSection() {
	const t = useTranslations("AccountSettings.security.twoFactor");
	const tCommon = useTranslations("AccountSettings.common");
	const { data: session, refetch: refreshSession } = useSession();
	const isEnabled = Boolean(
		(session?.user as { twoFactorEnabled?: boolean | null } | undefined)
			?.twoFactorEnabled
	);

	const [panel, setPanel] = useState<
		"idle" | "enable" | "verify" | "disable" | "backupCodes"
	>("idle");
	const [password, setPassword] = useState("");
	const [totpCode, setTotpCode] = useState("");
	const [enrollment, setEnrollment] = useState<EnrollmentState | null>(null);
	const [backupCodes, setBackupCodes] = useState<string[]>([]);
	const [isSubmitting, setIsSubmitting] = useState(false);
	const [copiedKey, setCopiedKey] = useState<string | null>(null);
	const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const passwordId = useId();

	useEffect(
		() => () => {
			if (copyTimerRef.current) {
				clearTimeout(copyTimerRef.current);
			}
		},
		[]
	);

	const copyText = async (
		value: string,
		successMessage: string,
		key: string
	) => {
		try {
			await navigator.clipboard.writeText(value);
			setCopiedKey(key);
			toast.success(successMessage);
			if (copyTimerRef.current) {
				clearTimeout(copyTimerRef.current);
			}
			copyTimerRef.current = setTimeout(() => {
				setCopiedKey((current) => (current === key ? null : current));
			}, 2000);
		} catch {
			toast.error(t("copyError"));
		}
	};

	const resetFlow = () => {
		setPanel("idle");
		setPassword("");
		setTotpCode("");
		setEnrollment(null);
	};

	const handleStartEnrollment = async (event: React.FormEvent) => {
		event.preventDefault();
		if (!password) {
			return;
		}
		setIsSubmitting(true);
		try {
			const result = await authClient.twoFactor.enable({ password });
			if (result.error) {
				toast.error(result.error.message || t("startSetupError"));
				return;
			}
			const { data } = result;
			const totpURI =
				data && "totpURI" in data && typeof data.totpURI === "string"
					? data.totpURI
					: "";
			const codes =
				data && "backupCodes" in data && Array.isArray(data.backupCodes)
					? data.backupCodes
					: [];
			setEnrollment({
				backupCodes: codes,
				secret: extractTotpSecret(totpURI),
				totpURI,
			});
			setBackupCodes(codes);
			setPassword("");
			setPanel("verify");
			toast.info(t("setupStartedInfo"));
		} catch (error) {
			toast.error(
				error instanceof Error ? error.message : t("startSetupError")
			);
		} finally {
			setIsSubmitting(false);
		}
	};

	const handleVerifyEnrollment = async (event: React.FormEvent) => {
		event.preventDefault();
		const cleanedCode = totpCode.replaceAll(WHITESPACE_REGEX, "");
		if (cleanedCode.length !== 6) {
			toast.error(t("codeLengthError"));
			return;
		}
		setIsSubmitting(true);
		try {
			const result = await authClient.twoFactor.verifyTotp({
				code: cleanedCode,
			});
			if (result.error) {
				toast.error(result.error.message || t("invalidCodeError"));
				return;
			}
			await refreshSession();
			setTotpCode("");
			setPanel("backupCodes");
			toast.success(t("enabledSuccess"));
		} catch (error) {
			toast.error(
				error instanceof Error ? error.message : t("verificationFailedError")
			);
		} finally {
			setIsSubmitting(false);
		}
	};

	const handleDisable = async (event: React.FormEvent) => {
		event.preventDefault();
		if (!password) {
			return;
		}
		setIsSubmitting(true);
		try {
			const result = await authClient.twoFactor.disable({ password });
			if (result.error) {
				toast.error(result.error.message || t("disableError"));
				return;
			}
			await refreshSession();
			setBackupCodes([]);
			resetFlow();
			toast.success(t("disabledSuccess"));
		} catch (error) {
			toast.error(error instanceof Error ? error.message : t("disableError"));
		} finally {
			setIsSubmitting(false);
		}
	};

	const handleRegenerateBackupCodes = async () => {
		if (!password) {
			return;
		}
		setIsSubmitting(true);
		try {
			const result = await authClient.twoFactor.generateBackupCodes({
				password,
			});
			if (result.error) {
				toast.error(result.error.message || t("regenerateError"));
				return;
			}
			setBackupCodes(result.data?.backupCodes ?? []);
			setPassword("");
			setPanel("backupCodes");
			toast.success(t("regeneratedSuccess"));
		} catch (error) {
			toast.error(
				error instanceof Error ? error.message : t("regenerateError")
			);
		} finally {
			setIsSubmitting(false);
		}
	};

	return (
		<SettingsSection>
			<SettingsSectionHeader
				action={
					<div className="flex items-center gap-2">
						<Badge variant={isEnabled ? "success" : "secondary"}>
							{isEnabled ? t("enabled") : t("disabled")}
						</Badge>
						{panel === "idle" && !isEnabled ? (
							<Button
								onClick={() => setPanel("enable")}
								size="sm"
								variant="outline"
							>
								<ShieldCheck className="me-1.5 size-4" />
								{t("enableButton")}
							</Button>
						) : null}
						{panel === "idle" && isEnabled ? (
							<Button
								onClick={() => setPanel("disable")}
								size="sm"
								variant="outline"
							>
								<ShieldOff className="me-1.5 size-4" />
								{t("manageButton")}
							</Button>
						) : null}
					</div>
				}
				description={t("description")}
				title={t("title")}
			/>

			{panel === "enable" ? (
				<form className="space-y-4 p-5" onSubmit={handleStartEnrollment}>
					<p className="text-muted-foreground text-sm">
						{t("enableDescription")}
					</p>
					<div className="max-w-sm space-y-2">
						<Label htmlFor={passwordId}>{t("currentPassword")}</Label>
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
						<Button
							disabled={isSubmitting || !password}
							size="sm"
							type="submit"
						>
							{isSubmitting ? t("preparingSetup") : t("continueButton")}
						</Button>
						<Button
							disabled={isSubmitting}
							onClick={resetFlow}
							size="sm"
							type="button"
							variant="ghost"
						>
							{tCommon("cancel")}
						</Button>
					</div>
				</form>
			) : null}

			{panel === "verify" && enrollment ? (
				<TwoFactorVerifyPanel
					copiedKey={copiedKey}
					enrollment={enrollment}
					isSubmitting={isSubmitting}
					onCancel={resetFlow}
					onCodeChange={setTotpCode}
					onCopy={(value, successMessage, key) =>
						void copyText(value, successMessage, key)
					}
					onSubmit={handleVerifyEnrollment}
					totpCode={totpCode}
				/>
			) : null}

			{panel === "backupCodes" && backupCodes.length > 0 ? (
				<TwoFactorBackupCodesPanel
					backupCodes={backupCodes}
					copiedKey={copiedKey}
					onCopy={(value, successMessage, key) =>
						void copyText(value, successMessage, key)
					}
					onDone={resetFlow}
				/>
			) : null}

			{panel === "disable" ? (
				<form className="space-y-4 p-5" onSubmit={handleDisable}>
					<p className="text-muted-foreground text-sm">
						{t("disableDescription")}
					</p>
					<div className="max-w-sm space-y-2">
						<Label htmlFor={passwordId}>{t("currentPassword")}</Label>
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
							{t("regenerateCodesButton")}
						</Button>
						<Button
							disabled={isSubmitting || !password}
							size="sm"
							type="submit"
							variant="destructive"
						>
							{isSubmitting ? t("disabling") : t("disableButton")}
						</Button>
						<Button
							disabled={isSubmitting}
							onClick={resetFlow}
							size="sm"
							type="button"
							variant="ghost"
						>
							{tCommon("cancel")}
						</Button>
					</div>
				</form>
			) : null}
		</SettingsSection>
	);
}
