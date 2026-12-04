import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { ArrowRight, Coins, Loader2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { BillingCatalogResponse } from "@/lib/billing-hooks";
import {
	formatLocalizedCurrency,
	formatLocalizedPerCreditRate,
} from "./billing-formatters";

const MIN_SAVINGS_BADGE_PERCENT = 5;

export function CatalogSelectors({
	activeCurrency,
	activeProviderName,
	availableCurrencies,
	availableProviders,
	onSelectCurrency,
	onSelectProvider,
	providersByName,
}: {
	activeCurrency: string | null;
	activeProviderName: string | null;
	availableCurrencies: readonly string[];
	availableProviders: readonly string[];
	onSelectCurrency: (currency: string) => void;
	onSelectProvider: (provider: string) => void;
	providersByName: ReadonlyMap<string, { label: string }>;
}) {
	const t = useTranslations("WorkspaceSettings.billing.catalog");

	if (availableCurrencies.length <= 1 && availableProviders.length <= 1) {
		return null;
	}
	return (
		<div className="flex flex-wrap items-center gap-2">
			{availableCurrencies.length > 1 ? (
				<fieldset className="relative border-0 p-0">
					<legend className="sr-only">{t("selectCurrency")}</legend>
					<div className="bg-muted/60 border-border/70 inline-flex items-center gap-0.5 rounded-lg border p-0.5">
						{availableCurrencies.map((currency) => {
							const isActive = activeCurrency === currency;
							return (
								<button
									aria-pressed={isActive}
									className={`focus-visible:ring-ring cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none ${
										isActive
											? "bg-background text-foreground shadow-2xs"
											: "text-muted-foreground hover:text-foreground"
									}`}
									key={currency}
									onClick={() => onSelectCurrency(currency)}
									type="button"
								>
									{currency.toUpperCase()}
								</button>
							);
						})}
					</div>
				</fieldset>
			) : null}
			{availableProviders.length > 1 ? (
				<fieldset className="relative border-0 p-0">
					<legend className="sr-only">{t("selectPaymentMethod")}</legend>
					<div className="bg-muted/60 border-border/70 inline-flex items-center gap-0.5 rounded-lg border p-0.5">
						{availableProviders.map((providerName) => {
							const isActive = activeProviderName === providerName;
							const label =
								providersByName.get(providerName)?.label ?? providerName;
							return (
								<button
									aria-pressed={isActive}
									className={`focus-visible:ring-ring cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none ${
										isActive
											? "bg-background text-foreground shadow-2xs"
											: "text-muted-foreground hover:text-foreground"
									}`}
									key={providerName}
									onClick={() => onSelectProvider(providerName)}
									type="button"
								>
									{label}
								</button>
							);
						})}
					</div>
				</fieldset>
			) : null}
		</div>
	);
}

export function CreditPackCard({
	canManageBilling,
	checkingOutPackId,
	isFeatured,
	onCheckout,
	pack,
	price,
	providerForPack,
	savingsPercent,
}: {
	canManageBilling: boolean;
	checkingOutPackId: string | null;
	isFeatured: boolean;
	onCheckout: () => void;
	pack: BillingCatalogResponse["packs"][number];
	price: BillingCatalogResponse["packs"][number]["prices"][number];
	providerForPack: string;
	savingsPercent: number;
}) {
	const t = useTranslations("WorkspaceSettings.billing.pack");
	const locale = useLocale();
	const isSubmitting = checkingOutPackId === pack.id;
	const unitRate = formatLocalizedPerCreditRate(
		price.amountMinor,
		pack.credits,
		price.currency,
		locale,
		t
	);

	return (
		<div
			className={`flex flex-col justify-between rounded-xl border p-5 transition-colors ${
				isFeatured
					? "border-primary/40 bg-primary/[0.03] ring-primary/15 shadow-xs ring-1"
					: "border-border/70 bg-background/40 hover:border-border"
			}`}
		>
			<div className="space-y-4">
				<div className="flex items-start justify-between gap-2">
					<h3 className="text-foreground text-base font-semibold tracking-tight">
						{pack.name}
					</h3>
					{savingsPercent >= MIN_SAVINGS_BADGE_PERCENT ? (
						<Badge appearance="light" size="sm" variant="success">
							{t("saveBadge", { percent: savingsPercent })}
						</Badge>
					) : null}
				</div>

				<div className="space-y-1">
					<div className="flex items-baseline gap-2">
						<span className="text-foreground text-3xl font-bold tracking-tight tabular-nums">
							{formatLocalizedCurrency(
								price.amountMinor,
								price.currency,
								locale
							)}
						</span>
						<span className="text-muted-foreground text-xs">
							{t("oneTime")}
						</span>
					</div>
					<div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs">
						<span className="text-foreground/90 inline-flex items-center gap-1 font-medium tabular-nums">
							<Coins
								aria-hidden="true"
								className="text-muted-foreground size-3.5"
							/>
							{t("creditsCount", { credits: pack.credits })}
						</span>
						{unitRate ? (
							<span className="text-muted-foreground tabular-nums">
								{unitRate}
							</span>
						) : null}
					</div>
				</div>

				<p className="border-border/60 text-muted-foreground min-h-10 border-t pt-3.5 text-xs leading-relaxed">
					{pack.description || t("defaultDescription")}
				</p>
			</div>

			<Button
				aria-label={t("buyAriaLabel", {
					credits: pack.credits,
					name: pack.name,
				})}
				className="mt-5 w-full"
				disabled={
					!(canManageBilling && providerForPack) || checkingOutPackId !== null
				}
				onClick={onCheckout}
				size="sm"
				type="button"
				variant={isFeatured ? "primary" : "outline"}
			>
				{isSubmitting ? (
					<Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
				) : null}
				<span>
					{isSubmitting
						? t("redirecting")
						: t("buyCredits", { credits: pack.credits })}
				</span>
				{isSubmitting ? null : (
					<ArrowRight aria-hidden="true" className="size-3.5 rtl:rotate-180" />
				)}
			</Button>
		</div>
	);
}
