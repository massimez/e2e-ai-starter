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
ALTER TABLE "wallet_entry" DROP CONSTRAINT "wallet_entry_delta_check";--> statement-breakpoint
ALTER TABLE "billing_order" ADD CONSTRAINT "billing_order_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_order" ADD CONSTRAINT "billing_order_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_order" ADD CONSTRAINT "billing_order_pack_id_billing_pack_id_fk" FOREIGN KEY ("pack_id") REFERENCES "public"."billing_pack"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_pack_price" ADD CONSTRAINT "billing_pack_price_pack_id_billing_pack_id_fk" FOREIGN KEY ("pack_id") REFERENCES "public"."billing_pack"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "billing_order_org_operation_unique" ON "billing_order" USING btree ("organization_id","operation_id") WHERE "billing_order"."organization_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "billing_order_provider_session_unique" ON "billing_order" USING btree ("provider","provider_session_id") WHERE "billing_order"."provider_session_id" is not null;--> statement-breakpoint
CREATE INDEX "billing_order_org_created_idx" ON "billing_order" USING btree ("organization_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "billing_order_provider_payment_intent_unique" ON "billing_order" USING btree ("provider","provider_payment_intent_id") WHERE "billing_order"."provider_payment_intent_id" is not null;--> statement-breakpoint
CREATE INDEX "billing_order_status_created_idx" ON "billing_order" USING btree ("status","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "billing_pack_active_sort_idx" ON "billing_pack" USING btree ("active","sort_order","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "billing_pack_price_pack_currency_unique" ON "billing_pack_price" USING btree ("pack_id","currency");--> statement-breakpoint
CREATE INDEX "billing_pack_price_currency_idx" ON "billing_pack_price" USING btree ("currency");--> statement-breakpoint
ALTER TABLE "wallet_entry" ADD CONSTRAINT "wallet_entry_delta_check" CHECK (("wallet_entry"."kind" in ('grant', 'purchase', 'reversal') and "wallet_entry"."delta" > 0)
				or ("wallet_entry"."kind" in ('workspace_brief', 'refund_clawback') and "wallet_entry"."delta" < 0));