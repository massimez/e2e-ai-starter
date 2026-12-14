import { APP_CONFIG } from "@workspace/shared/config";
import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import type { ReactNode } from "react";
import { type AppLocale, DEFAULT_LOCALE, LOCALES } from "@/i18n/locales";
import { buildLocalizedPath } from "@/i18n/routing";
import { getScopedTranslations } from "@/i18n/server";

export const LEGAL_EFFECTIVE_DATE = "2026-12-14";

export function generateLegalStaticParams() {
	return LOCALES.map((locale) => ({ locale }));
}

export async function buildLegalMetadata({
	page,
	params,
	path,
}: {
	page: "terms" | "privacy" | "cookies" | "contact";
	params: Promise<{ locale: string }>;
	path: `/${string}`;
}): Promise<Metadata> {
	const { locale } = await params;
	if (!hasLocale(LOCALES, locale)) {
		notFound();
	}

	const t = await getScopedTranslations("Legal", locale);
	const title = t(`${page}.title`);
	const description = t(`${page}.description`, { appName: APP_CONFIG.name });
	const canonical = buildLocalizedPath(locale, path);
	const languages = Object.fromEntries([
		...LOCALES.map((item) => [item, buildLocalizedPath(item, path)]),
		["x-default", buildLocalizedPath(DEFAULT_LOCALE, path)],
	]);

	return {
		alternates: { canonical, languages },
		description,
		openGraph: {
			description,
			siteName: APP_CONFIG.name,
			title,
			type: "website",
			url: canonical,
		},
		title,
	};
}

export function LegalArticle({
	backHomeLabel,
	children,
	intro,
	lastUpdatedLabel,
	locale,
	sections,
	title,
}: {
	backHomeLabel: string;
	children?: ReactNode;
	intro: string;
	lastUpdatedLabel?: string;
	locale: AppLocale;
	sections: ReadonlyArray<{ body: string; heading: string }>;
	title: string;
}) {
	return (
		<article className="space-y-8 text-start">
			<div className="space-y-3">
				<Link
					className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 text-xs font-medium transition-colors"
					href={buildLocalizedPath(locale)}
				>
					<ArrowLeft aria-hidden="true" className="size-3.5 rtl:rotate-180" />
					<span>{backHomeLabel}</span>
				</Link>
				<h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
					{title}
				</h1>
				{lastUpdatedLabel ? (
					<p className="text-muted-foreground font-mono text-xs">
						{lastUpdatedLabel}
					</p>
				) : null}
				<p className="text-muted-foreground text-base leading-relaxed">
					{intro}
				</p>
			</div>

			{children}

			<div className="divide-border/60 divide-y">
				{sections.map((section) => (
					<section className="space-y-2 py-6 first:pt-2" key={section.heading}>
						<h2 className="text-lg font-semibold tracking-tight">
							{section.heading}
						</h2>
						<p className="text-muted-foreground text-sm leading-relaxed">
							{section.body}
						</p>
					</section>
				))}
			</div>
		</article>
	);
}
