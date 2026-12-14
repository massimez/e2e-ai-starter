import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { IntlScope } from "@/i18n/intl-scope";
import { LOCALES } from "@/i18n/locales";

export default async function LegalLayout({
	children,
	params,
}: {
	children: React.ReactNode;
	params: Promise<{ locale: string }>;
}) {
	const { locale } = await params;
	if (!hasLocale(LOCALES, locale)) {
		notFound();
	}

	return (
		<IntlScope locale={locale} namespaces={["Legal"]}>
			<div className="bg-background text-foreground flex min-h-screen flex-col">
				<SiteHeader />
				<main
					className="mx-auto w-full max-w-3xl flex-1 px-4 py-12 sm:px-6 sm:py-16"
					id="main-content"
				>
					{children}
				</main>
				<SiteFooter />
			</div>
		</IntlScope>
	);
}
