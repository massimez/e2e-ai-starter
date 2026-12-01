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
import { Laptop, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useState } from "react";
import {
	getThemePalette,
	THEME_PALETTE_COOKIE,
	THEME_PALETTES,
	type ThemePalette,
} from "@/lib/theme-palettes";

const colorModes = [
	{ value: "light", label: "Light", Icon: Sun },
	{ value: "dark", label: "Dark", Icon: Moon },
	{ value: "system", label: "System", Icon: Laptop },
];

export function ThemeToggle() {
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
		<DropdownMenu onOpenChange={handleOpenChange}>
			<DropdownMenuTrigger asChild>
				<Button
					aria-label="Appearance"
					className="relative h-9 w-9 rounded-lg"
					size="icon"
					type="button"
					variant="ghost"
				>
					<Sun className="h-4 w-4 scale-100 rotate-0 transition-all dark:scale-0 dark:-rotate-90" />
					<Moon className="absolute h-4 w-4 scale-0 rotate-90 transition-all dark:scale-100 dark:rotate-0" />
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="w-44 rounded-xl">
				<DropdownMenuLabel className="text-muted-foreground text-xs">
					Mode
				</DropdownMenuLabel>
				<DropdownMenuRadioGroup
					aria-label="Color mode"
					onValueChange={setTheme}
					value={theme}
				>
					{colorModes.map(({ value, label, Icon }) => (
						<DropdownMenuRadioItem key={value} value={value}>
							<Icon
								aria-hidden="true"
								className="text-muted-foreground size-4"
							/>
							{label}
						</DropdownMenuRadioItem>
					))}
				</DropdownMenuRadioGroup>
				<DropdownMenuSeparator />
				<DropdownMenuLabel className="text-muted-foreground text-xs">
					Palette
				</DropdownMenuLabel>
				<DropdownMenuRadioGroup
					aria-label="Color palette"
					onValueChange={selectPalette}
					value={palette}
				>
					{THEME_PALETTES.map(({ value, label }) => (
						<DropdownMenuRadioItem key={value} value={value}>
							<span
								aria-hidden="true"
								className="bg-primary size-3 shrink-0 rounded-full ring-1 ring-current/20 data-[palette=default]:bg-neutral-900 dark:data-[palette=default]:bg-neutral-100"
								data-palette={value}
							/>
							{label}
						</DropdownMenuRadioItem>
					))}
				</DropdownMenuRadioGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
