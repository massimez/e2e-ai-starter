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
		<div className="@container">
			<h1 className="border-b pb-5 text-2xl font-semibold tracking-tight">
				{t("title")}
			</h1>
			<ProfileForm />
			<DeleteAccountSection />
		</div>
	);
}
