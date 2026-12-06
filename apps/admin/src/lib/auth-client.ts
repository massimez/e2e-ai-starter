"use client";

import { createAdminAuthClient } from "@workspace/web-core/auth-client";

export const authClient = createAdminAuthClient();
export const { useSession } = authClient;

export function signOut() {
	return authClient.signOut();
}
