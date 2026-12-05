const CURRENCY_FORMATTERS = new Map<
	string,
	{ digits: number; formatter: Intl.NumberFormat }
>();

function getCurrencyFormatter(currency = "usd") {
	const code = currency.trim().toUpperCase() || "USD";
	let cached = CURRENCY_FORMATTERS.get(code);
	if (!cached) {
		try {
			const formatter = new Intl.NumberFormat("en-US", {
				currency: code,
				style: "currency",
			});
			cached = {
				digits: formatter.resolvedOptions().maximumFractionDigits ?? 2,
				formatter,
			};
			CURRENCY_FORMATTERS.set(code, cached);
		} catch {
			return null;
		}
	}
	return cached;
}

/**
 * Returns the ISO minor-unit decimal precision for a currency (e.g. USD=2, RUB=2, JPY=0, TND=3).
 */
export function getCurrencyMinorUnitDigits(currency = "usd"): number {
	return getCurrencyFormatter(currency)?.digits ?? 2;
}

/**
 * Formats integer minor units (cents, kopecks, yen, etc.) into a localized currency string.
 */
export function formatCurrencyMinor(
	amountMinor: number,
	currency = "usd"
): string {
	const code = currency.trim().toUpperCase() || "USD";
	const cached = getCurrencyFormatter(code);
	if (!cached) {
		return `${code} ${(amountMinor / 100).toFixed(2)}`;
	}
	return cached.formatter.format(amountMinor / 10 ** cached.digits);
}
