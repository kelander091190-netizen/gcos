-- GCOS next-platform-security-commerce-media — 0064 file download
-- authorization audit (Down). Strict reverse of the Up: no append-only
-- trigger/function, no denial indexes, no added columns. The 0059 grants are
-- restored explicitly (SELECT/INSERT only, PUBLIC revoked).
-- Isolated PG16 scratch databases only.

BEGIN;

DO $$
BEGIN
  IF to_regclass('public.file_security_event') IS NULL THEN
    RAISE EXCEPTION 'NEXT_0064_DOWN_PRECONDITION_FAILED: file_security_event missing' USING ERRCODE = '55000';
  END IF;
END
$$;

-- 2. append-only guard.
DROP TRIGGER IF EXISTS file_security_event_append_only_trg ON public.file_security_event;
DROP FUNCTION IF EXISTS public.gcos_file_security_event_append_only();

-- 3. indexes.
DROP INDEX IF EXISTS public.file_security_event_request_idx;
DROP INDEX IF EXISTS public.file_security_event_download_denied_file_idx;
DROP INDEX IF EXISTS public.file_security_event_download_denied_idx;

-- 1. columns.
ALTER TABLE public.file_security_event DROP COLUMN IF EXISTS request_id;
ALTER TABLE public.file_security_event DROP COLUMN IF EXISTS resource_id;
ALTER TABLE public.file_security_event DROP COLUMN IF EXISTS resource_type;
ALTER TABLE public.file_security_event DROP COLUMN IF EXISTS actor_role;
ALTER TABLE public.file_security_event DROP COLUMN IF EXISTS reason_code;

-- 4. restore the 0059 grant state explicitly.
REVOKE ALL ON TABLE public.file_security_event FROM PUBLIC;
GRANT SELECT, INSERT ON TABLE public.file_security_event TO gcos_app;
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.file_security_event FROM gcos_app;

COMMIT;
