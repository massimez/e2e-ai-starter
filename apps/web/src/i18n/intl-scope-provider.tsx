"use client";

import {
	type AbstractIntlMessages,
	NextIntlClientProvider,
	useMessages,
} from "next-intl";
import { type ReactNode, useMemo } from "react";
import type { AppLocale } from "./locales";

export function IntlScopeProvider({
	children,
	locale,
	messages,
}: {
	children: ReactNode;
	locale: AppLocale;
	messages: AbstractIntlMessages;
}) {
	const parentMessages = useMessages();
	const merged = useMemo(
		() => ({ ...parentMessages, ...messages }),
		[parentMessages, messages]
	);

	return (
		<NextIntlClientProvider locale={locale} messages={merged} timeZone="UTC">
			{children}
		</NextIntlClientProvider>
	);
}
