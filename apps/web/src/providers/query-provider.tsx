"use client";

import { QueryProvider as BaseQueryProvider } from "@workspace/web-core/providers";
import type { ReactNode } from "react";
import { useSession } from "@/lib/auth-client";

export function QueryProvider({ children }: { children: ReactNode }) {
	return (
		<BaseQueryProvider useSession={useSession}>{children}</BaseQueryProvider>
	);
}
