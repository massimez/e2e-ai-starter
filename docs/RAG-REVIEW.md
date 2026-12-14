# Workspace RAG flow and code review

**The original nine findings below have been addressed.** The audit is preserved as the baseline for the changes. The updated implementation passed 296 tests with PostgreSQL/pgvector available. A separate Redis and MinIO smoke run verified that repeated sweeps leave one pending job with unchanged attempts, and that delayed object deletion survives a simulated outage.

The original review covered the working tree on top of `f31c8e8`, including staged, unstaged, and untracked RAG changes. It assumed a multi-tenant deployment with separate API and worker processes and occasional bulk backfills.

## Changes after the review

- The reindex CLI rejects invalid scope flags. Dense search matches the stored embedding model and dimension, while lexical search remains available across model changes. The candidate cap still limits SQL results, and the per-file cap can now draw from the full returned pool. PostgreSQL tests check the production fusion score. [CLI](../scripts/rag-reindex.ts#L10) · [Search](../packages/ai-core/src/mastra/rag/retrieve.ts#L331)
- Queue recovery coalesces pending work by document and leaves retry attempts to the indexer when it claims work. The sweep counts accepted extraction requests and indexing submissions. Redis may deduplicate submissions before a worker runs them. [Queue](../apps/api/src/modules/knowledge/queue.ts#L70) · [Recovery](../apps/api/src/modules/knowledge/recovery.ts#L11)
- File and folder deletes write a durable cleanup row in their delete transaction. The API sweep retries after the upload URL window and retains failures for later retry. Migration 0013 also queues cleanup for existing soft-deleted rows. Provider-specific retained versions still follow the bucket lifecycle policy. [Deletion transaction](../packages/api-core/src/modules/storage/repository.ts#L304) · [Cleanup sweep](../packages/api-core/src/modules/storage/object-deletion.ts#L111) · [Migration](../packages/db/migrations/0013_storage_object_deletion.sql)
- CSV extraction tracks quoted records, including multiline fields, and omits a trailing record cut by the extraction limit. The parser version changed so an ordinary reindex will reparse existing files. The unused upload callback and unreachable toast branches were removed. [CSV parser](../packages/ai-core/src/mastra/rag/parsers.ts#L80) · [Retry toast](../apps/web/src/app/dashboard/files/_components/use-storage-workspace.ts#L326)

- Extraction is scheduled in PostgreSQL without a lease. A parser slot claims the row and increments attempts when it actually starts. Backfill and reindex use the same normalized MIME predicate for older uploads. [Extraction](../apps/api/src/modules/knowledge/extraction-worker.ts#L99) · [MIME predicate](../packages/api-core/src/modules/storage/repository.ts#L33)
- The files list is the status read. The retry action is `POST /api/storage/files/:id/reindex` and uses the typed web client. LLM reranking and generated summaries remain available as opt-in settings. [Route](../packages/api-core/src/modules/storage/route.ts#L185) · [Settings](../packages/ai-core/src/mastra/rag/config.ts)

## Rollout and legacy index

Deploy the PostgreSQL migrations before the API and worker. Existing indexable uploads are backfilled in batches. Use the Files status and the configured embedding model to verify coverage before relying on search for an existing workspace.

On deployments with a legacy `workspace_knowledge` table in the configured `MASTRA_DB_SCHEMA`, the new index runs independently. The legacy table can contain source excerpts and no longer receives file deletion events. Confirm complete reindex coverage across the affected workspaces, verify the new query path, and resolve any rollback or retention requirement before an operator removes the legacy table. The ordinary reindex command only schedules work. Keep legacy cleanup separate from scheduling and preserve the Mastra chat memory tables.

## Follow a file through the system

```mermaid
flowchart TD
  Browser[Files UI] -->|1. Request signed PUT| API[Storage API]
  Browser -->|2. Upload bytes| S3[Private object storage]
  Browser -->|3. Commit upload| API
  API -->|4. Schedule extraction| Doc[PostgreSQL knowledge document]
  Doc --> Extract[API extraction]
  S3 -->|Read committed object| Extract
  Extract -->|Save parsed text| Doc
  Extract -->|5. Send document ID| Queue[BullMQ or inline queue]
  Queue --> Index[Chunk and embed]
  Index -->|6. Publish in one transaction| Chunks[PostgreSQL knowledge chunks]
  Chat[Workspace chat] -->|7. Search or read section| Tools[Authorized Mastra tools]
  Tools --> Chunks
  Tools -->|8. Structured evidence| Answer[Answer and citations]
  Answer --> History[Mastra chat history]
  History -->|9. Recheck current access| Replay[History response]
```

1. **Reserve and upload.** The storage API reserves a tenant-owned upload and signs a PUT with `If-None-Match: *`. Both browser clients send the signed header. The object store rejects an overwrite while the key exists. Bucket CORS must allow `If-None-Match`. [Signing](../packages/api-core/src/modules/storage/s3.ts#L104) · [Browser PUT](../apps/web/src/app/dashboard/files/_components/use-storage-workspace.ts#L121)
2. **Commit.** The API checks the object size and declared content type, commits the upload and quota update, then schedules indexing for supported files. A failed scheduling call leaves the file committed. The periodic sweep can discover a committed upload missing its knowledge row. [Upload commit](../packages/api-core/src/modules/storage/upload-commit.ts#L130) · [Sweep backfill](../apps/api/src/modules/knowledge/sweep-repository.ts#L15)
3. **Extract.** The API reads the live, committed, tenant-scoped object. Each API process has two extraction slots. Opening the object and reading its body share a 60-second deadline. The reader stops at the 10 MB file limit and cancels a stalled stream on timeout. Waiting work has no lease, and a slot claims it atomically before reading the object. PDFs are parsed a page at a time, up to 200 pages and the configured character limit. The result stores normalized text, parser version, content hash, and available page metadata. A matching lease is required to save the result. [Extraction](../apps/api/src/modules/knowledge/extraction-worker.ts#L99) · [PDF parser](../packages/ai-core/src/mastra/rag/parsers.ts#L104)
4. **Queue and publish.** BullMQ gets IDs and a reason, while the worker reads the document from PostgreSQL. Inline mode calls the same indexer. The indexer claims the row for five minutes, chunks the text, embeds passages, and publishes only while its claim still matches. It updates document status, removes the previous chunks, and inserts the new chunks in one transaction. The empty result uses the same transaction with zero inserts. [Queue](../apps/api/src/modules/knowledge/queue.ts#L70) · [Worker](../apps/worker/src/processors/knowledge-index/index.ts#L14) · [Publish transaction](../packages/ai-core/src/mastra/rag/ingest.ts#L218)
5. **Search.** The agent's tools use server-derived organization identity, check active membership and the storage permission, and query PostgreSQL. Dense search compares embeddings. Lexical search matches terms in a generated `tsvector`. Reciprocal Rank Fusion rewards passages that rank highly in either list or appear in both. An embedding error leaves lexical search available for files already indexed. The default candidate pool is 30, and the final response targets six passages with a maximum of three per file. The optional reranker is off by default. [Tool authorization](../packages/ai-core/src/mastra/tools/tenant-auth.ts#L20) · [Hybrid query](../packages/ai-core/src/mastra/rag/retrieve.ts#L309) · [Tables and indexes](../packages/db/src/schema/knowledge.ts#L94)
6. **Expand and cite.** The section tool requires the requested chunk and can return its neighbors. Both tools send structured evidence for the UI and escaped document text to the model. The UI resolves an answer's `[source:UPLOAD_ID:CHUNK_INDEX]` markers against the same message's tool results. The file link goes through the authenticated storage API. A matching citation identifies returned evidence. Whether that evidence supports the answer is a separate quality check. [Section read](../packages/ai-core/src/mastra/rag/retrieve.ts#L513) · [Model evidence](../packages/ai-core/src/mastra/tools/workspace-knowledge-tool.ts#L89) · [Citation resolution](../apps/web/src/app/dashboard/ai/_components/ai-chat-sources.tsx#L16)
7. **Replay and delete.** The chat API supplies a server-generated message ID and requests hidden trace inputs and outputs. History replay checks `storage:read` and batches a live lookup of the cited upload IDs. It removes excerpts tied to missing or invisible files and omits other stored tool outputs, including member and workspace snapshots. Existing answer text remains visible. This filtering applies to the history response and leaves stored memory unchanged. File and folder deletion remove the knowledge rows and cascaded chunks in the upload deletion transaction. Historical messages, older traces, and physical object cleanup have their own retention paths. [Chat stream](../apps/api/src/modules/ai/chat.ts#L81) · [Replay](../apps/api/src/modules/ai/threads.ts#L191) · [Deletion](../packages/api-core/src/modules/storage/repository.ts#L304)

### How to read an indexing status

| Status | Meaning |
| --- | --- |
| `extracting` | A knowledge row is waiting for or undergoing an object read and parse. |
| `queued` | Parsed text is saved. Indexing may be waiting in Redis or waiting for dispatch recovery. |
| `processing` | A worker owns the current claim and can prepare chunks and vectors. |
| `ready`, `partial`, `no_text` | The latest publication committed. Partial means the document hit a limit. Empty publication removes old chunks. |
| `unavailable`, `failed` | A provider is missing or the latest attempt failed. Previously published chunks can still be searchable while the upload remains active. |

The files UI polls while a listed file has an active status. Admin reindex and the CLI report work scheduled. They reparse when the extraction is stale and otherwise reuse saved text when only indexing settings changed. A returned count alone does not prove all jobs were accepted or finished. [Files polling](../apps/web/src/app/dashboard/files/_components/use-storage-workspace.ts#L201) · [Reindex decisions](../apps/api/src/modules/knowledge/reindex.ts#L48)

## Original rollout blockers

1. **A missing CLI organization argument widens reindexing to every tenant.** `parseArgs()` ignores a bare `--org` and the service interprets an absent organization ID as an all-workspace scan. An operator who omits a shell variable can queue a full backfill and incur provider cost. Reject a missing or option-shaped value after `--org`, and reject unknown flags so a misspelled scope cannot widen the request. [CLI parsing](../scripts/rag-reindex.ts#L10) · [Service scope](../apps/api/src/modules/knowledge/reindex.ts#L122)
2. **Dense search mixes vectors from different embedding models.** The worker stores its model on the knowledge document, while the API uses its own configured model to embed queries. The dense SQL checks tenant and upload lifecycle but never checks the stored embedding model. During a rolling change between two 768-dimensional models, or with different API and worker settings, PostgreSQL can rank incompatible vectors without an error. Require matching embedding identity in the dense branch and leave the lexical branch available across the migration. Test with two models of the same dimension. [Worker configuration](../apps/worker/src/processors/knowledge-index/index.ts#L19) · [Stored model](../packages/ai-core/src/mastra/rag/ingest.ts#L265) · [Dense predicates](../packages/ai-core/src/mastra/rag/retrieve.ts#L345)

## Original follow-up findings

3. **A busy queue can consume retry attempts before work starts.** The sweep treats a five-minute-old `queued` row as stuck, increments attempts, and enqueues a timestamped job. A healthy worker backlog can therefore create duplicate queue entries and make a waiting file show `failed` before a worker tries it. Count processing attempts when a worker claims work and make recovery enqueue idempotent for a pending index. Test a worker paused beyond the sweep interval. [Stale queue selection](../apps/api/src/modules/knowledge/sweep-repository.ts#L34) · [Attempt update](../apps/api/src/modules/knowledge/sweep-repository.ts#L71) · [Job ID](../apps/api/src/modules/knowledge/queue.ts#L87)
4. **A large file can crowd other relevant files out of the final answer.** The default no-reranker path cuts the list to twice the requested limit and then applies the per-file cap. With the default six, 12 high-ranked passages from one file crowd out lower-ranked passages from three other files. A local check using the actual selection functions returned three passages instead of six. Apply the cap to the full fused candidate pool when reranking is off. [Candidate truncation](../packages/ai-core/src/mastra/rag/retrieve.ts#L443) · [No-reranker branch](../packages/ai-core/src/mastra/rag/rerank.ts#L135)
5. **File deletion can leave bytes in object storage.** When the storage delete fails twice, the helper logs the failure and the HTTP operation still reports success. Search excludes the deleted upload immediately, but nothing durably retries its object deletion. A previously issued PUT can also recreate a deleted key while the URL is valid. If the product promises physical erasure, persist cleanup work and reconcile after the upload URL window has closed. [Object delete retry](../packages/api-core/src/modules/storage/object-deletion.ts#L28) · [Delete response](../packages/api-core/src/modules/storage/uploads.ts#L76) · [Presign duration](../packages/shared/src/storage/storage.ts#L19)
6. **The upload UI still carries code from synchronous indexing.** `uploadAndCommitSingleFile()` accepts a callback its caller still supplies, but the helper never invokes it. The retry toast also handles done states that this POST never returns. Remove the unused callback and let the status polling present completion. Keep the separate manual retry handler. [Unused parameter](../apps/web/src/app/dashboard/files/_components/use-storage-workspace.ts#L88) · [Caller](../apps/web/src/app/dashboard/files/_components/files-workspace-client.tsx#L130) · [Actual retry response](../packages/api-core/src/modules/storage/uploads.ts#L186)
7. **The README describes a different schema and reranking behavior.** It lists a `knowledge_sections` table, a listwise reranker, and a configurable dimension up to 2,000. The migration creates two knowledge tables with `halfvec(768)`, and the optional default LLM reranker scores a capped candidate pool. Align the README with those contracts so an operator does not set a dimension the application rejects. [README dimensions](../README.md#L167) · [README architecture](../README.md#L191) · [Migration](../packages/db/migrations/0012_enterprise_rag.sql) · [Reranker](../packages/ai-core/src/mastra/rag/rerank.ts#L6)

8. **Quoted CSV fields can produce incorrect row citations.** Extraction splits on every newline. A local check passed a valid CSV with two records, one containing a quoted newline, and received three parsed rows. Chunking uses that count to create “Rows …” headings and can split a record at a block boundary. Use a CSV parser that handles quoted fields, or label this path as line-based and omit row-number claims. [CSV extraction](../packages/ai-core/src/mastra/rag/parsers.ts#L80) · [Row headings](../packages/ai-core/src/mastra/rag/chunking.ts#L112)

9. **The RRF unit test checks a copy of the ranking formula.** `computeRrfScore()` has only test callers. The live query computes the score independently in SQL. An edit to the production formula can leave this unit test green. Assert scores against the PostgreSQL query and remove the test-only export and duplicate formula. [Helper](../packages/ai-core/src/mastra/rag/retrieve.ts#L154) · [Production formula](../packages/ai-core/src/mastra/rag/retrieve.ts#L376) · [Unit test](../packages/ai-core/test/rag-pipeline.test.ts#L181)

## Original review validation

| Check | Result |
| --- | --- |
| Lint, uncached type checks across seven workspaces, and script type check | Passed |
| Production build | API and worker bundles completed. Web build remained blocked in this environment. The initial build failed downloading fonts, and both retries failed when the Turbopack CSS worker tried to bind a local port. |
| Full test suite with loopback for the test server | 289 passed, zero failed. Seven database-dependent entries skipped in this invocation. |
| Migrations and database integration tests on disposable PostgreSQL 16.16 with pgvector | Passed. The dedicated run had 21 passing tests across RAG, wallet, and billing. RAG covered tenant isolation, lexical fallback, filters, live rename, section anchors, the idempotent path, and index deletion. |
| Local MinIO create-only PUT | Preflight returned 204 and allowed both headers. First PUT returned 200. The second returned 412 and the original bytes survived. |
| Publish transaction checks against disposable PostgreSQL | A late worker skipped its write after a replacement took over. A forced insertion failure rolled back chunk replacement and the thrown error omitted a synthetic private marker. An empty replacement cleared old chunks without calling the embedder. |
| Local ranking and CSV checks | Reproduced findings 4 and 8 with the production selection functions and parser. |

The PostgreSQL retrieval tests use deterministic synthetic embeddings and check which upload is retrieved. They do not measure real-provider passage recall, answer accuracy, or abstention. The MinIO check covers the local image. Production bucket policies, multi-replica extraction pressure, and persistent Redis recovery still need service-level validation.
