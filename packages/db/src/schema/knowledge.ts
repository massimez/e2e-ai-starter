import type {
	KnowledgeErrorCode,
	KnowledgeIndexStatus,
} from "@workspace/shared/storage";
import { type SQL, sql } from "drizzle-orm";
import {
	boolean,
	check,
	customType,
	halfvec,
	index,
	integer,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	uuid,
	varchar,
} from "drizzle-orm/pg-core";
import { organization } from "./core/organization";
import { uploads } from "./core/storage";

const tsvector = customType<{ data: string }>({
	dataType() {
		return "tsvector";
	},
});

export const knowledgeDocuments = pgTable(
	"knowledge_documents",
	{
		attempts: integer("attempts").default(0).notNull(),
		chunkCount: integer("chunk_count").default(0).notNull(),
		chunkerVersion: varchar("chunker_version", { length: 32 })
			.default("v1")
			.notNull(),
		contentHash: varchar("content_hash", { length: 64 }),
		contextualized: boolean("contextualized").default(false).notNull(),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
		embeddingDimensions: integer("embedding_dimensions"),
		embeddingModel: varchar("embedding_model", { length: 128 }),
		errorCode: varchar("error_code", {
			length: 64,
		}).$type<KnowledgeErrorCode | null>(),
		errorMessage: text("error_message"),
		extractedText: text("extracted_text"),
		id: uuid("id").default(sql`gen_random_uuid()`).primaryKey(),
		indexedAt: timestamp("indexed_at", { withTimezone: true }),
		leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
		organizationId: text("organization_id")
			.notNull()
			.references(() => organization.id, { onDelete: "cascade" }),
		pageCount: integer("page_count").default(0).notNull(),
		parser: varchar("parser", { length: 32 }).default("builtin").notNull(),
		parserVersion: varchar("parser_version", { length: 32 })
			.default("builtin@1")
			.notNull(),
		status: varchar("status", { length: 24 })
			.$type<KnowledgeIndexStatus>()
			.default("extracting")
			.notNull(),
		truncated: boolean("truncated").default(false).notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.defaultNow()
			.$onUpdateFn(() => new Date())
			.notNull(),
		uploadId: uuid("upload_id")
			.notNull()
			.references(() => uploads.id, { onDelete: "cascade" }),
	},
	(table) => [
		uniqueIndex("knowledge_documents_upload_id_unique").on(table.uploadId),
		index("knowledge_documents_org_status_idx").on(
			table.organizationId,
			table.status
		),
		index("knowledge_documents_status_lease_idx").on(
			table.status,
			table.leaseExpiresAt
		),
		check(
			"knowledge_documents_status_check",
			sql`${table.status} IN ('extracting', 'queued', 'processing', 'ready', 'partial', 'no_text', 'unavailable', 'failed')`
		),
		check(
			"knowledge_documents_counts_non_negative_check",
			sql`${table.attempts} >= 0 AND ${table.chunkCount} >= 0 AND ${table.pageCount} >= 0`
		),
	]
);

export const knowledgeChunks = pgTable(
	"knowledge_chunks",
	{
		chunkIndex: integer("chunk_index").notNull(),
		context: text("context"),
		createdAt: timestamp("created_at", { withTimezone: true })
			.defaultNow()
			.notNull(),
		documentId: uuid("document_id")
			.notNull()
			.references(() => knowledgeDocuments.id, { onDelete: "cascade" }),
		embedding: halfvec("embedding", { dimensions: 768 }).notNull(),
		headingPath: text("heading_path")
			.array()
			.default(sql`'{}'::text[]`)
			.notNull(),
		headingText: text("heading_text").default("").notNull(),
		id: uuid("id").default(sql`gen_random_uuid()`).primaryKey(),
		organizationId: text("organization_id")
			.notNull()
			.references(() => organization.id, { onDelete: "cascade" }),
		pageEnd: integer("page_end"),
		pageStart: integer("page_start"),
		searchTsv: tsvector("search_tsv")
			.generatedAlwaysAs(
				(): SQL =>
					sql`to_tsvector('simple', coalesce(context, '') || ' ' || heading_text || ' ' || text)`
			)
			.notNull(),
		text: text("text").notNull(),
		tokenCount: integer("token_count").notNull(),
		uploadId: uuid("upload_id")
			.notNull()
			.references(() => uploads.id, { onDelete: "cascade" }),
	},
	(table) => [
		uniqueIndex("knowledge_chunks_doc_chunk_idx_unique").on(
			table.documentId,
			table.chunkIndex
		),
		index("knowledge_chunks_org_upload_idx").on(
			table.organizationId,
			table.uploadId
		),
		index("knowledge_chunks_embedding_hnsw_idx")
			.using("hnsw", table.embedding.op("halfvec_cosine_ops"))
			.with({ ef_construction: 64, m: 16 }),
		index("knowledge_chunks_search_tsv_gin_idx").using("gin", table.searchTsv),
	]
);

export type KnowledgeDocument = typeof knowledgeDocuments.$inferSelect;
export type NewKnowledgeDocument = typeof knowledgeDocuments.$inferInsert;
export type KnowledgeChunk = typeof knowledgeChunks.$inferSelect;
export type NewKnowledgeChunk = typeof knowledgeChunks.$inferInsert;
