"use client";

import { ThemeToggle as BaseThemeToggle } from "@workspace/web-core/components/theme-toggle";
import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";
import { getLocaleDirection } from "@/i18n/locales";

export function ThemeToggle() {
	const locale = useLocale();
	const t = useTranslations("Shell");
	const labels = useMemo(
		() => ({
			appearance: t("theme.appearance"),
			colorMode: t("theme.colorMode"),
			colorPalette: t("theme.colorPalette"),
			dark: t("theme.dark"),
			light: t("theme.light"),
			mode: t("theme.mode"),
			palette: t("theme.palette"),
			palettes: {
				"amber-minimal": t("theme.palettes.amber-minimal"),
				"amethyst-haze": t("theme.palettes.amethyst-haze"),
				default: t("theme.palettes.default"),
				"ocean-breeze": t("theme.palettes.ocean-breeze"),
			},
			system: t("theme.system"),
		}),
		[t]
	);

	return <BaseThemeToggle dir={getLocaleDirection(locale)} labels={labels} />;
}
