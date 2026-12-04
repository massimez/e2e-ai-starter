import {
	dehydrate,
	HydrationBoundary,
	QueryClient,
} from "@tanstack/react-query";
import type {
	AiAgentsResponse,
	AiThreadsResponse,
} from "@workspace/ai-core/contracts";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { IntlScope } from "@/i18n/intl-scope";
import { getScopedTranslations } from "@/i18n/server";
import {
	fetchInternalApiData,
	getServerDefaultOrganizationId,
	getServerSession,
} from "@/lib/auth-server";
import { AiWorkspaceClient } from "./_components/ai-workspace-client";

export async function generateMetadata(): Promise<Metadata> {
	const t = await getScopedTranslations("Ai.metadata");
	return { description: t("description"), title: t("title") };
}

export default async function DashboardAiPage() {
	const session = await getServerSession();
	if (!session?.user) {
		redirect("/?auth=signin&callbackUrl=/dashboard/ai");
	}

	const activeOrgId =
		session.session.activeOrganizationId ??
		(await getServerDefaultOrganizationId());
	const queryClient = new QueryClient();

	if (activeOrgId) {
		const [agents, threads] = await Promise.all([
			fetchInternalApiData<AiAgentsResponse>("/api/ai/agents", activeOrgId),
			fetchInternalApiData<AiThreadsResponse>(
				"/api/ai/threads?limit=20&page=0",
				activeOrgId
			),
		]);
		if (agents) {
			queryClient.setQueryData(["ai", "agents", activeOrgId], agents);
		}
		if (threads) {
			queryClient.setQueryData(
				["ai", "threads", activeOrgId, session.user.id, 0],
				threads
			);
		}
	}

	return (
		<div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
			<IntlScope namespaces={["Ai"]}>
				<HydrationBoundary state={dehydrate(queryClient)}>
					<Suspense fallback={null}>
						<AiWorkspaceClient />
					</Suspense>
				</HydrationBoundary>
			</IntlScope>
		</div>
	);
}
