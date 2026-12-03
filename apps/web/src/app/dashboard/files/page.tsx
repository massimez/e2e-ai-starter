import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { IntlScope } from "@/i18n/intl-scope";
import { getScopedTranslations } from "@/i18n/server";
import { getServerSession } from "@/lib/auth-server";
import { FilesWorkspaceClient } from "./_components/files-workspace-client";

export async function generateMetadata(): Promise<Metadata> {
	const t = await getScopedTranslations("Files.metadata");
	return { description: t("description"), title: t("title") };
}

export default async function DashboardFilesPage() {
	const session = await getServerSession();
	if (!session?.user) {
		redirect("/?auth=signin&callbackUrl=/dashboard/files");
	}

	return (
		<div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
			<IntlScope namespaces={["Files"]}>
				<FilesWorkspaceClient />
			</IntlScope>
		</div>
	);
}
