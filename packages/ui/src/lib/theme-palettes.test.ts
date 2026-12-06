import { expect, test } from "bun:test";
import { getThemePalette, THEME_PALETTES } from "./theme-palettes";

test("restores supported palettes and falls back for missing or stale preferences", () => {
	for (const { value } of THEME_PALETTES) {
		expect(getThemePalette(value)).toBe(value);
	}
	expect(getThemePalette(undefined)).toBe("default");
	expect(getThemePalette("retired-preset")).toBe("default");
	expect(getThemePalette("__proto__")).toBe("default");
});
