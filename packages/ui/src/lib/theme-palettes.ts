export const THEME_PALETTE_COOKIE = "theme-palette";

export const THEME_PALETTES = [
	{ label: "Default", value: "default" },
	{ label: "Ocean Breeze", value: "ocean-breeze" },
	{ label: "Amethyst Haze", value: "amethyst-haze" },
	{ label: "Amber Minimal", value: "amber-minimal" },
] as const;

export type ThemePalette = (typeof THEME_PALETTES)[number]["value"];

export function getThemePalette(value: string | undefined): ThemePalette {
	return (
		THEME_PALETTES.find((palette) => palette.value === value)?.value ??
		"default"
	);
}
