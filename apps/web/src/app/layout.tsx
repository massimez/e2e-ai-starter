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
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages, getTranslations } from "next-intl/server";
import { CookieConsentBanner } from "@/components/cookie-consent-banner";
import { ServiceWorkerRegistration } from "@/components/service-worker-registration";
import { publicWebEnv } from "@/env";
import { getLocaleDirection } from "@/i18n/locales";
import { COOKIE_CONSENT_NAME, parseCookieConsent } from "@/lib/cookie-consent";
import { AuthProvider } from "@/providers/auth-provider";
import { QueryProvider } from "@/providers/query-provider";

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
	applicationName: APP_CONFIG.name,
	metadataBase: new URL(publicWebEnv.appUrl),
	title: {
		default: APP_CONFIG.name,
		template: `%s | ${APP_CONFIG.name}`,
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
	const cookieConsent = parseCookieConsent(
		cookieStore.get(COOKIE_CONSENT_NAME)?.value
	);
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
								{children}
								<CookieConsentBanner initialConsent={cookieConsent} />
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
