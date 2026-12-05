import {
	formatCurrencyMinor,
	getCurrencyMinorUnitDigits,
} from "@workspace/shared/currency";
import type { useTranslations } from "next-intl";
import type {
	BillingCatalogResponse,
	useBillingOrders,
} from "@/lib/billing-hooks";

export type BillingOrderListItem = NonNullable<
	ReturnType<typeof useBillingOrders>["data"]
>["items"][number];

export type BillingOrdersPagination = NonNullable<
	ReturnType<typeof useBillingOrders>["data"]
>["pagination"];

export function formatLocalizedCurrency(
	amountMinor: number,
	currency: string,
	locale: string
): string {
	const code = currency.trim().toUpperCase() || "USD";
	const digits = getCurrencyMinorUnitDigits(code);
	try {
		return new Intl.NumberFormat(locale, {
			currency: code,
			style: "currency",
		}).format(amountMinor / 10 ** digits);
	} catch {
		return formatCurrencyMinor(amountMinor, currency);
	}
}

export function formatLocalizedPerCreditRate(
	amountMinor: number,
	credits: number,
	currency: string,
	locale: string,
	tPack: ReturnType<typeof useTranslations<"WorkspaceSettings.billing.pack">>
): string | null {
	if (credits <= 0) {
		return null;
	}
	const digits = getCurrencyMinorUnitDigits(currency);
	const majorPerCredit = amountMinor / 10 ** digits / credits;
	if (!Number.isFinite(majorPerCredit) || majorPerCredit <= 0) {
		return null;
	}
	let fractionDigits = Math.max(digits, 2);
	if (majorPerCredit < 0.001) {
		fractionDigits = 4;
	} else if (majorPerCredit < 0.01) {
		fractionDigits = 3;
	}
	const threshold = 1 / 10 ** fractionDigits;
	const isSubThreshold = majorPerCredit < threshold;
	const displayValue = isSubThreshold ? threshold : majorPerCredit;
	const prefix = isSubThreshold ? "< " : "";
	const normalizedCurrency = currency.trim().toUpperCase() || "USD";
	try {
		const formatted = new Intl.NumberFormat(locale, {
			currency: normalizedCurrency,
			maximumFractionDigits: fractionDigits,
			minimumFractionDigits: Math.min(digits, fractionDigits),
			style: "currency",
		}).format(displayValue);
		return tPack("perCredit", { rate: `${prefix}${formatted}` });
	} catch {
		return tPack("perCredit", {
			rate: `${prefix}${normalizedCurrency} ${displayValue.toFixed(fractionDigits)}`,
		});
	}
}

export function formatLocalizedDateTime(
	locale: string,
	value: string | Date
): string {
	const parsed = value instanceof Date ? value : new Date(value);
	if (Number.isNaN(parsed.getTime())) {
		return "—";
	}
	return new Intl.DateTimeFormat(locale, {
		dateStyle: "medium",
		timeStyle: "short",
	}).format(parsed);
}

export function getBillingStatusLabel(
	status: BillingOrderListItem["status"],
	tStatuses: ReturnType<
		typeof useTranslations<"WorkspaceSettings.billing.statuses">
	>
): string {
	return tStatuses(status);
}

export function deriveCatalogSelection(
	catalog: BillingCatalogResponse | undefined,
	selectedCurrency: string | null,
	selectedProvider: string | null
) {
	const packs = catalog?.packs ?? [];
	const availableCurrencies = Array.from(
		new Set(packs.flatMap((pack) => pack.prices.map((price) => price.currency)))
	);
	const activeCurrency =
		selectedCurrency && availableCurrencies.includes(selectedCurrency)
			? selectedCurrency
			: (availableCurrencies[0] ?? null);
	const providersByName = new Map(
		(catalog?.providers ?? []).map((provider) => [provider.name, provider])
	);
	const availableProviders = activeCurrency
		? Array.from(
				new Set(
					packs.flatMap((pack) =>
						pack.prices
							.filter((price) => price.currency === activeCurrency)
							.flatMap((price) => price.providers)
					)
				)
			)
		: [];
	const activeProviderName =
		selectedProvider && availableProviders.includes(selectedProvider)
			? selectedProvider
			: (availableProviders[0] ?? null);
	return {
		activeCurrency,
		activeProviderName,
		availableCurrencies,
		availableProviders,
		providersByName,
	};
}
