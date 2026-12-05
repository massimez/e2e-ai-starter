# Roadmap & TODO

## 1. First release and agency pilot

- [x] **Cited document Q&A.** Chat shows supporting excerpts, page or heading details when available, and links to private files. [Chat citations](../../apps/web/src/app/dashboard/ai/_components/ai-chat-sources.tsx)
- [x] **Document indexing status and retry.** The file list shows indexing progress, readiness, and failure states. Users with the required permission can retry indexing, and the uploaded file remains available after indexing fails. [File list](../../apps/web/src/app/dashboard/files/_components/files-explorer-card.tsx)
- [ ] **Document Q&A end-to-end regression cases.** Build on the existing citation, abstention, and workspace-isolation tests. In the browser smoke test, upload a document, wait for indexing, ask a question, and open its cited file as an authorized member. Verify the file is denied to a user without access, the other workspace cannot retrieve it, and chat says when the available documents do not support an answer. Exercise a failed indexing attempt and retry. [RAG tests](../../packages/ai-core/test/rag-integration.test.ts)

- [ ] **Fresh-install browser smoke test.** Follow the public quickstart from a clean checkout. Cover sign-in, workspace creation, the first AI workflow with a deterministic response, and the two-workspace document Q&A cases above. Add the test to [CI](../../.github/workflows/ci.yml).
- [ ] **One verified deployment path.** Build and start the web, API, and worker images from the [Dockerfiles](../../docker/), apply migrations, verify readiness, and run the browser smoke test. Document environment variables, service dependencies, and backup and restore. Add a deploy button once the runbook works from an empty account.
- [ ] **Production alerts.** Use the [existing health and queue checks](../../packages/api-core/src/modules/admin/system/service.ts) and logs to alert the operator on outages, failed worker jobs, and sustained AI errors. Verify delivery during the deployment rehearsal.
- [ ] **Verify social previews.** The localized homepage already defines titles, descriptions, canonical URLs, and social metadata. Verify the generated tags and [share image](../../apps/web/src/app/opengraph-image.tsx) URLs on the deployed domain. Apply the same coverage to pricing and guide pages when added.
- [ ] **Verify search indexing.** The [sitemap](../../apps/web/src/app/sitemap.xml/route.ts) lists the canonical localized homepages. Verify it in Search Console, check that account and preview pages stay out of the index, and validate structured data for the public product page. [Google Search indexing guidance](https://developers.google.com/search/docs/crawling-indexing/block-indexing)
- [ ] **Terms of Service.** Publish the terms for using the app.
- [ ] **Privacy Policy.** Describe how the app handles personal and workspace data.
- [ ] **Cookie Policy.** Document the cookies and browser storage the app uses.
- [ ] **Contact.** Give users a way to reach the team for support and general inquiries.

Link all four pages from the public footer.

## 2. Workspace billing and AI spend

- [x] **Workspace credit ledger.** `workspace_wallet` and `wallet_entry` support workspace balances, grants, and charges for workspace briefs. [Wallet service](../../packages/api-core/src/modules/wallet/service.ts)
- [ ] **Verify and ship self-serve credit packs.** Catalog, checkout, purchase history, fulfillment, admin billing, and PostgreSQL tests are implemented. Run Stripe test mode separately from the default CI smoke test. Verify checkout return, delayed and repeated webhooks, one credit grant per order, and the resulting wallet balance after a refund. [Billing design](specs/2026-11-27-self-serve-billing-design.md)
- [ ] **Workspace AI usage and spend limits.** Show model usage and spend in workspace settings, starting with chat. Enforce a workspace budget before paid AI calls, account for concurrent requests, and send low-balance notifications through the existing queue.
- [ ] **Automated notification deduplication ledger.** Add single and batch `hasBeenSent` / `dedupeKey` checks to the [notification module](../../packages/api-core/src/modules/notification/service.ts) so recurring BullMQ alerts and reminders (starting with low-balance notifications) never spam users across retries or scheduled runs.
- [ ] **Public credit-pack pricing.** Show pack prices from the existing catalog and require workspace billing permissions at checkout.
- [ ] **Recurring plans if customers ask.** Start with one workspace plan and a provider-hosted billing portal for invoices, payment methods, and cancellation. Sync subscription state from the provider and use a stable workspace-to-customer mapping.

## 3. Documentation and adoption

- [ ] **Guided tour.** Document local setup, deployment, agent customization, and how to add a workspace permission. Publish the first customer case study when available.
- [ ] **Public blog app.** Publish tutorials, release announcements, and customer case studies. Add a post index, article pages with SEO and social preview metadata, and a link from the homepage.
- [ ] **Release and upgrade notes.** Tag releases and document changes to environment variables, migrations, and integrations so adopters can apply fixes to their own projects.
- [ ] **Activation metrics.** Start with workspace creation, first successful AI workflow, and first purchase or deployment inquiry. Keep prompts and documents out of analytics.

## 4. PWA and mobile

- [x] **Installable PWA.** Added [web app manifest](../../apps/web/src/app/manifest.ts), branded 192/512/maskable and Apple touch icons, standalone `/dashboard` launch, production registration, and strict headers reusing the [Web Push service worker](../../apps/web/public/sw.js).
- [x] **Offline fallback.** Added [offline fallback page](../../apps/web/public/offline.html) served only on failed same-origin document navigations, with service-worker caching limited to the generic offline screen and covered by [PWA tests](../../apps/web/test/pwa.test.ts).
- [ ] **Verify PWA on desktop and mobile.** Verify install, standalone launch into the dashboard sign-in flow, offline fallback, and Web Push notification behavior on real desktop and mobile browsers. [PWA installability guide](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable)

## 5. Later AI runtime and scaling work

- [x] **Chat model selection and document retrieval.** Chat can select a configured model. Text, Markdown, and PDF indexing feed workspace-scoped knowledge search.
- [ ] **Workspace export if customers ask.** Let a workspace owner export authorized files and folder metadata for client handoffs or migration. Audit the export and make its download expire.
- [ ] **Workspace provider keys.** If customers need to supply their own AI credentials, store encrypted keys per workspace and resolve them server-side.
- [ ] **Background AI workflows.** Use the existing BullMQ worker and notification pipeline when workflows need to outlive an HTTP request.
- [ ] **Database connection pooling.** Review Drizzle and Mastra connection limits when horizontal scaling warrants a shared pooler.
