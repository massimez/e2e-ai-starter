CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
	IF TG_OP = 'UPDATE' THEN
		IF OLD.user_id IS NOT NULL
			AND NEW.user_id IS NULL
			AND NEW.id IS NOT DISTINCT FROM OLD.id
			AND NEW.organization_id IS NOT DISTINCT FROM OLD.organization_id
			AND NEW.action IS NOT DISTINCT FROM OLD.action
			AND NEW.entity_type IS NOT DISTINCT FROM OLD.entity_type
			AND NEW.entity_id IS NOT DISTINCT FROM OLD.entity_id
			AND NEW.details IS NOT DISTINCT FROM OLD.details
			AND NEW.ip_address IS NOT DISTINCT FROM OLD.ip_address
			AND NEW.user_agent IS NOT DISTINCT FROM OLD.user_agent
			AND NEW.created_at IS NOT DISTINCT FROM OLD.created_at
		THEN
			RETURN NEW;
		END IF;
		RAISE EXCEPTION 'audit_log is append-only and cannot be updated' USING ERRCODE = '55000';
	END IF;

	IF TG_OP = 'DELETE' THEN
		IF coalesce(current_setting('app.audit_retention_prune', true), '') = 'on' THEN
			RETURN OLD;
		END IF;
		RAISE EXCEPTION 'audit_log rows cannot be deleted outside retention pruning' USING ERRCODE = '55000';
	END IF;

	RETURN NULL;
END;
$$;--> statement-breakpoint
DROP TRIGGER IF EXISTS audit_log_immutability_trigger ON "audit_log";--> statement-breakpoint
CREATE TRIGGER audit_log_immutability_trigger
BEFORE UPDATE OR DELETE ON "audit_log"
FOR EACH ROW
EXECUTE FUNCTION prevent_audit_log_mutation();--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.prune_expired_audit_logs(retention_days integer)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
	deleted_count integer;
BEGIN
	IF retention_days IS NULL OR retention_days < 30 THEN
		RAISE EXCEPTION 'audit_log retention floor is 30 days (requested: %)', retention_days
			USING ERRCODE = '22023';
	END IF;

	PERFORM set_config('app.audit_retention_prune', 'on', true);

	DELETE FROM public.audit_log
	WHERE created_at < (now() - make_interval(days => retention_days));

	GET DIAGNOSTICS deleted_count = ROW_COUNT;
	RETURN deleted_count;
END;
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.prune_expired_audit_logs(integer) FROM PUBLIC;--> statement-breakpoint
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
$$;--> statement-breakpoint
CREATE TRIGGER enqueue_deleted_upload_object
AFTER DELETE ON public.uploads
FOR EACH ROW
EXECUTE FUNCTION public.enqueue_deleted_upload_object();
