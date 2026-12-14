"use client";

import { Button } from "@workspace/ui/components/button";
import { Cookie } from "lucide-react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import type { AppLocale } from "@/i18n/locales";
import { buildLocalizedPath } from "@/i18n/routing";
import {
	COOKIE_CONSENT_OPEN_EVENT,
	type CookieConsentChoice,
	saveClientCookieConsent,
} from "@/lib/cookie-consent";

export function CookieConsentBanner({
	initialConsent,
}: {
	initialConsent: CookieConsentChoice | null;
}) {
	const t = useTranslations("Shell.cookieBanner");
	const locale = useLocale() as AppLocale;
	const [isOpen, setIsOpen] = useState(initialConsent === null);

	useEffect(() => {
		const handleOpen = () => setIsOpen(true);
		window.addEventListener(COOKIE_CONSENT_OPEN_EVENT, handleOpen);
		return () => {
			window.removeEventListener(COOKIE_CONSENT_OPEN_EVENT, handleOpen);
		};
	}, []);

	if (!isOpen) {
		return null;
	}

	const handleSelect = (choice: CookieConsentChoice) => {
		saveClientCookieConsent(choice);
		setIsOpen(false);
	};

	const cookiesHref = buildLocalizedPath(locale, "/cookies");

	return (
		<section
			aria-label={t("ariaLabel")}
			className="border-border/80 bg-background/95 ring-border/40 fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 mx-auto max-w-3xl rounded-2xl border p-4 shadow-xl ring-1 backdrop-blur-md sm:inset-x-4 sm:bottom-4 sm:rounded-xl sm:p-4"
		>
			<div className="flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-5">
				<div className="space-y-1.5 text-start">
					<div className="flex items-center gap-2">
						<div className="bg-primary/10 text-primary flex size-7 shrink-0 items-center justify-center rounded-lg">
							<Cookie aria-hidden="true" className="size-3.5" />
						</div>
						<p className="text-foreground text-sm font-semibold">
							{t("title")}
						</p>
					</div>
					<p className="text-muted-foreground text-xs leading-relaxed text-pretty">
						{t("description")}{" "}
						<Link
							className="text-foreground hover:text-primary font-medium whitespace-nowrap underline underline-offset-4 transition-colors"
							href={cookiesHref}
						>
							{t("policyLink")}
						</Link>
					</p>
				</div>

				<div className="grid w-full shrink-0 grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center">
					<Button
						className="h-10 w-full sm:h-9 sm:w-auto"
						onClick={() => handleSelect("essential")}
						size="sm"
						type="button"
						variant="outline"
					>
						{t("essentialOnly")}
					</Button>
					<Button
						className="h-10 w-full sm:h-9 sm:w-auto"
						onClick={() => handleSelect("all")}
						size="sm"
						type="button"
						variant="primary"
					>
						{t("acceptAll")}
					</Button>
				</div>
			</div>
		</section>
	);
}
