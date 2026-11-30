import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import {
	tenantAiContextSchema,
	WORKSPACE_DOCUMENT_SECTION_TOOL_ID,
	workspaceDocumentSectionOutputSchema,
} from "../../contracts";
import {
	DEFAULT_NEIGHBOR_RADIUS,
	readWorkspaceDocumentSection,
} from "../rag/retrieve";
import { requireTenantMembership } from "./tenant-auth";

const workspaceDocumentSectionInputSchema = z.object({
	chunkIndex: z
		.number()
		.int()
		.nonnegative()
		.describe("The chunkIndex from a search-workspace-knowledge hit."),
	uploadId: z
		.uuid()
		.describe("The uploadId from a search-workspace-knowledge hit."),
	windowRadius: z
		.number()
		.int()
		.min(1)
		.max(5)
		.optional()
		.default(DEFAULT_NEIGHBOR_RADIUS)
		.describe(
			"Number of surrounding chunks before and after chunkIndex to read (1-5, default 2)."
		),
});

function escapeXmlAttr(value: string): string {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll('"', "&quot;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;");
}

export function formatDocumentSectionModelOutput(output: unknown) {
	const parsed = workspaceDocumentSectionOutputSchema.safeParse(output);
	if (!(parsed.success && parsed.data.found)) {
		return {
			type: "text" as const,
			value:
				"Requested document passage was not found in the active workspace.",
		};
	}

	const { data } = parsed;
	const locationParts: string[] = [];
	if (typeof data.pageStart === "number") {
		locationParts.push(
			typeof data.pageEnd === "number" && data.pageEnd > data.pageStart
				? `pp. ${data.pageStart}-${data.pageEnd}`
				: `p. ${data.pageStart}`
		);
	}
	if (data.headingPath.length > 0) {
		locationParts.push(data.headingPath.join(" > "));
	}
	const locationAttr = locationParts.length
		? ` location="${escapeXmlAttr(locationParts.join(" | "))}"`
		: "";
	const truncatedNote = data.truncated ? "\n[passage truncated]" : "";

	return {
		type: "text" as const,
		value: `<document_section source="${escapeXmlAttr(`${data.uploadId}:${data.chunkIndex}`)}" file="${escapeXmlAttr(data.fileName)}"${locationAttr}>\n${escapeXmlAttr(data.text)}${truncatedNote}\n</document_section>`,
	};
}

export interface WorkspaceDocumentSectionToolOptions {
	readSectionFn?: typeof readWorkspaceDocumentSection;
}

export function createWorkspaceDocumentSectionTool(
	options: WorkspaceDocumentSectionToolOptions = {}
) {
	const readSectionFn = options.readSectionFn ?? readWorkspaceDocumentSection;

	return createTool({
		description:
			"Expand a workspace document search hit by reading surrounding neighboring chunks when a returned passage is cut off or lacks context.",
		id: WORKSPACE_DOCUMENT_SECTION_TOOL_ID,
		inputSchema: workspaceDocumentSectionInputSchema,
		outputSchema: workspaceDocumentSectionOutputSchema,
		requestContextSchema: tenantAiContextSchema,
		toModelOutput: formatDocumentSectionModelOutput,
		execute: async (inputData, context) => {
			const { organizationId } = await requireTenantMembership(
				context?.requestContext,
				{ requireStorageAction: "read workspace document sections" }
			);

			return await readSectionFn({
				chunkIndex: inputData.chunkIndex,
				organizationId,
				uploadId: inputData.uploadId,
				windowRadius: inputData.windowRadius ?? DEFAULT_NEIGHBOR_RADIUS,
			});
		},
	});
}

export const workspaceDocumentSectionTool =
	createWorkspaceDocumentSectionTool();
