"use client";

import { TwoFactorSettingsSection } from "@workspace/web-core/components/two-factor-settings";
import { useTranslations } from "next-intl";
import { useMemo } from "react";
import { toast } from "sonner";
import { authClient, useSession } from "@/lib/auth-client";

export function TwoFactorSection({
	initialTwoFactorEnabled,
}: {
	initialTwoFactorEnabled?: boolean;
}) {
	const t = useTranslations("AccountSettings.security.twoFactor");
	const tCommon = useTranslations("AccountSettings.common");

	const labels = useMemo(
		() => ({
			authenticatorUriCopied: t("authenticatorUriCopied"),
			backupCodesCopied: t("backupCodesCopied"),
			backupCodesDescription: t("backupCodesDescription"),
			backupCodesTitle: t("backupCodesTitle"),
			cancel: tCommon("cancel"),
			codeLengthError: t("codeLengthError"),
			continueButton: t("continueButton"),
			copyAllCodes: t("copyAllCodes"),
			copyError: t("copyError"),
			copyKey: t("copyKey"),
			copyUri: t("copyUri"),
			currentPassword: t("currentPassword"),
			description: t("description"),
			disableButton: t("disableButton"),
			disableDescription: t("disableDescription"),
			disabled: t("disabled"),
			disabledSuccess: t("disabledSuccess"),
			disableError: t("disableError"),
			disabling: t("disabling"),
			enableButton: t("enableButton"),
			enabled: t("enabled"),
			enableDescription: t("enableDescription"),
			enabledSuccess: t("enabledSuccess"),
			invalidCodeError: t("invalidCodeError"),
			manageButton: t("manageButton"),
			openAuthenticatorLink: t("openAuthenticatorLink"),
			preparingSetup: t("preparingSetup"),
			regenerateCodesButton: t("regenerateCodesButton"),
			regeneratedSuccess: t("regeneratedSuccess"),
			regenerateError: t("regenerateError"),
			savedCodesButton: t("savedCodesButton"),
			setupKeyCopied: t("setupKeyCopied"),
			setupStartedInfo: t("setupStartedInfo"),
			startSetupError: t("startSetupError"),
			step1Description: t("step1Description"),
			step1Title: t("step1Title"),
			step2Label: t("step2Label"),
			title: t("title"),
			verificationFailedError: t("verificationFailedError"),
			verifyAndEnable: t("verifyAndEnable"),
			verifying: t("verifying"),
		}),
		[t, tCommon]
	);

	return (
		<TwoFactorSettingsSection
			authClient={authClient}
			initialTwoFactorEnabled={initialTwoFactorEnabled}
			labels={labels}
			toast={toast}
			useSession={useSession}
		/>
	);
}
