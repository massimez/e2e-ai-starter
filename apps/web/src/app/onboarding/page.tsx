import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { IntlScope } from "@/i18n/intl-scope";
import { getScopedTranslations } from "@/i18n/server";
import { getServerOrganizations, getServerSession } from "@/lib/auth-server";
import { resolveSafeOnboardingRedirect } from "./_components/onboarding-redirect";
import { OnboardingWorkspaceForm } from "./_components/onboarding-workspace-form";

export async function generateMetadata(): Promise<Metadata> {
	const t = await getScopedTranslations("Onboarding.metadata");
	return {
		description: t("description"),
		robots: {
			follow: false,
			index: false,
		},
		title: t("title"),
	};
}

export default async function OnboardingPage({
	searchParams,
}: {
	searchParams: Promise<{ next?: string | string[] }>;
}) {
	const [session, organizations, resolvedSearchParams] = await Promise.all([
		getServerSession(),
		getServerOrganizations(),
		searchParams,
	]);

	if (!session?.user) {
		redirect("/?auth=signin&callbackUrl=/onboarding");
	}

	const nextPath = resolveSafeOnboardingRedirect(resolvedSearchParams.next);

	if (organizations && organizations.length > 0) {
		redirect(nextPath);
	}

	return (
		<IntlScope namespaces={["Onboarding"]}>
			<OnboardingWorkspaceForm
				nextPath={nextPath}
				userEmail={session.user.email}
				userName={session.user.name}
			/>
		</IntlScope>
	);
}
