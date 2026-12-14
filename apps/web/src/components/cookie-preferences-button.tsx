"use client";

import { openCookieConsentBanner } from "@/lib/cookie-consent";

export function CookiePreferencesButton({ label }: { label: string }) {
	return (
		<button
			className="text-muted-foreground hover:text-foreground focus-visible:ring-ring cursor-pointer rounded-sm text-start text-xs transition-colors focus-visible:ring-2 focus-visible:outline-none"
			onClick={openCookieConsentBanner}
			type="button"
		>
			{label}
		</button>
	);
}
