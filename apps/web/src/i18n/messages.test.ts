import { expect, test } from "bun:test";
import { createTranslator } from "next-intl";
import { DEFAULT_LOCALE, LOCALES } from "./locales";
import { loadMessages, MESSAGE_NAMESPACES } from "./messages";

interface Messages {
	[key: string]: string | Messages;
}

function messageKeys(messages: Messages): string[] {
	return Object.entries(messages)
		.flatMap(([key, value]) =>
			typeof value === "string"
				? [key]
				: messageKeys(value).map((child) => `${key}.${child}`)
		)
		.sort();
}

test.each([...LOCALES])(
	"%s matches the default message keys across all namespaces and renders ICU messages",
	async (locale) => {
		const loadedNamespaces = await Promise.all(
			MESSAGE_NAMESPACES.map((namespace) =>
				Promise.all([
					loadMessages(namespace, DEFAULT_LOCALE),
					loadMessages(namespace, locale),
				])
			)
		);
		for (const [defaultMessages, localeMessages] of loadedNamespaces) {
			expect(messageKeys(localeMessages)).toEqual(messageKeys(defaultMessages));
		}

		const [files, invitation] = await Promise.all([
			loadMessages("Files", locale),
			loadMessages("Invitation", locale),
		]);

		const t = createTranslator({
			locale,
			messages: { Files: files },
			namespace: "Files.dialogs",
			onError(error) {
				throw error;
			},
		});

		const folder = "Workspace";
		const empty = t("deleteFolderDescription", { count: 0, name: folder });
		const nonEmpty = t("deleteFolderDescription", { count: 2, name: folder });
		expect(empty).toContain(folder);
		expect(nonEmpty).toContain(folder);
		expect(nonEmpty).not.toBe(empty);
		expect(
			t.rich("renameFolderDescription", {
				label: (chunks) => `[${chunks}]`,
				name: folder,
			})
		).toContain(`[${folder}]`);

		const invite = createTranslator({
			locale,
			messages: { Invitation: invitation },
			namespace: "Invitation",
			onError(error) {
				throw error;
			},
		});
		expect(invite("join", { organization: folder })).toContain(folder);
		expect(invite("role", { role: "member" })).not.toBe("member");
		expect(invite("role", { role: "custom" })).toBe("custom");
		expect(
			invite.rich("emailMismatch", {
				address: (chunks) => `[${chunks}]`,
				invited: "invited@example.test",
				signedIn: "signed-in@example.test",
			})
		).toContain("[invited@example.test]");
	}
);
