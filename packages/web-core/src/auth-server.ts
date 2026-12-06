import { isPlatformAdminRole } from "@workspace/shared/permissions";
import { headers } from "next/headers";
import { cache } from "react";
import { getInternalApiUrl } from "./env";

export interface ServerSession {
	session: {
		activeOrganizationId?: string | null;
		id: string;
		impersonatedBy?: string | null;
	};
	user: {
		banExpires?: string | Date | null;
		banned?: boolean | null;
		createdAt: string | Date;
		email: string;
		id: string;
		image?: string | null;
		locale?: string | null;
		name: string;
		role?: string | null;
		twoFactorEnabled?: boolean | null;
	};
}

export function hasActiveBan(
	user: Pick<ServerSession["user"], "banExpires" | "banned">
): boolean {
	if (!user.banned) {
		return false;
	}
	if (!user.banExpires) {
		return true;
	}
	const expiresAt = new Date(user.banExpires).getTime();
	return Number.isFinite(expiresAt) && expiresAt > Date.now();
}

export function isActivePlatformAdmin(
	session: ServerSession | null | undefined
): boolean {
	if (!session?.user) {
		return false;
	}
	return (
		!(session.session.impersonatedBy || hasActiveBan(session.user)) &&
		isPlatformAdminRole(session.user.role)
	);
}

export async function fetchInternalAuthJson<T>(
	path: string,
	organizationId?: string
): Promise<T | null> {
	const headerList = await headers();
	const cookieHeader = headerList.get("cookie") ?? "";
	if (!cookieHeader) {
		return null;
	}

	try {
		const res = await fetch(`${getInternalApiUrl()}${path}`, {
			cache: "no-store",
			headers: {
				cookie: cookieHeader,
				...(organizationId ? { "x-organization-id": organizationId } : {}),
			},
			signal: AbortSignal.timeout(5000),
		});

		if (!res.ok) {
			return null;
		}

		return (await res.json()) as T;
	} catch (error) {
		console.error("[web-core] Internal auth fetch failed", { error, path });
		return null;
	}
}

export async function fetchInternalApiData<T>(
	path: string,
	organizationId?: string
): Promise<T | null> {
	const payload = await fetchInternalAuthJson<{ data?: T; success?: boolean }>(
		path,
		organizationId
	);
	return payload?.success && payload.data !== undefined ? payload.data : null;
}

/**
 * Deduplicated per-request session lookup forwarded to the Hono backend API.
 */
export const getServerSession = cache(
	async (): Promise<ServerSession | null> => {
		const data = await fetchInternalAuthJson<ServerSession | null>(
			"/api/auth/get-session"
		);
		return data?.user ? data : null;
	}
);
