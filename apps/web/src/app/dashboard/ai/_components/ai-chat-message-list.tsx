"use client";

import { isWorkspaceKnowledgeToolName } from "@workspace/ai-core/contracts";
import { getToolName, isToolUIPart, type UIMessage } from "ai";
import { ChevronRight, Loader2, Wrench } from "lucide-react";
import { renderSafeMarkdown } from "./markdown-renderer";

const TOOL_LABELS: Record<string, string> = {
	"get-workspace-context": "Workspace context",
	"list-workspace-members": "Team members",
	"read-document-section": "Document section",
	"search-workspace-files": "Workspace files",
	"search-workspace-knowledge": "Document search",
	workspaceContextTool: "Workspace context",
	workspaceDocumentSectionTool: "Document section",
	workspaceFilesTool: "Workspace files",
	workspaceKnowledgeTool: "Document search",
	workspaceMembersTool: "Team members",
};

const TOOL_STATE_LABELS: Record<string, string> = {
	"approval-requested": "Awaiting approval",
	"approval-responded": "Approved",
	"input-available": "Running",
	"input-streaming": "Running",
	"output-available": "Done",
	"output-denied": "Declined",
	"output-error": "Error",
};

const TOOL_SPLIT_PATTERN = /[-_]+/u;

export interface ChatMessagePartLabels {
	input?: string;
	output?: string;
	reasoning?: string;
	reasoningStreaming?: string;
	toolLabels?: Readonly<Record<string, string>>;
	toolStateLabels?: Readonly<Record<string, string>>;
}

export function formatToolLabel(
	rawName: string,
	toolLabels?: Readonly<Record<string, string>>
): string {
	return (
		toolLabels?.[rawName] ??
		TOOL_LABELS[rawName] ??
		rawName
			.split(TOOL_SPLIT_PATTERN)
			.filter(Boolean)
			.map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
			.join(" ")
	);
}

export function formatToolState(
	state: string,
	toolStateLabels?: Readonly<Record<string, string>>
): string {
	return toolStateLabels?.[state] ?? TOOL_STATE_LABELS[state] ?? state;
}

function formatJsonPreview(value: unknown): string | null {
	if (value === undefined || value === null) {
		return null;
	}
	if (typeof value === "string") {
		return value.trim() || null;
	}
	try {
		const formatted = JSON.stringify(value, null, 2);
		return formatted === "{}" ? null : formatted;
	} catch {
		return String(value);
	}
}

export function buildKeyedMessageParts(message: UIMessage) {
	const seenCounts = new Map<string, number>();
	return message.parts.map((part) => {
		const rawKey = isToolUIPart(part)
			? `${message.id}-tool-${part.toolCallId}`
			: `${message.id}-${part.type}`;
		const occurrence = (seenCounts.get(rawKey) ?? 0) + 1;
		seenCounts.set(rawKey, occurrence);
		const key = occurrence === 1 ? rawKey : `${rawKey}-${occurrence}`;
		return { key, part };
	});
}

function resolveToolOutputPreview(
	part: UIMessage["parts"][number]
): string | null {
	if ("output" in part) {
		return formatJsonPreview(part.output);
	}
	if ("errorText" in part) {
		return formatJsonPreview(part.errorText);
	}
	return null;
}

export function isToolPartRunning(part: UIMessage["parts"][number]): boolean {
	return (
		isToolUIPart(part) &&
		(part.state === "input-streaming" || part.state === "input-available")
	);
}

function isVisibleMessagePart(part: UIMessage["parts"][number]): boolean {
	if (part.type === "text" || part.type === "reasoning") {
		return part.text.trim().length > 0;
	}
	return isToolUIPart(part);
}

function isPartActivelyStreaming(part: UIMessage["parts"][number]): boolean {
	if (isToolPartRunning(part)) {
		return true;
	}
	return (
		(part.type === "text" || part.type === "reasoning") &&
		part.state === "streaming" &&
		part.text.trim().length > 0
	);
}

export function hasVisibleMessageContent(message: UIMessage): boolean {
	return message.parts.some(isVisibleMessagePart);
}

export function getStreamingAssistantStatus(
	message: UIMessage
): "thinking" | "generating" | null {
	if (message.parts.some(isPartActivelyStreaming)) {
		return null;
	}
	return hasVisibleMessageContent(message) ? "generating" : "thinking";
}

function ToolStateBadge({
	isRunning,
	state,
	toolStateLabels,
}: {
	isRunning: boolean;
	state: string;
	toolStateLabels?: Readonly<Record<string, string>>;
}) {
	return (
		<span className="text-muted-foreground inline-flex items-center gap-1">
			{isRunning ? (
				<Loader2
					aria-hidden="true"
					className="text-primary h-3 w-3 shrink-0 animate-spin"
				/>
			) : null}
			<span>{formatToolState(state, toolStateLabels)}</span>
		</span>
	);
}

