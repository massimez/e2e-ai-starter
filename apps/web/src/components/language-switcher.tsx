"use client";

import { Button } from "@workspace/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu";
import { Languages } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { hasLocale, useLocale, useTranslations } from "next-intl";
import { useTransition } from "react";
import { toast } from "sonner";
import { type AppLocale, getLocaleDirection, LOCALES } from "@/i18n/locales";
import { replacePathnameLocale } from "@/i18n/routing";
import { setLocalePreference } from "@/i18n/set-locale-preference";
import {
	authClient,
	getSessionImpersonatedBy,
	useSession,
} from "@/lib/auth-client";

const LANGUAGE_NAMES = {
	ar: "العربية",
	en: "English",
	fr: "Français",
} satisfies Record<AppLocale, string>;

export function LanguageSwitcher() {
	const locale = useLocale();
	const pathname = usePathname();
	const router = useRouter();
	const t = useTranslations("Shell");
	const { data: session, isPending: isSessionPending } = useSession();
	const [isChanging, startTransition] = useTransition();

	function changeLanguage(value: string) {
		if (!hasLocale(LOCALES, value) || value === locale || isChanging) {
			return;
		}

		startTransition(async () => {
			try {
				if (session?.user && !getSessionImpersonatedBy(session)) {
					const { error } = await authClient.updateUser({ locale: value });
					const isUnauthorized =
						error?.status === 401 ||
						error?.code === "UNAUTHORIZED" ||
						error?.code === "SESSION_EXPIRED";
					if (error && !isUnauthorized) {
						throw new Error(error.message || t("languageError"));
					}
				}
				await setLocalePreference(value);
				const nextPathname = replacePathnameLocale(pathname, value);
				if (nextPathname) {
					const { hash, search } = window.location;
					router.replace(`${nextPathname}${search}${hash}`);
				}
			} catch (error) {
				console.error("Could not change the display language", error);
				toast.error(t("languageError"));
			}
		});
	}

	return (
		<DropdownMenu dir={getLocaleDirection(locale)}>
			<DropdownMenuTrigger asChild>
				<Button
					aria-label={t("language")}
					className="size-9 rounded-lg"
					disabled={isSessionPending || isChanging}
					size="icon"
					type="button"
					variant="ghost"
				>
					<Languages aria-hidden="true" className="size-4" />
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="w-40">
				<DropdownMenuRadioGroup
					aria-label={t("language")}
					onValueChange={changeLanguage}
					value={locale}
				>
					{LOCALES.map((language) => (
						<DropdownMenuRadioItem key={language} value={language}>
							<span dir="auto" lang={language}>
								{LANGUAGE_NAMES[language]}
							</span>
						</DropdownMenuRadioItem>
					))}
				</DropdownMenuRadioGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
