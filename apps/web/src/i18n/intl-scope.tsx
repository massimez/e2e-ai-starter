import type { AbstractIntlMessages } from "next-intl";
import { getLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { IntlScopeProvider } from "./intl-scope-provider";
import type { AppLocale } from "./locales";
import { loadMessages, type MessageNamespace } from "./messages";

function omitMetadata(messages: Record<string, unknown>) {
	const { metadata: _metadata, ...clientMessages } = messages;
	return clientMessages;
}

/**
 * Lazily loads only the requested route namespaces on the server and merges
 * them (without `metadata`) into the active `NextIntlClientProvider` scope.
 */
export async function IntlScope({
	children,
	locale: explicitLocale,
	namespaces,
}: {
	children: ReactNode;
	locale?: AppLocale;
	namespaces: readonly MessageNamespace[];
}) {
	const locale = explicitLocale ?? (await getLocale());
	const entries = await Promise.all(
		namespaces.map(
			async (namespace) =>
				[
					namespace,
					omitMetadata(
						(await loadMessages(namespace, locale)) as Record<string, unknown>
					),
				] as const
		)
	);

	return (
		<IntlScopeProvider
			locale={locale}
			messages={Object.fromEntries(entries) as AbstractIntlMessages}
		>
			{children}
		</IntlScopeProvider>
	);
}
