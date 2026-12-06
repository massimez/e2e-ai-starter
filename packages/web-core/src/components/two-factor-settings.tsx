"use client";

import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import {
	SettingsSection,
	SettingsSectionHeader,
} from "@workspace/ui/components/settings-shell";
import { ShieldCheck, ShieldOff } from "lucide-react";
import {
	type FormEvent,
	useEffect,
	useId,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	DEFAULT_TWO_FACTOR_LABELS,
	DisableTwoFactorForm,
	EnableTwoFactorForm,
	type EnrollmentState,
	extractTotpSecret,
	TwoFactorBackupCodesPanel,
	type TwoFactorLabels,
	TwoFactorVerifyPanel,
} from "./two-factor-panels";

export type { TwoFactorLabels } from "./two-factor-panels";

const WHITESPACE_REGEX = /\s+/gu;

type TwoFactorPanel = "backupCodes" | "disable" | "enable" | "idle" | "verify";

export interface TwoFactorClientLike {
	twoFactor: {
		disable: (input: { password: string }) => Promise<{
			error: { message?: string } | null;
		}>;
		enable: (input: { password: string }) => Promise<{
			data: unknown;
			error: { message?: string } | null;
		}>;
		generateBackupCodes: (input: { password: string }) => Promise<{
			data: { backupCodes?: string[] } | null;
			error: { message?: string } | null;
		}>;
		verifyTotp: (input: { code: string }) => Promise<{
			error: { message?: string } | null;
		}>;
	};
}

export interface TwoFactorUseSessionResult {
	data: {
		user?: {
			twoFactorEnabled?: boolean | null;
		} | null;
	} | null;
	isPending: boolean;
	refetch: () => Promise<unknown>;
}

export interface TwoFactorSettingsProps {
	authClient: TwoFactorClientLike;
	initialTwoFactorEnabled?: boolean;
	labels?: Partial<TwoFactorLabels>;
	toast: {
		error: (message: string) => void;
		info: (message: string) => void;
		success: (message: string) => void;
	};
	useSession: () => TwoFactorUseSessionResult;
}

function useTwoFactorClipboard(
	toast: TwoFactorSettingsProps["toast"],
	copyError: string
) {
	const [copiedKey, setCopiedKey] = useState<string | null>(null);
	const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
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
			toast.error(copyError);
		}
	};

	return { copiedKey, copyText };
}

function createTwoFactorEnrollmentActions({
	authClient,
	labels,
	password,
	refreshSession,
	setBackupCodes,
	setEnrollment,
	setIsSubmitting,
	setPanel,
	setPassword,
	setTotpCode,
	toast,
	totpCode,
}: {
	authClient: TwoFactorClientLike;
	labels: TwoFactorLabels;
	password: string;
	refreshSession: () => Promise<unknown>;
	setBackupCodes: React.Dispatch<React.SetStateAction<string[]>>;
	setEnrollment: React.Dispatch<React.SetStateAction<EnrollmentState | null>>;
	setIsSubmitting: React.Dispatch<React.SetStateAction<boolean>>;
	setPanel: React.Dispatch<React.SetStateAction<TwoFactorPanel>>;
	setPassword: React.Dispatch<React.SetStateAction<string>>;
	setTotpCode: React.Dispatch<React.SetStateAction<string>>;
	toast: TwoFactorSettingsProps["toast"];
	totpCode: string;
}) {
	const handleStartEnrollment = async (event: FormEvent) => {
		event.preventDefault();
		if (!password) {
			return;
		}
		setIsSubmitting(true);
		try {
			const result = await authClient.twoFactor.enable({ password });
			if (result.error) {
				toast.error(result.error.message || labels.startSetupError);
				return;
			}
			const { data } = result;
			const totpURI =
				data &&
				typeof data === "object" &&
				"totpURI" in data &&
				typeof data.totpURI === "string"
					? data.totpURI
					: "";
			const codes =
				data &&
				typeof data === "object" &&
				"backupCodes" in data &&
				Array.isArray(data.backupCodes)
					? (data.backupCodes as string[])
					: [];
			setEnrollment({
				backupCodes: codes,
				secret: extractTotpSecret(totpURI),
				totpURI,
			});
			setBackupCodes(codes);
			setPassword("");
			setPanel("verify");
			toast.info(labels.setupStartedInfo);
		} catch (error) {
			toast.error(
				error instanceof Error ? error.message : labels.startSetupError
			);
		} finally {
			setIsSubmitting(false);
		}
	};

	const handleVerifyEnrollment = async (event: FormEvent) => {
		event.preventDefault();
		const cleanedCode = totpCode.replaceAll(WHITESPACE_REGEX, "");
		if (cleanedCode.length !== 6) {
			toast.error(labels.codeLengthError);
			return;
		}
		setIsSubmitting(true);
		try {
			const result = await authClient.twoFactor.verifyTotp({
				code: cleanedCode,
			});
			if (result.error) {
				toast.error(result.error.message || labels.invalidCodeError);
				return;
			}
			await refreshSession();
			setTotpCode("");
			setPanel("backupCodes");
			toast.success(labels.enabledSuccess);
		} catch (error) {
			toast.error(
				error instanceof Error ? error.message : labels.verificationFailedError
			);
		} finally {
			setIsSubmitting(false);
		}
	};

	return { handleStartEnrollment, handleVerifyEnrollment };
}

