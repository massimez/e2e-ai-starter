---
paths:
  - "packages/ai-core/**"
---

# AI Core, Mastra & Hybrid RAG Rules

## Package Boundaries
- `@workspace/ai-core` may depend only on Mastra, AI SDK, Zod, Drizzle, `unpdf`, `@workspace/db`, and `@workspace/shared/*`. **Never** import from `@workspace/api` or `apps/*`.
- Keep browser-safe types and constants in `packages/ai-core/src/contracts.ts` (`@workspace/ai-core/contracts`) with zero server-only imports.

## Tenant Isolation & Memory
- Populate Mastra `RequestContext` strictly server-side (in `apps/api/src/modules/ai/`). Tools in `packages/ai-core/src/mastra/tools/` must read `organizationId` and `userId` from `RequestContext` — never accept `organizationId` as an LLM-supplied tool parameter.
- Scope Mastra memory with `resourceId: "${organizationId}:${userId}"` so conversation threads and semantic recall cannot leak across tenants or users.

## Postgres Schema Split & Hybrid RAG
- **Workspace document RAG** lives in Drizzle-owned `public` tables (`knowledge_documents`, `knowledge_chunks` in `packages/db/src/schema/knowledge.ts`) with `halfvec(768)` HNSW + `tsvector` GIN fused via RRF (`packages/ai-core/src/mastra/rag/retrieve.ts`). **Do not** move workspace document RAG back into Mastra `PgVector`.
- **Mastra conversation memory** lives strictly in `MASTRA_DB_SCHEMA` (`mastra`) via `@mastra/pg` (`PostgresStore` + `PgVector`).
- Preserve SQL pre-filtering on `organization_id`, `committed`, `deleted_at IS NULL`, folder, and file IDs in retrieval queries.
- Keep `MASTRA_EMBEDDING_DIMENSIONS` aligned with `halfvec(768)` unless accompanied by a schema migration and full `bun run rag:reindex`.
- When changing RAG chunking, retrieval, reranking, or prompt formatting, run `bun run eval:rag`.
