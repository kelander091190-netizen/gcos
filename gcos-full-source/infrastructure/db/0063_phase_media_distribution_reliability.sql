-- GCOS next-platform-security-commerce-media — 0063 Media distribution
-- reliability + lead retention policy + asset file integrity guard (Up).
--
-- Context: GCOS-NEXT-PLATFORM-SECURITY-COMMERCE-AND-MEDIA-CLOSURE-001 (A group).
--
-- Gaps closed (measured on the delivery branch, 0060):
--   1. media_distribution has no fencing token (no generation), no publish
--      intent / provider idempotency / external request state, no
--      reconciliation flag and no UNKNOWN_RESULT state: a worker that loses
--      its lease can still overwrite a distribution, and a provider timeout
--      cannot be represented.
--   2. media_distribution_attempt cannot record PUBLISHING / UNKNOWN / FENCED,
--      has no idempotency key and no adapter name.
--   3. media_tracking_link cannot expire, be deactivated or count clicks; its
--      0060 destination_path CHECK uses a repetition bound above PostgreSQL's
--      ARE limit (255) and rejects EVERY insert — repaired here (same name).
--   4. There is no lead retention policy table; media_lead has no expiry /
--      anonymization / policy linkage columns.
--   5. media_asset_version.file_id is a bare logical reference: nothing stops
--      a row from pointing at a non-existent (or cross-tenant) file_object.
--
-- No frozen 0001..0062 file is modified. Idempotent:
-- ADD COLUMN IF NOT EXISTS / CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT
-- EXISTS / CREATE OR REPLACE FUNCTION|VIEW / DROP TRIGGER IF EXISTS + CREATE.
-- Down: 0063_phase_media_distribution_reliability.down.sql restores the exact
-- pre-0063 state (original status CHECK constraints, no added columns/tables,
-- no trigger, no view).
-- Execution: isolated PG16 scratch databases only.

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. Preconditions (raise, never silently continue).
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_app') THEN
    RAISE EXCEPTION 'NEXT_0063_PRECONDITION_FAILED: role gcos_app missing' USING ERRCODE = '55000';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_app' AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'NEXT_0063_PRECONDITION_FAILED: gcos_app must be NOSUPERUSER NOBYPASSRLS' USING ERRCODE = '55000';
  END IF;
  IF to_regclass('public.media_distribution') IS NULL
     OR to_regclass('public.media_distribution_attempt') IS NULL
     OR to_regclass('public.media_tracking_link') IS NULL
     OR to_regclass('public.media_lead') IS NULL
     OR to_regclass('public.media_asset_version') IS NULL
     OR to_regclass('public.media_asset') IS NULL
     OR to_regclass('public.file_object') IS NULL
     OR to_regclass('public.tenant') IS NULL THEN
    RAISE EXCEPTION 'NEXT_0063_PRECONDITION_FAILED: dependency tables missing (0003/0060)' USING ERRCODE = '55000';
  END IF;
  IF to_regprocedure('public.gcos_tenant_id()') IS NULL THEN
    RAISE EXCEPTION 'NEXT_0063_PRECONDITION_FAILED: public.gcos_tenant_id() missing' USING ERRCODE = '55000';
  END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- 1. media_distribution — fencing + publish intent + reconciliation.
-- ---------------------------------------------------------------------------
ALTER TABLE public.media_distribution ADD COLUMN IF NOT EXISTS generation               BIGINT      NOT NULL DEFAULT 0;
ALTER TABLE public.media_distribution ADD COLUMN IF NOT EXISTS publish_intent_at        TIMESTAMPTZ;
ALTER TABLE public.media_distribution ADD COLUMN IF NOT EXISTS provider_idempotency_key TEXT;
ALTER TABLE public.media_distribution ADD COLUMN IF NOT EXISTS external_request_id      TEXT;
ALTER TABLE public.media_distribution ADD COLUMN IF NOT EXISTS external_status          TEXT;
ALTER TABLE public.media_distribution ADD COLUMN IF NOT EXISTS reconciliation_required  BOOLEAN     NOT NULL DEFAULT false;
ALTER TABLE public.media_distribution ADD COLUMN IF NOT EXISTS reconciled_at            TIMESTAMPTZ;
ALTER TABLE public.media_distribution ADD COLUMN IF NOT EXISTS published_at             TIMESTAMPTZ;
ALTER TABLE public.media_distribution ADD COLUMN IF NOT EXISTS last_attempt_id          CHAR(26);