function createTwoFactorManagementActions({
	authClient,
	labels,
	password,
	refreshSession,
	resetFlow,
	setBackupCodes,
	setIsSubmitting,
	setPanel,
	setPassword,
	toast,
}: {
	authClient: TwoFactorClientLike;
	labels: TwoFactorLabels;
	password: string;
	refreshSession: () => Promise<unknown>;
	resetFlow: () => void;
	setBackupCodes: React.Dispatch<React.SetStateAction<string[]>>;
	setIsSubmitting: React.Dispatch<React.SetStateAction<boolean>>;
	setPanel: React.Dispatch<React.SetStateAction<TwoFactorPanel>>;
	setPassword: React.Dispatch<React.SetStateAction<string>>;
	toast: TwoFactorSettingsProps["toast"];
}) {
	const handleDisable = async (event: FormEvent) => {
		event.preventDefault();
		if (!password) {
			return;
		}
		setIsSubmitting(true);
		try {
			const result = await authClient.twoFactor.disable({ password });
			if (result.error) {
				toast.error(result.error.message || labels.disableError);
				return;
			}
			await refreshSession();
			setBackupCodes([]);
			resetFlow();
			toast.success(labels.disabledSuccess);
		} catch (error) {
			toast.error(error instanceof Error ? error.message : labels.disableError);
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
				toast.error(result.error.message || labels.regenerateError);
				return;
			}
			setBackupCodes(result.data?.backupCodes ?? []);
			setPassword("");
			setPanel("backupCodes");
			toast.success(labels.regeneratedSuccess);
		} catch (error) {
			toast.error(
				error instanceof Error ? error.message : labels.regenerateError
			);
		} finally {
			setIsSubmitting(false);
		}
	};

	return { handleDisable, handleRegenerateBackupCodes };
}

function TwoFactorHeaderAction({
	isEnabled,
	labels,
	onOpenPanel,
	panel,
}: {
	isEnabled: boolean;
	labels: TwoFactorLabels;
	onOpenPanel: (panel: "disable" | "enable") => void;
	panel: TwoFactorPanel;
}) {
	return (
		<div className="flex items-center gap-2">
			<Badge variant={isEnabled ? "success" : "secondary"}>
				{isEnabled ? labels.enabled : labels.disabled}
			</Badge>
			{panel === "idle" && !isEnabled ? (
				<Button
					onClick={() => onOpenPanel("enable")}
					size="sm"
					variant="outline"
				>
					<ShieldCheck aria-hidden="true" className="me-1.5 size-4" />
					{labels.enableButton}
				</Button>
			) : null}
			{panel === "idle" && isEnabled ? (
				<Button
					onClick={() => onOpenPanel("disable")}
					size="sm"
					variant="outline"
				>
					<ShieldOff aria-hidden="true" className="me-1.5 size-4" />
					{labels.manageButton}
				</Button>
			) : null}
		</div>
	);
}

