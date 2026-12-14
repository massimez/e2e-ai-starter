import { SettingsPage } from "@workspace/ui/components/settings-shell";
import type { Metadata } from "next";
import { getScopedTranslations } from "@/i18n/server";
import { DeleteAccountSection } from "./delete-account-section";
import { ProfileForm } from "./profile-form";

export async function generateMetadata(): Promise<Metadata> {
	const t = await getScopedTranslations("AccountSettings.profile");
	return { title: t("metadataTitle") };
}

export default async function ProfilePage() {
	const t = await getScopedTranslations("AccountSettings.profile");

	return (
		<SettingsPage description={t("description")} title={t("title")}>
			<ProfileForm />
			<DeleteAccountSection />
		</SettingsPage>
	);
}
