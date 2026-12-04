import { expect, test } from "bun:test";
import { incrementFallbackCounter } from "./secondary-storage";

test("incrementFallbackCounter enforces monotonic counts on Redis outages", () => {
	const key = `test-fallback-${Date.now()}`;
	expect(incrementFallbackCounter(key, 60)).toBe(1);
	expect(incrementFallbackCounter(key, 60)).toBe(2);
	expect(incrementFallbackCounter(key, 60)).toBe(3);
});
