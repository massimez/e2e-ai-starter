CREATE TABLE "knowledge_chunks" (
	"chunk_index" integer NOT NULL,
	"context" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"document_id" uuid NOT NULL,
	"embedding" halfvec(768) NOT NULL,
	"heading_path" text[] DEFAULT '{}'::text[] NOT NULL,
	"heading_text" text DEFAULT '' NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"page_end" integer,
	"page_start" integer,
	"search_tsv" "tsvector" GENERATED ALWAYS AS (to_tsvector('simple', coalesce(context, '') || ' ' || heading_text || ' ' || text)) STORED NOT NULL,
	"text" text NOT NULL,
	"token_count" integer NOT NULL,
	"upload_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "knowledge_documents" (
	"attempts" integer DEFAULT 0 NOT NULL,
	"chunk_count" integer DEFAULT 0 NOT NULL,
	"chunker_version" varchar(32) DEFAULT 'v1' NOT NULL,
	"content_hash" varchar(64),
	"contextualized" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"embedding_dimensions" integer,
	"embedding_model" varchar(128),
	"error_code" varchar(64),
	"error_message" text,
	"extracted_text" text,
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"indexed_at" timestamp with time zone,
	"lease_expires_at" timestamp with time zone,
	"organization_id" text NOT NULL,
	"page_count" integer DEFAULT 0 NOT NULL,
	"parser" varchar(32) DEFAULT 'builtin' NOT NULL,
	"parser_version" varchar(32) DEFAULT 'builtin@1' NOT NULL,
	"status" varchar(24) DEFAULT 'extracting' NOT NULL,
	"truncated" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"upload_id" uuid NOT NULL,
	CONSTRAINT "knowledge_documents_status_check" CHECK ("knowledge_documents"."status" IN ('extracting', 'queued', 'processing', 'ready', 'partial', 'no_text', 'unavailable', 'failed')),
	CONSTRAINT "knowledge_documents_counts_non_negative_check" CHECK ("knowledge_documents"."attempts" >= 0 AND "knowledge_documents"."chunk_count" >= 0 AND "knowledge_documents"."page_count" >= 0)
);
--> statement-breakpoint
ALTER TABLE "knowledge_chunks" ADD CONSTRAINT "knowledge_chunks_document_id_knowledge_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."knowledge_documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledge_chunks" ADD CONSTRAINT "knowledge_chunks_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledge_chunks" ADD CONSTRAINT "knowledge_chunks_upload_id_uploads_id_fk" FOREIGN KEY ("upload_id") REFERENCES "public"."uploads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledge_documents" ADD CONSTRAINT "knowledge_documents_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledge_documents" ADD CONSTRAINT "knowledge_documents_upload_id_uploads_id_fk" FOREIGN KEY ("upload_id") REFERENCES "public"."uploads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "knowledge_chunks_doc_chunk_idx_unique" ON "knowledge_chunks" USING btree ("document_id","chunk_index");--> statement-breakpoint
CREATE INDEX "knowledge_chunks_org_upload_idx" ON "knowledge_chunks" USING btree ("organization_id","upload_id");--> statement-breakpoint
CREATE INDEX "knowledge_chunks_embedding_hnsw_idx" ON "knowledge_chunks" USING hnsw ("embedding" halfvec_cosine_ops) WITH (ef_construction=64,m=16);--> statement-breakpoint
CREATE INDEX "knowledge_chunks_search_tsv_gin_idx" ON "knowledge_chunks" USING gin ("search_tsv");--> statement-breakpoint
CREATE UNIQUE INDEX "knowledge_documents_upload_id_unique" ON "knowledge_documents" USING btree ("upload_id");--> statement-breakpoint
CREATE INDEX "knowledge_documents_org_status_idx" ON "knowledge_documents" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "knowledge_documents_status_lease_idx" ON "knowledge_documents" USING btree ("status","lease_expires_at");