function ToolMessagePart({
	labels,
	part,
}: {
	labels?: ChatMessagePartLabels;
	part: Extract<UIMessage["parts"][number], { toolCallId: string }>;
}) {
	const toolName = getToolName(part);
	const isDocumentSearch = isWorkspaceKnowledgeToolName(toolName);
	const inputPreview =
		!isDocumentSearch && "input" in part ? formatJsonPreview(part.input) : null;
	const outputPreview =
		isDocumentSearch && part.state === "output-available"
			? null
			: resolveToolOutputPreview(part);
	const hasDetails = Boolean(inputPreview || outputPreview);
	const isRunning = isToolPartRunning(part);

	if (!hasDetails) {
		return (
			<div className="bg-background/70 border-border/60 my-1.5 inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px]">
				<Wrench aria-hidden="true" className="text-primary h-3 w-3 shrink-0" />
				<span className="font-medium">
					{formatToolLabel(toolName, labels?.toolLabels)}
				</span>
				<ToolStateBadge
					isRunning={isRunning}
					state={part.state}
					toolStateLabels={labels?.toolStateLabels}
				/>
			</div>
		);
	}

	return (
		<details className="bg-background/70 border-border/60 group my-1.5 rounded-lg border px-2.5 py-1.5 text-[11px]">
			<summary className="flex cursor-pointer list-none items-center justify-between gap-2 select-none">
				<span className="inline-flex items-center gap-1.5">
					<ChevronRight
						aria-hidden="true"
						className="text-muted-foreground h-3 w-3 shrink-0 transition-transform group-open:rotate-90 rtl:rotate-180 rtl:group-open:rotate-90"
					/>
					<Wrench
						aria-hidden="true"
						className="text-primary h-3 w-3 shrink-0"
					/>
					<span className="font-medium">
						{formatToolLabel(toolName, labels?.toolLabels)}
					</span>
				</span>
				<ToolStateBadge
					isRunning={isRunning}
					state={part.state}
					toolStateLabels={labels?.toolStateLabels}
				/>
			</summary>
			<div className="border-border/50 mt-2 space-y-1.5 border-t pt-2">
				{inputPreview ? (
					<div>
						<div className="text-muted-foreground text-[10px] font-medium">
							{labels?.input ?? "Input"}
						</div>
						<pre
							className="bg-muted/50 mt-0.5 max-h-32 overflow-auto rounded p-1.5 font-mono text-[10px]"
							dir="ltr"
						>
							{inputPreview}
						</pre>
					</div>
				) : null}
				{outputPreview ? (
					<div>
						<div className="text-muted-foreground text-[10px] font-medium">
							{labels?.output ?? "Output"}
						</div>
						<pre
							className="bg-muted/50 mt-0.5 max-h-40 overflow-auto rounded p-1.5 font-mono text-[10px]"
							dir="ltr"
						>
							{outputPreview}
						</pre>
					</div>
				) : null}
			</div>
		</details>
	);
}

export function ChatMessagePart({
	isUser,
	labels,
	part,
	partKey,
}: {
	isUser: boolean;
	labels?: ChatMessagePartLabels;
	part: UIMessage["parts"][number];
	partKey: string;
}) {
	if (part.type === "text") {
		if (isUser) {
			return <p className="wrap-break-word whitespace-pre-wrap">{part.text}</p>;
		}
		if (!part.text.trim() && part.state === "streaming") {
			return null;
		}
		return renderSafeMarkdown(part.text, partKey, {
			isAnimating: part.state === "streaming",
		});
	}
	if (part.type === "reasoning") {
		if (!part.text.trim()) {
			return null;
		}
		const isReasoningStreaming = part.state === "streaming";
		return (
			<details className="border-border/60 bg-background/50 my-1.5 rounded-md border px-2.5 py-1.5 text-xs">
				<summary className="text-muted-foreground inline-flex cursor-pointer items-center gap-1.5 font-medium select-none">
					{isReasoningStreaming ? (
						<Loader2
							aria-hidden="true"
							className="text-primary h-3 w-3 shrink-0 animate-spin"
						/>
					) : null}
					<span>
						{isReasoningStreaming
							? (labels?.reasoningStreaming ?? "Reasoning...")
							: (labels?.reasoning ?? "Reasoning")}
					</span>
				</summary>
				<p className="text-muted-foreground mt-1.5 leading-relaxed whitespace-pre-wrap">
					{part.text}
				</p>
			</details>
		);
	}
	if (isToolUIPart(part)) {
		return <ToolMessagePart labels={labels} part={part} />;
	}
	return null;
}
