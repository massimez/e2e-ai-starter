"use client";

import {
	QueryClient,
	QueryClientProvider,
	useQueryClient,
} from "@tanstack/react-query";
import { ThemeProvider as NextThemesProvider } from "next-themes";
import {
	type ComponentProps,
	type ReactNode,
	useEffect,
	useRef,
	useState,
} from "react";

export type SessionHook = () => {
	data?: { user?: { id?: string | null } | null } | null;
	isPending: boolean;
};

function SessionCacheSync({ useSession }: { useSession: SessionHook }) {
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

export function QueryProvider({
	children,
	useSession,
}: {
	children: ReactNode;
	useSession: SessionHook;
}) {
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
			<SessionCacheSync useSession={useSession} />
			{children}
		</QueryClientProvider>
	);
}

export function ThemeProvider({
	children,
	...props
}: ComponentProps<typeof NextThemesProvider>) {
	return <NextThemesProvider {...props}>{children}</NextThemesProvider>;
}
