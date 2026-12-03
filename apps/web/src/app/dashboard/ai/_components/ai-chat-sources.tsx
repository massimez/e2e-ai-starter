import {
	isWorkspaceDocumentSectionToolName,
	isWorkspaceKnowledgeToolName,
	type WorkspaceKnowledgeChunk,
	workspaceDocumentSectionOutputSchema,
	workspaceKnowledgeOutputSchema,
} from "@workspace/ai-core/contracts";
import { getPrivateFileProxyUrl } from "@workspace/shared/storage";
import { getToolName, isToolUIPart, type UIMessage } from "ai";
import { z } from "zod";

const SOURCE_MARKER = /\[source:(?<sourceIds>[^[\]]*)\]/gu;
const PARTIAL_SOURCE_MARKER = /\[source:[^[\]]*$/u;
const uploadIdSchema = z.uuid();

function sourceChunks(
	name: string,
	value: unknown,
	organizationId: string
): WorkspaceKnowledgeChunk[] {
	if (isWorkspaceDocumentSectionToolName(name)) {
		const section = workspaceDocumentSectionOutputSchema.safeParse(value);
		if (
			section.success &&
			section.data.found &&
			section.data.organizationId === organizationId
		) {
			return [{ ...section.data, score: 0 }];
		}
		return [];
	}
	if (!isWorkspaceKnowledgeToolName(name)) {
		return [];
	}
	const output = workspaceKnowledgeOutputSchema.safeParse(value);
	return output.success && output.data.organizationId === organizationId
		? output.data.chunks
		: [];
}

export function resolveWorkspaceCitations(
	message: UIMessage,
	organizationId?: string
) {
	const sources: WorkspaceKnowledgeChunk[] = [];
	if (message.role !== "assistant") {
		return { message, sources };
	}

	const matches = new Map<string, WorkspaceKnowledgeChunk>();
	for (const part of message.parts) {
		if (
			!(
				organizationId &&
				isToolUIPart(part) &&
				part.state === "output-available"
			)
		) {
			continue;
		}
		for (const chunk of sourceChunks(
			getToolName(part),
			part.output,
			organizationId
		)) {
			if (
				uploadIdSchema.safeParse(chunk.uploadId).success &&
				chunk.text.trim()
			) {
				matches.set(`${chunk.uploadId}:${chunk.chunkIndex}`, chunk);
			}
		}
	}

	const numbers = new Map<string, number>();
	const parts = message.parts.map((part) => {
		if (part.type !== "text") {
			return part;
		}
		const text = part.text
			.replace(SOURCE_MARKER, (_, sourceIds: string) => {
				const group = new Set<number>();
				for (const reference of sourceIds.split(",")) {
					const id = reference.trim();
					const source = matches.get(id);
					if (!source) {
						continue;
					}
					let number = numbers.get(id);
					if (number === undefined) {
						number = sources.push(source);
						numbers.set(id, number);
					}
					group.add(number);
				}
				return group.size ? `[${[...group].join(", ")}]` : "";
			})
			.replace(PARTIAL_SOURCE_MARKER, "");
		return { ...part, text };
	});
	return { message: { ...message, parts }, sources };
}

export interface CitationLocationFormatters {
	formatPage?: (page: number) => string;
	formatPageRange?: (start: number, end: number) => string;
}

export interface WorkspaceCitationsLabels extends CitationLocationFormatters {
	formatSummary?: (count: number) => string;
}

export function formatCitationLocation(
	source: Pick<
		WorkspaceKnowledgeChunk,
		"headingPath" | "pageEnd" | "pageStart"
	>,
	formatters?: CitationLocationFormatters
): string {
	const parts: string[] = [];
	if (typeof source.pageStart === "number") {
		const pageLabel =
			typeof source.pageEnd === "number" && source.pageEnd > source.pageStart
				? (formatters?.formatPageRange?.(source.pageStart, source.pageEnd) ??
					`pp. ${source.pageStart}–${source.pageEnd}`)
				: (formatters?.formatPage?.(source.pageStart) ??
					`p. ${source.pageStart}`);
		parts.push(pageLabel);
	}
	if (source.headingPath && source.headingPath.length > 0) {
		parts.push(source.headingPath.join(" › "));
	}
	return parts.join(" · ");
}

export function WorkspaceCitations({
	labels,
	organizationId,
	sources,
}: {
	labels?: WorkspaceCitationsLabels;
	organizationId: string;
	sources: WorkspaceKnowledgeChunk[];
}) {
	return (
		<details className="border-border/70 mt-2 border-t">
			<summary className="text-muted-foreground hover:text-foreground cursor-pointer rounded-sm py-2 text-xs font-medium pointer-coarse:py-3.5">
				{labels?.formatSummary?.(sources.length) ??
					`Document sources (${sources.length})`}
			</summary>
			<ol className="list-decimal space-y-2 ps-5 pb-1 text-xs">
				{sources.map((source) => {
					const location = formatCitationLocation(source, labels);
					return (
						<li key={`${source.uploadId}:${source.chunkIndex}`}>
							<div className="flex flex-wrap items-baseline gap-x-1.5">
								<a
									className="text-primary wrap-anywhere underline underline-offset-2"
									href={getPrivateFileProxyUrl(source.uploadId, organizationId)}
								>
									{source.fileName}
								</a>
								{location ? (
									<span className="text-muted-foreground text-[11px]">
										· {location}
									</span>
								) : null}
							</div>
							<blockquote className="text-muted-foreground mt-0.5 wrap-anywhere whitespace-pre-wrap">
								{source.text}
							</blockquote>
						</li>
					);
				})}
			</ol>
		</details>
	);
}
