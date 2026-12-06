"use client";

import { QueryProvider } from "@workspace/web-core/providers";
import type { ReactNode } from "react";
import { useSession } from "@/lib/auth-client";

export function AdminQueryProvider({ children }: { children: ReactNode }) {
	return <QueryProvider useSession={useSession}>{children}</QueryProvider>;
}
