import { APP_CONFIG } from "@workspace/shared/config";
import { ArrowRight, Plus } from "lucide-react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { AgentSetupViewer } from "@/app/_components/agent-setup-viewer";
import { BuiltInShowcase } from "@/app/_components/built-in-showcase";
import { HeroPillCta } from "@/app/_components/hero-pill-cta";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { publicWebEnv } from "@/env";
import { IntlScope } from "@/i18n/intl-scope";
import { type AppLocale, DEFAULT_LOCALE, LOCALES } from "@/i18n/locales";
import { buildLocalizedPath } from "@/i18n/routing";
import { getScopedTranslations } from "@/i18n/server";

const OPEN_GRAPH_LOCALES = {
	ar: "ar_AR",
	en: "en_US",
	fr: "fr_FR",
} satisfies Record<AppLocale, string>;

export function generateStaticParams() {
	return LOCALES.map((locale) => ({ locale }));
}

export async function generateMetadata({
	params,
}: {
	params: Promise<{ locale: string }>;
}): Promise<Metadata> {
	const { locale } = await params;
	if (!hasLocale(LOCALES, locale)) {
		notFound();
	}
	setRequestLocale(locale);

	const t = await getScopedTranslations("Home.metadata");
	const title = t("title", { appName: APP_CONFIG.name });
	const description = t("description");
	const canonicalPath = buildLocalizedPath(locale);
	const languageAlternates = Object.fromEntries([
		...LOCALES.map((item) => [item, buildLocalizedPath(item)]),
		["x-default", buildLocalizedPath(DEFAULT_LOCALE)],
	]);

	return {
		alternates: {
			canonical: canonicalPath,
			languages: languageAlternates,
		},
		description,
		openGraph: {
			alternateLocale: LOCALES.filter((item) => item !== locale).map(
				(item) => OPEN_GRAPH_LOCALES[item]
			),
			description,
			locale: OPEN_GRAPH_LOCALES[locale],
			siteName: APP_CONFIG.name,
			title,
			type: "website",
			url: canonicalPath,
		},
		title: {
			absolute: title,
		},
		twitter: {
			card: "summary_large_image",
			description,
			title,
		},
	};
}

const AGENT_STATS = [
	{ key: "rules", value: "4" },
	{ key: "skills", value: "20" },
	{ key: "hooks", value: "2" },
	{ key: "fixes", value: "5" },
	{ key: "mcp", value: "2" },
] as const;

const FAQ_ITEM_KEYS = [
	"whatIs",
	"comparison",
	"honoAndBullmq",
	"aiSetupContents",
	"supportedAgents",
	"tenantIsolation",
	"creditBilling",
	"stackFlexibility",
	"openSource",
] as const;

