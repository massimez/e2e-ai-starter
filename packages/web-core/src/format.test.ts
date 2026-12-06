import { describe, expect, test } from "bun:test";
import { formatDateTime, formatUtcDate } from "./format";

describe("@workspace/web-core formatters", () => {
	test("formats valid UTC dates and falls back gracefully on invalid dates", () => {
		expect(formatUtcDate("2026-12-06T14:30:00.000Z")).toBe("Dec 6, 2026");
		expect(formatUtcDate(new Date("2026-01-15T00:00:00.000Z"))).toBe(
			"Jan 15, 2026"
		);
		expect(formatUtcDate("not-a-date")).toBe("Unknown date");
		expect(formatUtcDate(new Date("invalid"), "—")).toBe("—");
	});

	test("formats valid date-times and falls back on invalid inputs", () => {
		expect(formatDateTime("2026-12-06T14:30:00.000Z")).not.toBe("—");
		expect(formatDateTime("not-a-date")).toBe("—");
		expect(formatDateTime(new Date("invalid"), "N/A")).toBe("N/A");
	});
});
