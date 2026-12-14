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
ALTER TABLE "platform_settings" ADD CONSTRAINT "platform_settings_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage_event" ADD CONSTRAINT "ai_usage_event_operation_check" CHECK ("ai_usage_event"."operation" in ('chat', 'workspace_brief'));