COMMENT ON COLUMN public.media_distribution.generation IS
  'Fencing token: every worker claim increments it; a write must carry the generation it claimed with.';
COMMENT ON COLUMN public.media_distribution.publish_intent_at IS
  'Set BEFORE the external provider call is issued, so a crash between intent and response is reconcilable.';
COMMENT ON COLUMN public.media_distribution.provider_idempotency_key IS
  'Idempotency key sent to the provider; must be stable across retries of the same publish intent.';
COMMENT ON COLUMN public.media_distribution.reconciliation_required IS
  'true when the outcome of an external call is unknown (timeout / crash / UNKNOWN_RESULT) and must be reconciled before any retry.';

-- status CHECK: drop the single-column status check (whatever its current
-- name) and recreate it with the SAME canonical name and the extended list.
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
    CHECK (status IN ('DRAFT','QUEUED','PROCESSING','PUBLISHING','RETRY_WAIT',
                      'SUCCEEDED','FAILED','CANCELLED','DEAD_LETTER','UNKNOWN_RESULT'));
END
$$;

CREATE INDEX IF NOT EXISTS media_distribution_reconcile_idx
  ON public.media_distribution (reconciliation_required, updated_at)
  WHERE reconciliation_required;
CREATE INDEX IF NOT EXISTS media_distribution_generation_idx
  ON public.media_distribution (id, generation);

-- ---------------------------------------------------------------------------
-- 2. media_distribution_attempt — attempt-level fencing + provider state.
--    Final attempt vocabulary (team-lead ruling, 0063): 6 values
--    PROCESSING / SUCCEEDED / FAILED / TIMEOUT / UNKNOWN / FENCED.
--    PUBLISHING is deliberately NOT an attempt state (it exists only on
--    media_distribution): TIMEOUT (call explicitly timed out) and UNKNOWN
--    (outcome indeterminate, needs reconciliation) stay distinguishable.
--    Do NOT confuse with 0061 ops_outbox_delivery_attempt.status, which uses
--    IN_PROGRESS / SUCCEEDED / FAILED / UNKNOWN / FENCED.
-- ---------------------------------------------------------------------------
ALTER TABLE public.media_distribution_attempt ADD COLUMN IF NOT EXISTS generation         BIGINT NOT NULL DEFAULT 0;
ALTER TABLE public.media_distribution_attempt ADD COLUMN IF NOT EXISTS idempotency_key    TEXT;
ALTER TABLE public.media_distribution_attempt ADD COLUMN IF NOT EXISTS external_request_id TEXT;
ALTER TABLE public.media_distribution_attempt ADD COLUMN IF NOT EXISTS external_status     TEXT;
ALTER TABLE public.media_distribution_attempt ADD COLUMN IF NOT EXISTS result_payload      JSONB;
ALTER TABLE public.media_distribution_attempt ADD COLUMN IF NOT EXISTS adapter_name        TEXT;

COMMENT ON COLUMN public.media_distribution_attempt.generation IS
  'media_distribution.generation the attempt was started under; FENCED means the worker lost the fence.';
COMMENT ON COLUMN public.media_distribution_attempt.result_payload IS
  'Adapter/provider result snapshot (mock adapters only; no real provider credentials or payload secrets).';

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
    CHECK (status IN ('PROCESSING','SUCCEEDED','FAILED','TIMEOUT','UNKNOWN','FENCED'));
END
$$;

-- ---------------------------------------------------------------------------
-- 3. media_tracking_link — expiry / deactivation / click counters.
-- ---------------------------------------------------------------------------
ALTER TABLE public.media_tracking_link ADD COLUMN IF NOT EXISTS expires_at    TIMESTAMPTZ;
ALTER TABLE public.media_tracking_link ADD COLUMN IF NOT EXISTS is_active     BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE public.media_tracking_link ADD COLUMN IF NOT EXISTS click_count   BIGINT  NOT NULL DEFAULT 0;
ALTER TABLE public.media_tracking_link ADD COLUMN IF NOT EXISTS last_click_at TIMESTAMPTZ;

