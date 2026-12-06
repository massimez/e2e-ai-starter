import { DashboardTile } from "@workspace/web-core/components/dashboard-tile";
import {
	AlertTriangle,
	Bell,
	Building2,
	CreditCard,
	ShieldCheck,
	Users,
} from "lucide-react";
import { getScopedTranslations } from "@/i18n/server";

const SETTINGS_CATEGORIES = [
	{
		href: "/settings/workspace/general",
		icon: Building2,
		key: "general",
	},
	{
		href: "/settings/workspace/members",
		icon: Users,
		key: "members",
	},
	{
		href: "/settings/workspace/roles",
		icon: ShieldCheck,
		key: "roles",
	},
	{
		href: "/settings/workspace/notifications",
		icon: Bell,
		key: "notifications",
	},
	{
		href: "/settings/workspace/billing",
		icon: CreditCard,
		key: "billing",
	},
	{
		href: "/settings/workspace/advanced",
		icon: AlertTriangle,
		key: "advanced",
	},
] as const;

export default async function SettingsIndexPage() {
	const t = await getScopedTranslations("WorkspaceSettings.overview");

	return (
		<div className="space-y-6">
			<header>
				<h1 className="text-foreground text-xl font-semibold tracking-tight sm:text-2xl">
					{t("title")}
				</h1>
				<p className="text-muted-foreground mt-1 text-sm leading-relaxed">
					{t("description")}
				</p>
			</header>

			{/* Category Cards Grid */}
			<div className="grid grid-cols-1 gap-5 md:grid-cols-2">
				{SETTINGS_CATEGORIES.map((cat) => (
					<DashboardTile
						badge={t(`categories.${cat.key}.badge`)}
						description={t(`categories.${cat.key}.description`)}
						href={cat.href}
						icon={cat.icon}
						key={cat.key}
						title={t(`categories.${cat.key}.title`)}
					/>
				))}
			</div>
		</div>
	);
}
