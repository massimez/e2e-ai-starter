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
ALTER TABLE "workspace_wallet" ADD COLUMN "monthly_spend_limit" integer;--> statement-breakpoint
ALTER TABLE "workspace_wallet" ADD COLUMN "low_balance_threshold" integer;--> statement-breakpoint
ALTER TABLE "ai_usage_event" ADD CONSTRAINT "ai_usage_event_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage_event" ADD CONSTRAINT "ai_usage_event_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_usage_event_org_created_idx" ON "ai_usage_event" USING btree ("organization_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "ai_usage_event_user_idx" ON "ai_usage_event" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "workspace_wallet" ADD CONSTRAINT "workspace_wallet_monthly_spend_limit_check" CHECK ("workspace_wallet"."monthly_spend_limit" is null or "workspace_wallet"."monthly_spend_limit" >= 0);--> statement-breakpoint
ALTER TABLE "workspace_wallet" ADD CONSTRAINT "workspace_wallet_low_balance_threshold_check" CHECK ("workspace_wallet"."low_balance_threshold" is null or "workspace_wallet"."low_balance_threshold" >= 0);