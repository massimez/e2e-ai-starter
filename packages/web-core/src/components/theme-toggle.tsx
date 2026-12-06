"use client";

import { Button } from "@workspace/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuLabel,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu";
import {
	getThemePalette,
	THEME_PALETTE_COOKIE,
	THEME_PALETTES,
	type ThemePalette,
} from "@workspace/ui/lib/theme-palettes";
import { Laptop, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useState } from "react";

export interface ThemeToggleLabels {
	appearance: string;
	colorMode: string;
	colorPalette: string;
	dark: string;
	light: string;
	mode: string;
	palette: string;
	palettes: Record<ThemePalette, string>;
	system: string;
}

const DEFAULT_LABELS: ThemeToggleLabels = {
	appearance: "Appearance",
	colorMode: "Color mode",
	colorPalette: "Color palette",
	dark: "Dark",
	light: "Light",
	mode: "Mode",
	palette: "Palette",
	palettes: {
		"amber-minimal": "Amber Minimal",
		"amethyst-haze": "Amethyst Haze",
		default: "Default",
		"ocean-breeze": "Ocean Breeze",
	},
	system: "System",
};

const COLOR_MODES = [
	{ Icon: Sun, key: "light", value: "light" },
	{ Icon: Moon, key: "dark", value: "dark" },
	{ Icon: Laptop, key: "system", value: "system" },
] as const;

export function ThemeToggle({
	dir = "ltr",
	labels = DEFAULT_LABELS,
}: {
	dir?: "ltr" | "rtl";
	labels?: ThemeToggleLabels;
}) {
	const { theme, setTheme } = useTheme();
	const [palette, setPalette] = useState<ThemePalette>();

	function handleOpenChange(open: boolean) {
		if (open) {
			setPalette(getThemePalette(document.documentElement.dataset.palette));
		}
	}

	function selectPalette(value: string) {
		const nextPalette = getThemePalette(value);
		document.documentElement.dataset.palette = nextPalette;
		setPalette(nextPalette);
		const secure = window.location.protocol === "https:" ? "; Secure" : "";
		// biome-ignore lint/suspicious/noDocumentCookie: Save allowlisted palette slugs in browsers without the Cookie Store API.
		document.cookie = `${THEME_PALETTE_COOKIE}=${nextPalette}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
	}

	return (
		<DropdownMenu dir={dir} onOpenChange={handleOpenChange}>
			<DropdownMenuTrigger asChild>
				<Button
					aria-label={labels.appearance}
					className="relative h-9 w-9 rounded-lg"
					size="icon"
					type="button"
					variant="ghost"
				>
					<Sun
						aria-hidden="true"
						className="h-4 w-4 scale-100 rotate-0 transition-all dark:scale-0 dark:-rotate-90"
					/>
					<Moon
						aria-hidden="true"
						className="absolute h-4 w-4 scale-0 rotate-90 transition-all dark:scale-100 dark:rotate-0"
					/>
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="w-44 rounded-xl">
				<DropdownMenuLabel className="text-muted-foreground text-xs">
					{labels.mode}
				</DropdownMenuLabel>
				<DropdownMenuRadioGroup
					aria-label={labels.colorMode}
					onValueChange={setTheme}
					value={theme}
				>
					{COLOR_MODES.map(({ value, key, Icon }) => (
						<DropdownMenuRadioItem key={value} value={value}>
							<Icon
								aria-hidden="true"
								className="text-muted-foreground size-4"
							/>
							{labels[key]}
						</DropdownMenuRadioItem>
					))}
				</DropdownMenuRadioGroup>
				<DropdownMenuSeparator />
				<DropdownMenuLabel className="text-muted-foreground text-xs">
					{labels.palette}
				</DropdownMenuLabel>
				<DropdownMenuRadioGroup
					aria-label={labels.colorPalette}
					onValueChange={selectPalette}
					value={palette}
				>
					{THEME_PALETTES.map(({ value }) => (
						<DropdownMenuRadioItem key={value} value={value}>
							<span
								aria-hidden="true"
								className="bg-primary size-3 shrink-0 rounded-full ring-1 ring-current/20 data-[palette=default]:bg-neutral-900 dark:data-[palette=default]:bg-neutral-100"
								data-palette={value}
							/>
							{labels.palettes[value]}
						</DropdownMenuRadioItem>
					))}
				</DropdownMenuRadioGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
