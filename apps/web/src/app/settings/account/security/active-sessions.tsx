"use client";

import { ActiveSessionsSettingsSection } from "@workspace/web-core/components/active-sessions-settings";
import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";
import { toast } from "sonner";
import { authClient, useSession } from "@/lib/auth-client";
import { useAuthModal } from "@/providers/auth-provider";

export function ActiveSessions({
	initialCurrentSessionId,
}: {
	initialCurrentSessionId?: string;
}) {
	const locale = useLocale();
	const t = useTranslations("AccountSettings.security.sessions");
	const tCommon = useTranslations("AccountSettings.common");
	const { openSignIn } = useAuthModal();

	const labels = useMemo(
		() => ({
			cancel: tCommon("cancel"),
			currentSession: t("currentSession"),
			description: t("description"),
			empty: t("empty"),
			formatDevice: (browser: string, os: string) =>
				t("deviceOnOs", { browser, os }),
			formatIpAddress: (ip: string) => t("ipAddress", { ip }),
			formatSignedInAt: (date: string, timeElement: React.ReactNode) =>
				t.rich("signedInAt", {
					date,
					time: () => timeElement,
				}),
			formatSignOutSessionAria: (device: string, date: string) =>
				t("signOutSessionAria", { date, device }),
			formatSignOutSessionDescription: (device: string) =>
				t("signOutSessionDescription", { device }),
			loadError: t("loadError"),
			loading: t("loading"),
			otherSessionsSignedOut: t("otherSessionsSignedOut"),
			processing: tCommon("processing"),
			sessionSignedOut: t("sessionSignedOut"),
			signInAgain: t("signInAgain"),
			signInRequired: t("signInRequired"),
			signOut: t("signOut"),
			signOutError: t("signOutError"),
			signOutOthers: t("signOutOthers"),
			signOutOthersDescription: t("signOutOthersDescription"),
			signOutOthersTitle: t("signOutOthersTitle"),
			signOutSessionTitle: t("signOutSessionTitle"),
			title: t("title"),
			tryAgain: tCommon("tryAgain"),
			unknownDevice: t("unknownDevice"),
		}),
		[t, tCommon]
	);

	return (
		<ActiveSessionsSettingsSection
			authClient={authClient}
			initialCurrentSessionId={initialCurrentSessionId}
			labels={labels}
			locale={locale}
			onReauthRequired={(refreshSession) => {
				openSignIn({
					onSuccess: async () => {
						await refreshSession();
					},
					socialRedirectTo: "/settings/account/security",
				});
			}}
			toast={toast}
			useSession={useSession}
		/>
	);
}
