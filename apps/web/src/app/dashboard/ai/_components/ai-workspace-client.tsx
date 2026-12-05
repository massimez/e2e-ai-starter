"use client";

import type { UIMessage } from "ai";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { getSessionImpersonatedBy } from "@/lib/auth-client";
import { useCurrentOrganization } from "@/lib/organization-hooks";
import { AiChatSessionPane } from "./ai-chat-pane";
import {
	ThreadHistorySidebar,
	WorkspaceBriefCard,
	WorkspaceWalletCard,
} from "./ai-sidebar-cards";
import {
	AiWorkspaceBanner,
	ThreadErrorCard,
	ThreadLoadingCard,
} from "./ai-workspace-banner";
import {
	resolveAgentStatus,
	syncThreadQueryParam,
	useAiWorkspaceData,
} from "./use-ai-workspace";

function AiWorkspaceSidebar({
	activeOrgId,
	activeThreadId,
	agentStatus,
	canExecuteAi,
	canReadWallet,
	deleteThreadMutation,
	handleSelectThread,
	hasPermission,
	impersonated,
	invalidateWallet,
	isRoleResolved,
	isWalletError,
	selectedModelId,
	setThreadPage,
	threadPage,
	threadsQuery,
	wallet,
	workspaceKey,
}: {
	activeOrgId: string | undefined;
	activeThreadId: string | null;
	agentStatus: {
		apiKeyEnvVars: string[];
		availableModels: {
			configured: boolean;
			id: string;
			label: string;
			providerId: string;
		}[];
		defaultAgentId: string;
		isConfigured: boolean;
		modelLabel: string;
		providerLabel: string;
		semanticRecall: boolean;
	};
	canExecuteAi: boolean;
	canReadWallet: boolean;
	deleteThreadMutation: ReturnType<
		typeof useAiWorkspaceData
	>["deleteThreadMutation"];
	handleSelectThread: (threadId: string) => void;
	hasPermission: (permission: string) => boolean;
	impersonated: boolean;
	invalidateWallet: () => void;
	isRoleResolved: boolean;
	isWalletError: boolean;
	selectedModelId: string;
	setThreadPage: React.Dispatch<React.SetStateAction<number>>;
	threadPage: number;
	threadsQuery: ReturnType<typeof useAiWorkspaceData>["threadsQuery"];
	wallet:
		| {
				balance: number;
				entries: {
					createdAt: string;
					delta: number;
					id: string;
					kind:
						| "grant"
						| "purchase"
						| "refund_clawback"
						| "reversal"
						| "workspace_brief";
				}[];
				prices: { workspace_brief: number };
		  }
		| undefined;
	workspaceKey: string;
}) {
	return (
		<div className="order-2 flex flex-col gap-4 lg:order-1">
			{canReadWallet ? (
				<WorkspaceWalletCard
					canManageBilling={!impersonated && hasPermission("billing:manage")}
					isError={isWalletError}
					wallet={wallet}
				/>
			) : null}
			<ThreadHistorySidebar
				activeThreadId={activeThreadId}
				canDeleteThreads={canExecuteAi}
				deleteError={
					deleteThreadMutation.isError
						? deleteThreadMutation.error.message
						: null
				}
				deletingThreadId={
					deleteThreadMutation.isPending
						? (deleteThreadMutation.variables ?? null)
						: null
				}
				hasMore={threadsQuery.data?.hasMore ?? false}
				isError={threadsQuery.isError}
				isPending={threadsQuery.isPending}
				onDeleteThread={(threadIdToDelete) =>
					deleteThreadMutation.mutate(threadIdToDelete)
				}
				onPageChange={setThreadPage}
				onSelectThread={handleSelectThread}
				page={threadPage}
				threads={threadsQuery.data?.threads ?? []}
			/>
			<WorkspaceBriefCard
				activeOrgId={activeOrgId}
				canExecuteAi={!impersonated && (!isRoleResolved || canExecuteAi)}
				creditCost={wallet?.prices.workspace_brief}
				isConfigured={agentStatus.isConfigured}
				key={workspaceKey}
				modelId={selectedModelId || undefined}
				onSettled={invalidateWallet}
			/>
		</div>
	);
}

