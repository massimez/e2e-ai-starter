"use client";

import { useChat } from "@ai-sdk/react";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@workspace/ui/components/card";
import { DefaultChatTransport, type UIMessage } from "ai";
import {
	AlertCircle,
	Bot,
	Loader2,
	Send,
	Sparkles,
	Square,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import {
	type FormEvent,
	type KeyboardEvent,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { parseApiResponse } from "@/lib/api-client";
import {
	buildKeyedMessageParts,
	ChatMessagePart,
	type ChatMessagePartLabels,
	getStreamingAssistantStatus,
	hasVisibleMessageContent,
} from "./ai-chat-message-list";
import {
	resolveWorkspaceCitations,
	WorkspaceCitations,
	type WorkspaceCitationsLabels,
} from "./ai-chat-sources";

const STARTER_PROMPT_KEYS = [
	"starterPrompts.roleAndStorage",
	"starterPrompts.membersAndRoles",
	"starterPrompts.searchFilesAndKnowledge",
] as const;

function sanitizeLatestUserMessage(messages: UIMessage[]) {
	for (let index = messages.length - 1; index >= 0; index -= 1) {
		const candidate = messages[index];
		if (candidate?.role !== "user") {
			continue;
		}
		const textParts = candidate.parts.flatMap((part) => {
			if (part.type !== "text" || part.text.trim().length === 0) {
				return [];
			}
			return [
				{
					text: part.text,
					type: "text" as const,
					...(part.state === "done" || part.state === "streaming"
						? { state: part.state }
						: {}),
				},
			];
		});
		if (textParts.length === 0) {
			continue;
		}
		return [
			{
				...(candidate.id ? { id: candidate.id } : {}),
				parts: textParts,
				role: "user" as const,
			},
		];
	}
	return [];
}

function AssistantConfigNotice({
	apiKeyEnvVars,
	isConfigured,
	isStatusPending,
	providerLabel,
	statusError,
}: {
	apiKeyEnvVars: string[];
	isConfigured: boolean;
	isStatusPending: boolean;
	providerLabel: string;
	statusError: string | null;
}) {
	const t = useTranslations("Ai.chat.config");
	const locale = useLocale();

	if (statusError) {
		return (
			<div
				className="border-destructive/30 bg-destructive/10 text-destructive mx-5 mt-4 flex items-start gap-2.5 rounded-lg border p-3.5 text-xs"
				role="alert"
			>
				<AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
				<div className="space-y-0.5">
					<p className="font-medium">{t("statusErrorTitle")}</p>
					<p className="wrap-break-word">{statusError}</p>
				</div>
			</div>
		);
	}

	if (isStatusPending || isConfigured) {
		return null;
	}

	const formattedEnvVars =
		apiKeyEnvVars.length > 0
			? new Intl.ListFormat(locale, { type: "disjunction" }).format(
					apiKeyEnvVars
				)
			: "";

	return (
		<div
			className="border-border bg-muted/40 mx-5 mt-4 flex items-start gap-2.5 rounded-lg border p-3.5 text-xs"
			role="status"
		>
			<AlertCircle
				aria-hidden="true"
				className="text-muted-foreground mt-0.5 h-4 w-4 shrink-0"
			/>
			<div className="space-y-1">
				<p className="text-foreground font-medium">
					{t("notConfiguredTitle", { provider: providerLabel })}
				</p>
				<p className="text-muted-foreground leading-relaxed">
					{apiKeyEnvVars.length > 0
						? t.rich("notConfiguredBodyWithVars", {
								env: (chunks) => (
									<code className="font-mono" dir="ltr">
										{chunks}
									</code>
								),
								envVars: formattedEnvVars,
								file: (chunks) => (
									<code className="font-mono" dir="ltr">
										{chunks}
									</code>
								),
								modelVar: (chunks) => (
									<code className="font-mono" dir="ltr">
										{chunks}
									</code>
								),
							})
						: t.rich("notConfiguredBodyGeneric", {
								file: (chunks) => (
									<code className="font-mono" dir="ltr">
										{chunks}
									</code>
								),
								modelVar: (chunks) => (
									<code className="font-mono" dir="ltr">
										{chunks}
									</code>
								),
							})}
				</p>
			</div>
		</div>
	);
}

function StreamingStatusIndicator({
	className,
	label,
}: {
	className?: string;
	label: string;
}) {
	return (
		<div
			className={`text-muted-foreground flex items-center gap-2 ${className ?? ""}`}
		>
			<Loader2
				aria-hidden="true"
				className="text-primary h-3.5 w-3.5 shrink-0 animate-spin"
			/>
			<span>{label}</span>
		</div>
	);
}

function ChatMessageItem({
	citationLabels,
	isActiveStream,
	message,
	messagePartLabels,
	storageOrganizationId,
}: {
	citationLabels: WorkspaceCitationsLabels;
	isActiveStream: boolean;
	message: UIMessage;
	messagePartLabels: ChatMessagePartLabels;
	storageOrganizationId?: string;
}) {
	const t = useTranslations("Ai.chat");
	const isUser = message.role === "user";
	if (!(isActiveStream || isUser || hasVisibleMessageContent(message))) {
		return null;
	}
	const streamingStatus =
		isActiveStream && !isUser ? getStreamingAssistantStatus(message) : null;
	const { message: displayMessage, sources } = resolveWorkspaceCitations(
		message,
		storageOrganizationId
	);

	return (
		<li
			className={`flex flex-col gap-1.5 ${isUser ? "items-end" : "items-start"}`}
		>
			<span className="text-muted-foreground px-1 text-[11px] font-medium">
				{isUser ? t("roleYou") : t("roleAssistant")}
			</span>
			<div
				aria-busy={isActiveStream && !isUser ? true : undefined}
				className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
					isUser
						? "bg-primary text-primary-foreground"
						: "border-border/70 bg-muted/40 text-foreground border"
				}`}
			>
				{buildKeyedMessageParts(displayMessage).map(({ key, part }) => (
					<ChatMessagePart
						isUser={isUser}
						key={key}
						labels={messagePartLabels}
						part={part}
						partKey={key}
					/>
				))}
				{storageOrganizationId && sources.length > 0 ? (
					<WorkspaceCitations
						labels={citationLabels}
						organizationId={storageOrganizationId}
						sources={sources}
					/>
				) : null}
				{streamingStatus ? (
					<StreamingStatusIndicator
						className="mt-1.5 text-xs"
						label={
							streamingStatus === "thinking"
								? t("statusThinking")
								: t("statusGenerating")
						}
					/>
				) : null}
			</div>
		</li>
	);
}

export interface AiChatSessionPaneProps {
	activeOrgId?: string;
	activeOrgName: string | null;
	agentId: string;
	apiKeyEnvVars: string[];
	canExecuteAi: boolean;
	canReadStorage: boolean;
	initialMessages: UIMessage[];
	isConfigured: boolean;
	isImpersonated?: boolean;
	isRoleResolved: boolean;
	isStatusPending: boolean;
	modelId?: string;
	onConversationFinished: () => void;
	onThreadTitleGenerated: () => void;
	providerLabel: string;
	statusError: string | null;
	threadDetailUpdatedAt: number;
	threadId: string | null;
}

export function AiChatSessionPane({
	activeOrgId,
	activeOrgName,
	agentId,
	apiKeyEnvVars,
	canExecuteAi,
	canReadStorage,
	initialMessages,
	isConfigured,
	isImpersonated = false,
	isRoleResolved,
	isStatusPending,
	modelId,
	onConversationFinished,
	onThreadTitleGenerated,
	providerLabel,
	statusError,
	threadDetailUpdatedAt,
	threadId,
}: AiChatSessionPaneProps) {
	const t = useTranslations("Ai.chat");
	const [input, setInput] = useState("");
	const [liveAnnouncement, setLiveAnnouncement] = useState("");
	const isNearBottomRef = useRef<boolean>(true);
	const lastSyncedAtRef = useRef(0);
	const messagesScrollRef = useRef<HTMLDivElement | null>(null);
	const scrollBottomRef = useRef<HTMLDivElement | null>(null);
	const textareaRef = useRef<HTMLTextAreaElement | null>(null);

	const messagePartLabels = useMemo<ChatMessagePartLabels>(
		() => ({
			input: t("tools.input"),
			output: t("tools.output"),
			reasoning: t("tools.reasoning"),
			reasoningStreaming: t("tools.reasoningStreaming"),
			toolLabels: {
				"get-workspace-context": t("tools.names.getWorkspaceContext"),
				"list-workspace-members": t("tools.names.listWorkspaceMembers"),
				"read-document-section": t("tools.names.readDocumentSection"),
				"search-workspace-files": t("tools.names.searchWorkspaceFiles"),
				"search-workspace-knowledge": t("tools.names.searchWorkspaceKnowledge"),
				workspaceContextTool: t("tools.names.getWorkspaceContext"),
				workspaceDocumentSectionTool: t("tools.names.readDocumentSection"),
				workspaceFilesTool: t("tools.names.searchWorkspaceFiles"),
				workspaceKnowledgeTool: t("tools.names.searchWorkspaceKnowledge"),
				workspaceMembersTool: t("tools.names.listWorkspaceMembers"),
			},
			toolStateLabels: {
				"approval-requested": t("tools.states.approvalRequested"),
				"approval-responded": t("tools.states.approvalResponded"),
				"input-available": t("tools.states.inputAvailable"),
				"input-streaming": t("tools.states.inputStreaming"),
				"output-available": t("tools.states.outputAvailable"),
				"output-denied": t("tools.states.outputDenied"),
				"output-error": t("tools.states.outputError"),
			},
		}),
		[t]
	);

	const citationLabels = useMemo<WorkspaceCitationsLabels>(
		() => ({
			formatPage: (page) => t("sources.page", { page }),
			formatPageRange: (start, end) => t("sources.pageRange", { end, start }),
			formatSummary: (count) => t("sources.summary", { count }),
		}),
		[t]
	);

	const transport = useMemo(
		() =>
			new DefaultChatTransport<UIMessage>({
				api: "/api/ai/chat",
				body: {
					agentId,
					...(modelId ? { modelId } : {}),
				},
				credentials: "include",
				fetch: async (resource, init) => {
					const response = await fetch(resource, init);
					if (!response.ok) {
						await parseApiResponse(response);
					}
					return response;
				},
				...(activeOrgId
					? { headers: { "x-organization-id": activeOrgId } }
					: {}),
				prepareSendMessagesRequest: ({
					body,
					id,
					messages: outgoingMessages,
					trigger,
				}) => ({
					body: {
						...(body ?? {}),
						id,
						messages: sanitizeLatestUserMessage(outgoingMessages),
						...(trigger === "submit-message" ? { trigger } : {}),
					},
				}),
			}),
		[activeOrgId, agentId, modelId]
	);

	const { error, messages, sendMessage, setMessages, status, stop } =
		useChat<UIMessage>({
			id: threadId ?? "pending",
			messages: initialMessages,
			onData: (dataPart) => {
				if (dataPart.type === "data-thread-title") {
					onThreadTitleGenerated();
				}
			},
			onError: (err) => {
				setLiveAnnouncement(
					t("live.requestFailedDetail", { message: err.message })
				);
			},
			onFinish: ({ isAbort, isDisconnect, isError }) => {
				if (!(isError || isDisconnect)) {
					setLiveAnnouncement(
						isAbort ? t("live.responseStopped") : t("live.responseComplete")
					);
				}
				onConversationFinished();
			},
			transport,
		});

	const isStreaming = status === "submitted" || status === "streaming";
	const isInputDisabled =
		!(activeOrgId && threadId && isConfigured) ||
		isImpersonated ||
		(isRoleResolved && !canExecuteAi);
	const canSubmit =
		!(isInputDisabled || isStreaming) && input.trim().length > 0;

	useEffect(() => {
		if (
			isStreaming ||
			threadDetailUpdatedAt <= 0 ||
			threadDetailUpdatedAt === lastSyncedAtRef.current
		) {
			return;
		}
		lastSyncedAtRef.current = threadDetailUpdatedAt;
		setMessages(initialMessages);
	}, [initialMessages, isStreaming, setMessages, threadDetailUpdatedAt]);

	useEffect(() => {
		if ((messages.length === 0 && !isStreaming) || !isNearBottomRef.current) {
			return;
		}
		const target = scrollBottomRef.current;
		if (!target) {
			return;
		}
		const prefersReduced =
			typeof window !== "undefined" &&
			window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		target.scrollIntoView({
			behavior: isStreaming || prefersReduced ? "auto" : "smooth",
			block: "end",
		});
	}, [isStreaming, messages]);

	const handleMessagesScroll = () => {
		const container = messagesScrollRef.current;
		if (!container) {
			return;
		}
		const distanceToBottom =
			container.scrollHeight - container.scrollTop - container.clientHeight;
		isNearBottomRef.current = distanceToBottom < 80;
	};

	const handleSubmitPrompt = async () => {
		if (!canSubmit) {
			return;
		}
		isNearBottomRef.current = true;
		const text = input.trim();
		setInput("");
		setLiveAnnouncement(t("live.responding"));
		try {
			await sendMessage({ text });
		} catch (sendError) {
			setInput((current) => current || text);
			setLiveAnnouncement(
				sendError instanceof Error ? sendError.message : t("live.requestFailed")
			);
		}
	};

	const handleFormSubmit = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		await handleSubmitPrompt();
	};

	const handleTextareaKeyDown = async (
		event: KeyboardEvent<HTMLTextAreaElement>
	) => {
		if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) {
			return;
		}
		if (event.key === "Enter" && !event.shiftKey) {
			event.preventDefault();
			if (canSubmit) {
				await handleSubmitPrompt();
			}
		}
	};

	return (
		<Card className="border-border/60 bg-card/80 flex h-[calc(100dvh-14rem)] max-h-192 min-h-120 flex-col gap-0 overflow-hidden py-0 shadow-xs backdrop-blur-xs">
			<CardHeader className="border-border/60 flex flex-row items-center justify-between gap-3 border-b px-5 py-3.5">
				<div className="min-w-0">
					<CardTitle className="flex items-center gap-2 text-sm font-semibold">
						<Bot aria-hidden="true" className="text-primary h-4 w-4 shrink-0" />
						<span className="truncate">
							{activeOrgName
								? t("orgAssistantTitle", { organization: activeOrgName })
								: t("defaultAssistantTitle")}
						</span>
					</CardTitle>
				</div>
				<div className="flex items-center gap-2">
					{isStreaming ? (
						<Badge appearance="light" size="sm" variant="info">
							{t("badgeStreaming")}
						</Badge>
					) : (
						<Badge appearance="light" size="sm" variant="secondary">
							{t("badgeReady")}
						</Badge>
					)}
				</div>
			</CardHeader>

			<CardContent className="flex min-h-0 flex-1 flex-col gap-0 p-0">
				<div aria-live="polite" className="sr-only">
					{liveAnnouncement}
				</div>

				<AssistantConfigNotice
					apiKeyEnvVars={apiKeyEnvVars}
					isConfigured={isConfigured}
					isStatusPending={isStatusPending}
					providerLabel={providerLabel}
					statusError={statusError}
				/>

				{isImpersonated || (isRoleResolved && !canExecuteAi) ? (
					<div
						className="border-border bg-muted/40 mx-5 mt-4 flex items-start gap-2.5 rounded-lg border p-3.5 text-xs"
						role="status"
					>
						<AlertCircle
							aria-hidden="true"
							className="text-muted-foreground mt-0.5 h-4 w-4 shrink-0"
						/>
						<p className="text-muted-foreground leading-relaxed">
							{isImpersonated
								? t("impersonationDisabled")
								: t("readOnlyAccess")}
						</p>
					</div>
				) : null}

				{error ? (
					<p
						className="border-destructive/30 bg-destructive/10 text-destructive mx-5 mt-4 rounded-lg border p-3.5 text-xs break-words"
						role="alert"
					>
						{error.message}
					</p>
				) : null}

				<div
					className="flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-5"
					onScroll={handleMessagesScroll}
					ref={messagesScrollRef}
				>
					{messages.length === 0 ? (
						<div className="flex h-full min-h-64 flex-col items-center justify-center gap-5 py-6 text-center">
							<div className="bg-primary/10 text-primary flex h-12 w-12 items-center justify-center rounded-2xl">
								<Sparkles aria-hidden="true" className="h-6 w-6" />
							</div>
							<div className="max-w-md space-y-1.5">
								<h2 className="text-foreground text-base font-semibold">
									{t("emptyTitle")}
								</h2>
								<p className="text-muted-foreground text-xs leading-relaxed">
									{t("emptyDescription")}
								</p>
							</div>
							<div className="flex max-w-xl flex-wrap items-center justify-center gap-2">
								{STARTER_PROMPT_KEYS.map((promptKey) => {
									const prompt = t(promptKey);
									return (
										<Button
											disabled={isInputDisabled || isStreaming}
											key={promptKey}
											onClick={() => {
												setInput(prompt);
												textareaRef.current?.focus();
											}}
											size="sm"
											type="button"
											variant="outline"
										>
											{prompt}
										</Button>
									);
								})}
							</div>
						</div>
					) : (
						<ul aria-label={t("messagesListLabel")} className="space-y-4">
							{messages.map((message, index) => (
								<ChatMessageItem
									citationLabels={citationLabels}
									isActiveStream={isStreaming && index === messages.length - 1}
									key={message.id}
									message={message}
									messagePartLabels={messagePartLabels}
									storageOrganizationId={
										canReadStorage ? activeOrgId : undefined
									}
								/>
							))}
							{isStreaming && messages.at(-1)?.role !== "assistant" ? (
								<li className="flex flex-col items-start gap-1.5">
									<span className="text-muted-foreground px-1 text-[11px] font-medium">
										{t("roleAssistant")}
									</span>
									<div
										aria-busy="true"
										className="border-border/70 bg-muted/40 inline-flex rounded-2xl border px-4 py-2.5 text-sm"
									>
										<StreamingStatusIndicator label={t("statusThinking")} />
									</div>
								</li>
							) : null}
						</ul>
					)}
					<div ref={scrollBottomRef} />
				</div>

				<form
					className="border-border/60 bg-background/60 border-t px-5 py-4"
					onSubmit={handleFormSubmit}
				>
					<label className="sr-only" htmlFor="ai-prompt-input">
						{t("inputLabel")}
					</label>
					<div className="flex flex-col gap-2.5 sm:flex-row sm:items-end">
						<div className="flex-1 space-y-1.5">
							<textarea
								aria-describedby="ai-prompt-hint"
								className="border-input bg-background placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 flex min-h-14 w-full resize-y rounded-lg border px-3.5 py-2.5 text-sm shadow-xs outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-60"
								disabled={isInputDisabled}
								id="ai-prompt-input"
								onChange={(event) => setInput(event.target.value)}
								onKeyDown={handleTextareaKeyDown}
								placeholder={t("inputPlaceholder")}
								ref={textareaRef}
								rows={2}
								value={input}
							/>
							<p
								className="text-muted-foreground text-[11px]"
								id="ai-prompt-hint"
							>
								{t("inputHint")}
							</p>
						</div>

						<div className="flex shrink-0 items-center justify-end gap-2 sm:pb-5">
							{isStreaming ? (
								<Button
									onClick={() => {
										void stop();
									}}
									size="md"
									type="button"
									variant="outline"
								>
									<Square aria-hidden="true" className="h-3.5 w-3.5" />
									{t("stop")}
								</Button>
							) : (
								<Button disabled={!canSubmit} size="md" type="submit">
									<Send
										aria-hidden="true"
										className="h-4 w-4 rtl:-scale-x-100"
									/>
									{t("send")}
								</Button>
							)}
						</div>
					</div>
				</form>
			</CardContent>
		</Card>
	);
}
