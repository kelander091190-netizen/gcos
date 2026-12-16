-- GCOS next-platform-security-commerce-media — 0063 Media distribution
-- reliability (Down). Strict reverse of 0063 Up: restores the exact pre-0063
-- state (original status CHECK constraints with their canonical names, no
-- added columns / table / trigger / view).
-- Isolated PG16 scratch databases only.

BEGIN;

DO $$
BEGIN
  IF to_regclass('public.media_distribution') IS NULL
     OR to_regclass('public.media_distribution_attempt') IS NULL
     OR to_regclass('public.media_tracking_link') IS NULL
     OR to_regclass('public.media_lead') IS NULL
     OR to_regclass('public.media_asset_version') IS NULL THEN
    RAISE EXCEPTION 'NEXT_0063_DOWN_PRECONDITION_FAILED: 0060 media tables missing' USING ERRCODE = '55000';
  END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- 6. file integrity guard + missing view.
-- ---------------------------------------------------------------------------
DROP TRIGGER IF EXISTS media_asset_version_file_guard_trg ON public.media_asset_version;
DROP FUNCTION IF EXISTS public.gcos_media_asset_version_file_guard();
DROP VIEW IF EXISTS public.media_asset_version_missing_file_v;

-- ---------------------------------------------------------------------------
-- 5. media_lead columns.
-- ---------------------------------------------------------------------------
ALTER TABLE public.media_lead DROP COLUMN IF EXISTS retention_policy_id;
ALTER TABLE public.media_lead DROP COLUMN IF EXISTS anonymized_at;
ALTER TABLE public.media_lead DROP COLUMN IF EXISTS expired_at;

-- ---------------------------------------------------------------------------
-- 4. media_lead_retention_policy.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS media_lead_retention_policy_tenant_platform_isolation ON public.media_lead_retention_policy;
DROP TABLE IF EXISTS public.media_lead_retention_policy;

-- ---------------------------------------------------------------------------
-- 3. media_tracking_link columns.
-- ---------------------------------------------------------------------------
DROP INDEX IF EXISTS public.media_tracking_link_active_idx;
-- Restore the original 0060 destination_path CHECK verbatim. NOTE: that 0060
-- definition uses a repetition bound (298) above PostgreSQL's ARE limit (255)
-- and therefore raises "invalid regular expression: invalid repetition
-- count(s)" on evaluation; it is restored only for exact Down fidelity (audit
-- finding MIGRATION_0056_0060_AUDIT.md). A real rollback target must not
-- re-enable 0060's broken constraint.
DO $$
DECLARE v_con TEXT;
BEGIN
  FOR v_con IN
    SELECT c.conname
      FROM pg_constraint c
     WHERE c.conrelid = 'public.media_tracking_link'::regclass
       AND c.contype = 'c'
       AND c.conkey = ARRAY[
             (SELECT a.attnum FROM pg_attribute a
               WHERE a.attrelid = c.conrelid AND a.attname = 'destination_path' AND NOT a.attisdropped)]
  LOOP
    EXECUTE format('ALTER TABLE public.media_tracking_link DROP CONSTRAINT %I', v_con);
  END LOOP;

  -- NOT VALID is required here: the original 0060 expression cannot be
  -- evaluated (invalid repetition count 298 > 255), so ADD CONSTRAINT would
  -- raise while scanning existing rows. NOT VALID restores the exact 0060
  -- object (same name, same definition text) without validating old rows;
  -- new rows are still rejected exactly as on 0060.
  ALTER TABLE public.media_tracking_link
    ADD CONSTRAINT media_tracking_link_destination_path_check
    CHECK (destination_path ~ '^/[^/].{0,298}$' OR destination_path = '/') NOT VALID;
