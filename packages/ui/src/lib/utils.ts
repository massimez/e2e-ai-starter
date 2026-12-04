import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

/**
 * Merges Tailwind class names, resolving any conflicts.
 *
 * @param inputs - An array of class names to merge.
 * @returns A string of merged and optimized class names.
 */
export function cn(...inputs: ClassValue[]): string {
	return twMerge(clsx(inputs));
}

/**
 * Extracts a human-readable error message from a Fetch API Response.
 */
export async function extractErrorMessage(
	res: Response,
	fallbackMessage?: string
): Promise<string> {
	const fallback =
		fallbackMessage || res.statusText || `Request failed (${res.status})`;
	const rawText = await res.text().catch(() => "");
	if (!rawText) {
		return fallback;
	}

	try {
		const errorData = JSON.parse(rawText) as {
			error?:
				| {
						issues?: Array<{ message?: string }>;
						message?: string;
				  }
				| string;
			message?: string;
		};

		if (typeof errorData.error === "object" && errorData.error !== null) {
			const firstIssue = errorData.error.issues?.[0];
			if (firstIssue?.message) {
				return firstIssue.message;
			}
			if (errorData.error.message) {
				return errorData.error.message;
			}
		}

		if (typeof errorData.error === "string" && errorData.error.trim()) {
			return errorData.error;
		}

		if (typeof errorData.message === "string" && errorData.message.trim()) {
			return errorData.message;
		}

		return fallback;
	} catch {
		return rawText.slice(0, 200) || fallback;
	}
}

const INTERNAL_REDIRECT_ORIGIN = "https://internal.invalid";
const SLUG_NON_ALNUM_PATTERN = /[^a-z0-9]+/gu;
const SLUG_EDGE_HYPHENS_PATTERN = /^-+|-+$/gu;

function hasAsciiControlChar(value: string): boolean {
	for (let i = 0; i < value.length; i += 1) {
		const code = value.charCodeAt(i);
		if (code <= 0x1f || code === 0x7f) {
			return true;
		}
	}
	return false;
}

/**
 * Accepts only same-site app-relative paths (starting with `/` and not `//`).
 * Rejects protocol-relative URLs, backslashes, control chars, and external hosts
 * to prevent open redirects.
 */
export function sanitizeInternalRedirect(rawUrl: unknown): string | undefined {
	if (typeof rawUrl !== "string") {
		return undefined;
	}
	if (
		!rawUrl.startsWith("/") ||
		rawUrl.startsWith("//") ||
		rawUrl.includes("\\") ||
		hasAsciiControlChar(rawUrl)
	) {
		return undefined;
	}
	try {
		const parsed = new URL(rawUrl, INTERNAL_REDIRECT_ORIGIN);
		if (parsed.origin !== INTERNAL_REDIRECT_ORIGIN) {
			return undefined;
		}
		return rawUrl;
	} catch {
		return undefined;
	}
}

/**
 * Extracts a safe path+query+hash for same-origin relative or absolute URLs in browser contexts.
 */
export function sanitizeSameOriginPath(rawUrl: unknown): string | null {
	const internal = sanitizeInternalRedirect(rawUrl);
	if (internal) {
		return internal;
	}
	if (typeof rawUrl !== "string" || typeof window === "undefined") {
		return null;
	}
	try {
		const parsed = new URL(rawUrl, window.location.origin);
		if (parsed.origin === window.location.origin) {
			return (
				sanitizeInternalRedirect(
					`${parsed.pathname}${parsed.search}${parsed.hash}`
				) ?? null
			);
		}
	} catch {
		return null;
	}
	return null;
}

/**
 * Resolves a safe same-origin full URL, falling back when external or malformed.
 */
export function resolveSameOriginUrl(
	rawUrl: unknown,
	fallback: string
): string {
	if (typeof window === "undefined") {
		return fallback;
	}
	const safePath = sanitizeSameOriginPath(rawUrl);
	return safePath ? `${window.location.origin}${safePath}` : fallback;
}

/**
 * Normalizes display names or user input into lowercase hyphenated URL/role slugs.
 */
export function sanitizeSlug(raw: string): string {
	return raw
		.trim()
		.toLowerCase()
		.replace(SLUG_NON_ALNUM_PATTERN, "-")
		.replace(SLUG_EDGE_HYPHENS_PATTERN, "");
}
