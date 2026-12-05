import { SettingsPage } from "@workspace/ui/components/settings-shell";
import { ShieldCheck, UserRound } from "lucide-react";
import { getScopedTranslations } from "@/i18n/server";
import { DashboardTile } from "../../dashboard/_components/dashboard-tile";

export default async function AccountSettingsPage() {
	const t = await getScopedTranslations("AccountSettings.overview.account");

	return (
		<SettingsPage description={t("description")} title={t("title")}>
			<div className="grid gap-5 md:grid-cols-2">
				<DashboardTile
					description={t("profileDescription")}
					href="/settings/account/profile"
					icon={UserRound}
					title={t("profileTitle")}
				/>
				<DashboardTile
					description={t("securityDescription")}
					href="/settings/account/security"
					icon={ShieldCheck}
					title={t("securityTitle")}
				/>
			</div>
		</SettingsPage>
	);
}
