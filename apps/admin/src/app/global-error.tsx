"use client";

import { GlobalErrorView } from "@workspace/web-core/components/global-error-view";

export default function AdminGlobalError({
	error,
	reset,
}: {
	error: Error & { digest?: string };
	reset: () => void;
}) {
	return (
		<GlobalErrorView
			actionLabel="Try again"
			description="Reload the page or retry to recover the backoffice session."
			dir="ltr"
			error={error}
			logPrefix="[admin] Unhandled global error"
			reset={reset}
			title="Unexpected application error"
		/>
	);
}
