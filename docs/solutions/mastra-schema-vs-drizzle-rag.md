# Mastra `mastra` Schema vs Drizzle `public` RAG Schema & `halfvec(768)`

- **Symptom:** `drizzle-kit` proposes dropping Mastra memory tables, or RAG indexing/retrieval fails with pgvector dimension mismatch errors.
- **Root Cause:** This repo intentionally splits PostgreSQL ownership across two schemas:
  - `public` (Drizzle-owned): application tables plus workspace hybrid RAG tables (`knowledge_documents`, `knowledge_chunks` with `halfvec(768)` HNSW + `tsvector` GIN).
  - `mastra` (`MASTRA_DB_SCHEMA`, `@mastra/pg`-owned): Mastra conversation memory (`PostgresStore` + `PgVector`).
- **Solution:**
  - Keep `schemaFilter: ["public"]` in `packages/db/drizzle.config.ts` so Drizzle never inspects or drops `mastra.*` tables.
  - Do not move workspace document RAG back into Mastra `PgVector`.
  - Keep `MASTRA_EMBEDDING_DIMENSIONS=768` to match `halfvec(768)`. Changing dimensions requires a Drizzle migration on `knowledge_chunks` followed by `bun run rag:reindex --force`.
  - Run `bun run eval:rag` after any RAG pipeline change.
- **Key Files:** `packages/db/drizzle.config.ts`, `packages/db/src/schema/knowledge.ts`, `packages/ai-core/src/mastra/rag/retrieve.ts`, `docs/DECISIONS.md` (`D2`).
