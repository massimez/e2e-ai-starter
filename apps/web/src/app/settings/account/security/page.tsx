import { SettingsPage } from "@workspace/ui/components/settings-shell";
import type { Metadata } from "next";
import { getScopedTranslations } from "@/i18n/server";
import { getServerSession } from "@/lib/auth-server";
import { ActiveSessions } from "./active-sessions";
import { PasswordSection } from "./password-section";
import { TwoFactorSection } from "./two-factor-section";

export async function generateMetadata(): Promise<Metadata> {
	const t = await getScopedTranslations("AccountSettings.security");
	return { title: t("metadataTitle") };
}

export default async function SecuritySettingsPage() {
	const [t, session] = await Promise.all([
		getScopedTranslations("AccountSettings.security"),
		getServerSession(),
	]);

	return (
		<SettingsPage description={t("description")} title={t("title")}>
			<TwoFactorSection
				initialTwoFactorEnabled={Boolean(session?.user.twoFactorEnabled)}
			/>
			<ActiveSessions initialCurrentSessionId={session?.session.id} />
			<PasswordSection />
		</SettingsPage>
	);
}