COMMENT ON COLUMN public.media_tracking_link.expires_at IS
  'NULL = never expires. A public redirect must fail closed when expires_at < now() or is_active = false.';
COMMENT ON COLUMN public.media_tracking_link.click_count IS
  'Best-effort counter maintained by the public redirect path; authoritative facts stay in media_traffic_event.';

-- 3b. Repair the 0060 destination_path CHECK (audit finding, 0060 §6).
--     0060 declares: CHECK (destination_path ~ '^/[^/].{0,298}$' OR destination_path = '/')
--     PostgreSQL's ARE repetition bound is 255 (DUPMAX), so evaluating that
--     constraint raises "invalid regular expression: invalid repetition
--     count(s)" and EVERY insert into media_tracking_link fails on 0060.
--     This replaces it (same constraint name) with a valid, equivalent rule
--     aligned with apps/api/src/media/media.dto.ts:80:
--       site-relative path only, no scheme, no leading '//', no '..'.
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

  ALTER TABLE public.media_tracking_link
    ADD CONSTRAINT media_tracking_link_destination_path_check
    CHECK (
      destination_path = '/'
      OR (
        destination_path ~ '^/[A-Za-z0-9._~/%+-]*$'
        AND destination_path !~ '^//'
        AND destination_path !~ '\.\.'
      )
    );
END
$$;

CREATE INDEX IF NOT EXISTS media_tracking_link_active_idx
  ON public.media_tracking_link (tenant_id, is_active, expires_at);

-- ---------------------------------------------------------------------------
-- 4. media_lead_retention_policy — new tenant table (ENABLE + FORCE RLS).
--    No default retention period is invented: retention_days NULL means
--    "no business decision yet" and the policy stays disabled.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.media_lead_retention_policy (
  id              CHAR(26) PRIMARY KEY,
  tenant_id       CHAR(26) NOT NULL REFERENCES public.tenant(id),
  merchant_id     CHAR(26) NOT NULL,
  retention_days  INTEGER NULL CHECK (retention_days IS NULL OR retention_days > 0),
  purge_mode      TEXT NOT NULL DEFAULT 'MARK_EXPIRED'
                    CHECK (purge_mode IN ('MARK_EXPIRED','ANONYMIZE')),
  enabled         BOOLEAN NOT NULL DEFAULT false,
  decision_status TEXT NOT NULL DEFAULT 'PENDING_BUSINESS_DECISION',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT media_lead_retention_policy_tenant_merchant_uq UNIQUE (tenant_id, merchant_id)
);

CREATE INDEX IF NOT EXISTS media_lead_retention_policy_tenant_enabled_idx
  ON public.media_lead_retention_policy (tenant_id, enabled);

COMMENT ON TABLE public.media_lead_retention_policy IS
  'Per (tenant, merchant) lead retention policy. Disabled + PENDING_BUSINESS_DECISION by default: no retention period is invented without business sign-off.';
COMMENT ON COLUMN public.media_lead_retention_policy.decision_status IS
  'Free text by design (no CHECK in the taskbook); seeded with PENDING_BUSINESS_DECISION. A CHECK constraint is a follow-up decision.';

ALTER TABLE public.media_lead_retention_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.media_lead_retention_policy FORCE  ROW LEVEL SECURITY;

DROP POLICY IF EXISTS media_lead_retention_policy_tenant_platform_isolation ON public.media_lead_retention_policy;
CREATE POLICY media_lead_retention_policy_tenant_platform_isolation ON public.media_lead_retention_policy
  USING (
    (tenant_id = public.gcos_tenant_id())
    OR (current_setting('app.platform_ops_scope', true) = '1'
        AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL)
  )
  WITH CHECK (
    (tenant_id = public.gcos_tenant_id())
    OR (current_setting('app.platform_ops_scope', true) = '1'
        AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL)
  );

REVOKE ALL ON TABLE public.media_lead_retention_policy FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON TABLE public.media_lead_retention_policy TO gcos_app;
REVOKE DELETE, TRUNCATE ON TABLE public.media_lead_retention_policy FROM gcos_app;

