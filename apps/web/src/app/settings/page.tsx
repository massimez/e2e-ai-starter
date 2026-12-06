import { SettingsPage } from "@workspace/ui/components/settings-shell";
import { DashboardTile } from "@workspace/web-core/components/dashboard-tile";
import { Building, UserRound } from "lucide-react";
import { getScopedTranslations } from "@/i18n/server";

export default async function SettingsIndexPage() {
	const t = await getScopedTranslations("AccountSettings.overview.settings");

	return (
		<div className="mx-auto w-full max-w-6xl space-y-7 px-4 py-8 sm:px-6 sm:py-10">
			<SettingsPage description={t("description")} title={t("title")}>
				<div className="grid gap-5 md:grid-cols-2">
					<DashboardTile
						description={t("accountDescription")}
						href="/settings/account"
						icon={UserRound}
						title={t("accountTitle")}
					/>
					<DashboardTile
						description={t("workspaceDescription")}
						href="/settings/workspace"
						icon={Building}
						title={t("workspaceTitle")}
					/>
				</div>
			</SettingsPage>
		</div>
	);
}
