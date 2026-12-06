"use client";

import { useEffect } from "react";

export default function AdminGlobalError({
	error,
	reset,
}: {
	error: Error & { digest?: string };
	reset: () => void;
}) {
	useEffect(() => {
		console.error("[admin] Unhandled global error", error);
	}, [error]);

	return (
		<html dir="ltr" lang="en">
			<body className="bg-background text-foreground flex min-h-screen items-center justify-center px-4 font-sans antialiased">
				<main className="mx-auto flex max-w-md flex-col items-center gap-4 text-center">
					<h1 className="text-2xl font-semibold tracking-tight">
						Unexpected application error
					</h1>
					<p className="text-muted-foreground text-sm">
						Reload the page or retry to recover the backoffice session.
					</p>
					<button
						className="border-border hover:bg-accent rounded-md border px-3 py-1.5 text-sm font-medium transition-colors"
						onClick={() => reset()}
						type="button"
					>
						Try again
					</button>
				</main>
			</body>
		</html>
	);
}
