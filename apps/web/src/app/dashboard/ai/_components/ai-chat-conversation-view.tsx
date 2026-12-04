"use client";

import { Button } from "@workspace/ui/components/button";
import type { UIMessage } from "ai";
import { Loader2, Send, Sparkles, Square } from "lucide-react";
import { useTranslations } from "next-intl";
import type { FormEvent, KeyboardEvent } from "react";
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

export function ChatComposer({
	canSubmit,
	handleFormSubmit,
	handleTextareaKeyDown,
	input,
	isInputDisabled,
	isStreaming,
	setInput,
	stop,
	t,
	textareaRef,
}: {
	canSubmit: boolean;
	handleFormSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>;
	handleTextareaKeyDown: (
		event: KeyboardEvent<HTMLTextAreaElement>
	) => Promise<void>;
	input: string;
	isInputDisabled: boolean;
	isStreaming: boolean;
	setInput: React.Dispatch<React.SetStateAction<string>>;
	stop: () => Promise<void>;
	t: ReturnType<typeof useTranslations<"Ai.chat">>;
	textareaRef: React.RefObject<HTMLTextAreaElement | null>;
}) {
	return (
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
					<p className="text-muted-foreground text-[11px]" id="ai-prompt-hint">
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
							<Send aria-hidden="true" className="h-4 w-4 rtl:-scale-x-100" />
							{t("send")}
						</Button>
					)}
				</div>
			</div>
		</form>
	);
}

export function ChatMessageHistory({
	activeOrgId,
	canReadStorage,
	citationLabels,
	handleMessagesScroll,
	isInputDisabled,
	isStreaming,
	messagePartLabels,
	messages,
	messagesScrollRef,
	scrollBottomRef,
	setInput,
	t,
	textareaRef,
}: {
	activeOrgId: string | undefined;
	canReadStorage: boolean;
	citationLabels: WorkspaceCitationsLabels;
	handleMessagesScroll: () => void;
	isInputDisabled: boolean;
	isStreaming: boolean;
	messagePartLabels: ChatMessagePartLabels;
	messages: UIMessage[];
	messagesScrollRef: React.RefObject<HTMLDivElement | null>;
	scrollBottomRef: React.RefObject<HTMLDivElement | null>;
	setInput: React.Dispatch<React.SetStateAction<string>>;
	t: ReturnType<typeof useTranslations<"Ai.chat">>;
	textareaRef: React.RefObject<HTMLTextAreaElement | null>;
}) {
	return (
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
							storageOrganizationId={canReadStorage ? activeOrgId : undefined}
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
	);
}
