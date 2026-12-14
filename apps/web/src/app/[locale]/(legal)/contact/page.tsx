import { APP_CONFIG } from "@workspace/shared/config";
import { GitHubIcon } from "@workspace/ui/components/icons/brands";
import { ArrowLeft, Mail, Shield } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import { LOCALES } from "@/i18n/locales";
import { buildLocalizedPath } from "@/i18n/routing";
import { getScopedTranslations } from "@/i18n/server";
import {
	buildLegalMetadata,
	generateLegalStaticParams,
} from "../_components/legal-page-helpers";

export const generateStaticParams = generateLegalStaticParams;

export function generateMetadata({
	params,
}: {
	params: Promise<{ locale: string }>;
}) {
	return buildLegalMetadata({ page: "contact", params, path: "/contact" });
}

export default async function ContactPage({
	params,
}: {
	params: Promise<{ locale: string }>;
}) {
	const { locale } = await params;
	if (!hasLocale(LOCALES, locale)) {
		notFound();
	}

	const t = await getScopedTranslations("Legal", locale);
	const { contactEmail } = APP_CONFIG;

	return (
		<div className="space-y-8 text-start">
			<div className="space-y-3">
				<Link
					className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 text-xs font-medium transition-colors"
					href={buildLocalizedPath(locale)}
				>
					<ArrowLeft aria-hidden="true" className="size-3.5 rtl:rotate-180" />
					<span>{t("backHome")}</span>
				</Link>
				<h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
					{t("contact.title")}
				</h1>
				<p className="text-muted-foreground text-base leading-relaxed">
					{t("contact.intro")}
				</p>
			</div>

			<div className="grid gap-4 sm:grid-cols-2">
				<div className="border-border bg-card space-y-3 rounded-xl border p-5">
					<div className="bg-primary/10 text-primary flex size-9 items-center justify-center rounded-lg">
						<Mail aria-hidden="true" className="size-4" />
					</div>
					<h2 className="text-base font-semibold">
						{t("contact.cards.support.title")}
					</h2>
					<p className="text-muted-foreground text-sm leading-relaxed">
						{t("contact.cards.support.description")}
					</p>
					<a
						className="text-primary inline-flex items-center text-sm font-medium underline-offset-4 hover:underline"
						href={`mailto:${contactEmail}`}
					>
						{contactEmail}
					</a>
				</div>

				<div className="border-border bg-card space-y-3 rounded-xl border p-5">
					<div className="bg-primary/10 text-primary flex size-9 items-center justify-center rounded-lg">
						<Shield aria-hidden="true" className="size-4" />
					</div>
					<h2 className="text-base font-semibold">
						{t("contact.cards.privacy.title")}
					</h2>
					<p className="text-muted-foreground text-sm leading-relaxed">
						{t("contact.cards.privacy.description")}
					</p>
					<a
						className="text-primary inline-flex items-center text-sm font-medium underline-offset-4 hover:underline"
						href={`mailto:${contactEmail}?subject=Privacy%20%26%20Security`}
					>
						{t("contact.cards.privacy.action")}
					</a>
				</div>

				{APP_CONFIG.repositoryUrl ? (
					<div className="border-border bg-card space-y-3 rounded-xl border p-5 sm:col-span-2">
						<div className="bg-primary/10 text-primary flex size-9 items-center justify-center rounded-lg">
							<GitHubIcon aria-hidden="true" className="size-4" />
						</div>
						<h2 className="text-base font-semibold">
							{t("contact.cards.repository.title")}
						</h2>
						<p className="text-muted-foreground text-sm leading-relaxed">
							{t("contact.cards.repository.description")}
						</p>
						<a
							className="text-primary inline-flex items-center text-sm font-medium underline-offset-4 hover:underline"
							href={APP_CONFIG.repositoryUrl}
							rel="noopener noreferrer"
							target="_blank"
						>
							{t("contact.cards.repository.action")}
						</a>
					</div>
				) : null}
			</div>
		</div>
	);
}
