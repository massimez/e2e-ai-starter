"use client";

import { Button } from "@workspace/ui/components/button";
import { useEffect } from "react";

export default function AdminError({
	error,
	reset,
}: {
	error: Error & { digest?: string };
	reset: () => void;
}) {
	useEffect(() => {
		console.error("[admin] Unhandled route error", error);
	}, [error]);

	return (
		<main className="bg-background mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-4 px-4 text-center">
			<h1 className="text-2xl font-semibold tracking-tight">
				Something went wrong
			</h1>
			<p className="text-muted-foreground text-sm">
				An unexpected error occurred while loading the platform backoffice.
			</p>
			<Button onClick={() => reset()} size="sm" type="button" variant="outline">
				Try again
			</Button>
		</main>
	);
}
