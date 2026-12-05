export const THEME_PALETTE_COOKIE = "theme-palette";

export const THEME_PALETTES = [
	{ value: "default", label: "Default" },
	{ value: "ocean-breeze", label: "Ocean Breeze" },
	{ value: "amethyst-haze", label: "Amethyst Haze" },
	{ value: "amber-minimal", label: "Amber Minimal" },
] as const;

export type ThemePalette = (typeof THEME_PALETTES)[number]["value"];

export function getThemePalette(value: string | undefined): ThemePalette {
	return (
		THEME_PALETTES.find((palette) => palette.value === value)?.value ??
		"default"
	);
}
