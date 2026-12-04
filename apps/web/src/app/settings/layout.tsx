import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { SiteHeader } from "@/components/site-header";
import { getScopedTranslations } from "@/i18n/server";
import { getServerSession } from "@/lib/auth-server";

export async function generateMetadata(): Promise<Metadata> {
	const t = await getScopedTranslations("AccountSettings.overview.settings");
	return {
		title: t("metadataTitle"),
		robots: { index: false, follow: false },
	};
}

export default async function SettingsLayout({
	children,
}: {
	children: ReactNode;
}) {
	if (!(await getServerSession())) {
		redirect("/?auth=signin&callbackUrl=/settings");
	}
	return (
		<>
			<SiteHeader />
			<main className="outline-none" id="main-content" tabIndex={-1}>
				{children}
			</main>
		</>
	);
}
