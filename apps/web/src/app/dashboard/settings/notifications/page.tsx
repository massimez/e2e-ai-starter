"use client";

import {
	SettingsPage,
	SettingsSection,
	SettingsSectionContent,
	SettingsSectionHeader,
} from "@workspace/ui/components/settings-shell";
import { useTranslations } from "next-intl";
import { useNotificationPreferences } from "@/lib/notification-hooks";
import { PreferenceMatrixContent } from "./_components/preference-matrix-content";
import { PushSettingsSection } from "./_components/push-settings-section";

export default function NotificationSettingsPage() {
	const t = useTranslations("WorkspaceSettings.notifications");
	const tHookToasts = useTranslations(
		"WorkspaceSettings.hookToasts.notifications"
	);
	const {
		error,
		isError,
		isLoading,
		pendingKeys,
		preferences,
		togglePreference,
	} = useNotificationPreferences({
		messages: {
			updateError: tHookToasts("updateError"),
		},
	});

	return (
		<SettingsPage description={t("description")} title={t("title")}>
			<PushSettingsSection />

			<SettingsSection>
				<SettingsSectionHeader
					description={t("preferences.description")}
					title={t("preferences.title")}
				/>
				<SettingsSectionContent>
					<PreferenceMatrixContent
						error={error}
						isError={isError}
						isLoading={isLoading}
						onToggle={togglePreference}
						pendingKeys={pendingKeys}
						preferences={preferences}
					/>
				</SettingsSectionContent>
			</SettingsSection>
		</SettingsPage>
	);
}
