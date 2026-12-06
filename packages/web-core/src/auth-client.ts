"use client";

import { ac, roles } from "@workspace/shared/permissions";
import {
	emailOTPClient,
	inferAdditionalFields,
	organizationClient,
	twoFactorClient,
} from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

function resolveAuthBaseUrl(fallbackBaseUrl: string): string {
	if (typeof window !== "undefined") {
		return window.location.origin;
	}
	return (
		process.env.NEXT_PUBLIC_APP_URL ||
		process.env.NEXT_PUBLIC_API_URL ||
		fallbackBaseUrl
	);
}

const SHARED_USER_ADDITIONAL_FIELDS = {
	user: {
		banExpires: {
			required: false,
			type: "date",
		},
		banned: {
			required: false,
			type: "boolean",
		},
		firstName: {
			required: false,
			type: "string",
		},
		lastName: {
			required: false,
			type: "string",
		},
		locale: {
			required: false,
			type: "string",
		},
		role: {
			required: false,
			type: "string",
		},
	},
} as const;

export function createWebAuthClient(options?: { fallbackBaseUrl?: string }) {
	const fallbackBaseUrl = options?.fallbackBaseUrl ?? "http://localhost:3000";

	return createAuthClient({
		baseURL: resolveAuthBaseUrl(fallbackBaseUrl),
		plugins: [
			organizationClient({
				ac,
				dynamicAccessControl: {
					enabled: true,
				},
				roles,
			}),
			emailOTPClient(),
			twoFactorClient(),
			inferAdditionalFields(SHARED_USER_ADDITIONAL_FIELDS),
		],
	});
}

export function createAdminAuthClient(options?: { fallbackBaseUrl?: string }) {
	const fallbackBaseUrl = options?.fallbackBaseUrl ?? "http://localhost:3003";

	return createAuthClient({
		baseURL: resolveAuthBaseUrl(fallbackBaseUrl),
		plugins: [
			emailOTPClient(),
			twoFactorClient(),
			inferAdditionalFields(SHARED_USER_ADDITIONAL_FIELDS),
		],
	});
}
