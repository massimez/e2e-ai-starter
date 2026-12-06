import { fetchInternalAuthJson } from "@workspace/web-core/auth-server";
import { cache } from "react";

export {
	fetchInternalApiData,
	getServerSession,
	type ServerSession,
} from "@workspace/web-core/auth-server";

export interface ServerOrganization {
	id: string;
	logo?: string | null;
	name: string;
	slug: string;
}

/**
 * Deduplicated per-request organization membership lookup.
 * Returns `null` when unavailable so transient errors do not trigger false onboarding redirects.
 */
export const getServerOrganizations = cache(
	async (): Promise<ServerOrganization[] | null> => {
		const data = await fetchInternalAuthJson<ServerOrganization[] | unknown>(
			"/api/auth/organization/list"
		);
		return Array.isArray(data) ? (data as ServerOrganization[]) : null;
	}
);

/**
 * Deduplicated lookup for the user's persisted default organization ID.
 */
export const getServerDefaultOrganizationId = cache(
	async (): Promise<string | null> => {
		const payload = await fetchInternalAuthJson<{
			data?: { defaultOrganizationId?: string | null };
		}>("/api/organizations/default");
		return payload?.data?.defaultOrganizationId ?? null;
	}
);
