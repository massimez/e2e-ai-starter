---
paths:
  - "packages/db/**"
  - "packages/shared/**"
---

# Database Schema & Shared Leaf Contract Rules

## Drizzle Schema & Migrations (`packages/db`)
- Keep `schemaFilter: ["public"]` in `packages/db/drizzle.config.ts` so Drizzle never touches Mastra's isolated `mastra` schema.
- Infer row and insert types directly from Drizzle tables (`typeof table.$inferSelect`, `typeof table.$inferInsert`) instead of hand-maintaining duplicate interfaces.
- Every tenant-owned table must include `organizationId` with a foreign key to `organization.id` (`onDelete: "cascade"` where appropriate) and proper indexes for tenant-scoped queries.
- Soft-deleted storage/knowledge records must keep `knowledge_documents` cleaned up transactionally (hard-deleted on file/folder delete) so deleted content never appears in RAG results.
- Keep `knowledge_chunks` embeddings at `halfvec(768)` unless updating `MASTRA_EMBEDDING_DIMENSIONS`, migrations, and `scripts/rag-reindex.ts` together.

## Shared Leaf Contracts (`packages/shared`)
- `@workspace/shared` is a pure leaf package. Never import from `apps/*`, `@workspace/db`, or `@workspace/ai-core`.
- Every subpath export in `packages/shared/package.json` must define both `"types"` and `"default"` export conditions (not `"bun"`-only) so Node-based tooling like `drizzle-kit` resolves imports cleanly.
- Declare all runtime dependencies explicitly in `packages/shared/package.json` (`bunfig.toml` uses `linker = "isolated"`).
