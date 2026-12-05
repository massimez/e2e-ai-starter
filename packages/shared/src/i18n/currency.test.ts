import { describe, expect, test } from "bun:test";
import {
	formatCurrencyMinor,
	getCurrencyMinorUnitDigits,
} from "@workspace/shared/currency";

describe("@workspace/shared/currency minor-unit formatting & precision", () => {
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
});
