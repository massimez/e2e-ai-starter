CREATE FUNCTION public.enqueue_deleted_upload_object()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
	-- Keep cleanup in the same transaction as the upload's hard delete, including workspace cascades.
	INSERT INTO public.storage_object_deletions (upload_id, bucket, file_key, due_at)
	VALUES (
		OLD.id,
		OLD.bucket,
		OLD.file_key,
		GREATEST(now(), OLD.expires_at, OLD.deleted_at + interval '15 minutes')
	)
	ON CONFLICT (upload_id) DO NOTHING;
	RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER enqueue_deleted_upload_object
AFTER DELETE ON public.uploads
FOR EACH ROW
EXECUTE FUNCTION public.enqueue_deleted_upload_object();