END
$$;
ALTER TABLE public.media_tracking_link DROP COLUMN IF EXISTS last_click_at;
ALTER TABLE public.media_tracking_link DROP COLUMN IF EXISTS click_count;
ALTER TABLE public.media_tracking_link DROP COLUMN IF EXISTS is_active;
ALTER TABLE public.media_tracking_link DROP COLUMN IF EXISTS expires_at;

-- ---------------------------------------------------------------------------
-- 2. media_distribution_attempt: original status CHECK + drop added columns.
-- ---------------------------------------------------------------------------
DO $$
DECLARE v_con TEXT;
BEGIN
  FOR v_con IN
    SELECT c.conname
      FROM pg_constraint c
     WHERE c.conrelid = 'public.media_distribution_attempt'::regclass
       AND c.contype = 'c'
       AND c.conkey = ARRAY[
             (SELECT a.attnum FROM pg_attribute a
               WHERE a.attrelid = c.conrelid AND a.attname = 'status' AND NOT a.attisdropped)]
  LOOP
    EXECUTE format('ALTER TABLE public.media_distribution_attempt DROP CONSTRAINT %I', v_con);
  END LOOP;

  ALTER TABLE public.media_distribution_attempt
    ADD CONSTRAINT media_distribution_attempt_status_check
    CHECK (status IN ('PROCESSING','SUCCEEDED','FAILED','TIMEOUT'));
END
$$;

ALTER TABLE public.media_distribution_attempt DROP COLUMN IF EXISTS adapter_name;
ALTER TABLE public.media_distribution_attempt DROP COLUMN IF EXISTS result_payload;
ALTER TABLE public.media_distribution_attempt DROP COLUMN IF EXISTS external_status;
ALTER TABLE public.media_distribution_attempt DROP COLUMN IF EXISTS external_request_id;
ALTER TABLE public.media_distribution_attempt DROP COLUMN IF EXISTS idempotency_key;
ALTER TABLE public.media_distribution_attempt DROP COLUMN IF EXISTS generation;

-- ---------------------------------------------------------------------------
-- 1. media_distribution: indexes, original status CHECK, added columns.
-- ---------------------------------------------------------------------------
DROP INDEX IF EXISTS public.media_distribution_generation_idx;
DROP INDEX IF EXISTS public.media_distribution_reconcile_idx;

DO $$
DECLARE v_con TEXT;
BEGIN
  FOR v_con IN
    SELECT c.conname
      FROM pg_constraint c
     WHERE c.conrelid = 'public.media_distribution'::regclass
       AND c.contype = 'c'
       AND c.conkey = ARRAY[
             (SELECT a.attnum FROM pg_attribute a
               WHERE a.attrelid = c.conrelid AND a.attname = 'status' AND NOT a.attisdropped)]
  LOOP
    EXECUTE format('ALTER TABLE public.media_distribution DROP CONSTRAINT %I', v_con);
  END LOOP;

  ALTER TABLE public.media_distribution
    ADD CONSTRAINT media_distribution_status_check
    CHECK (status IN ('DRAFT','QUEUED','PROCESSING','RETRY_WAIT','SUCCEEDED','FAILED','CANCELLED','DEAD_LETTER'));
END
$$;

ALTER TABLE public.media_distribution DROP COLUMN IF EXISTS last_attempt_id;
ALTER TABLE public.media_distribution DROP COLUMN IF EXISTS published_at;
ALTER TABLE public.media_distribution DROP COLUMN IF EXISTS reconciled_at;
ALTER TABLE public.media_distribution DROP COLUMN IF EXISTS reconciliation_required;
ALTER TABLE public.media_distribution DROP COLUMN IF EXISTS external_status;
ALTER TABLE public.media_distribution DROP COLUMN IF EXISTS external_request_id;
ALTER TABLE public.media_distribution DROP COLUMN IF EXISTS provider_idempotency_key;
ALTER TABLE public.media_distribution DROP COLUMN IF EXISTS publish_intent_at;
ALTER TABLE public.media_distribution DROP COLUMN IF EXISTS generation;

COMMIT;
