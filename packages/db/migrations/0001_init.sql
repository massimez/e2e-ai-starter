CREATE TABLE "audit_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text,
	"organization_id" text,
	"action" varchar(120) NOT NULL,
	"entity_type" varchar(80),
	"entity_id" text,
	"details" jsonb,
	"ip_address" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "billing_order" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text,
	"organization_name_snapshot" text NOT NULL,
	"actor_id" text,
	"pack_id" uuid,
	"pack_slug" text NOT NULL,
	"pack_name" text NOT NULL,
	"credits" integer NOT NULL,
	"amount_minor" integer NOT NULL,
	"currency" text DEFAULT 'usd' NOT NULL,
	"provider" text NOT NULL,
	"operation_id" text NOT NULL,
	"provider_session_id" text,
	"provider_payment_intent_id" text,
	"provider_receipt_url" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"wallet_entry_id" uuid,
	"refunded_credits" integer DEFAULT 0 NOT NULL,
	"clawed_back_credits" integer DEFAULT 0 NOT NULL,
	"unrecovered_shortfall_credits" integer DEFAULT 0 NOT NULL,
	"paid_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "billing_order_credits_check" CHECK ("billing_order"."credits" > 0),
	CONSTRAINT "billing_order_amount_minor_check" CHECK ("billing_order"."amount_minor" > 0),
	CONSTRAINT "billing_order_refund_accounting_check" CHECK ("billing_order"."refunded_credits" >= 0
				and "billing_order"."clawed_back_credits" >= 0
				and "billing_order"."unrecovered_shortfall_credits" >= 0
				and "billing_order"."refunded_credits" <= "billing_order"."credits"
				and "billing_order"."clawed_back_credits" + "billing_order"."unrecovered_shortfall_credits" = "billing_order"."refunded_credits")
);
--> statement-breakpoint
CREATE TABLE "billing_pack" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"credits" integer NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "billing_pack_slug_unique" UNIQUE("slug"),
	CONSTRAINT "billing_pack_credits_check" CHECK ("billing_pack"."credits" > 0)
);
--> statement-breakpoint
CREATE TABLE "billing_pack_price" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pack_id" uuid NOT NULL,
	"currency" text NOT NULL,
	"amount_minor" integer NOT NULL,
	"provider_price_ids" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "billing_pack_price_amount_minor_check" CHECK ("billing_pack_price"."amount_minor" > 0)
);
--> statement-breakpoint
CREATE TABLE "notification" (
	"category" text DEFAULT 'system' NOT NULL,
	"content" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"data" jsonb,
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"idempotency_key" text,
	"is_read" boolean DEFAULT false NOT NULL,
	"organization_id" text,
	"read_at" timestamp with time zone,
	"title" text NOT NULL,
	"type" text NOT NULL,
	"user_id" text NOT NULL,
	CONSTRAINT "notification_category_check" CHECK ("notification"."category" IN ('system', 'security', 'team', 'project', 'billing'))
);
--> statement-breakpoint
CREATE TABLE "notification_dedupe" (
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"dedupe_key" text NOT NULL,
	"expires_at" timestamp with time zone,
	"organization_id" text,
	"user_id" text NOT NULL,
	CONSTRAINT "notification_dedupe_pk" PRIMARY KEY("user_id","dedupe_key"),
	CONSTRAINT "notification_dedupe_key_non_empty" CHECK (char_length(btrim("notification_dedupe"."dedupe_key")) > 0)
);
--> statement-breakpoint
CREATE TABLE "notification_preference" (
	"category" text NOT NULL,
	"channel" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"user_id" text NOT NULL,
	CONSTRAINT "notification_preference_category_check" CHECK ("notification_preference"."category" IN ('system', 'security', 'team', 'project', 'billing')),
	CONSTRAINT "notification_preference_channel_check" CHECK ("notification_preference"."channel" IN ('in_app', 'email', 'push'))
);
--> statement-breakpoint
CREATE TABLE "push_subscription" (
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"endpoint" text NOT NULL,
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"keys" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"user_agent" text,
	"user_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "invitation" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"email" text NOT NULL,
	"role" text DEFAULT 'member' NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"expires_at" timestamp NOT NULL,
	"inviter_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "member" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"user_id" text NOT NULL,
	"role" text DEFAULT 'member' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organization" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"slug" text,
	"logo" text,
	"metadata" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "organization_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "organization_role" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"role" text NOT NULL,
	"permission" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "platform_settings" (
	"id" text PRIMARY KEY DEFAULT 'default' NOT NULL,
	"workspace_brief_credit_cost" integer DEFAULT 3 NOT NULL,
	"default_monthly_spend_limit" integer,
	"default_low_balance_threshold" integer,
	"low_balance_cooldown_hours" integer DEFAULT 24 NOT NULL,
	"default_storage_limit_bytes" bigint DEFAULT 1073741824 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text,
	CONSTRAINT "platform_settings_singleton_check" CHECK ("platform_settings"."id" = 'default'),
	CONSTRAINT "platform_settings_brief_cost_check" CHECK ("platform_settings"."workspace_brief_credit_cost" >= 1),
	CONSTRAINT "platform_settings_monthly_limit_check" CHECK ("platform_settings"."default_monthly_spend_limit" is null or "platform_settings"."default_monthly_spend_limit" >= 0),
	CONSTRAINT "platform_settings_low_balance_check" CHECK ("platform_settings"."default_low_balance_threshold" is null or "platform_settings"."default_low_balance_threshold" >= 0),
	CONSTRAINT "platform_settings_cooldown_hours_check" CHECK ("platform_settings"."low_balance_cooldown_hours" >= 1),
	CONSTRAINT "platform_settings_storage_limit_check" CHECK ("platform_settings"."default_storage_limit_bytes" >= 10485760)
);
--> statement-breakpoint
CREATE TABLE "account" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp,
	"refresh_token_expires_at" timestamp,
	"scope" text,
	"password" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	"impersonated_by" text,
	"active_organization_id" text,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "two_factor" (
	"id" text PRIMARY KEY NOT NULL,
	"secret" text NOT NULL,
	"backup_codes" text NOT NULL,
	"user_id" text NOT NULL,
	"verified" boolean DEFAULT true,
	"failed_verification_count" integer DEFAULT 0,
	"locked_until" timestamp
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organization_storage_limits" (
	"current_usage" bigint DEFAULT 0 NOT NULL,
	"organization_id" text PRIMARY KEY NOT NULL,
	"storage_limit" bigint DEFAULT 1073741824 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "org_storage_limits_non_negative_check" CHECK ("organization_storage_limits"."current_usage" >= 0 AND "organization_storage_limits"."storage_limit" >= 0)
);
--> statement-breakpoint
CREATE TABLE "storage_folders" (
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now(),
	"deleted_at" timestamp with time zone,
	"created_by" text,
	"updated_by" text,
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(255) NOT NULL,
	"organization_id" text NOT NULL,
	"parent_id" uuid
);
--> statement-breakpoint
CREATE TABLE "storage_object_deletions" (
	"upload_id" uuid PRIMARY KEY NOT NULL,
	"bucket" varchar(100) NOT NULL,
	"file_key" text NOT NULL,
	"due_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "uploads" (
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now(),
	"deleted_at" timestamp with time zone,
	"created_by" text,
	"updated_by" text,
	"bucket" varchar(100) NOT NULL,
	"content_type" varchar(100),
	"expires_at" timestamp with time zone,
	"file_key" text NOT NULL,
	"folder_id" uuid,
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"metadata" jsonb,
	"organization_id" text NOT NULL,
	"size" bigint,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"user_id" text,
	CONSTRAINT "uploads_size_non_negative_check" CHECK ("uploads"."size" IS NULL OR "uploads"."size" >= 0),
	CONSTRAINT "uploads_status_check" CHECK ("uploads"."status" IN ('pending', 'committed', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean NOT NULL,
	"image" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"role" text DEFAULT 'user',
	"banned" boolean DEFAULT false,
	"ban_reason" text,
	"ban_expires" timestamp,
	"phone_number" text,
	"phone_number_verified" boolean DEFAULT false,
	"two_factor_enabled" boolean DEFAULT false,
	"first_name" text,
	"last_name" text,
	"locale" text DEFAULT 'en' NOT NULL,
	"default_organization_id" text,
	CONSTRAINT "user_email_unique" UNIQUE("email"),
	CONSTRAINT "user_phone_number_unique" UNIQUE("phone_number")
);
--> statement-breakpoint
CREATE TABLE "ai_usage_event" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"user_id" text,
	"operation" text NOT NULL,
	"model" text NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"total_tokens" integer DEFAULT 0 NOT NULL,
	"credits_charged" integer DEFAULT 0 NOT NULL,
	"request_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_usage_event_operation_check" CHECK ("ai_usage_event"."operation" in ('chat', 'workspace_brief')),
	CONSTRAINT "ai_usage_event_input_tokens_check" CHECK ("ai_usage_event"."input_tokens" >= 0),
	CONSTRAINT "ai_usage_event_output_tokens_check" CHECK ("ai_usage_event"."output_tokens" >= 0),
	CONSTRAINT "ai_usage_event_total_tokens_check" CHECK ("ai_usage_event"."total_tokens" >= 0),
	CONSTRAINT "ai_usage_event_credits_charged_check" CHECK ("ai_usage_event"."credits_charged" >= 0)
);
--> statement-breakpoint
CREATE TABLE "wallet_entry" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"operation_key" text NOT NULL,
	"kind" text NOT NULL,
	"delta" integer NOT NULL,
	"actor_id" text,
	"reason" text,
	"request_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wallet_entry_org_operation_unique" UNIQUE("organization_id","operation_key"),
	CONSTRAINT "wallet_entry_delta_check" CHECK (("wallet_entry"."kind" in ('grant', 'purchase', 'reversal') and "wallet_entry"."delta" > 0)
				or ("wallet_entry"."kind" in ('workspace_brief', 'refund_clawback') and "wallet_entry"."delta" < 0))
);
--> statement-breakpoint
CREATE TABLE "workspace_wallet" (
	"organization_id" text PRIMARY KEY NOT NULL,
	"balance" integer DEFAULT 0 NOT NULL,
	"monthly_spend_limit" integer,
	"low_balance_threshold" integer,
	CONSTRAINT "workspace_wallet_balance_check" CHECK ("workspace_wallet"."balance" >= 0),
	CONSTRAINT "workspace_wallet_monthly_spend_limit_check" CHECK ("workspace_wallet"."monthly_spend_limit" is null or "workspace_wallet"."monthly_spend_limit" >= 0),
	CONSTRAINT "workspace_wallet_low_balance_threshold_check" CHECK ("workspace_wallet"."low_balance_threshold" is null or "workspace_wallet"."low_balance_threshold" >= 0)
);
--> statement-breakpoint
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
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_order" ADD CONSTRAINT "billing_order_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_order" ADD CONSTRAINT "billing_order_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_order" ADD CONSTRAINT "billing_order_pack_id_billing_pack_id_fk" FOREIGN KEY ("pack_id") REFERENCES "public"."billing_pack"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_pack_price" ADD CONSTRAINT "billing_pack_price_pack_id_billing_pack_id_fk" FOREIGN KEY ("pack_id") REFERENCES "public"."billing_pack"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_dedupe" ADD CONSTRAINT "notification_dedupe_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_dedupe" ADD CONSTRAINT "notification_dedupe_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_preference" ADD CONSTRAINT "notification_preference_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_subscription" ADD CONSTRAINT "push_subscription_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_inviter_id_user_id_fk" FOREIGN KEY ("inviter_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member" ADD CONSTRAINT "member_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member" ADD CONSTRAINT "member_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_role" ADD CONSTRAINT "organization_role_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_settings" ADD CONSTRAINT "platform_settings_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_active_organization_id_organization_id_fk" FOREIGN KEY ("active_organization_id") REFERENCES "public"."organization"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "two_factor" ADD CONSTRAINT "two_factor_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_storage_limits" ADD CONSTRAINT "organization_storage_limits_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "storage_folders" ADD CONSTRAINT "storage_folders_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "storage_folders" ADD CONSTRAINT "storage_folders_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "storage_folders" ADD CONSTRAINT "storage_folders_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "storage_folders" ADD CONSTRAINT "storage_folders_parent_id_storage_folders_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."storage_folders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uploads" ADD CONSTRAINT "uploads_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uploads" ADD CONSTRAINT "uploads_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uploads" ADD CONSTRAINT "uploads_folder_id_storage_folders_id_fk" FOREIGN KEY ("folder_id") REFERENCES "public"."storage_folders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uploads" ADD CONSTRAINT "uploads_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uploads" ADD CONSTRAINT "uploads_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_default_organization_id_organization_id_fk" FOREIGN KEY ("default_organization_id") REFERENCES "public"."organization"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage_event" ADD CONSTRAINT "ai_usage_event_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage_event" ADD CONSTRAINT "ai_usage_event_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_entry" ADD CONSTRAINT "wallet_entry_organization_id_workspace_wallet_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."workspace_wallet"("organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_entry" ADD CONSTRAINT "wallet_entry_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_wallet" ADD CONSTRAINT "workspace_wallet_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledge_chunks" ADD CONSTRAINT "knowledge_chunks_document_id_knowledge_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."knowledge_documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledge_chunks" ADD CONSTRAINT "knowledge_chunks_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledge_chunks" ADD CONSTRAINT "knowledge_chunks_upload_id_uploads_id_fk" FOREIGN KEY ("upload_id") REFERENCES "public"."uploads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledge_documents" ADD CONSTRAINT "knowledge_documents_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledge_documents" ADD CONSTRAINT "knowledge_documents_upload_id_uploads_id_fk" FOREIGN KEY ("upload_id") REFERENCES "public"."uploads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_log_created_idx" ON "audit_log" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "audit_log_org_created_idx" ON "audit_log" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "audit_log_user_created_idx" ON "audit_log" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "billing_order_org_operation_unique" ON "billing_order" USING btree ("organization_id","operation_id") WHERE "billing_order"."organization_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "billing_order_provider_session_unique" ON "billing_order" USING btree ("provider","provider_session_id") WHERE "billing_order"."provider_session_id" is not null;--> statement-breakpoint
CREATE INDEX "billing_order_org_created_idx" ON "billing_order" USING btree ("organization_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "billing_order_provider_payment_intent_unique" ON "billing_order" USING btree ("provider","provider_payment_intent_id") WHERE "billing_order"."provider_payment_intent_id" is not null;--> statement-breakpoint
CREATE INDEX "billing_order_status_created_idx" ON "billing_order" USING btree ("status","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "billing_pack_active_sort_idx" ON "billing_pack" USING btree ("active","sort_order","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "billing_pack_price_pack_currency_unique" ON "billing_pack_price" USING btree ("pack_id","currency");--> statement-breakpoint
CREATE INDEX "billing_pack_price_currency_idx" ON "billing_pack_price" USING btree ("currency");--> statement-breakpoint
CREATE INDEX "notification_user_created_idx" ON "notification" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "notification_user_unread_idx" ON "notification" USING btree ("user_id","is_read","created_at");--> statement-breakpoint
CREATE INDEX "notification_org_idx" ON "notification" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "notification_read_at_idx" ON "notification" USING btree ("read_at");--> statement-breakpoint
CREATE INDEX "notification_created_idx" ON "notification" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "notification_user_idempotency_unique" ON "notification" USING btree ("user_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "notification_dedupe_org_idx" ON "notification_dedupe" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "notification_dedupe_expires_idx" ON "notification_dedupe" USING btree ("expires_at") WHERE "notification_dedupe"."expires_at" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "notification_preference_user_category_channel_idx" ON "notification_preference" USING btree ("user_id","category","channel");--> statement-breakpoint
CREATE UNIQUE INDEX "push_subscription_user_endpoint_idx" ON "push_subscription" USING btree ("user_id","endpoint");--> statement-breakpoint
CREATE INDEX "invitation_organizationId_idx" ON "invitation" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "invitation_email_idx" ON "invitation" USING btree ("email");--> statement-breakpoint
CREATE INDEX "invitation_inviterId_idx" ON "invitation" USING btree ("inviter_id");--> statement-breakpoint
CREATE INDEX "invitation_expiresAt_idx" ON "invitation" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "invitation_org_email_pending_unique" ON "invitation" USING btree ("organization_id","email") WHERE "invitation"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "member_organizationId_idx" ON "member" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "member_userId_idx" ON "member" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "member_org_user_unique" ON "member" USING btree ("organization_id","user_id");--> statement-breakpoint
CREATE INDEX "organization_role_organizationId_idx" ON "organization_role" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "organization_role_role_idx" ON "organization_role" USING btree ("role");--> statement-breakpoint
CREATE UNIQUE INDEX "organization_role_org_role_unique" ON "organization_role" USING btree ("organization_id","role");--> statement-breakpoint
CREATE INDEX "account_userId_idx" ON "account" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "account_provider_account_idx" ON "account" USING btree ("provider_id","account_id");--> statement-breakpoint
CREATE INDEX "session_userId_idx" ON "session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "session_activeOrganizationId_idx" ON "session" USING btree ("active_organization_id");--> statement-breakpoint
CREATE INDEX "session_expiresAt_idx" ON "session" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "twoFactor_userId_idx" ON "two_factor" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "twoFactor_secret_idx" ON "two_factor" USING btree ("secret");--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON "verification" USING btree ("identifier");--> statement-breakpoint
CREATE INDEX "verification_expiresAt_idx" ON "verification" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "storage_folders_org_parent_idx" ON "storage_folders" USING btree ("organization_id","parent_id");--> statement-breakpoint
CREATE INDEX "storage_folders_parent_idx" ON "storage_folders" USING btree ("parent_id");--> statement-breakpoint
CREATE INDEX "storage_folders_org_deleted_idx" ON "storage_folders" USING btree ("organization_id","deleted_at");--> statement-breakpoint
CREATE UNIQUE INDEX "storage_folders_org_parent_name_unique" ON "storage_folders" USING btree ("organization_id","parent_id","name") WHERE "storage_folders"."deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "storage_folders_org_root_name_unique" ON "storage_folders" USING btree ("organization_id","name") WHERE "storage_folders"."parent_id" IS NULL AND "storage_folders"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "storage_object_deletions_due_at_idx" ON "storage_object_deletions" USING btree ("due_at");--> statement-breakpoint
CREATE INDEX "uploads_org_folder_idx" ON "uploads" USING btree ("organization_id","folder_id");--> statement-breakpoint
CREATE INDEX "uploads_folder_idx" ON "uploads" USING btree ("folder_id");--> statement-breakpoint
CREATE INDEX "uploads_user_idx" ON "uploads" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "uploads_expires_at_idx" ON "uploads" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "uploads_org_deleted_idx" ON "uploads" USING btree ("organization_id","deleted_at");--> statement-breakpoint
CREATE INDEX "uploads_org_status_created_idx" ON "uploads" USING btree ("organization_id","status","created_at");--> statement-breakpoint
CREATE INDEX "uploads_org_pending_expires_idx" ON "uploads" USING btree ("organization_id","expires_at") WHERE "uploads"."status" = 'pending' AND "uploads"."deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "uploads_file_key_unique" ON "uploads" USING btree ("file_key");--> statement-breakpoint
CREATE INDEX "user_default_organization_idx" ON "user" USING btree ("default_organization_id");--> statement-breakpoint
CREATE INDEX "ai_usage_event_org_created_idx" ON "ai_usage_event" USING btree ("organization_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "ai_usage_event_user_idx" ON "ai_usage_event" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "wallet_entry_org_created_idx" ON "wallet_entry" USING btree ("organization_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "wallet_entry_actor_idx" ON "wallet_entry" USING btree ("actor_id");--> statement-breakpoint
CREATE UNIQUE INDEX "wallet_entry_org_request_unique" ON "wallet_entry" USING btree ("organization_id","request_id") WHERE "wallet_entry"."request_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "knowledge_chunks_doc_chunk_idx_unique" ON "knowledge_chunks" USING btree ("document_id","chunk_index");--> statement-breakpoint
CREATE INDEX "knowledge_chunks_org_upload_idx" ON "knowledge_chunks" USING btree ("organization_id","upload_id");--> statement-breakpoint
CREATE INDEX "knowledge_chunks_embedding_hnsw_idx" ON "knowledge_chunks" USING hnsw ("embedding" halfvec_cosine_ops) WITH (ef_construction=64,m=16);--> statement-breakpoint
CREATE INDEX "knowledge_chunks_search_tsv_gin_idx" ON "knowledge_chunks" USING gin ("search_tsv");--> statement-breakpoint
CREATE UNIQUE INDEX "knowledge_documents_upload_id_unique" ON "knowledge_documents" USING btree ("upload_id");--> statement-breakpoint
CREATE INDEX "knowledge_documents_org_status_idx" ON "knowledge_documents" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "knowledge_documents_status_lease_idx" ON "knowledge_documents" USING btree ("status","lease_expires_at");