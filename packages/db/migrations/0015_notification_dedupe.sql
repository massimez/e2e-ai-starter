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
ALTER TABLE "notification_dedupe" ADD CONSTRAINT "notification_dedupe_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_dedupe" ADD CONSTRAINT "notification_dedupe_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notification_dedupe_org_idx" ON "notification_dedupe" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "notification_dedupe_expires_idx" ON "notification_dedupe" USING btree ("expires_at") WHERE "notification_dedupe"."expires_at" IS NOT NULL;