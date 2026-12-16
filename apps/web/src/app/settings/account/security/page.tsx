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
		<div className="divide-y [&>section]:rounded-none [&>section]:border-0 [&>section]:border-b [&>section]:bg-transparent [&>section]:shadow-none [&>section>div:first-child]:border-0 [&>section>div:first-child]:bg-transparent [&>section>div:first-child]:px-0 [&>section>div:first-child_button]:min-h-12">
			<h1 className="border-b pb-5 text-2xl font-semibold tracking-tight">
				{t("title")}
			</h1>
			<TwoFactorSection
				initialTwoFactorEnabled={Boolean(session?.user.twoFactorEnabled)}
			/>
			<ActiveSessions initialCurrentSessionId={session?.session.id} />
			<PasswordSection />
		</div>
	);
}
