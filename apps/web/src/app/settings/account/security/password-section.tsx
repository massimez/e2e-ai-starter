"use client";

import { Button } from "@workspace/ui/components/button";
import {
	SettingsSection,
	SettingsSectionHeader,
} from "@workspace/ui/components/settings-shell";
import { useTranslations } from "next-intl";
import { useAuthModal } from "@/providers/auth-provider";

export function PasswordSection() {
	const t = useTranslations("AccountSettings.security.password");
	const { openPasswordReset } = useAuthModal();
	return (
		<SettingsSection>
			<SettingsSectionHeader
				action={
					<Button onClick={openPasswordReset} size="sm" variant="outline">
						{t("resetButton")}
					</Button>
				}
				description={t("description")}
				title={t("title")}
			/>
		</SettingsSection>
	);
}
