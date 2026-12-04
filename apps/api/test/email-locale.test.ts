import { afterEach, expect, mock, spyOn, test } from "bun:test";
import { db } from "@workspace/db";
import { resolveRecipientLocale } from "../src/modules/email/recipient-locale";

afterEach(() => mock.restore());

test.each([
	{ saved: "ar", request: "fr", expected: "ar" },
	{ saved: undefined, request: "fr", expected: "fr" },
	{ saved: "invalid", request: "invalid", expected: "en" },
])(
	"prefers the saved email locale with a validated fallback",
	async (input) => {
		spyOn(db, "select").mockReturnValue({
			from: () => ({
				where: () => ({
					limit: () =>
						Promise.resolve(input.saved ? [{ locale: input.saved }] : []),
				}),
			}),
		} as never);
		expect(
			await resolveRecipientLocale("recipient@example.test", input.request)
		).toBe(input.expected);
	}
);
