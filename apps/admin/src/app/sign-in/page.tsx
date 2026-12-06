import { APP_CONFIG } from "@workspace/shared/config";
import { BrandMark } from "@workspace/ui/components/brand-mark";
import { sanitizeInternalRedirect } from "@workspace/ui/lib/utils";
import {
	getServerSession,
	hasActiveBan,
	isActivePlatformAdmin,
} from "@workspace/web-core/auth-server";
import { ThemeToggle } from "@workspace/web-core/components/theme-toggle";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AdminAccessDeniedCard } from "./_components/admin-access-denied-card";
import { AdminSignInClient } from "./_components/admin-sign-in-client";

export default async function AdminSignInPage({
	searchParams,
}: {
	searchParams: Promise<{
		callbackUrl?: string | string[];
		error?: string | string[];
		reauth?: string | string[];
	}>;
}) {
	const [session, requestHeaders, resolvedParams] = await Promise.all([
		getServerSession(),
		headers(),
		searchParams,
	]);

	const rawCallback =
		typeof resolvedParams.callbackUrl === "string"
			? resolvedParams.callbackUrl
			: undefined;
	const sanitizedCallback = sanitizeInternalRedirect(rawCallback);
	const callbackPath = sanitizedCallback
		? URL.parse(sanitizedCallback, "http://localhost")?.pathname
		: undefined;
	const callbackUrl =
		sanitizedCallback &&
		callbackPath !== "/sign-in" &&
		!callbackPath?.startsWith("/sign-in/")
			? sanitizedCallback
			: "/";

	const isReauth = resolvedParams.reauth === "1";
	const isAdminSession = isActivePlatformAdmin(session);

	if (isAdminSession && !isReauth) {
		redirect(callbackUrl);
	}

	const nonce = requestHeaders.get("x-nonce") ?? undefined;
	const isBanned = Boolean(session?.user && hasActiveBan(session.user));

	return (
		<div className="bg-background flex min-h-screen flex-col">
			<header className="border-border/70 border-b">
				<div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
					<div className="flex items-center gap-2.5 text-base font-semibold tracking-tight">
						<BrandMark className="h-7 w-7" />
						<span>{APP_CONFIG.name}</span>
					</div>
					<ThemeToggle />
				</div>
			</header>

			<main
				className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-12"
				id="main-content"
				tabIndex={-1}
			>
				{session?.user && !isAdminSession ? (
					<AdminAccessDeniedCard
						email={session.user.email}
						isBanned={isBanned}
					/>
				) : (
					<AdminSignInClient callbackUrl={callbackUrl} nonce={nonce} />
				)}
			</main>
		</div>
	);
}
