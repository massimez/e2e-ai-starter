import { Loader2 } from "lucide-react";
import { getScopedTranslations } from "@/i18n/server";

export default async function DashboardLoading() {
	const t = await getScopedTranslations("Dashboard");

	return (
		<div
			aria-live="polite"
			className="mx-auto flex min-h-[60vh] max-w-6xl items-center justify-center p-6"
			role="status"
		>
			<div className="text-muted-foreground flex items-center gap-2.5 text-sm font-medium">
				<Loader2
					aria-hidden="true"
					className="text-primary h-5 w-5 animate-spin"
				/>
				<span>{t("loading")}</span>
			</div>
		</div>
	);
}