-- ---------------------------------------------------------------------------
-- 5. media_lead — expiry / anonymization / policy linkage.
--    0060 already has retention_until DATE; the three columns below do not
--    exist there (verified against 0060 §12) and are added here.
-- ---------------------------------------------------------------------------
ALTER TABLE public.media_lead ADD COLUMN IF NOT EXISTS expired_at          TIMESTAMPTZ;
ALTER TABLE public.media_lead ADD COLUMN IF NOT EXISTS anonymized_at       TIMESTAMPTZ;
ALTER TABLE public.media_lead ADD COLUMN IF NOT EXISTS retention_policy_id CHAR(26);

COMMENT ON COLUMN public.media_lead.retention_policy_id IS
  'Logical reference to media_lead_retention_policy.id (no FK: policy rows are merchant-scoped configuration and may be recreated).';
COMMENT ON COLUMN public.media_lead.expired_at IS
  'Set by the retention job when the policy marks the lead expired (purge_mode=MARK_EXPIRED).';
COMMENT ON COLUMN public.media_lead.anonymized_at IS
  'Set by the retention job when contact PII was anonymized (purge_mode=ANONYMIZE).';

-- ---------------------------------------------------------------------------
-- 6. media_asset_version.file_id database-level integrity guard.
--    Decision recorded: media_asset.status only allows
--    ('DRAFT','ACTIVE','ARCHIVED','DELETED') — there is NO IMPORT_PENDING /
--    PENDING state, so the taskbook fallback applies: file_object existence is
--    REQUIRED for new rows and for any file_id/tenant_id change, and every
--    historical missing row is listed in media_asset_version_missing_file_v.
--    The trigger is SECURITY INVOKER on purpose: the file_object lookup runs
--    with the caller's RLS, so a cross-tenant file_id can never be attached.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_media_asset_version_file_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $fn$
BEGIN
  -- Historical rows that already miss a file_object stay updatable as long as
  -- the reference itself is untouched (they are reported by the view below).
  IF TG_OP = 'UPDATE'
     AND NEW.file_id   IS NOT DISTINCT FROM OLD.file_id
     AND NEW.tenant_id IS NOT DISTINCT FROM OLD.tenant_id THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.file_object f
     WHERE f.id = NEW.file_id
       AND f.tenant_id = NEW.tenant_id
  ) THEN
    RAISE EXCEPTION 'MEDIA_ASSET_VERSION_FILE_MISSING' USING ERRCODE = '23503';
  END IF;

  RETURN NEW;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_media_asset_version_file_guard() FROM PUBLIC;

DROP TRIGGER IF EXISTS media_asset_version_file_guard_trg ON public.media_asset_version;
CREATE TRIGGER media_asset_version_file_guard_trg
  BEFORE INSERT OR UPDATE ON public.media_asset_version
  FOR EACH ROW EXECUTE FUNCTION public.gcos_media_asset_version_file_guard();

COMMENT ON FUNCTION public.gcos_media_asset_version_file_guard() IS
  '0063 integrity guard: media_asset_version.file_id must exist in file_object for the same tenant on INSERT and on file_id/tenant_id change. SECURITY INVOKER so file_object RLS applies to the caller.';

-- Missing-reference view. security_invoker = true is mandatory: the view owner
-- is the migration role (superuser) and would otherwise bypass RLS and leak
-- every tenant's rows to any grantee.
CREATE OR REPLACE VIEW public.media_asset_version_missing_file_v
WITH (security_invoker = true) AS
SELECT v.id          AS asset_version_id,
       v.tenant_id,
       v.merchant_id,
       v.asset_id,
       v.version_no,
       v.file_id,
       v.file_name,
       v.content_type,
       v.scan_status,
       v.created_at
  FROM public.media_asset_version v
 WHERE NOT EXISTS (
         SELECT 1 FROM public.file_object f
          WHERE f.id = v.file_id
            AND f.tenant_id = v.tenant_id
       );

COMMENT ON VIEW public.media_asset_version_missing_file_v IS
  'Rows of media_asset_version whose file_id has no matching file_object row for the same tenant (historical debt). security_invoker=true: RLS of the caller applies.';

REVOKE ALL ON TABLE public.media_asset_version_missing_file_v FROM PUBLIC;
GRANT SELECT ON TABLE public.media_asset_version_missing_file_v TO gcos_app;

COMMIT;
