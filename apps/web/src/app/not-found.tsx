import { Button } from "@workspace/ui/components/button";
import { FileQuestion, Home } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { buildLocalizedPath } from "@/i18n/routing";

export async function generateMetadata(): Promise<Metadata> {
	const t = await getTranslations("Shell.notFound");
	return { description: t("description"), title: t("title") };
}

export default async function NotFoundPage() {
	const [locale, t] = await Promise.all([
		getLocale(),
		getTranslations("Shell"),
	]);

	return (
		<div className="bg-background text-foreground flex min-h-screen flex-col">
			<SiteHeader />
			<main
				className="flex flex-1 flex-col items-center justify-center p-6 text-center outline-none"
				id="main-content"
				tabIndex={-1}
			>
				<div className="bg-muted text-muted-foreground mb-4 flex h-16 w-16 items-center justify-center rounded-2xl">
					<FileQuestion aria-hidden="true" className="text-primary h-9 w-9" />
				</div>
				<span className="text-muted-foreground text-sm font-bold tracking-widest uppercase">
					{t("notFound.eyebrow")}
				</span>
				<h1 className="mt-2 mb-3 text-3xl font-extrabold tracking-tight sm:text-4xl">
					{t("notFound.title")}
				</h1>
				<p className="text-muted-foreground mb-8 max-w-md text-sm sm:text-base">
					{t("notFound.description")}
				</p>
				<Button asChild className="gap-2" size="lg">
					<Link href={buildLocalizedPath(locale)}>
						<Home aria-hidden="true" className="h-4 w-4" />
						{t("notFound.returnHome")}
					</Link>
				</Button>
			</main>
			<SiteFooter />
		</div>
	);
}
