-- GCOS next-platform-security-commerce-media — 0064 file download
-- authorization audit (Up).
--
-- Context: GCOS-NEXT-PLATFORM-SECURITY-COMMERCE-AND-MEDIA-CLOSURE-001 (A group).
--
-- Gap closed (measured, 0059): file_security_event already has the
-- DOWNLOAD_DENIED event_type and actor_id, but a denial cannot be explained or
-- correlated: there is no reason_code, actor_role, resource_type, resource_id
-- or request_id. The table is documented as append-only, yet nothing in the
-- database enforces it (gcos_app only lacks the grants; a privileged path can
-- still rewrite history).
--
-- Scope (append-only; no frozen 0001..0063 file is modified):
--   1. add the missing denial-audit columns (actor_id already exists)
--   2. enforce append-only with a BEFORE UPDATE OR DELETE trigger
--   3. index the DOWNLOAD_DENIED denial path
--   4. re-assert the least-privilege grants (SELECT/INSERT only)
-- Idempotent. Down: 0064_phase_file_download_authorization.down.sql.
-- Execution: isolated PG16 scratch databases only.

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. Preconditions (raise, never silently continue).
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_app') THEN
    RAISE EXCEPTION 'NEXT_0064_PRECONDITION_FAILED: role gcos_app missing' USING ERRCODE = '55000';
  END IF;
  IF to_regclass('public.file_security_event') IS NULL THEN
    RAISE EXCEPTION 'NEXT_0064_PRECONDITION_FAILED: file_security_event missing (0059 not applied?)' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'file_security_event'
                    AND column_name = 'actor_id') THEN
    RAISE EXCEPTION 'NEXT_0064_PRECONDITION_FAILED: file_security_event.actor_id missing' USING ERRCODE = '55000';
  END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- 1. Denial-audit columns (actor_id already exists from 0059).
-- ---------------------------------------------------------------------------
ALTER TABLE public.file_security_event ADD COLUMN IF NOT EXISTS reason_code   TEXT;
ALTER TABLE public.file_security_event ADD COLUMN IF NOT EXISTS actor_role    TEXT;
ALTER TABLE public.file_security_event ADD COLUMN IF NOT EXISTS resource_type TEXT;
ALTER TABLE public.file_security_event ADD COLUMN IF NOT EXISTS resource_id   TEXT;
ALTER TABLE public.file_security_event ADD COLUMN IF NOT EXISTS request_id    TEXT;

COMMENT ON COLUMN public.file_security_event.reason_code IS
  'Machine-readable denial reason for DOWNLOAD_DENIED (e.g. NOT_OWNER, QUARANTINED, SCAN_NOT_CLEAN, LINK_EXPIRED).';
COMMENT ON COLUMN public.file_security_event.actor_role IS
  'Role of the actor at decision time (BUYER / MERCHANT / PLATFORM / SYSTEM).';
COMMENT ON COLUMN public.file_security_event.resource_type IS
  'Resource the access was attempted on (e.g. file_object, media_asset_version).';
COMMENT ON COLUMN public.file_security_event.resource_id IS
  'Identifier of the resource the access was attempted on.';
COMMENT ON COLUMN public.file_security_event.request_id IS
  'Correlation id of the denied request; joins to the HTTP request log.';

-- ---------------------------------------------------------------------------
-- 2. Append-only enforcement (database level, every role incl. superuser).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_file_security_event_append_only()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $fn$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'FILE_SECURITY_EVENT_DELETE_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  RAISE EXCEPTION 'FILE_SECURITY_EVENT_UPDATE_FORBIDDEN' USING ERRCODE = '42501';
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_file_security_event_append_only() FROM PUBLIC;

DROP TRIGGER IF EXISTS file_security_event_append_only_trg ON public.file_security_event;
CREATE TRIGGER file_security_event_append_only_trg
  BEFORE UPDATE OR DELETE ON public.file_security_event
  FOR EACH ROW EXECUTE FUNCTION public.gcos_file_security_event_append_only();

COMMENT ON FUNCTION public.gcos_file_security_event_append_only() IS
  '0064 append-only guard for file_security_event: UPDATE and DELETE raise 42501 for every role.';

-- ---------------------------------------------------------------------------
-- 3. DOWNLOAD_DENIED indexes.
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS file_security_event_download_denied_idx
  ON public.file_security_event (tenant_id, created_at DESC)
  WHERE event_type = 'DOWNLOAD_DENIED';
CREATE INDEX IF NOT EXISTS file_security_event_download_denied_file_idx
  ON public.file_security_event (file_id, created_at DESC)
  WHERE event_type = 'DOWNLOAD_DENIED';
CREATE INDEX IF NOT EXISTS file_security_event_request_idx
  ON public.file_security_event (request_id)
  WHERE request_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 4. Re-assert least privilege (0059 grants are unchanged; this is defensive
--    and keeps the state deterministic after any earlier grant drift).
-- ---------------------------------------------------------------------------
REVOKE ALL ON TABLE public.file_security_event FROM PUBLIC;
GRANT SELECT, INSERT ON TABLE public.file_security_event TO gcos_app;
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.file_security_event FROM gcos_app;

COMMIT;
