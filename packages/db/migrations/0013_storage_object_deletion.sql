CREATE TABLE "storage_object_deletions" (
	"upload_id" uuid PRIMARY KEY NOT NULL,
	"bucket" varchar(100) NOT NULL,
	"file_key" text NOT NULL,
	"due_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "storage_object_deletions_due_at_idx" ON "storage_object_deletions" USING btree ("due_at");
--> statement-breakpoint
INSERT INTO "storage_object_deletions" ("upload_id", "bucket", "file_key", "due_at")
SELECT "id", "bucket", "file_key", GREATEST(now(), "expires_at", "deleted_at" + interval '15 minutes')
FROM "uploads"
WHERE "deleted_at" IS NOT NULL;
