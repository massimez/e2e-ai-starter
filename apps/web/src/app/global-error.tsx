"use client";

import { GlobalErrorView } from "@workspace/web-core/components/global-error-view";

export default function GlobalError({
	error,
	reset,
}: {
	error: Error & { digest?: string };
	reset: () => void;
}) {
	return <GlobalErrorView error={error} reset={reset} />;
}
