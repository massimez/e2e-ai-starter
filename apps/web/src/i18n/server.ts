import {
	createTranslator,
	type NamespaceKeys,
	type NestedKeyOf,
} from "next-intl";
import { getLocale } from "next-intl/server";
import type { AppLocale } from "./locales";
import {
	type AppMessages,
	loadMessages,
	type MessageNamespace,
} from "./messages";

/**
 * Lazily loads only the root namespace required for `namespace` on the server
 * while preserving the exact type-safe API of `next-intl`'s `getTranslations()`.
 */
export async function getScopedTranslations<
	NestedKey extends NamespaceKeys<AppMessages, NestedKeyOf<AppMessages>>,
>(
	namespace: NestedKey,
	explicitLocale?: AppLocale
): Promise<ReturnType<typeof createTranslator<AppMessages, NestedKey>>> {
	const rootNamespace = namespace.split(".")[0] as MessageNamespace;
	const locale = explicitLocale ?? (await getLocale());
	const rootMessages = await loadMessages(rootNamespace, locale);

	return createTranslator({
		locale,
		messages: { [rootNamespace]: rootMessages } as unknown as AppMessages,
		namespace,
		timeZone: "UTC",
	});
}
