import "./globals.css";
import { APP_CONFIG } from "@workspace/shared/config";
import { Toaster } from "@workspace/ui/components/sonner";
import {
	getThemePalette,
	THEME_PALETTE_COOKIE,
} from "@workspace/ui/lib/theme-palettes";
import { ThemeProvider } from "@workspace/web-core/providers";
import type { Metadata, Viewport } from "next";
import { Geist_Mono, Schibsted_Grotesk } from "next/font/google";
import { cookies, headers } from "next/headers";
import type { ReactNode } from "react";
import { publicAdminEnv } from "@/env";
import { AdminQueryProvider } from "@/providers/admin-query-provider";

const schibstedGrotesk = Schibsted_Grotesk({
	display: "swap",
	subsets: ["latin"],
	variable: "--font-schibsted-grotesk",
});

const geistMono = Geist_Mono({
	display: "swap",
	subsets: ["latin"],
	variable: "--font-geist-mono",
});

export const metadata: Metadata = {
	applicationName: `${APP_CONFIG.name} Backoffice`,
	metadataBase: new URL(publicAdminEnv.appUrl),
	robots: {
		follow: false,
		index: false,
	},
	title: {
		default: `Platform Backoffice | ${APP_CONFIG.name}`,
		template: `%s | ${APP_CONFIG.name} Backoffice`,
	},
};

export const viewport: Viewport = {
	colorScheme: "light dark",
	themeColor: [
		{ color: "#fafafa", media: "(prefers-color-scheme: light)" },
		{ color: "#09090b", media: "(prefers-color-scheme: dark)" },
	],
};

export default async function RootLayout({
	children,
}: {
	children: ReactNode;
}) {
	const [requestHeaders, cookieStore] = await Promise.all([
		headers(),
		cookies(),
	]);
	const nonce = requestHeaders.get("x-nonce") ?? undefined;
	const palette = getThemePalette(cookieStore.get(THEME_PALETTE_COOKIE)?.value);

	return (
		<html
			className={`${schibstedGrotesk.variable} ${geistMono.variable}`}
			data-palette={palette}
			dir="ltr"
			lang="en"
			suppressHydrationWarning
		>
			<body className="bg-background text-foreground min-h-screen font-sans antialiased">
				<a
					className="bg-background text-foreground focus-visible:ring-ring sr-only fixed inset-s-3 top-3 z-50 rounded-md px-3 py-2 text-sm font-medium shadow-md focus:not-sr-only focus:outline-none focus-visible:ring-2"
					href="#main-content"
				>
					Skip to main content
				</a>
				<ThemeProvider
					attribute="class"
					defaultTheme="system"
					disableTransitionOnChange
					enableSystem
					nonce={nonce}
				>
					<AdminQueryProvider>
						{children}
						<Toaster dir="ltr" position="bottom-right" richColors />
					</AdminQueryProvider>
				</ThemeProvider>
			</body>
		</html>
	);
}
