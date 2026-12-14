-- GCOS PostgreSQL Migration Ledger Control — SUCCESSOR V2 BASELINE EXTENSION
--
-- EXTENSION ONLY. NOT A FROZEN MIGRATION. NOT EXECUTED BY THIS FILE.
-- Installed exclusively by scripts/migration_ledger_executor_v2.py in
-- --restore-baseline mode under GCOS-MIGRATION-LEDGER-HISTORICAL-BASELINE-
-- RECONCILIATION-001.
--
-- This extension keeps the original successor control SQL unchanged. It adds:
--   1. a legal baseline-state model: APPLIED / SUPERSEDED / NOT_APPLIED /
--      NOT_VERIFIED;
--   2. a formal ATTEMPTING abort/recovery function with evidence SHA-256;
--   3. a controlled baseline restore function driven by evidence JSON;
--   4. lifecycle guards for executor filtering.
--
-- Legacy COMMITTED rows are never treated as structural proof. Frozen
-- migration files are never modified by this extension.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Baseline state: all 24 registered migration IDs, including NOT_APPLIED.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.gcos_migration_baseline_v2 (
  migration_id    TEXT        PRIMARY KEY,
  state           TEXT        NOT NULL CHECK (state IN
                    ('APPLIED','SUPERSEDED','NOT_APPLIED','NOT_VERIFIED')),
  generation      INTEGER     NOT NULL CHECK (generation > 0),
  evidence_ref    TEXT        NOT NULL,
  evidence_sha256 CHAR(64)    NOT NULL CHECK (evidence_sha256 ~ '^[0-9a-f]{64}$'),
  verified_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  recorded_by     TEXT        NOT NULL DEFAULT session_user,
  notes           TEXT
);

CREATE TABLE IF NOT EXISTS public.gcos_migration_baseline_restore_audit_v2 (
  restore_id      BIGSERIAL   PRIMARY KEY,
  target_database TEXT        NOT NULL,
  evidence_ref    TEXT        NOT NULL,
  evidence_sha256 CHAR(64)    NOT NULL CHECK (evidence_sha256 ~ '^[0-9a-f]{64}$'),
  restored_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  recorded_by     TEXT        NOT NULL DEFAULT session_user,
  summary         JSONB       NOT NULL
);

