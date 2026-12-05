import { db } from "@workspace/db";
import { user } from "@workspace/db/schema";
import {
	type AppLocale,
	DEFAULT_LOCALE,
	localeSchema,
} from "@workspace/shared/locales";
import { logError } from "@workspace/shared/logger";
import { eq } from "drizzle-orm";

export async function resolveRecipientLocale(
	email: string,
	requestLocale?: string | null
): Promise<AppLocale> {
	const fallback = localeSchema.safeParse(requestLocale).data ?? DEFAULT_LOCALE;
	try {
		const [recipient] = await db
			.select({ locale: user.locale })
			.from(user)
			.where(eq(user.email, email.trim().toLowerCase()))
			.limit(1);

		return localeSchema.safeParse(recipient?.locale).data ?? fallback;
	} catch (error) {
		logError("Email:RecipientLocale", error);
		return fallback;
	}
}
