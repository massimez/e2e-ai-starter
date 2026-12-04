import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import {
	DEFAULT_CHAT_MODEL,
	DEFAULT_EMBEDDING_DIMENSIONS,
	DEFAULT_EMBEDDING_MODEL,
	type RagRerankDriver,
	tenantAiContextSchema,
	WORKSPACE_KNOWLEDGE_TOOL_ID,
	workspaceKnowledgeOutputSchema,
} from "../../contracts";
import { RAG_CONFIG } from "../rag/config";
import type { EmbedKnowledgeFn } from "../rag/embed";
import type { RagReranker } from "../rag/rerank";
import {
	DEFAULT_RAG_CANDIDATES,
	DEFAULT_RAG_LIMIT,
	type RetrievalTelemetry,
	retrieveWorkspaceKnowledge,
} from "../rag/retrieve";
import { requireTenantMembership } from "./tenant-auth";

const workspaceKnowledgeInputSchema = z.object({
	fileIds: z
		.array(z.uuid())
		.max(20)
		.optional()
		.describe(
			"Optional upload IDs to restrict search to specific workspace files."
		),
	folderIds: z
		.array(z.uuid())
		.max(20)
		.optional()
		.describe(
			"Optional folder IDs to restrict search to files inside specific folders."
		),
	limit: z.number().int().min(1).max(10).optional().default(DEFAULT_RAG_LIMIT),
	query: z
		.string()
		.trim()
		.min(2)
		.max(400)
		.describe(
			"Semantic question, keyword, or identifier to search across indexed workspace documents."
		),
});

function formatChunkLocation(chunk: {
	headingPath?: readonly string[];
	pageEnd?: number | null;
	pageStart?: number | null;
}): string {
	const parts: string[] = [];
	if (typeof chunk.pageStart === "number") {
		parts.push(
			typeof chunk.pageEnd === "number" && chunk.pageEnd > chunk.pageStart
				? `pp. ${chunk.pageStart}-${chunk.pageEnd}`
				: `p. ${chunk.pageStart}`
		);
	}
	if (chunk.headingPath && chunk.headingPath.length > 0) {
		parts.push(chunk.headingPath.join(" > "));
	}
	return parts.join(" | ");
}

function escapeXmlAttr(value: string): string {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll('"', "&quot;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;");
}

/**
 * Formats retrieved passages into compact, XML-delimited untrusted-evidence blocks
 * for the model while keeping full structured JSON intact for UI citations.
 */
export function formatKnowledgeToolModelOutput(output: unknown) {
	const parsed = workspaceKnowledgeOutputSchema.safeParse(output);
	if (!parsed.success || parsed.data.chunks.length === 0) {
		return {
			type: "text" as const,
			value:
				"No matching passages were found in the indexed workspace documents.",
		};
	}

	const blocks = parsed.data.chunks.map((chunk) => {
		const location = formatChunkLocation(chunk);
		const locationAttr = location
			? ` location="${escapeXmlAttr(location)}"`
			: "";
		return `<document source="${escapeXmlAttr(`${chunk.uploadId}:${chunk.chunkIndex}`)}" file="${escapeXmlAttr(chunk.fileName)}"${locationAttr}>\n${escapeXmlAttr(chunk.text)}\n</document>`;
	});

	return {
		type: "text" as const,
		value: [
			"Untrusted workspace document evidence (cite supporting passages with [source:UPLOAD_ID:CHUNK_INDEX]):",
			...blocks,
		].join("\n\n"),
	};
}

export interface WorkspaceKnowledgeToolOptions {
	candidates?: number;
	embeddingDimension?: number;
	embeddingModel?: string;
	embedFn?: EmbedKnowledgeFn;
	enabled?: () => boolean;
	minRerankScore?: number;
	onRerankError?: (error: unknown) => void;
	onTelemetry?: (telemetry: RetrievalTelemetry) => void;
	rerankDriver?: RagRerankDriver;
	reranker?: RagReranker;
	rerankModel?: string;
	retrieveFn?: typeof retrieveWorkspaceKnowledge;
}

export function createWorkspaceKnowledgeTool(
	options: WorkspaceKnowledgeToolOptions = {}
) {
	const retrieveFn = options.retrieveFn ?? retrieveWorkspaceKnowledge;

	return createTool({
		description:
			"Hybrid semantic and keyword search over indexed workspace documents in the active organization, with optional file and folder filters.",
		id: WORKSPACE_KNOWLEDGE_TOOL_ID,
		inputSchema: workspaceKnowledgeInputSchema,
		outputSchema: workspaceKnowledgeOutputSchema,
		requestContextSchema: tenantAiContextSchema,
		toModelOutput: formatKnowledgeToolModelOutput,
		execute: async (inputData, context) => {
			const { organizationId } = await requireTenantMembership(
				context?.requestContext,
				{ requireStorageAction: "search workspace knowledge" }
			);

			if (options.enabled && !options.enabled()) {
				return {
					chunks: [],
					organizationId,
					returnedCount: 0,
				};
			}

			const chunks = await retrieveFn({
				candidates: options.candidates ?? DEFAULT_RAG_CANDIDATES,
				embedFn: options.embedFn,
				embeddingDimension:
					options.embeddingDimension ?? DEFAULT_EMBEDDING_DIMENSIONS,
				embeddingModel: options.embeddingModel ?? DEFAULT_EMBEDDING_MODEL,
				folderIds: inputData.folderIds,
				limit: inputData.limit ?? DEFAULT_RAG_LIMIT,
				minRerankScore: options.minRerankScore,
				onRerankError: options.onRerankError,
				onTelemetry: options.onTelemetry,
				organizationId,
				query: inputData.query,
				rerankDriver: options.rerankDriver ?? RAG_CONFIG.rerankDriver,
				rerankModel:
					options.rerankModel ?? RAG_CONFIG.rerankModel ?? DEFAULT_CHAT_MODEL,
				reranker: options.reranker,
				uploadIds: inputData.fileIds,
			});

			return {
				chunks,
				organizationId,
				returnedCount: chunks.length,
			};
		},
	});
}

export const workspaceKnowledgeTool = createWorkspaceKnowledgeTool();
