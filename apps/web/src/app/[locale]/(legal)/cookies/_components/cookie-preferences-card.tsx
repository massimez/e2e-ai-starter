"use client";

import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
	COOKIE_CONSENT_CHANGE_EVENT,
	type CookieConsentChoice,
	readClientCookieConsent,
	saveClientCookieConsent,
} from "@/lib/cookie-consent";

export function CookiePreferencesCard() {
	const t = useTranslations("Legal.cookies.preferences");
	const [choice, setChoice] = useState<CookieConsentChoice | null>(null);

	useEffect(() => {
		setChoice(readClientCookieConsent());
		const handleChange = (event: Event) => {
			const custom = event as CustomEvent<CookieConsentChoice>;
			setChoice(custom.detail ?? readClientCookieConsent());
		};
		window.addEventListener(COOKIE_CONSENT_CHANGE_EVENT, handleChange);
		return () => {
			window.removeEventListener(COOKIE_CONSENT_CHANGE_EVENT, handleChange);
		};
	}, []);

	const handleSelect = (next: CookieConsentChoice) => {
		saveClientCookieConsent(next);
		setChoice(next);
		toast.success(t("saved"));
	};

	let statusLabel = t("statusUnset");
	if (choice === "all") {
		statusLabel = t("statusAll");
	} else if (choice === "essential") {
		statusLabel = t("statusEssential");
	}

	return (
		<div className="border-border bg-muted/20 space-y-4 rounded-xl border p-5">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<h2 className="text-base font-semibold">{t("title")}</h2>
				<Badge variant={choice ? "secondary" : "outline"}>
					{t("currentStatus")}: {statusLabel}
				</Badge>
			</div>
			<p className="text-muted-foreground text-sm leading-relaxed">
				{t("description")}
			</p>
			<div className="flex flex-wrap gap-2">
				<Button
					onClick={() => handleSelect("essential")}
					size="sm"
					type="button"
					variant={choice === "essential" ? "primary" : "outline"}
				>
					{t("essentialOnly")}
				</Button>
				<Button
					onClick={() => handleSelect("all")}
					size="sm"
					type="button"
					variant={choice === "all" ? "primary" : "outline"}
				>
					{t("acceptAll")}
				</Button>
			</div>
		</div>
	);
}
