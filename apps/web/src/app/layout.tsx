import "./globals.css";
import { APP_CONFIG } from "@workspace/shared/config";
import { Toaster } from "@workspace/ui/components/sonner";
import type { Metadata, Viewport } from "next";
import { Geist_Mono, Schibsted_Grotesk } from "next/font/google";
import { cookies, headers } from "next/headers";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages, getTranslations } from "next-intl/server";
import { ImpersonationBanner } from "@/components/impersonation-banner";
import { ServiceWorkerRegistration } from "@/components/service-worker-registration";
import { publicWebEnv } from "@/env";
import { getLocaleDirection } from "@/i18n/locales";
import { getThemePalette, THEME_PALETTE_COOKIE } from "@/lib/theme-palettes";
import { AuthProvider } from "@/providers/auth-provider";
import { QueryProvider } from "@/providers/query-provider";
import { ThemeProvider } from "@/providers/theme-provider";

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

const SITE_TITLE = `${APP_CONFIG.name}: ${APP_CONFIG.tagline}`;
const SITE_DESCRIPTION = APP_CONFIG.description;

export const metadata: Metadata = {
	applicationName: APP_CONFIG.name,
	authors: [{ name: APP_CONFIG.name }],
	creator: APP_CONFIG.name,
	description: SITE_DESCRIPTION,
	keywords: [...APP_CONFIG.keywords],
	metadataBase: new URL(publicWebEnv.appUrl),
	openGraph: {
		description: SITE_DESCRIPTION,
		siteName: APP_CONFIG.name,
		title: SITE_TITLE,
		type: "website",
	},
	publisher: APP_CONFIG.name,
	robots: {
		follow: true,
		index: true,
	},
	title: {
		default: SITE_TITLE,
		template: `%s | ${APP_CONFIG.name}`,
	},
	twitter: {
		card: "summary_large_image",
		description: SITE_DESCRIPTION,
		title: SITE_TITLE,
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
	children: React.ReactNode;
}) {
	const [requestHeaders, cookieStore, locale, { Shell }, t] = await Promise.all(
		[headers(), cookies(), getLocale(), getMessages(), getTranslations("Shell")]
	);
	const nonce = requestHeaders.get("x-nonce") ?? undefined;
	const palette = getThemePalette(cookieStore.get(THEME_PALETTE_COOKIE)?.value);
	const dir = getLocaleDirection(locale);

	return (
		<html
			className={`${schibstedGrotesk.variable} ${geistMono.variable}`}
			data-palette={palette}
			dir={dir}
			lang={locale}
			suppressHydrationWarning
		>
			<body className="bg-background text-foreground min-h-screen font-sans antialiased">
				<ServiceWorkerRegistration />
				<a
					className="bg-background text-foreground focus-visible:ring-ring sr-only fixed inset-s-3 top-3 z-50 rounded-md px-3 py-2 text-sm font-medium shadow-md focus:not-sr-only focus:outline-none focus-visible:ring-2"
					href="#main-content"
				>
					{t("skipToMainContent")}
				</a>
				<ThemeProvider
					attribute="class"
					defaultTheme="system"
					disableTransitionOnChange
					enableSystem
					nonce={nonce}
				>
					<QueryProvider>
						<NextIntlClientProvider messages={{ Shell }}>
							<AuthProvider locale={locale} nonce={nonce}>
								<ImpersonationBanner />
								{children}
								<Toaster
									dir={dir}
									position={dir === "rtl" ? "bottom-left" : "bottom-right"}
									richColors
								/>
							</AuthProvider>
						</NextIntlClientProvider>
					</QueryProvider>
				</ThemeProvider>
			</body>
		</html>
	);
}
