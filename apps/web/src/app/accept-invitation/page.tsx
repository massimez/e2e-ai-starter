import { Loader2 } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { AppHeader } from "@/components/app-header";
import { ThemeToggle } from "@/components/theme-toggle";
import { IntlScope } from "@/i18n/intl-scope";
import { getScopedTranslations } from "@/i18n/server";
import { AcceptInvitationContent } from "./invitation-content";

export async function generateMetadata(): Promise<Metadata> {
	const t = await getScopedTranslations("Invitation");
	return { robots: { follow: false, index: false }, title: t("title") };
}

export default async function AcceptInvitationPage() {
	const t = await getScopedTranslations("Invitation");

	return (
		<div className="bg-muted/20 flex min-h-screen flex-col">
			<AppHeader actions={<ThemeToggle />} brandHref="/" />
			<main
				className="flex flex-1 items-center justify-center p-6 outline-none"
				id="main-content"
				tabIndex={-1}
			>
				<Suspense
					fallback={
						<div className="flex items-center gap-2 text-sm" role="status">
							<Loader2 aria-hidden="true" className="h-5 w-5 animate-spin" />
							{t("loading")}
						</div>
					}
				>
					<IntlScope namespaces={["Invitation"]}>
						<AcceptInvitationContent />
					</IntlScope>
				</Suspense>
			</main>
		</div>
	);
}
