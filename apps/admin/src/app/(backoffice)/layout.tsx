import { Badge } from "@workspace/ui/components/badge";
import {
	getServerSession,
	isActivePlatformAdmin,
} from "@workspace/web-core/auth-server";
import { AppHeader } from "@workspace/web-core/components/app-header";
import { ThemeToggle } from "@workspace/web-core/components/theme-toggle";
import { ShieldAlert } from "lucide-react";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { AdminAccountMenu } from "./_components/admin-account-menu";
import { AdminNav } from "./_components/admin-nav";

/**
 * Server-enforced Platform Backoffice layout.
 * Strictly verifies `session.user.role === "admin"` (Better Auth `admin()` plugin),
 * rejects impersonated or actively banned sessions, and never checks tenant `member.role`.
 */
export default async function AdminBackofficeLayout({
	children,
}: {
	children: ReactNode;
}) {
	const session = await getServerSession();
	if (!session?.user) {
		redirect("/sign-in");
	}
	if (!isActivePlatformAdmin(session)) {
		redirect("/sign-in?error=forbidden");
	}

	return (
		<div className="bg-background flex min-h-screen flex-col">
			<AppHeader
				actions={
					<div className="flex items-center gap-2">
						<Badge className="gap-1 font-mono text-[11px]" variant="warning">
							<ShieldAlert aria-hidden="true" className="size-3" />
							Platform Backoffice
						</Badge>
						<ThemeToggle />
						<AdminAccountMenu
							user={{
								email: session.user.email,
								image: session.user.image,
								name: session.user.name,
							}}
						/>
					</div>
				}
				brandHref="/"
			/>

			<div className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-8 sm:px-6 sm:py-10">
				<AdminNav />

				<main className="outline-none" id="main-content" tabIndex={-1}>
					{children}
				</main>
			</div>
		</div>
	);
}
