import { expect, test } from "bun:test";
import type { UIMessage } from "ai";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
	formatCitationLocation,
	resolveWorkspaceCitations,
	WorkspaceCitations,
} from "./ai-chat-sources";

const alphaId = "550e8400-e29b-41d4-a716-446655440000";
const betaId = "550e8400-e29b-41d4-a716-446655440001";
const alphaChunk = {
	chunkIndex: 0,
	fileName: "Travel policy.pdf",
	score: 0.9,
	text: "The meal allowance is $45 per day.",
	uploadId: alphaId,
};

function makeSearchPart(
	organizationId: string,
	chunks: (typeof alphaChunk)[]
): UIMessage["parts"][number] {
	return {
		input: { query: "meal allowance" },
		output: { chunks, organizationId, returnedCount: chunks.length },
		state: "output-available",
		toolCallId: organizationId,
		type: "tool-workspaceKnowledgeTool",
	};
}

test("renders only referenced passages from the active workspace with authenticated file links", () => {
	const { message, sources } = resolveWorkspaceCitations(
		{
			id: "reply",
			parts: [
				makeSearchPart("org_alpha", [
					alphaChunk,
					{ ...alphaChunk, chunkIndex: 1 },
				]),
				makeSearchPart("org_beta", [{ ...alphaChunk, uploadId: betaId }]),
				{
					text: `Meals are covered up to $45 [source:${alphaId}:0]. [source:${alphaId}:0][source:${betaId}:0][source:invented]`,
					type: "text",
				},
			],
			role: "assistant",
		},
		"org_alpha"
	);

	expect(message.parts.at(-1)).toMatchObject({
		text: "Meals are covered up to $45 [1]. [1]",
	});
	expect(sources).toEqual([alphaChunk]);
	const html = renderToStaticMarkup(
		createElement(WorkspaceCitations, { organizationId: "org_alpha", sources })
	);
	expect(html).toStartWith("<details");
	expect(html.slice(0, html.indexOf(">"))).not.toContain(" open");
	expect(html).toContain(">Document sources (1)</summary>");
	expect(html).toContain(
		`/api/storage/files/${alphaId}?organizationId=org_alpha`
	);
	expect(html).toContain(alphaChunk.fileName);
	expect(html).toContain(alphaChunk.text);
});

test("numbers grouped passages and hides unfinished citation markers", () => {
	const nextChunk = { ...alphaChunk, chunkIndex: 1 };
	const { message, sources } = resolveWorkspaceCitations(
		{
			id: "reply",
			parts: [
				makeSearchPart("org_alpha", [alphaChunk, nextChunk]),
				makeSearchPart("org_beta", [{ ...alphaChunk, uploadId: betaId }]),
				{
					state: "streaming",
					text: `Policy [source:${alphaId}:0]. Details [source:${alphaId}:0, ${alphaId}:1, ${alphaId}:1, ${betaId}:0]. [source:${alphaId}:0, ${alphaId}`,
					type: "text",
				},
			],
			role: "assistant",
		},
		"org_alpha"
	);

	expect(message.parts.at(-1)).toMatchObject({
		text: "Policy [1]. Details [1, 2]. ",
	});
	expect(sources).toEqual([alphaChunk, nextChunk]);
});

test("leaves an answer without citations when search returns no evidence or storage access is absent", () => {
	const text = "I couldn't find the answer in the indexed workspace documents.";
	const reply: UIMessage = {
		id: "reply",
		parts: [makeSearchPart("org_alpha", []), { text, type: "text" }],
		role: "assistant",
	};
	expect(resolveWorkspaceCitations(reply, "org_alpha")).toEqual({
		message: reply,
		sources: [],
	});
	expect(
		resolveWorkspaceCitations({
			...reply,
			parts: [
				makeSearchPart("org_alpha", [alphaChunk]),
				{ text: `${text}[source:${alphaId}:0][source:`, type: "text" },
			],
		}).message.parts.at(-1)
	).toMatchObject({ text });
});

test("renders page and heading breadcrumbs for enriched citations", () => {
	const enriched = {
		...alphaChunk,
		headingPath: ["Pricing", "Enterprise"],
		pageEnd: 4,
		pageStart: 4,
	};
	expect(formatCitationLocation(enriched)).toBe("p. 4 · Pricing › Enterprise");
	expect(
		formatCitationLocation({
			headingPath: ["SLA"],
			pageEnd: 6,
			pageStart: 4,
		})
	).toBe("pp. 4–6 · SLA");
	expect(formatCitationLocation({})).toBe("");

	const html = renderToStaticMarkup(
		createElement(WorkspaceCitations, {
			organizationId: "org_alpha",
			sources: [enriched],
		})
	);
	expect(html).toContain("p. 4 · Pricing › Enterprise");
});

test("resolves a citation backed by a section read alone", () => {
	const result = resolveWorkspaceCitations(
		{
			id: "reply",
			role: "assistant",
			parts: [
				{
					type: "tool-read-document-section",
					toolCallId: "section",
					state: "output-available",
					input: {},
					output: {
						...alphaChunk,
						found: true,
						headingPath: [],
						organizationId: "org_alpha",
						pageStart: 3,
						pageEnd: 4,
						text: "Surrounding evidence",
						truncated: false,
					},
				},
				{ type: "text", text: `Answer [source:${alphaId}:0]` },
			],
		},
		"org_alpha"
	);
	expect(result.sources[0]?.text).toBe("Surrounding evidence");
	expect(result.message.parts.at(-1)).toMatchObject({ text: "Answer [1]" });
});