-- ---------------------------------------------------------------------------
-- 2. Formal recovery for an open ATTEMPTING attempt.
--    Direct UPDATE of attempt rows remains prohibited.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_migration_attempt_abort_v2(
  p_attempt_id          BIGINT,
  p_resolved_status     TEXT,
  p_resolution_evidence TEXT,
  p_evidence_sha256     CHAR(64)
) RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  v_attempt public.gcos_migration_attempt_v2%ROWTYPE;
BEGIN
  IF p_resolved_status NOT IN ('FAILED','UNKNOWN') THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_ABORT_STATUS_INVALID: resolved status must be FAILED or UNKNOWN'
      USING ERRCODE = '55000';
  END IF;

  IF p_resolution_evidence IS NULL OR length(btrim(p_resolution_evidence)) < 8 THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_ABORT_EVIDENCE_REQUIRED'
      USING ERRCODE = '55000';
  END IF;

  IF p_evidence_sha256 IS NULL OR p_evidence_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_ABORT_EVIDENCE_SHA_INVALID'
      USING ERRCODE = '55000';
  END IF;

  SELECT * INTO v_attempt
    FROM public.gcos_migration_attempt_v2
   WHERE attempt_id = p_attempt_id
     AND attempt_status = 'ATTEMPTING'
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_NOT_OPEN: attempt % is absent or not ATTEMPTING',
      p_attempt_id USING ERRCODE = '55000';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.gcos_migration_applied_v2 a
     WHERE a.migration_id = v_attempt.migration_id
       AND a.direction = v_attempt.direction
       AND a.generation = v_attempt.generation
  ) THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_ABORT_INCONSISTENT: APPLIED row exists for attempt %',
      p_attempt_id USING ERRCODE = '55000';
  END IF;

  UPDATE public.gcos_migration_attempt_v2 a
     SET attempt_status = p_resolved_status,
         transaction_result = CASE WHEN p_resolved_status = 'FAILED'
                                   THEN 'ROLLED_BACK' ELSE 'UNKNOWN' END,
         finished_at = now(),
         resolved_by = session_user,
         resolved_at = now(),
         resolution_evidence_ref = p_resolution_evidence,
         evidence_sha256 = p_evidence_sha256
   WHERE a.attempt_id = p_attempt_id;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_migration_attempt_abort_v2(BIGINT,TEXT,TEXT,CHAR) FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- 3. Baseline state lookup and lifecycle guard.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_migration_baseline_state_v2(
  p_migration_id TEXT
) RETURNS TEXT
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  v_state TEXT;
BEGIN
  SELECT state INTO v_state
    FROM public.gcos_migration_baseline_v2
   WHERE migration_id = p_migration_id;

  RETURN COALESCE(v_state, 'NOT_APPLIED');
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_migration_baseline_state_v2(TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.gcos_migration_baseline_assert_lifecycle_allowed_v2(
  p_migration_id TEXT,
  p_direction    TEXT
) RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  v_state TEXT := public.gcos_migration_baseline_state_v2(p_migration_id);
BEGIN
  IF v_state = 'NOT_VERIFIED' THEN
    RAISE EXCEPTION 'MIGRATION_BASELINE_NOT_VERIFIED: % has no verified lifecycle state',
      p_migration_id USING ERRCODE = '55000';
  END IF;

  IF p_direction = 'DOWN' AND v_state = 'NOT_APPLIED' THEN
    RAISE EXCEPTION 'MIGRATION_BASELINE_NOT_APPLIED: % cannot be DOWNed',
      p_migration_id USING ERRCODE = '55000';
  END IF;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_migration_baseline_assert_lifecycle_allowed_v2(TEXT,TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.gcos_migration_baseline_mark_applied_v2(
  p_migration_id TEXT,
  p_evidence_ref TEXT,
  p_evidence_sha256 CHAR(64)
) RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
BEGIN
  IF p_evidence_ref IS NULL OR length(btrim(p_evidence_ref)) < 8 THEN
    RAISE EXCEPTION 'MIGRATION_BASELINE_EVIDENCE_REQUIRED'
      USING ERRCODE = '55000';
  END IF;
  IF p_evidence_sha256 IS NULL OR p_evidence_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'MIGRATION_BASELINE_EVIDENCE_SHA_INVALID'
      USING ERRCODE = '55000';
  END IF;

  UPDATE public.gcos_migration_baseline_v2 b
     SET state = 'APPLIED',
         evidence_ref = p_evidence_ref,
         evidence_sha256 = p_evidence_sha256,
         verified_at = now(),
         recorded_by = session_user
   WHERE b.migration_id = p_migration_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MIGRATION_BASELINE_MISSING: %', p_migration_id
      USING ERRCODE = '55000';
  END IF;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_migration_baseline_mark_applied_v2(TEXT,TEXT,CHAR) FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- 4. Controlled baseline restore from evidence JSON.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_migration_baseline_restore_v2(
  p_target_database TEXT,
  p_evidence_ref    TEXT,
  p_evidence_sha256 CHAR(64),
  p_state_json      JSONB
) RETURNS INTEGER
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  v_item        JSONB;
  v_migration_id TEXT;
  v_state       TEXT;
  v_file_rel    TEXT;
  v_sha         CHAR(64);
  v_applied_at  TIMESTAMPTZ;
  v_count       INTEGER := 0;
BEGIN
  IF p_target_database IS NULL OR p_target_database <> current_database() THEN
    RAISE EXCEPTION 'MIGRATION_BASELINE_TARGET_MISMATCH: % is not current database %',
      p_target_database, current_database() USING ERRCODE = '55000';
  END IF;

  IF p_evidence_ref IS NULL OR length(btrim(p_evidence_ref)) < 8 THEN
    RAISE EXCEPTION 'MIGRATION_BASELINE_EVIDENCE_REQUIRED'
      USING ERRCODE = '55000';
  END IF;

  IF p_evidence_sha256 IS NULL OR p_evidence_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'MIGRATION_BASELINE_EVIDENCE_SHA_INVALID'
      USING ERRCODE = '55000';
  END IF;

  IF jsonb_typeof(p_state_json) <> 'array' OR jsonb_array_length(p_state_json) <> 24 THEN
    RAISE EXCEPTION 'MIGRATION_BASELINE_JSON_INVALID: expected array of 24 migration states'
      USING ERRCODE = '55000';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.gcos_migration_attempt_v2
     WHERE attempt_status IN ('UNKNOWN','ATTEMPTING')
  ) THEN
    RAISE EXCEPTION 'MIGRATION_BASELINE_OPEN_ATTEMPT_BLOCK: UNKNOWN or ATTEMPTING must be formally resolved first'
      USING ERRCODE = '55000';
  END IF;

  IF (SELECT count(*) FROM public.gcos_migration_registry_v2) <> 48 THEN
    RAISE EXCEPTION 'MIGRATION_BASELINE_REGISTRY_INVALID: expected 48 registry rows'
      USING ERRCODE = '55000';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_state_json)
  LOOP
    v_migration_id := v_item->>'migration_id';
    v_state := v_item->>'state';

    IF v_migration_id IS NULL OR v_state IS NULL THEN
      RAISE EXCEPTION 'MIGRATION_BASELINE_JSON_FIELD_MISSING'
        USING ERRCODE = '55000';
    END IF;
    IF v_state NOT IN ('APPLIED','SUPERSEDED','NOT_APPLIED','NOT_VERIFIED') THEN
      RAISE EXCEPTION 'MIGRATION_BASELINE_STATE_INVALID: %/%', v_migration_id, v_state
        USING ERRCODE = '55000';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.gcos_migration_registry_v2
       WHERE migration_id = v_migration_id AND direction = 'UP'
    ) THEN
      RAISE EXCEPTION 'MIGRATION_BASELINE_NOT_REGISTERED: %', v_migration_id
        USING ERRCODE = '55000';
    END IF;
    IF (v_item->>'evidence_sha256') !~ '^[0-9a-f]{64}$' THEN
      RAISE EXCEPTION 'MIGRATION_BASELINE_ROW_SHA_INVALID: %', v_migration_id
        USING ERRCODE = '55000';
    END IF;
  END LOOP;

  DELETE FROM public.gcos_migration_current_v2;
  DELETE FROM public.gcos_migration_applied_v2;
  DELETE FROM public.gcos_migration_baseline_v2;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_state_json)
  LOOP
    v_migration_id := v_item->>'migration_id';
    v_state := v_item->>'state';

    INSERT INTO public.gcos_migration_baseline_v2
      (migration_id, state, generation, evidence_ref, evidence_sha256,
       verified_at, recorded_by, notes)
    VALUES
      (v_migration_id, v_state, 1,
       COALESCE(v_item->>'evidence_ref', p_evidence_ref),
       (v_item->>'evidence_sha256')::CHAR(64),
       COALESCE((v_item->>'verified_at')::TIMESTAMPTZ, now()),
       session_user,
       v_item->>'notes');

    IF v_state IN ('APPLIED','SUPERSEDED') THEN
      SELECT r.file_rel, r.expected_sha256
        INTO v_file_rel, v_sha
        FROM public.gcos_migration_registry_v2 r
       WHERE r.migration_id = v_migration_id AND r.direction = 'UP';

      v_applied_at := COALESCE((v_item->>'applied_at')::TIMESTAMPTZ, now());

      INSERT INTO public.gcos_migration_applied_v2
        (migration_id, direction, generation, file_rel, file_sha256,
         applied_at, transaction_result, recorded_by, evidence_ref)
      VALUES
        (v_migration_id, 'UP', 1, v_file_rel, v_sha, v_applied_at,
         'COMMITTED', session_user,
         COALESCE(v_item->>'evidence_ref', p_evidence_ref));

      INSERT INTO public.gcos_migration_current_v2
        (migration_id, direction, generation, file_rel, file_sha256,
         applied_at, evidence_ref, recorded_by)
      VALUES
        (v_migration_id, 'UP', 1, v_file_rel, v_sha, v_applied_at,
         COALESCE(v_item->>'evidence_ref', p_evidence_ref), session_user);

      v_count := v_count + 1;
    END IF;
  END LOOP;

  INSERT INTO public.gcos_migration_baseline_restore_audit_v2
    (target_database, evidence_ref, evidence_sha256, summary)
  VALUES
    (p_target_database, p_evidence_ref, p_evidence_sha256,
     jsonb_build_object(
       'states', 24,
       'lifecycle_applied', v_count,
       'source', 'LIVE_STRUCTURE_EVIDENCE',
       'legacy_committed_is_structural_proof', false
     ));

  PERFORM public.gcos_migration_assert_no_unknown_attempt_v2();
  RETURN v_count;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_migration_baseline_restore_v2(TEXT,TEXT,CHAR,JSONB) FROM PUBLIC;

COMMIT;
