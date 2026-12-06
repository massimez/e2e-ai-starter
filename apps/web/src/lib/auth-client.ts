"use client";

import { createWebAuthClient } from "@workspace/web-core/auth-client";
import { unsubscribeBrowserPush } from "./browser-push";

export const authClient = createWebAuthClient();
export const { useSession } = authClient;

export async function signOut() {
	try {
		await unsubscribeBrowserPush();
	} catch {
		console.warn("Could not completely remove browser push during sign-out");
	}
	return authClient.signOut();
}
