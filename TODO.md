# Roadmap & TODO

## 1. First release and agency pilot

- [x] **Cited document Q&A.** Hybrid `pgvector` HNSW + `tsvector` RRF search with `read-document-section` expansion in [workspace-knowledge-tool.ts](packages/ai-core/src/mastra/tools/workspace-knowledge-tool.ts), showing page/heading breadcrumbs, supporting excerpts, and authenticated private file links in chat.
- [x] **Document indexing status.** Background extraction + BullMQ/inline indexing tracked in `knowledge_documents` with live status badges, actionable error reasons, smart polling, automatic recovery/backfill sweeper, and retry via `POST /api/storage/files/:id/reindex`.
- [x] **Document Q&A regression cases.** Two-workspace fixtures (`acme` / `globex`) and deterministic RAG scorers (`Recall@K`, `MRR`, citation validity, abstention, prompt-injection resistance, and cross-tenant isolation) in [rag-scorers.ts](packages/ai-core/src/mastra/evals/rag-scorers.ts) and [rag-integration.test.ts](packages/ai-core/test/rag-integration.test.ts).
- [ ] **Two-workspace demo.** Seed two fictional clients and sample documents in a demo environment. Show the upload, ask, and verify flow in a short walkthrough. Link the walkthrough and quickstart from the homepage and README.
- [ ] **Fresh-install browser smoke test.** Follow the public quickstart from a clean checkout. Cover sign-in, workspace creation, the first AI workflow with a deterministic response, and separation between the two sample workspaces. Add the test to [CI](.github/workflows/ci.yml).
- [ ] **One verified deployment path.** Use the existing Dockerfiles. Document environment variables, service dependencies, migrations, health checks, backup and restore, and a smoke test. Add a deploy button once the runbook works from an empty account.
- [ ] **Production alerts.** Use the [existing health and queue checks](packages/api-core/src/modules/admin/system/service.ts) and logs to alert the operator on outages, failed worker jobs, and sustained AI errors. Verify delivery during the deployment rehearsal.
- [ ] **Open Graph and social previews.** Reuse the existing [share image](apps/web/src/app/opengraph-image.tsx). Give the homepage and future public pricing and guide pages accurate titles, descriptions, canonical URLs, and Open Graph and X card images with alt text. Verify the generated tags and image URLs on the deployed domain.
- [ ] **Search indexing.** Keep the [sitemap](apps/web/src/app/sitemap.ts) limited to canonical public pages and verify it in Search Console. Check indexability on production and add `noindex` where needed on crawlable account and preview pages. Add structured data for the public product page and validate it. [Google Search indexing guidance](https://developers.google.com/search/docs/crawling-indexing/block-indexing)
- [ ] **Terms of Service.** Publish the terms for using the app.
- [ ] **Privacy Policy.** Describe how the app handles personal and workspace data.
- [ ] **Cookie Policy.** Document the cookies and browser storage the app uses.
- [ ] **Contact.** Give users a way to reach the team for support and general inquiries.

Link all four pages from the public footer.

## 2. Workspace billing and AI spend

- [x] **Workspace credit ledger.** `workspace_wallet` and `wallet_entry` support workspace balances, grants, and charges for workspace briefs. [Wallet service](packages/api-core/src/modules/wallet/service.ts)
- [ ] **Verify and ship self-serve credit packs.** Catalog, checkout, purchase history, fulfillment, admin billing, and PostgreSQL tests are implemented. Run Stripe test mode separately from the default CI smoke test. Verify checkout return, delayed and repeated webhooks, one credit grant per order, and the resulting wallet balance after a refund. [Billing design](docs/specs/2026-11-27-self-serve-billing-design.md)
- [ ] **Workspace AI usage and spend limits.** Show model usage and spend in workspace settings, starting with chat. Enforce a workspace budget before paid AI calls, account for concurrent requests, and send low-balance notifications through the existing queue.
- [ ] **Public credit-pack pricing.** Show pack prices from the existing catalog and require workspace billing permissions at checkout.
- [ ] **Recurring plans if customers ask.** Start with one workspace plan and a provider-hosted billing portal for invoices, payment methods, and cancellation. Sync subscription state from the provider and use a stable workspace-to-customer mapping.

## 3. Documentation and adoption

- [ ] **Guided tour.** Document local setup, deployment, agent customization, and how to add a workspace permission. Publish the first customer case study when available.
- [ ] **Public blog app.** Publish tutorials, release announcements, and customer case studies. Add a post index, article pages with SEO and social preview metadata, and a link from the homepage.
- [ ] **Release and upgrade notes.** Tag releases and document changes to environment variables, migrations, and integrations so adopters can apply fixes to their own projects.
- [ ] **Activation metrics.** Start with workspace creation, first successful AI workflow, and first purchase or deployment inquiry. Keep prompts and documents out of analytics.

## 4. PWA and mobile

- [x] **Installable PWA.** Added [web app manifest](apps/web/src/app/manifest.ts), branded 192/512/maskable and Apple touch icons, standalone `/dashboard` launch, production registration, and strict headers reusing the [Web Push service worker](apps/web/public/sw.js).
- [x] **Offline fallback.** Added [offline fallback page](apps/web/public/offline.html) served only on failed same-origin document navigations, with service-worker caching limited to the generic offline screen and covered by [PWA tests](apps/web/test/pwa.test.ts).
- [ ] **Verify PWA on desktop and mobile.** Verify install, standalone launch into the dashboard sign-in flow, offline fallback, and Web Push notification behavior on real desktop and mobile browsers. [PWA installability guide](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable)

## 5. Later AI runtime and scaling work

- [x] **Chat model selection and document retrieval.** Chat can select a configured model. Postgres-native hybrid RAG (`halfvec` HNSW + `tsvector` RRF + pluggable reranker + async worker indexing) feeds workspace-scoped knowledge search.
- [ ] **Dedicated cross-encoder reranker (scaling).** Swap the built-in per-candidate LLM reranker behind `RagReranker` ([rerank.ts](packages/ai-core/src/mastra/rag/rerank.ts)) for a dedicated cross-encoder (Google Vertex AI Semantic Ranker `semantic-ranker-fast-004`, Cohere Rerank via AI SDK `rerank()`, or a self-hosted BGE/Qwen3-Reranker) when query volume or strict latency SLAs require it.
- [ ] **Rich/OCR document parser driver (scaling).** Add a layout or OCR parser when scanned PDFs, complex tables, or DOCX/XLSX support is needed.
- [ ] **Workspace export if customers ask.** Let a workspace owner export authorized files and folder metadata for client handoffs or migration. Audit the export and make its download expire.
- [ ] **Workspace provider keys.** If customers need to supply their own AI credentials, store encrypted keys per workspace and resolve them server-side.
- [ ] **Background AI workflows.** Use the existing BullMQ worker and notification pipeline when workflows need to outlive an HTTP request.
- [ ] **Database connection pooling.** Review Drizzle and Mastra connection limits when horizontal scaling warrants a shared pooler.
