"use server";

import { cookies, headers } from "next/headers";
import { publicWebEnv } from "@/public-env";
import { LOCALE_COOKIE, localeSchema } from "./locales";

function isSecureRequest(requestHeaders: Headers): boolean {
	const forwardedProto = requestHeaders
		.get("x-forwarded-proto")
		?.split(",")[0]
		?.trim()
		.toLowerCase();
	if (forwardedProto) {
		return forwardedProto === "https";
	}
	const origin = requestHeaders.get("origin")?.trim().toLowerCase();
	if (origin) {
		return origin.startsWith("https://");
	}
	return publicWebEnv.appUrl.startsWith("https://");
}

export async function setLocalePreference(value: string) {
	const locale = localeSchema.parse(value);
	const [store, requestHeaders] = await Promise.all([cookies(), headers()]);
	store.set(LOCALE_COOKIE, locale, {
		httpOnly: true,
		maxAge: 60 * 60 * 24 * 365,
		path: "/",
		sameSite: "lax",
		secure: isSecureRequest(requestHeaders),
	});
}
