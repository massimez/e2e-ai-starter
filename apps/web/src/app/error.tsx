"use client";

import { Button } from "@workspace/ui/components/button";
import { AlertCircle, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useEffect } from "react";
import { buildLocalizedPath } from "@/i18n/routing";

export default function ErrorPage({
	error,
	reset,
}: {
	error: Error & { digest?: string };
	reset: () => void;
}) {
	const locale = useLocale();
	const t = useTranslations("Shell");

	useEffect(() => {
		console.error("Route Error Boundary caught exception:", error);
	}, [error]);

	return (
		<div className="flex min-h-[60vh] flex-col items-center justify-center p-6 text-center">
			<div className="bg-destructive/10 text-destructive mb-4 flex h-14 w-14 items-center justify-center rounded-full">
				<AlertCircle className="h-8 w-8" />
			</div>
			<h1 className="mb-2 text-2xl font-bold tracking-tight">
				{t("errorPage.title")}
			</h1>
			<p className="text-muted-foreground mb-6 max-w-md text-sm">
				{t("errorPage.description")}
			</p>
			<div className="flex items-center gap-3">
				<Button
					className="gap-2"
					onClick={() => reset()}
					type="button"
					variant="primary"
				>
					<RotateCcw className="h-4 w-4" />
					{t("errorPage.tryAgain")}
				</Button>
				<Button asChild variant="outline">
					<Link href={buildLocalizedPath(locale)}>
						{t("errorPage.returnHome")}
					</Link>
				</Button>
			</div>
		</div>
	);
}
