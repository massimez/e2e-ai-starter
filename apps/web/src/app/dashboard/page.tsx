import { DashboardTile } from "@workspace/web-core/components/dashboard-tile";
import {
	AlertTriangle,
	ArrowRight,
	Bell,
	Building2,
	FolderOpen,
	ShieldCheck,
	Sparkles,
	Users,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getScopedTranslations } from "@/i18n/server";
import { getServerSession } from "@/lib/auth-server";

export async function generateMetadata(): Promise<Metadata> {
	const t = await getScopedTranslations("Dashboard.metadata");
	return { description: t("description"), title: t("title") };
}

export default async function DashboardPage() {
	const session = await getServerSession();
	if (!session?.user) {
		redirect("/?auth=signin&callbackUrl=/dashboard");
	}

	const t = await getScopedTranslations("Dashboard.overview");

	return (
		<div className="mx-auto max-w-6xl space-y-8 p-6 sm:p-10">
			<div className="space-y-1.5">
				<h1 className="text-foreground text-2xl font-bold tracking-tight sm:text-3xl">
					{session.user.name
						? t("welcome", { name: session.user.name })
						: t("welcomeFallback")}
				</h1>
				<p className="text-muted-foreground text-sm">{t("description")}</p>
			</div>

			<section className="space-y-4">
				<div className="flex items-center justify-between">
					<h2 className="text-foreground text-lg font-semibold tracking-tight">
						{t("hubTitle")}
					</h2>
					<Link
						className="text-primary flex items-center gap-1 text-xs font-medium hover:underline"
						href="/settings/workspace"
					>
						{t("viewAllSettings")}{" "}
						<ArrowRight aria-hidden="true" className="h-3 w-3 rtl:rotate-180" />
					</Link>
				</div>

				<div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
					<DashboardTile
						description={t("tiles.ai.description")}
						href="/dashboard/ai"
						icon={Sparkles}
						title={t("tiles.ai.title")}
					/>
					<DashboardTile
						description={t("tiles.files.description")}
						href="/dashboard/files"
						icon={FolderOpen}
						title={t("tiles.files.title")}
					/>
					<DashboardTile
						description={t("tiles.general.description")}
						href="/settings/workspace/general"
						icon={Building2}
						title={t("tiles.general.title")}
					/>
					<DashboardTile
						description={t("tiles.members.description")}
						href="/settings/workspace/members"
						icon={Users}
						title={t("tiles.members.title")}
					/>
					<DashboardTile
						description={t("tiles.roles.description")}
						href="/settings/workspace/roles"
						icon={ShieldCheck}
						title={t("tiles.roles.title")}
					/>
					<DashboardTile
						description={t("tiles.notifications.description")}
						href="/settings/workspace/notifications"
						icon={Bell}
						title={t("tiles.notifications.title")}
					/>
					<DashboardTile
						description={t("tiles.advanced.description")}
						href="/settings/workspace/advanced"
						icon={AlertTriangle}
						title={t("tiles.advanced.title")}
					/>
				</div>
			</section>
		</div>
	);
}