function createWorkspaceChatRenderer({
	activeOrg,
	activeOrgId,
	activeThreadId,
	agentStatus,
	agentsQuery,
	canExecuteAi,
	handleNewConversation,
	hasPermission,
	impersonated,
	invalidateConversation,
	invalidateThreadsList,
	isRoleResolved,
	loadedMessages,
	selectedExistingThreadId,
	selectedModelId,
	sessionKey,
	threadDetailQuery,
}: {
	activeOrg: ReturnType<typeof useCurrentOrganization>["activeOrg"];
	activeOrgId: string | undefined;
	activeThreadId: string | null;
	agentStatus: ReturnType<typeof resolveAgentStatus>;
	agentsQuery: ReturnType<typeof useAiWorkspaceData>["agentsQuery"];
	canExecuteAi: boolean;
	handleNewConversation: () => void;
	hasPermission: (permission: string) => boolean;
	impersonated: boolean;
	invalidateConversation: () => void;
	invalidateThreadsList: () => void;
	isRoleResolved: boolean;
	loadedMessages: UIMessage[];
	selectedExistingThreadId: string | null;
	selectedModelId: string;
	sessionKey: string;
	threadDetailQuery: ReturnType<typeof useAiWorkspaceData>["threadDetailQuery"];
}) {
	const renderMainChatPane = () => {
		if (
			!activeThreadId ||
			(selectedExistingThreadId && threadDetailQuery.isPending)
		) {
			return <ThreadLoadingCard />;
		}
		if (
			selectedExistingThreadId &&
			threadDetailQuery.isError &&
			!threadDetailQuery.data
		) {
			return (
				<ThreadErrorCard
					errorMessage={threadDetailQuery.error.message}
					onNewConversation={handleNewConversation}
					onRetry={() => {
						void threadDetailQuery.refetch();
					}}
				/>
			);
		}
		return (
			<AiChatSessionPane
				activeOrgId={activeOrgId}
				activeOrgName={activeOrg?.name ?? null}
				agentId={agentStatus.defaultAgentId}
				apiKeyEnvVars={agentStatus.apiKeyEnvVars}
				canExecuteAi={canExecuteAi}
				canReadStorage={hasPermission("storage:read")}
				initialMessages={loadedMessages}
				isConfigured={agentStatus.isConfigured}
				isImpersonated={impersonated}
				isRoleResolved={isRoleResolved}
				isStatusPending={agentsQuery.isPending}
				key={sessionKey}
				modelId={selectedModelId || undefined}
				onConversationFinished={invalidateConversation}
				onThreadTitleGenerated={invalidateThreadsList}
				providerLabel={agentStatus.providerLabel}
				statusError={agentsQuery.isError ? agentsQuery.error.message : null}
				threadDetailUpdatedAt={
					selectedExistingThreadId && threadDetailQuery.data
						? threadDetailQuery.dataUpdatedAt
						: 0
				}
				threadId={activeThreadId}
			/>
		);
	};
	return { renderMainChatPane };
}

function useWorkspaceThreadSelection({
	activeOrgId,
	initialUrlThread,
}: {
	activeOrgId: string | undefined;
	initialUrlThread: string | null;
}) {
	const [activeThreadId, setActiveThreadId] = useState<string | null>(
		initialUrlThread
	);
	const [selectedExistingThreadId, setSelectedExistingThreadId] = useState<
		string | null
	>(initialUrlThread);
	const [threadPage, setThreadPage] = useState(0);
	const [selectedModelId, setSelectedModelId] = useState("");
	const previousOrgIdRef = useRef<string | undefined>(undefined);

	useEffect(() => {
		if (activeOrgId) {
			const previousOrgId = previousOrgIdRef.current;
			previousOrgIdRef.current = activeOrgId;
			if (previousOrgId && previousOrgId !== activeOrgId) {
				setThreadPage(0);
				setSelectedExistingThreadId(null);
				setActiveThreadId(crypto.randomUUID());
				syncThreadQueryParam(null);
				return;
			}
		}
		if (activeThreadId === null) {
			setActiveThreadId(crypto.randomUUID());
		}
	}, [activeOrgId, activeThreadId]);

	const handleNewConversation = () => {
		setSelectedExistingThreadId(null);
		setActiveThreadId(crypto.randomUUID());
		syncThreadQueryParam(null);
	};

	const handleSelectThread = (threadId: string) => {
		setSelectedExistingThreadId(threadId);
		setActiveThreadId(threadId);
		syncThreadQueryParam(threadId);
	};
	return {
		activeThreadId,
		handleNewConversation,
		handleSelectThread,
		selectedExistingThreadId,
		selectedModelId,
		setSelectedModelId,
		setThreadPage,
		threadPage,
	};
}

