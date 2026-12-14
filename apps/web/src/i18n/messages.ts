import type homeMessages from "@/app/_messages/en.json";
import type legalMessages from "@/app/[locale]/(legal)/_messages/en.json";
import type invitationMessages from "@/app/accept-invitation/_messages/en.json";
import type dashboardMessages from "@/app/dashboard/_messages/en.json";
import type aiMessages from "@/app/dashboard/ai/_messages/en.json";
import type filesMessages from "@/app/dashboard/files/_messages/en.json";
import type workspaceSettingsMessages from "@/app/dashboard/settings/_messages/en.json";
import type onboardingMessages from "@/app/onboarding/_messages/en.json";
import type accountSettingsMessages from "@/app/settings/account/_messages/en.json";
import type shellMessages from "@/components/_messages/en.json";
import type { AppLocale } from "./locales";

export interface AppMessages {
	AccountSettings: typeof accountSettingsMessages;
	Ai: typeof aiMessages;
	Dashboard: typeof dashboardMessages;
	Files: typeof filesMessages;
	Home: typeof homeMessages;
	Invitation: typeof invitationMessages;
	Legal: typeof legalMessages;
	Onboarding: typeof onboardingMessages;
	Shell: typeof shellMessages;
	WorkspaceSettings: typeof workspaceSettingsMessages;
}

export type MessageNamespace = keyof AppMessages;

declare module "next-intl" {
	interface AppConfig {
		Locale: AppLocale;
		Messages: AppMessages;
	}
}

const MESSAGE_LOADERS: {
	[K in MessageNamespace]: (locale: AppLocale) => Promise<AppMessages[K]>;
} = {
	AccountSettings: async (locale) =>
		(await import(`../app/settings/account/_messages/${locale}.json`)).default,
	Ai: async (locale) =>
		(await import(`../app/dashboard/ai/_messages/${locale}.json`)).default,
	Dashboard: async (locale) =>
		(await import(`../app/dashboard/_messages/${locale}.json`)).default,
	Files: async (locale) =>
		(await import(`../app/dashboard/files/_messages/${locale}.json`)).default,
	Home: async (locale) =>
		(await import(`../app/_messages/${locale}.json`)).default,
	Invitation: async (locale) =>
		(await import(`../app/accept-invitation/_messages/${locale}.json`)).default,
	Legal: async (locale) =>
		(await import(`../app/[locale]/(legal)/_messages/${locale}.json`)).default,
	Onboarding: async (locale) =>
		(await import(`../app/onboarding/_messages/${locale}.json`)).default,
	Shell: async (locale) =>
		(await import(`../components/_messages/${locale}.json`)).default,
	WorkspaceSettings: async (locale) =>
		(await import(`../app/dashboard/settings/_messages/${locale}.json`))
			.default,
};

export const MESSAGE_NAMESPACES = Object.keys(
	MESSAGE_LOADERS
) as MessageNamespace[];

const MESSAGE_CACHE = new Map<string, Promise<unknown>>();

export function loadMessages<K extends MessageNamespace>(
	namespace: K,
	locale: AppLocale
): Promise<AppMessages[K]> {
	if (process.env.NODE_ENV !== "production") {
		return MESSAGE_LOADERS[namespace](locale);
	}
	const cacheKey = `${namespace}:${locale}`;
	let cached = MESSAGE_CACHE.get(cacheKey);
	if (!cached) {
		cached = MESSAGE_LOADERS[namespace](locale).catch((error) => {
			MESSAGE_CACHE.delete(cacheKey);
			throw error;
		});
		MESSAGE_CACHE.set(cacheKey, cached);
	}
	return cached as Promise<AppMessages[K]>;
}
