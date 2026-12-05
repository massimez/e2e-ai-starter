"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useSession } from "@/lib/auth-client";
import { useAuthModal } from "@/providers/auth-provider";

const PILL_BUTTON_CLASS =
	"inline-flex h-11 items-center gap-2 rounded-full bg-primary px-6 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none";

export function HeroPillCta() {
	const t = useTranslations("Home");
	const { data: session, isPending } = useSession();
	const { openSignIn } = useAuthModal();

	if (isPending || session?.user) {
		return (
			<Link className={PILL_BUTTON_CLASS} href="/dashboard">
				<span>{t("hero.primaryCta")}</span>
				<ArrowRight aria-hidden="true" className="size-4 rtl:rotate-180" />
			</Link>
		);
	}

	return (
		<button
			className={PILL_BUTTON_CLASS}
			onClick={() =>
				openSignIn({
					redirectTo: "/dashboard",
					socialRedirectTo: "/dashboard",
				})
			}
			type="button"
		>
			<span>{t("hero.primaryCta")}</span>
			<ArrowRight aria-hidden="true" className="size-4 rtl:rotate-180" />
		</button>
	);
}