export function AiWorkspaceClient() {
	const tStatus = useTranslations("Ai.status");
	const searchParams = useSearchParams();
	const initialUrlThread = searchParams.get("thread")?.trim() || null;

	const {
		activeOrg,
		activeOrgId,
		currentUserRole,
		hasPermission,
		isLoading: orgLoading,
		isPermissionsPending,
		session,
	} = useCurrentOrganization();
	const impersonated = Boolean(getSessionImpersonatedBy(session));

	const {
		activeThreadId,
		handleNewConversation,
		handleSelectThread,
		selectedExistingThreadId,
		selectedModelId,
		setSelectedModelId,
		setThreadPage,
		threadPage,
	} = useWorkspaceThreadSelection({ activeOrgId, initialUrlThread });

	const canReadWallet = Boolean(session?.user.id && hasPermission("ai:read"));
	const {
		agentsQuery,
		deleteThreadMutation,
		invalidateConversation,
		invalidateThreadsList,
		invalidateWallet,
		isWalletError,
		threadDetailQuery,
		threadsQuery,
		wallet,
	} = useAiWorkspaceData({
		activeOrgId,
		activeThreadId,
		canReadWallet,
		currentUserId: session?.user.id,
		onDeletedActiveThread: handleNewConversation,
		page: threadPage,
		selectedExistingThreadId,
	});

	const isRoleResolved =
		!(orgLoading || isPermissionsPending) && currentUserRole !== null;
	const canExecuteAi = !impersonated && hasPermission("ai:execute");
	const agentStatus = resolveAgentStatus({
		data: agentsQuery.data,
		isError: agentsQuery.isError,
		isPending: agentsQuery.isPending,
		labels: {
			checkingModel: tStatus("checkingModel"),
			defaultProvider: tStatus("defaultProvider"),
			notConfigured: tStatus("notConfigured"),
			statusUnavailable: tStatus("statusUnavailable"),
		},
	});
	const loadedMessages =
		selectedExistingThreadId && threadDetailQuery.data
			? (threadDetailQuery.data.messages as unknown as UIMessage[])
			: [];

	const workspaceKey = `${session?.user.id ?? "anonymous"}:${activeOrgId ?? "none"}`;
	const sessionKey = `${workspaceKey}:${activeThreadId ?? "initializing"}`;

	const { renderMainChatPane } = createWorkspaceChatRenderer({
		activeOrg,
		activeOrgId,
		activeThreadId,
		agentStatus,
		agentsQuery,
		canExecuteAi,
		handleNewConversation,
		hasPermission,
		impersonated,
		invalidateConversation,
		invalidateThreadsList,
		isRoleResolved,
		loadedMessages,
		selectedExistingThreadId,
		selectedModelId,
		sessionKey,
		threadDetailQuery,
	});

	return (
		<div className="flex flex-col gap-6">
			<AiWorkspaceBanner
				availableModels={agentStatus.availableModels}
				modelLabel={agentStatus.modelLabel}
				onNewConversation={handleNewConversation}
				onSelectModel={setSelectedModelId}
				selectedModelId={selectedModelId}
				semanticRecall={agentStatus.semanticRecall}
			/>

			<div className="grid grid-cols-1 gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
				<AiWorkspaceSidebar
					activeOrgId={activeOrgId}
					activeThreadId={activeThreadId}
					agentStatus={agentStatus}
					canExecuteAi={canExecuteAi}
					canReadWallet={canReadWallet}
					deleteThreadMutation={deleteThreadMutation}
					handleSelectThread={handleSelectThread}
					hasPermission={hasPermission}
					impersonated={impersonated}
					invalidateWallet={invalidateWallet}
					isRoleResolved={isRoleResolved}
					isWalletError={isWalletError}
					selectedModelId={selectedModelId}
					setThreadPage={setThreadPage}
					threadPage={threadPage}
					threadsQuery={threadsQuery}
					wallet={wallet}
					workspaceKey={workspaceKey}
				/>

				<div className="order-1 min-w-0 lg:order-2">{renderMainChatPane()}</div>
			</div>
		</div>
	);
}
