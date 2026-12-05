import type { RagRerankDriver } from "../../contracts";

export const RAG_CONFIG: Readonly<{
	candidates: number;
	chunkTokens: number;
	contextModel?: string;
	contextualChunks: boolean;
	maxDocumentChars: number;
	minRerankScore: number;
	rerankDriver: RagRerankDriver;
	rerankModel?: string;
}> = {
	candidates: 30,
	chunkTokens: 350,
	// Optional model overrides fall back to MASTRA_DEFAULT_MODEL.
	contextualChunks: false,
	maxDocumentChars: 2_000_000,
	minRerankScore: 0.15,
	rerankDriver: "none",
};