export function TwoFactorSettingsSection({
	authClient,
	initialTwoFactorEnabled,
	labels: labelsOverride,
	toast,
	useSession,
}: TwoFactorSettingsProps) {
	const labels = useMemo(
		() => ({ ...DEFAULT_TWO_FACTOR_LABELS, ...labelsOverride }),
		[labelsOverride]
	);
	const { data: session, isPending, refetch: refreshSession } = useSession();
	const hasResolvedStatus =
		session?.user !== undefined || initialTwoFactorEnabled !== undefined;
	const isEnabled =
		session?.user === undefined
			? Boolean(initialTwoFactorEnabled)
			: Boolean(session.user?.twoFactorEnabled);

	const [panel, setPanel] = useState<TwoFactorPanel>("idle");
	const [password, setPassword] = useState("");
	const [totpCode, setTotpCode] = useState("");
	const [enrollment, setEnrollment] = useState<EnrollmentState | null>(null);
	const [backupCodes, setBackupCodes] = useState<string[]>([]);
	const [isSubmitting, setIsSubmitting] = useState(false);

	const passwordId = useId();
	const { copiedKey, copyText } = useTwoFactorClipboard(
		toast,
		labels.copyError
	);
	const resetFlow = () => {
		setPanel("idle");
		setPassword("");
		setTotpCode("");
		setEnrollment(null);
	};

	const { handleStartEnrollment, handleVerifyEnrollment } =
		createTwoFactorEnrollmentActions({
			authClient,
			labels,
			password,
			refreshSession,
			setBackupCodes,
			setEnrollment,
			setIsSubmitting,
			setPanel,
			setPassword,
			setTotpCode,
			toast,
			totpCode,
		});
	const { handleDisable, handleRegenerateBackupCodes } =
		createTwoFactorManagementActions({
			authClient,
			labels,
			password,
			refreshSession,
			resetFlow,
			setBackupCodes,
			setIsSubmitting,
			setPanel,
			setPassword,
			toast,
		});

	return (
		<SettingsSection>
			<SettingsSectionHeader
				action={
					hasResolvedStatus || !isPending ? (
						<TwoFactorHeaderAction
							isEnabled={isEnabled}
							labels={labels}
							onOpenPanel={setPanel}
							panel={panel}
						/>
					) : null
				}
				description={labels.description}
				title={labels.title}
			/>
			{panel === "enable" ? (
				<EnableTwoFactorForm
					handleStartEnrollment={handleStartEnrollment}
					isSubmitting={isSubmitting}
					labels={labels}
					password={password}
					passwordId={passwordId}
					resetFlow={resetFlow}
					setPassword={setPassword}
				/>
			) : null}
			{panel === "verify" && enrollment ? (
				<TwoFactorVerifyPanel
					copiedKey={copiedKey}
					enrollment={enrollment}
					isSubmitting={isSubmitting}
					labels={labels}
					onCancel={resetFlow}
					onCodeChange={setTotpCode}
					onCopy={(value, msg, key) => void copyText(value, msg, key)}
					onSubmit={handleVerifyEnrollment}
					totpCode={totpCode}
				/>
			) : null}
			{panel === "backupCodes" && backupCodes.length > 0 ? (
				<TwoFactorBackupCodesPanel
					backupCodes={backupCodes}
					copiedKey={copiedKey}
					labels={labels}
					onCopy={(value, msg, key) => void copyText(value, msg, key)}
					onDone={resetFlow}
				/>
			) : null}
			{panel === "disable" ? (
				<DisableTwoFactorForm
					handleDisable={handleDisable}
					handleRegenerateBackupCodes={handleRegenerateBackupCodes}
					isSubmitting={isSubmitting}
					labels={labels}
					password={password}
					passwordId={passwordId}
					resetFlow={resetFlow}
					setPassword={setPassword}
				/>
			) : null}
		</SettingsSection>
	);
}
