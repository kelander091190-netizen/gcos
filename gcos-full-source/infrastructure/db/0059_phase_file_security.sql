-- GCOS next-commerce-media 0059: file security closure.
-- Adds detected magic MIME / extension / scan attempt / quarantine reason to
-- file_object and an append-only file_security_event audit table.
-- State machine mapping onto existing vocabulary:
--   UPLOADED -> PENDING_SCAN(status=quarantined, scan_status=pending)
--   PENDING_SCAN -> SCANNING(scan_status=scanning)
--   SCANNING -> CLEAN(available, clean) | INFECTED(quarantined, infected)
--               | SCAN_FAILED(quarantined, error)
-- Idempotent; frozen 0001-0057 untouched; not registered in V2 ledger.

BEGIN;

ALTER TABLE public.file_object ADD COLUMN IF NOT EXISTS detected_mime TEXT;
ALTER TABLE public.file_object ADD COLUMN IF NOT EXISTS extension TEXT;
ALTER TABLE public.file_object ADD COLUMN IF NOT EXISTS scan_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.file_object ADD COLUMN IF NOT EXISTS quarantine_reason TEXT;

CREATE TABLE IF NOT EXISTS public.file_security_event (
  id           CHAR(26) PRIMARY KEY,
  tenant_id    CHAR(26) NOT NULL,
  file_id      CHAR(26) NOT NULL,
  event_type   TEXT NOT NULL CHECK (event_type IN (
                 'MAGIC_MISMATCH','EXTENSION_MISMATCH','SIZE_LIMIT_EXCEEDED','TYPE_NOT_ALLOWED',
                 'SCAN_STARTED','SCAN_CLEAN','SCAN_INFECTED','SCAN_FAILED','SCAN_RETRY','DOWNLOAD_DENIED')),
  detail       JSONB NOT NULL DEFAULT '{}'::jsonb,
  actor_id     TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS file_security_event_tenant_idx
  ON public.file_security_event (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS file_security_event_file_idx
  ON public.file_security_event (file_id, created_at DESC);

COMMENT ON TABLE public.file_security_event IS
  'Append-only file security audit (magic/extension/size/scan transitions). No UPDATE/DELETE grant.';

REVOKE ALL ON TABLE public.file_security_event FROM PUBLIC;
ALTER TABLE public.file_security_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.file_security_event FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS file_security_event_tenant_platform_isolation ON public.file_security_event;
CREATE POLICY file_security_event_tenant_platform_isolation ON public.file_security_event
  FOR SELECT USING ((tenant_id = public.gcos_tenant_id())
                    OR (current_setting('app.platform_ops_scope', true) = '1'
                        AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL));
DROP POLICY IF EXISTS file_security_event_insert_isolation ON public.file_security_event;
CREATE POLICY file_security_event_insert_isolation ON public.file_security_event
  FOR INSERT WITH CHECK ((tenant_id = public.gcos_tenant_id())
                         OR (current_setting('app.platform_ops_scope', true) = '1'
                             AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL));
GRANT SELECT, INSERT ON public.file_security_event TO gcos_app;

-- Cross-tenant scan claim for the internal scan worker (definer function;
-- gcos_app has no cross-tenant SELECT under file_object RLS).
CREATE OR REPLACE FUNCTION public.gcos_file_scan_claim(p_owner TEXT, p_limit INTEGER)
RETURNS SETOF public.file_object
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
BEGIN
  IF p_owner IS NULL OR length(p_owner) = 0 OR p_limit < 1 OR p_limit > 100 THEN
    RAISE EXCEPTION 'FILE_SCAN_CLAIM_INVALID' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  WITH due AS (
    SELECT id FROM public.file_object
     WHERE status = 'quarantined'
       AND scan_status = 'pending'
       AND (quarantine_reason IS NULL OR quarantine_reason NOT LIKE 'BLOCKED:%')
       AND (scan_job_id IS NULL OR scan_job_id = '' OR scan_job_id = p_owner)
     ORDER BY updated_at ASC
     FOR UPDATE SKIP LOCKED
     LIMIT p_limit
  )
  UPDATE public.file_object f
     SET scan_status = 'scanning',
         scan_attempts = f.scan_attempts + 1,
         scan_job_id = p_owner,
         updated_at = now()
    FROM due
   WHERE f.id = due.id
  RETURNING f.*;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_file_scan_claim(TEXT, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_file_scan_claim(TEXT, INTEGER) TO gcos_app;

COMMIT;
