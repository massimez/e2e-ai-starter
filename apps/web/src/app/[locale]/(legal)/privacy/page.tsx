import { APP_CONFIG } from "@workspace/shared/config";
import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import { LOCALES } from "@/i18n/locales";
import { getScopedTranslations } from "@/i18n/server";
import {
	buildLegalMetadata,
	generateLegalStaticParams,
	LEGAL_EFFECTIVE_DATE,
	LegalArticle,
} from "../_components/legal-page-helpers";

export const generateStaticParams = generateLegalStaticParams;

export function generateMetadata({
	params,
}: {
	params: Promise<{ locale: string }>;
}) {
	return buildLegalMetadata({ page: "privacy", params, path: "/privacy" });
}

const SECTION_KEYS = [
	"controller",
	"dataCollected",
	"legalBases",
	"subprocessors",
	"isolation",
	"retention",
	"rights",
] as const;

export default async function PrivacyPage({
	params,
}: {
	params: Promise<{ locale: string }>;
}) {
	const { locale } = await params;
	if (!hasLocale(LOCALES, locale)) {
		notFound();
	}

	const t = await getScopedTranslations("Legal", locale);

	return (
		<LegalArticle
			backHomeLabel={t("backHome")}
			intro={t("privacy.intro", { appName: APP_CONFIG.name })}
			lastUpdatedLabel={t("lastUpdated", { date: LEGAL_EFFECTIVE_DATE })}
			locale={locale}
			sections={SECTION_KEYS.map((key) => ({
				body: t(`privacy.sections.${key}.body`, {
					contactEmail: APP_CONFIG.contactEmail,
					legalEntityAddress: APP_CONFIG.legalEntityAddress,
					legalEntityName: APP_CONFIG.legalEntityName,
				}),
				heading: t(`privacy.sections.${key}.heading`),
			}))}
			title={t("privacy.title")}
		/>
	);
}