export default async function HomePage({
	params,
}: {
	params: Promise<{ locale: string }>;
}) {
	const { locale } = await params;
	if (!hasLocale(LOCALES, locale)) {
		notFound();
	}
	setRequestLocale(locale);

	const [t, requestHeaders] = await Promise.all([
		getScopedTranslations("Home"),
		headers(),
	]);
	const website = {
		"@context": "https://schema.org",
		"@type": "WebSite",
		inLanguage: locale,
		name: APP_CONFIG.name,
		url: new URL(buildLocalizedPath(locale), publicWebEnv.appUrl).href,
	};

	return (
		<div className="bg-background flex min-h-screen flex-col">
			<script
				// biome-ignore lint/security/noDangerouslySetInnerHtml: Escape < in JSON-LD before embedding it in HTML.
				dangerouslySetInnerHTML={{
					__html: JSON.stringify(website).replace(/</gu, "\\u003c"),
				}}
				nonce={requestHeaders.get("x-nonce") ?? undefined}
				type="application/ld+json"
			/>
			<SiteHeader />

			<IntlScope namespaces={["Home"]}>
				<main className="w-full flex-1" id="main-content" tabIndex={-1}>
					{/* Centered Editorial Hero */}
					<section className="relative overflow-hidden px-4 py-16 text-center sm:px-6 sm:py-32">
						<div
							aria-hidden="true"
							className="hero-arch-grid pointer-events-none absolute inset-0"
						/>
						<div
							aria-hidden="true"
							className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_50%_45%_at_50%_44%,color-mix(in_oklch,var(--foreground)_3%,transparent),transparent_72%)]"
						/>

						<div className="relative mx-auto max-w-4xl space-y-5 sm:space-y-6">
							<h1 className="text-4xl leading-[1.06] font-medium tracking-[-0.04em] text-balance sm:text-5xl lg:text-6xl">
								<span className="text-muted-foreground/70 block">
									{t("hero.headingMuted")}
								</span>
								<span className="text-foreground block">
									{t("hero.headingMain")}
								</span>
							</h1>

							<p className="text-muted-foreground mx-auto max-w-xl text-sm leading-relaxed sm:text-lg">
								{t("hero.description")}
							</p>

							<div className="flex flex-wrap items-center justify-center gap-4 pt-2 sm:gap-6 sm:pt-3">
								<HeroPillCta />
								<Link
									className="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex items-center gap-1.5 rounded-sm text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none"
									href="#agent-setup"
								>
									<span>{t("hero.secondaryCta")}</span>
									<ArrowRight
										aria-hidden="true"
										className="size-4 rtl:rotate-180"
									/>
								</Link>
							</div>
						</div>
					</section>

					{/* Section 2: Real Repo AI Setup Viewer */}
					<section
						aria-labelledby="agent-setup-heading"
						className="border-border/60 border-t px-4 py-14 sm:px-6 sm:py-28"
						id="agent-setup"
					>
						<div className="mx-auto max-w-6xl space-y-8 sm:space-y-12">
							<div className="mx-auto max-w-2xl space-y-3 text-center">
								<h2
									className="text-3xl leading-[1.1] font-medium tracking-[-0.035em] text-balance sm:text-4xl lg:text-5xl"
									id="agent-setup-heading"
								>
									<span className="text-muted-foreground/70">
										{t("agentSetup.headingMuted")}{" "}
									</span>
									<span className="text-foreground whitespace-nowrap">
										{t("agentSetup.headingMain")}
									</span>
								</h2>
								<p className="text-muted-foreground text-sm leading-relaxed sm:text-base">
									{t("agentSetup.description")}
								</p>
							</div>

							<dl className="mx-auto flex max-w-3xl flex-wrap items-start justify-center gap-x-7 gap-y-5 text-center sm:grid sm:grid-cols-5 sm:gap-x-4">
								{AGENT_STATS.map((stat) => (
									<div
										className="flex min-w-[96px] flex-col items-center gap-1 sm:min-w-0"
										key={stat.key}
									>
										<dt className="text-muted-foreground order-2 text-xs">
											{t(`agentSetup.stats.${stat.key}`)}
										</dt>
										<dd className="text-foreground order-1 text-3xl font-semibold tracking-[-0.03em] tabular-nums sm:text-4xl">
											{stat.value}
										</dd>
									</div>
								))}
							</dl>

							<AgentSetupViewer />
						</div>
					</section>

					{/* Section 3: Interactive Built-In Product Showcase */}
					<section
						aria-labelledby="built-in-heading"
						className="border-border/60 border-t px-4 py-14 sm:px-6 sm:py-28"
					>
						<div className="mx-auto max-w-6xl space-y-10 sm:space-y-14">
							<div className="mx-auto max-w-3xl text-center">
								<h2
									className="text-3xl leading-[1.1] font-medium tracking-[-0.035em] text-balance sm:text-4xl lg:text-5xl"
									id="built-in-heading"
								>
									<span className="text-muted-foreground/70">
										{t("showcase.headingMuted")}{" "}
									</span>
									<span className="text-foreground whitespace-nowrap">
										{t("showcase.headingMain")}
									</span>
								</h2>
							</div>

							<BuiltInShowcase />
						</div>
					</section>

					{/* Section 4: Editorial Split FAQ */}
					<section
						aria-labelledby="faq-heading"
						className="border-border/60 border-t px-4 py-14 sm:px-6 sm:py-28"
						id="faq"
					>
						<div className="mx-auto grid max-w-6xl gap-10 lg:grid-cols-[minmax(0,0.38fr)_minmax(0,1fr)] lg:gap-16">
							<div>
								<h2
									className="text-3xl leading-[1.08] font-semibold tracking-[-0.03em] sm:text-4xl lg:text-5xl"
									id="faq-heading"
								>
									<span className="text-muted-foreground/70 block">
										{t("faq.headingMuted")}
									</span>
									<span className="text-foreground block">
										{t("faq.headingMain")}
									</span>
								</h2>
							</div>

							<div className="border-border/70 divide-border/70 divide-y border-y">
								{FAQ_ITEM_KEYS.map((key) => {
									const question =
										key === "whatIs"
											? t("faq.items.whatIs.question", {
													appName: APP_CONFIG.name,
												})
											: t(`faq.items.${key}.question`);

									return (
										<details className="group" key={key} name="landing-faq">
											<summary className="text-foreground focus-visible:ring-ring flex cursor-pointer list-none items-center justify-between gap-4 py-5 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none sm:text-[15px]">
												<span>{question}</span>
												<span
													aria-hidden="true"
													className="border-border/80 text-muted-foreground group-hover:border-foreground/40 group-hover:text-foreground inline-flex size-7 shrink-0 items-center justify-center rounded-full border transition-colors"
												>
													<Plus className="size-3.5 transition-transform duration-200 group-open:rotate-45" />
												</span>
											</summary>
											<p className="text-muted-foreground max-w-2xl pb-5 text-sm leading-relaxed">
												{t(`faq.items.${key}.answer`)}
											</p>
										</details>
									);
								})}
							</div>
						</div>
					</section>
				</main>
			</IntlScope>

			<SiteFooter />
		</div>
	);
}
