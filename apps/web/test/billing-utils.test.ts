import { describe, expect, test } from "bun:test";
import {
	formatCurrencyMinor,
	getCurrencyMinorUnitDigits,
} from "@workspace/shared/currency";
import {
	formatPerCreditRate,
	isSafeCheckoutUrl,
	isSafeHttpsUrl,
} from "@/lib/billing-hooks";

describe("billing currency formatting & minor-unit precision", () => {
	test("detects ISO minor-unit digits for 0, 2, and 3 decimal currencies", () => {
		expect(getCurrencyMinorUnitDigits("usd")).toBe(2);
		expect(getCurrencyMinorUnitDigits("rub")).toBe(2);
		expect(getCurrencyMinorUnitDigits("jpy")).toBe(0);
		expect(getCurrencyMinorUnitDigits("tnd")).toBe(3);
	});

	test("formats minor units accurately across currencies", () => {
		expect(formatCurrencyMinor(1000, "usd")).toBe("$10.00");
		expect(formatCurrencyMinor(90_000, "rub")).toContain("900.00");
		expect(formatCurrencyMinor(1500, "jpy")).toBe("¥1,500");
		expect(formatCurrencyMinor(12_500, "tnd")).toContain("12.500");
		expect(formatCurrencyMinor(1234, "INVALID_CODE")).toBe(
			"INVALID_CODE 12.34"
		);
	});

	test("formats per-credit rates consistently without rounding small values to zero", () => {
		expect(formatPerCreditRate(4000, 500, "usd")).toBe("$0.08 / credit");
		expect(formatPerCreditRate(1500, 100, "jpy")).toBe("¥15 / credit");
		expect(formatPerCreditRate(1000, 25_000, "usd")).toBe("$0.0004 / credit");
		expect(formatPerCreditRate(100, 100_000, "usd")).toBe("< $0.0001 / credit");
		expect(formatPerCreditRate(1000, 0, "usd")).toBeNull();
	});
});

describe("billing URL redirect & receipt safety guards", () => {
	test("isSafeHttpsUrl only accepts valid https URLs", () => {
		expect(isSafeHttpsUrl("https://pay.stripe.com/receipts/123")).toBe(true);
		expect(isSafeHttpsUrl("http://pay.stripe.com/receipts/123")).toBe(false);
		expect(isSafeHttpsUrl("javascript:alert(1)")).toBe(false);
		expect(isSafeHttpsUrl(null)).toBe(false);
		expect(isSafeHttpsUrl("")).toBe(false);
	});

	test("isSafeCheckoutUrl fails closed on empty or missing allowlist and enforces host allowlist", () => {
		expect(
			isSafeCheckoutUrl("https://checkout.stripe.com/c/pay/cs_123", [
				"checkout.stripe.com",
			])
		).toBe(true);
		expect(
			isSafeCheckoutUrl("https://evil.example/phish", ["checkout.stripe.com"])
		).toBe(false);
		expect(isSafeCheckoutUrl("https://evil.example/phish", [])).toBe(false);
		expect(isSafeCheckoutUrl("https://evil.example/phish")).toBe(false);
		expect(
			isSafeCheckoutUrl("http://checkout.stripe.com/c/pay/cs_123", [
				"checkout.stripe.com",
			])
		).toBe(false);
		expect(
			isSafeCheckoutUrl("javascript:alert(1)", ["checkout.stripe.com"])
		).toBe(false);
	});
});
