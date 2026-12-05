"use client";

import {
	QueryClient,
	QueryClientProvider,
	useQueryClient,
} from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useSession } from "@/lib/auth-client";

function SessionCacheSync() {
	const queryClient = useQueryClient();
	const { data, isPending } = useSession();
	const previousUserIdRef = useRef<string | null>(null);

	useEffect(() => {
		if (isPending) {
			return;
		}
		const currentUserId = data?.user?.id ?? null;
		const previousUserId = previousUserIdRef.current;
		previousUserIdRef.current = currentUserId;

		if (previousUserId !== null && previousUserId !== currentUserId) {
			queryClient.clear();
		}
	}, [data?.user?.id, isPending, queryClient]);

	return null;
}

export function QueryProvider({ children }: { children: ReactNode }) {
	const [queryClient] = useState(
		() =>
			new QueryClient({
				defaultOptions: {
					mutations: {
						retry: 0,
					},
					queries: {
						refetchOnWindowFocus: false,
						retry: 1,
						staleTime: 30_000,
					},
				},
			})
	);

	return (
		<QueryClientProvider client={queryClient}>
			<SessionCacheSync />
			{children}
		</QueryClientProvider>
	);
}
