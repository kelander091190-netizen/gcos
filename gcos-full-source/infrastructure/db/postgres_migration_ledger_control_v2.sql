-- GCOS PostgreSQL Migration Ledger Control — SUCCESSOR V2
--
-- FILE CREATION ONLY. NOT EXECUTED. NO DATABASE CONNECTION.
-- AUTHORITATIVE CONTROL SOURCE UNDER DR-MLR-ROUNDTRIP-001 OPTION B.
--
-- The legacy file infrastructure/db/postgres_migration_ledger_control.sql is
-- preserved as HISTORICAL — NOT AUTHORITATIVE. Its SHA-256 and evidence remain
-- unchanged. Do not use legacy gcos_migration_* (non-v2) functions for any new
-- registration, execution, state transition or recovery action.
--
-- Critical rules:
--   1. Current state identity is migration_id; history identity is
--      (migration_id, direction, generation).
--   2. step_order is direction-local execution rank; lower runs first.
--      UP is 1..24; DOWN is 1..24 and is the exact reverse of UP.
--   3. Legal transitions: NONE -> UP, UP -> DOWN, DOWN -> UP.
--      Same-direction replay is refused.
--   4. Any UNKNOWN attempt blocks every new attempt globally.
--   5. attempt_finish accepts only ATTEMPTING. UNKNOWN can be finalized only
--      through attempt_resolve with evidence and evidence SHA-256.
--   6. All functions are INVOKER; PUBLIC EXECUTE is revoked.
--   7. Legacy APPLIED rows are never silently rewritten. Explicit import is
--      available through gcos_migration_import_legacy_applied_v2().

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Single authoritative registry for 0001-0022.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.gcos_migration_registry_v2 (
  migration_key   TEXT        PRIMARY KEY,
  migration_id    TEXT        NOT NULL,
  direction       TEXT        NOT NULL CHECK (direction IN ('UP','DOWN')),
  file_rel        TEXT        NOT NULL,
  expected_sha256 CHAR(64)    NOT NULL CHECK (expected_sha256 ~ '^[0-9a-f]{64}$'),
  step_order      INTEGER     NOT NULL CHECK (step_order > 0),
  enabled         BOOLEAN     NOT NULL DEFAULT TRUE,
  CHECK (migration_key = migration_id || ':' || direction),
  UNIQUE (direction, step_order)
);

-- ---------------------------------------------------------------------------
-- 2. Current direction state. One current row per migration_id.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.gcos_migration_current_v2 (
  migration_id  TEXT        PRIMARY KEY,
  direction     TEXT        NOT NULL CHECK (direction IN ('UP','DOWN')),
  generation    INTEGER     NOT NULL CHECK (generation > 0),
  file_rel      TEXT        NOT NULL,
  file_sha256   CHAR(64)    NOT NULL CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  applied_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  evidence_ref  TEXT,
  recorded_by   TEXT        NOT NULL DEFAULT session_user
);

-- ---------------------------------------------------------------------------
-- 3. Immutable history. Every successful direction transition gets a row.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.gcos_migration_applied_v2 (
  migration_id       TEXT        NOT NULL,
  direction          TEXT        NOT NULL CHECK (direction IN ('UP','DOWN')),
  generation         INTEGER     NOT NULL CHECK (generation > 0),
  file_rel           TEXT        NOT NULL,
  file_sha256        CHAR(64)    NOT NULL CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  applied_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  transaction_result TEXT        NOT NULL DEFAULT 'COMMITTED'
                                 CHECK (transaction_result = 'COMMITTED'),
  recorded_by        TEXT        NOT NULL DEFAULT session_user,
  evidence_ref       TEXT,
  PRIMARY KEY (migration_id, direction, generation),
  UNIQUE (migration_id, generation)
);

-- ---------------------------------------------------------------------------
-- 4. Attempt audit. Generation binds an attempt to one lifecycle step.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.gcos_migration_attempt_v2 (
  attempt_id              BIGSERIAL   PRIMARY KEY,
  migration_id            TEXT        NOT NULL,
  direction               TEXT        NOT NULL CHECK (direction IN ('UP','DOWN')),
  generation              INTEGER     NOT NULL CHECK (generation > 0),
  file_sha256             CHAR(64)    NOT NULL CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  attempt_status          TEXT        NOT NULL DEFAULT 'ATTEMPTING'
                                      CHECK (attempt_status IN
                                        ('ATTEMPTING','SUCCEEDED','FAILED','UNKNOWN')),
  transaction_result      TEXT        NOT NULL DEFAULT 'UNKNOWN'
                                      CHECK (transaction_result IN
                                        ('UNKNOWN','COMMITTED','ROLLED_BACK')),
  started_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at             TIMESTAMPTZ,
  sqlstate                TEXT,
  error_message           TEXT,
  evidence_ref            TEXT,
  operator                TEXT        NOT NULL DEFAULT session_user,
  resolved_by             TEXT,
  resolved_at             TIMESTAMPTZ,
  resolution_evidence_ref TEXT,
  evidence_sha256         CHAR(64),
  CONSTRAINT gcos_migration_attempt_v2_evidence_sha_chk
    CHECK (evidence_sha256 IS NULL OR evidence_sha256 ~ '^[0-9a-f]{64}$')
);

CREATE INDEX IF NOT EXISTS gcos_migration_attempt_v2_lookup_idx
  ON public.gcos_migration_attempt_v2 (migration_id, direction, generation, attempt_id DESC);

-- ---------------------------------------------------------------------------
-- 5. Helpers. INVOKER rights only.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_migration_assert_no_unknown_attempt_v2()
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.gcos_migration_attempt_v2
     WHERE attempt_status = 'UNKNOWN'
  ) THEN
    RAISE EXCEPTION 'MIGRATION_UNKNOWN_GLOBAL_BLOCK: unresolved UNKNOWN attempt blocks all migrations'
      USING ERRCODE = '55000';
  END IF;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_migration_assert_no_unknown_attempt_v2() FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.gcos_migration_validate_registry_v2(
  p_migration_id TEXT,
  p_direction    TEXT,
  p_file_sha256  TEXT
) RETURNS TEXT
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  v_expected_sha CHAR(64);
  v_file_rel     TEXT;
BEGIN
  IF p_file_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'MIGRATION_SHA_INVALID: %/% supplied SHA-256 is not lowercase hex(64)',
      p_migration_id, p_direction USING ERRCODE = '55000';
  END IF;

  SELECT r.expected_sha256, r.file_rel
    INTO v_expected_sha, v_file_rel
    FROM public.gcos_migration_registry_v2 r
   WHERE r.migration_key = p_migration_id || ':' || p_direction
     AND r.enabled;

  IF v_expected_sha IS NULL THEN
    RAISE EXCEPTION 'MIGRATION_NOT_REGISTERED: %/% is not in successor registry',
      p_migration_id, p_direction USING ERRCODE = '55000';
  END IF;

  IF v_expected_sha <> p_file_sha256 THEN
    RAISE EXCEPTION 'MIGRATION_SHA_MISMATCH: %/% expected %, got %',
      p_migration_id, p_direction, v_expected_sha, p_file_sha256
      USING ERRCODE = '55000';
  END IF;

  RETURN v_file_rel;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_migration_validate_registry_v2(TEXT,TEXT,TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.gcos_migration_target_generation_v2(
  p_migration_id TEXT
) RETURNS INTEGER
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  v_generation INTEGER;
BEGIN
  SELECT c.generation + 1 INTO v_generation
    FROM public.gcos_migration_current_v2 c
   WHERE c.migration_id = p_migration_id;

  RETURN COALESCE(v_generation, 1);
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_migration_target_generation_v2(TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.gcos_migration_assert_allowed_v2(
  p_migration_id TEXT,
  p_direction    TEXT,
  p_generation   INTEGER,
  p_file_sha256  TEXT
) RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  v_file_rel       TEXT;
  v_current        public.gcos_migration_current_v2%ROWTYPE;
  v_open_attempt   BIGINT;
BEGIN
  PERFORM public.gcos_migration_assert_no_unknown_attempt_v2();
  v_file_rel := public.gcos_migration_validate_registry_v2(
    p_migration_id, p_direction, p_file_sha256);

  SELECT * INTO v_current
    FROM public.gcos_migration_current_v2
   WHERE migration_id = p_migration_id;

  IF FOUND THEN
    IF v_current.direction = p_direction THEN
      RAISE EXCEPTION 'MIGRATION_SAME_DIRECTION_REPLAY: %/% generation % already current',
        p_migration_id, p_direction, v_current.generation USING ERRCODE = '55000';
    END IF;
    IF p_direction = 'DOWN' AND v_current.direction <> 'UP' THEN
      RAISE EXCEPTION 'MIGRATION_DOWN_PRECONDITION_FAILED: % current direction is %',
        p_migration_id, v_current.direction USING ERRCODE = '55000';
    END IF;
    IF v_current.generation >= p_generation THEN
      RAISE EXCEPTION 'MIGRATION_GENERATION_STALE: % target generation % is not newer than %',
        p_migration_id, p_generation, v_current.generation USING ERRCODE = '55000';
    END IF;
  ELSE
    IF p_direction = 'DOWN' THEN
      RAISE EXCEPTION 'MIGRATION_DOWN_PRECONDITION_FAILED: % has no UP current state',
        p_migration_id USING ERRCODE = '55000';
    END IF;
    IF p_generation <> 1 THEN
      RAISE EXCEPTION 'MIGRATION_GENERATION_INVALID: % first generation must be 1',
        p_migration_id USING ERRCODE = '55000';
    END IF;
  END IF;

  IF p_migration_id = '0009_platform_owner_lifecycle' AND p_direction = 'UP'
     AND EXISTS (
       SELECT 1 FROM public.gcos_migration_current_v2
        WHERE migration_id = '0010_platform_owner_audit_identity'
          AND direction = 'UP'
     ) THEN
    RAISE EXCEPTION 'MIGRATION_REPLAY_FORBIDDEN_AFTER_0010: 0009 cannot be replayed after 0010'
      USING ERRCODE = '55000';
  END IF;

  IF p_migration_id = '0010_platform_owner_audit_identity' AND p_direction = 'UP'
     AND NOT EXISTS (
       SELECT 1 FROM public.gcos_migration_current_v2
        WHERE migration_id = '0009_platform_owner_lifecycle'
          AND direction = 'UP'
     ) THEN
    RAISE EXCEPTION 'MIGRATION_PRECONDITION_FAILED: 0010 requires 0009 UP current state'
      USING ERRCODE = '55000';
  END IF;

  SELECT a.attempt_id INTO v_open_attempt
    FROM public.gcos_migration_attempt_v2 a
   WHERE a.migration_id = p_migration_id
     AND a.direction = p_direction
     AND a.generation = p_generation
     AND a.file_sha256 = p_file_sha256
     AND a.attempt_status = 'ATTEMPTING'
   ORDER BY a.attempt_id DESC
   LIMIT 1;

  IF v_open_attempt IS NULL THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_NOT_REGISTERED: %/% generation % has no open attempt',
      p_migration_id, p_direction, p_generation USING ERRCODE = '55000';
  END IF;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_migration_assert_allowed_v2(TEXT,TEXT,INTEGER,TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.gcos_migration_attempt_begin_v2(
  p_migration_id TEXT,
  p_direction    TEXT,
  p_file_sha256  TEXT,
  p_evidence_ref TEXT DEFAULT NULL
) RETURNS BIGINT
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  v_generation INTEGER;
  v_attempt_id BIGINT;
BEGIN
  PERFORM public.gcos_migration_assert_no_unknown_attempt_v2();
  PERFORM public.gcos_migration_validate_registry_v2(
    p_migration_id, p_direction, p_file_sha256);
  v_generation := public.gcos_migration_target_generation_v2(p_migration_id);

  IF EXISTS (
    SELECT 1 FROM public.gcos_migration_current_v2
     WHERE migration_id = p_migration_id AND direction = p_direction
  ) THEN
    RAISE EXCEPTION 'MIGRATION_SAME_DIRECTION_REPLAY: %/% already current',
      p_migration_id, p_direction USING ERRCODE = '55000';
  END IF;

  IF p_direction = 'DOWN' AND NOT EXISTS (
    SELECT 1 FROM public.gcos_migration_current_v2
     WHERE migration_id = p_migration_id AND direction = 'UP'
  ) THEN
    RAISE EXCEPTION 'MIGRATION_DOWN_PRECONDITION_FAILED: % has no UP current state',
      p_migration_id USING ERRCODE = '55000';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.gcos_migration_attempt_v2
     WHERE migration_id = p_migration_id
       AND direction = p_direction
       AND generation = v_generation
       AND attempt_status = 'ATTEMPTING'
  ) THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_ALREADY_OPEN: %/% generation % already open',
      p_migration_id, p_direction, v_generation USING ERRCODE = '55000';
  END IF;

  INSERT INTO public.gcos_migration_attempt_v2
    (migration_id, direction, generation, file_sha256, attempt_status,
     transaction_result, evidence_ref, operator)
  VALUES
    (p_migration_id, p_direction, v_generation, p_file_sha256, 'ATTEMPTING',
     'UNKNOWN', p_evidence_ref, session_user)
  RETURNING attempt_id INTO v_attempt_id;

  RETURN v_attempt_id;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_migration_attempt_begin_v2(TEXT,TEXT,TEXT,TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.gcos_migration_assert_attempt_allowed_v2(
  p_attempt_id   BIGINT,
  p_file_sha256  TEXT
) RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  v_attempt public.gcos_migration_attempt_v2%ROWTYPE;
BEGIN
  SELECT * INTO v_attempt
    FROM public.gcos_migration_attempt_v2
   WHERE attempt_id = p_attempt_id
     AND attempt_status = 'ATTEMPTING'
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_NOT_OPEN: attempt % is absent or not ATTEMPTING',
      p_attempt_id USING ERRCODE = '55000';
  END IF;

  IF v_attempt.file_sha256 <> p_file_sha256 THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_SHA_MISMATCH: attempt % SHA differs from supplied SHA',
      p_attempt_id USING ERRCODE = '55000';
  END IF;

  PERFORM public.gcos_migration_assert_allowed_v2(
    v_attempt.migration_id, v_attempt.direction, v_attempt.generation, p_file_sha256);
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_migration_assert_attempt_allowed_v2(BIGINT,TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.gcos_migration_mark_applied_v2(
  p_attempt_id   BIGINT,
  p_file_sha256  TEXT,
  p_evidence_ref TEXT DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  v_attempt public.gcos_migration_attempt_v2%ROWTYPE;
  v_file_rel TEXT;
BEGIN
  SELECT * INTO v_attempt
    FROM public.gcos_migration_attempt_v2
   WHERE attempt_id = p_attempt_id
     AND attempt_status = 'ATTEMPTING'
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_NOT_OPEN: attempt % is absent or not ATTEMPTING',
      p_attempt_id USING ERRCODE = '55000';
  END IF;

  PERFORM public.gcos_migration_assert_allowed_v2(
    v_attempt.migration_id, v_attempt.direction, v_attempt.generation, p_file_sha256);

  SELECT r.file_rel INTO v_file_rel
    FROM public.gcos_migration_registry_v2 r
   WHERE r.migration_key = v_attempt.migration_id || ':' || v_attempt.direction;

  INSERT INTO public.gcos_migration_applied_v2
    (migration_id, direction, generation, file_rel, file_sha256,
     applied_at, transaction_result, recorded_by, evidence_ref)
  VALUES
    (v_attempt.migration_id, v_attempt.direction, v_attempt.generation,
     v_file_rel, p_file_sha256, now(), 'COMMITTED', session_user,
     COALESCE(p_evidence_ref, v_attempt.evidence_ref));

  INSERT INTO public.gcos_migration_current_v2
    (migration_id, direction, generation, file_rel, file_sha256,
     applied_at, evidence_ref, recorded_by)
  VALUES
    (v_attempt.migration_id, v_attempt.direction, v_attempt.generation,
     v_file_rel, p_file_sha256, now(),
     COALESCE(p_evidence_ref, v_attempt.evidence_ref), session_user)
  ON CONFLICT (migration_id) DO UPDATE
     SET direction = EXCLUDED.direction,
         generation = EXCLUDED.generation,
         file_rel = EXCLUDED.file_rel,
         file_sha256 = EXCLUDED.file_sha256,
         applied_at = EXCLUDED.applied_at,
         evidence_ref = EXCLUDED.evidence_ref,
         recorded_by = EXCLUDED.recorded_by;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_migration_mark_applied_v2(BIGINT,TEXT,TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.gcos_migration_attempt_finish_v2(
  p_attempt_id    BIGINT,
  p_outcome       TEXT,
  p_sqlstate      TEXT DEFAULT NULL,
  p_error_message TEXT DEFAULT NULL,
  p_evidence_ref  TEXT DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  v_attempt        public.gcos_migration_attempt_v2%ROWTYPE;
  v_new_status     TEXT;
  v_new_txn_result TEXT;
BEGIN
  IF p_outcome NOT IN ('SUCCEEDED','FAILED','UNKNOWN') THEN
    RAISE EXCEPTION 'MIGRATION_OUTCOME_INVALID: outcome must be SUCCEEDED, FAILED or UNKNOWN'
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

  IF p_outcome = 'SUCCEEDED' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.gcos_migration_applied_v2 a
       WHERE a.migration_id = v_attempt.migration_id
         AND a.direction = v_attempt.direction
         AND a.generation = v_attempt.generation
         AND a.file_sha256 = v_attempt.file_sha256
    ) THEN
      RAISE EXCEPTION 'MIGRATION_OUTCOME_INCONSISTENT: attempt % reports success but no APPLIED row exists',
        p_attempt_id USING ERRCODE = '55000';
    END IF;
    v_new_status := 'SUCCEEDED';
    v_new_txn_result := 'COMMITTED';
  ELSIF p_outcome = 'FAILED' THEN
    IF EXISTS (
      SELECT 1 FROM public.gcos_migration_applied_v2 a
       WHERE a.migration_id = v_attempt.migration_id
         AND a.direction = v_attempt.direction
         AND a.generation = v_attempt.generation
         AND a.file_sha256 = v_attempt.file_sha256
    ) THEN
      RAISE EXCEPTION 'MIGRATION_OUTCOME_INCONSISTENT: attempt % reports failure but an APPLIED row exists',
        p_attempt_id USING ERRCODE = '55000';
    END IF;
    v_new_status := 'FAILED';
    v_new_txn_result := 'ROLLED_BACK';
  ELSE
    v_new_status := 'UNKNOWN';
    v_new_txn_result := 'UNKNOWN';
  END IF;

  UPDATE public.gcos_migration_attempt_v2 a
     SET attempt_status = v_new_status,
         transaction_result = v_new_txn_result,
         finished_at = CASE WHEN p_outcome = 'UNKNOWN' THEN NULL ELSE now() END,
         sqlstate = p_sqlstate,
         error_message = p_error_message,
         evidence_ref = COALESCE(p_evidence_ref, a.evidence_ref)
   WHERE a.attempt_id = p_attempt_id;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_migration_attempt_finish_v2(BIGINT,TEXT,TEXT,TEXT,TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.gcos_migration_attempt_resolve_v2(
  p_attempt_id          BIGINT,
  p_resolved_status     TEXT,
  p_resolution_evidence TEXT,
  p_evidence_sha256     CHAR(64)
) RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  v_attempt        public.gcos_migration_attempt_v2%ROWTYPE;
  v_new_txn_result TEXT;
BEGIN
  IF p_resolved_status NOT IN ('SUCCEEDED','FAILED') THEN
    RAISE EXCEPTION 'MIGRATION_RESOLUTION_INVALID: resolved status must be SUCCEEDED or FAILED'
      USING ERRCODE = '55000';
  END IF;

  IF p_resolution_evidence IS NULL OR length(btrim(p_resolution_evidence)) < 8 THEN
    RAISE EXCEPTION 'MIGRATION_RESOLUTION_EVIDENCE_REQUIRED: verifiable evidence reference is mandatory'
      USING ERRCODE = '55000';
  END IF;

  IF p_evidence_sha256 IS NULL OR p_evidence_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'MIGRATION_RESOLUTION_EVIDENCE_SHA_INVALID: evidence SHA-256 must be lowercase hex(64)'
      USING ERRCODE = '55000';
  END IF;

  SELECT * INTO v_attempt
    FROM public.gcos_migration_attempt_v2
   WHERE attempt_id = p_attempt_id
     AND attempt_status = 'UNKNOWN'
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_NOT_UNKNOWN: attempt % is absent or not UNKNOWN',
      p_attempt_id USING ERRCODE = '55000';
  END IF;

  IF p_resolved_status = 'SUCCEEDED' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.gcos_migration_applied_v2 a
       WHERE a.migration_id = v_attempt.migration_id
         AND a.direction = v_attempt.direction
         AND a.generation = v_attempt.generation
         AND a.file_sha256 = v_attempt.file_sha256
    ) THEN
      RAISE EXCEPTION 'MIGRATION_RESOLUTION_INCONSISTENT: no APPLIED row supports SUCCEEDED resolution'
        USING ERRCODE = '55000';
    END IF;
    v_new_txn_result := 'COMMITTED';
  ELSE
    IF EXISTS (
      SELECT 1 FROM public.gcos_migration_applied_v2 a
       WHERE a.migration_id = v_attempt.migration_id
         AND a.direction = v_attempt.direction
         AND a.generation = v_attempt.generation
         AND a.file_sha256 = v_attempt.file_sha256
    ) THEN
      RAISE EXCEPTION 'MIGRATION_RESOLUTION_INCONSISTENT: APPLIED row exists; cannot resolve as FAILED'
        USING ERRCODE = '55000';
    END IF;
    v_new_txn_result := 'ROLLED_BACK';
  END IF;

  UPDATE public.gcos_migration_attempt_v2 a
     SET attempt_status = p_resolved_status,
         transaction_result = v_new_txn_result,
         finished_at = now(),
         resolved_by = session_user,
         resolved_at = now(),
         resolution_evidence_ref = p_resolution_evidence,
         evidence_sha256 = p_evidence_sha256
   WHERE a.attempt_id = p_attempt_id;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_migration_attempt_resolve_v2(BIGINT,TEXT,TEXT,CHAR) FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- 6. Explicit legacy import. Never called automatically; never rewrites old rows.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_migration_import_legacy_applied_v2(
  p_evidence_ref TEXT
) RETURNS INTEGER
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  r           RECORD;
  v_count     INTEGER := 0;
  v_file_rel  TEXT;
BEGIN
  IF p_evidence_ref IS NULL OR length(btrim(p_evidence_ref)) < 8 THEN
    RAISE EXCEPTION 'MIGRATION_LEGACY_IMPORT_EVIDENCE_REQUIRED'
      USING ERRCODE = '55000';
  END IF;

  IF to_regclass('public.gcos_migration_applied') IS NULL THEN
    RETURN 0;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.gcos_migration_applied WHERE direction <> 'UP'
  ) THEN
    RAISE EXCEPTION 'MIGRATION_LEGACY_DOWN_STATE_UNEXPECTED: manual recovery required'
      USING ERRCODE = '55000';
  END IF;

  FOR r IN
    SELECT a.migration_id, a.file_sha256, a.file_rel
      FROM public.gcos_migration_applied a
     ORDER BY a.migration_id
  LOOP
    SELECT s.file_rel INTO v_file_rel
      FROM public.gcos_migration_registry_v2 s
     WHERE s.migration_key = r.migration_id || ':UP';

    IF v_file_rel IS NULL THEN
      RAISE EXCEPTION 'MIGRATION_LEGACY_NOT_REGISTERED: %', r.migration_id
        USING ERRCODE = '55000';
    END IF;

    IF r.file_sha256 <> (
      SELECT s.expected_sha256 FROM public.gcos_migration_registry_v2 s
       WHERE s.migration_key = r.migration_id || ':UP'
    ) THEN
      RAISE EXCEPTION 'MIGRATION_LEGACY_SHA_CONFLICT: %', r.migration_id
        USING ERRCODE = '55000';
    END IF;

    INSERT INTO public.gcos_migration_applied_v2
      (migration_id, direction, generation, file_rel, file_sha256,
       applied_at, transaction_result, recorded_by, evidence_ref)
    VALUES
      (r.migration_id, 'UP', 1, v_file_rel, r.file_sha256, now(),
       'COMMITTED', session_user, p_evidence_ref)
    ON CONFLICT (migration_id, direction, generation) DO NOTHING;

    INSERT INTO public.gcos_migration_current_v2
      (migration_id, direction, generation, file_rel, file_sha256,
       applied_at, evidence_ref, recorded_by)
    VALUES
      (r.migration_id, 'UP', 1, v_file_rel, r.file_sha256, now(),
       p_evidence_ref, session_user)
    ON CONFLICT (migration_id) DO NOTHING;

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_migration_import_legacy_applied_v2(TEXT) FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- 7. Single authoritative registry seed: 0001-0022, 48 rows.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_migration_registry_seed_v2() RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $seed$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT *
      FROM (VALUES
        ('0001_auth_tenant:UP', '0001_auth_tenant', 'UP', 'infrastructure/db/0001_auth_tenant.sql', 'fd4dbfb266618d08f238768fd93e2a5a3085a9daccd44870766d54763ddaa87d', 1),
        ('0002_store:UP', '0002_store', 'UP', 'infrastructure/db/0002_store.sql', '2994cefbdca18b46d3ce67832467650b0477e8c88ec9cb9fa603bb67a30513fa', 2),
        ('0003_file_object:UP', '0003_file_object', 'UP', 'infrastructure/db/0003_file_object.sql', '23a787ba88f583462a000dcafffd73ba23ee346ffd2258eebecd2e9c2195d3e4', 3),
        ('0004_product:UP', '0004_product', 'UP', 'infrastructure/db/0004_product.sql', '2596fa964faf4b0fb5edcd04f336cf8ed51b5c6371d9c956343032578e4f88b9', 4),
        ('0005_file_scan_security:UP', '0005_file_scan_security', 'UP', 'infrastructure/db/0005_file_scan_security.sql', 'b0efde0d4096140202e0b2422e87217f592e142fec4adf91d3f358d481b74a87', 5),
        ('0006_orders_delivery:UP', '0006_orders_delivery', 'UP', 'infrastructure/db/0006_orders_delivery.sql', '365d2cd457651b010144b277386de813ffd3dc17ea54107fbb98783a7f9b8627', 6),
        ('0007_platform_admin:UP', '0007_platform_admin', 'UP', 'infrastructure/db/0007_platform_admin.sql', '75a1453a8e9aea157db1ce5775fecd5e5f7b7a99e71a03da1bdee36e059b1cb7', 7),
        ('0008_platform_owner_uniqueness:UP', '0008_platform_owner_uniqueness', 'UP', 'infrastructure/db/0008_platform_owner_uniqueness.sql', 'd9c9cb2e04bb38c0ad444811486764077257195dbe42929e11b5c1b60abfbd3c', 8),
        ('0009_platform_owner_lifecycle:UP', '0009_platform_owner_lifecycle', 'UP', 'infrastructure/db/0009_platform_owner_lifecycle.sql', 'e2a6ef128204c5c8f56d00c06e8643d72a1ecee5a746067d8735c1e7158b4bc0', 9),
        ('0010_platform_owner_audit_identity:UP', '0010_platform_owner_audit_identity', 'UP', 'infrastructure/db/0010_platform_owner_audit_identity.sql', 'b6f19c05a0fa9ce7d2dcf0f452ba971945a8499045860fc5d971c617363a4e94', 10),
        ('0011_website_builder:UP', '0011_website_builder', 'UP', 'infrastructure/db/0011_website_builder.sql', 'fd61bcbdbc18ead55020ab8b138b2903cb347d6b1e4bda97e52d012f3ce0404d', 11),
        ('0012_website_public_index_acl:UP', '0012_website_public_index_acl', 'UP', 'infrastructure/db/0012_website_public_index_acl.sql', '4d650c99122e12cf93d68b5980f55e90bf8ded4344a3fb09f7588b9ff29e8e51', 12),
        ('0013_quote_fee:UP', '0013_quote_fee', 'UP', 'infrastructure/db/0013_quote_fee.sql', 'a7ef1228d135921c3e29a0c80943c4cccb227e9e21471b978cef46f87adcc0bb', 13),
        ('0013_quote_access_write.patch:UP', '0013_quote_access_write.patch', 'UP', 'infrastructure/db/0013_quote_access_write.patch.sql', '08f2669ee6204d9140942a4bd21c37f898fe8dd089b4ff66d4a0b95c85b8c5e4', 14),
        ('0014a_cart_guard_fix:UP', '0014a_cart_guard_fix', 'UP', 'infrastructure/db/0014a_cart_guard_fix.sql', 'adf51a9315632572a972bc9117f046600fa8ec76905522a17c694d9c597bafed', 15),
        ('0014_cart:UP', '0014_cart', 'UP', 'infrastructure/db/0014_cart.sql', '5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97', 16),
        ('0015_security_definer_owner_hardening:UP', '0015_security_definer_owner_hardening', 'UP', 'infrastructure/db/0015_security_definer_owner_hardening.sql', '9ee0c37a776ed9eb1c6dc623adb2ac185cc8f131046d89a57a8574e7d1c1e6e7', 17),
        ('0016_buyer_session:UP', '0016_buyer_session', 'UP', 'infrastructure/db/0016_buyer_session.sql', '41a2f811418e616d86cb94fb54bf02c1df70abea493a3dc7bafdcb5ab3ef4bdf', 18),
        ('0017_buyer_identity:UP', '0017_buyer_identity', 'UP', 'infrastructure/db/0017_buyer_identity.sql', 'a4e0e08ae574f045a668c0425ff8b6134f3ddf2aab12946ae7e598c4d904ae4b', 19),
        ('0018_quote_line:UP', '0018_quote_line', 'UP', 'infrastructure/db/0018_quote_line.sql', 'a3c072d5a58112d4c4409fa79371803a1bb626bcb35b1373d788c93cc06bc6ec', 20),
        ('0019_checkout_attempt:UP', '0019_checkout_attempt', 'UP', 'infrastructure/db/0019_checkout_attempt.sql', '50cae28d27629e8c1966a2460e298c058f392e746c5614ff222255b98cf1b7fe', 21),
        ('0020_guest_order_trust_anchor:UP', '0020_guest_order_trust_anchor', 'UP', 'infrastructure/db/0020_guest_order_trust_anchor.sql', '945e78d0e445ae7d9633da60dda3a2ff9055b6790a9c8fa9b4d10b6d9c6a891a', 22),
        ('0021_order_fulfillment_bridge:UP', '0021_order_fulfillment_bridge', 'UP', 'infrastructure/db/0021_order_fulfillment_bridge.sql', '165caaa94ca5971cdd0c4b71fb8534d1a924b3e1a383691c1296c36af7e2b4fb', 23),
        ('0022_bridge_quote_optional:UP', '0022_bridge_quote_optional', 'UP', 'infrastructure/db/0022_bridge_quote_optional.sql', 'aaacdd92ff372742b0cebd8b523692062ec606e709716bf1fc790d175c464e78', 24),
        ('0022_bridge_quote_optional:DOWN', '0022_bridge_quote_optional', 'DOWN', 'infrastructure/db/0022_bridge_quote_optional.down.sql', '0a2c534a845e33ab3b6006ff3ab6be6bc5e21cf9944b919b6b9fe1e43254a7c5', 1),
        ('0021_order_fulfillment_bridge:DOWN', '0021_order_fulfillment_bridge', 'DOWN', 'infrastructure/db/0021_order_fulfillment_bridge.down.sql', 'e6e97ff8c660d7cde469304ce7fc2ec9e1ac64f1ba61c99d6734593ef3a711cd', 2),
        ('0020_guest_order_trust_anchor:DOWN', '0020_guest_order_trust_anchor', 'DOWN', 'infrastructure/db/0020_guest_order_trust_anchor.down.sql', 'bd520bb6f8e5d150a60f65108e30d8c131892e395f9f1ca89ccd110a69dc813d', 3),
        ('0019_checkout_attempt:DOWN', '0019_checkout_attempt', 'DOWN', 'infrastructure/db/0019_checkout_attempt.down.sql', '5ed646677547e12f0051fa93e3aae278f4bfa8064b31a902837601fde52d15b2', 4),
        ('0018_quote_line:DOWN', '0018_quote_line', 'DOWN', 'infrastructure/db/0018_quote_line.down.sql', 'cdb24b4e7c69e5dc5ecd1f869154b0c43353a6049713b04778426a2807d1d0f7', 5),
        ('0017_buyer_identity:DOWN', '0017_buyer_identity', 'DOWN', 'infrastructure/db/0017_buyer_identity.down.sql', '3b3403b295abe5a43ce225b10065c056fad416b7b05367e9b59390fd6000b28f', 6),
        ('0016_buyer_session:DOWN', '0016_buyer_session', 'DOWN', 'infrastructure/db/0016_buyer_session.down.sql', 'bd63b2d9faa8218122fb4f59eefab98fc677431b8a07a9d0dac00dd3454cc591', 7),
        ('0015_security_definer_owner_hardening:DOWN', '0015_security_definer_owner_hardening', 'DOWN', 'infrastructure/db/0015_security_definer_owner_hardening.down.sql', '0f6f07ac9bb429491ce9814ea3ccb5eed23434358c10b54789cba9da18920699', 8),
        ('0014_cart:DOWN', '0014_cart', 'DOWN', 'infrastructure/db/0014_cart.down.sql', '16265935cceb37adb82d094e03623a95bd8c01ba8a5ba09f5ff39b518871f6e4', 9),
        ('0014a_cart_guard_fix:DOWN', '0014a_cart_guard_fix', 'DOWN', 'infrastructure/db/0014a_cart_guard_fix.down.sql', '101d71f3e476ed7561280288ff877b170ed1057c9a7a823a014b9c45e71b8107', 10),
        ('0013_quote_access_write.patch:DOWN', '0013_quote_access_write.patch', 'DOWN', 'infrastructure/db/0013_quote_access_write.patch.down.sql', 'a45f498a5eecee3d628367ad6396421f094b1976550d5204a4727112484c2334', 11),
        ('0013_quote_fee:DOWN', '0013_quote_fee', 'DOWN', 'infrastructure/db/0013_quote_fee.down.sql', '0c8c073e11f14b363a2d94b9344bbd015ae08e31d0c75fb9d7727a7e1ef9cdb0', 12),
        ('0012_website_public_index_acl:DOWN', '0012_website_public_index_acl', 'DOWN', 'infrastructure/db/0012_website_public_index_acl.down.sql', 'a099b2d237982a388d60f1ade97c02bfea8f99274332a58873eb1a0c9f702069', 13),
        ('0011_website_builder:DOWN', '0011_website_builder', 'DOWN', 'infrastructure/db/0011_website_builder.down.sql', '25e944d7cb42fb4b40cee1f57bfee4a115789d628785c3322e8257f49c18ce3c', 14),
        ('0010_platform_owner_audit_identity:DOWN', '0010_platform_owner_audit_identity', 'DOWN', 'infrastructure/db/0010_platform_owner_audit_identity.down.sql', '3e52329b74deae842161b1bd3e000266386b270ed772f0e82baa1d7e3e2a60c9', 15),
        ('0009_platform_owner_lifecycle:DOWN', '0009_platform_owner_lifecycle', 'DOWN', 'infrastructure/db/0009_platform_owner_lifecycle.down.sql', 'd42225d93c939fa92b6c3530b04427f00ec664f76037f56dbde36aec37b9eb4e', 16),
        ('0008_platform_owner_uniqueness:DOWN', '0008_platform_owner_uniqueness', 'DOWN', 'infrastructure/db/0008_platform_owner_uniqueness.down.sql', 'c57fe146fd920981aa76cd8c804cdc99acde5489c49999d5a45122877e32cb35', 17),
        ('0007_platform_admin:DOWN', '0007_platform_admin', 'DOWN', 'infrastructure/db/0007_platform_admin.down.sql', 'b429ab36f896f135c767db363fd930ec658878ca451d5ee4d9a0c1d3f0b54a8a', 18),
        ('0006_orders_delivery:DOWN', '0006_orders_delivery', 'DOWN', 'infrastructure/db/0006_orders_delivery.down.sql', 'f69d6f4ffed0db7760575ce27e695c4af8db9b9e4bbb8506e997c019fb60e01b', 19),
        ('0005_file_scan_security:DOWN', '0005_file_scan_security', 'DOWN', 'infrastructure/db/0005_file_scan_security.down.sql', '9263cd42a69347db774dfd248a0c759c31ac34ba317a616c425fb279a635adb9', 20),
        ('0004_product:DOWN', '0004_product', 'DOWN', 'infrastructure/db/0004_product.down.sql', '0b109ff7236116ac1c7e409293a7c05d8de15ff301402e4c2cf2013bcd176a2f', 21),
        ('0003_file_object:DOWN', '0003_file_object', 'DOWN', 'infrastructure/db/0003_file_object.down.sql', '92789014b13e5c62fb4a7995d6f96cdcaff9a62a47a12b252bc597c913bd483f', 22),
        ('0002_store:DOWN', '0002_store', 'DOWN', 'infrastructure/db/0002_store.down.sql', 'd5aebc5ad1d657ab66afa85413b37ab39fbab39bdcbcc51c7cfc84f4b3625498', 23),
        ('0001_auth_tenant:DOWN', '0001_auth_tenant', 'DOWN', 'infrastructure/db/0001_auth_tenant.down.sql', '66a16bb0e6f2f2aa713ffeff9f6f828c05596222cde77255ca97de871165cab2', 24)
      ) AS v(migration_key, migration_id, direction, file_rel, expected_sha256, step_order)
  LOOP
    IF EXISTS (
      SELECT 1 FROM public.gcos_migration_registry_v2 s
       WHERE s.migration_key = r.migration_key
         AND (s.expected_sha256 <> r.expected_sha256
              OR s.file_rel <> r.file_rel
              OR s.step_order <> r.step_order)
    ) THEN
      RAISE EXCEPTION 'MIGRATION_REGISTRY_V2_CONFLICT: % differs from authoritative seed',
        r.migration_key USING ERRCODE = '55000';
    END IF;

    INSERT INTO public.gcos_migration_registry_v2
      (migration_key, migration_id, direction, file_rel, expected_sha256, step_order, enabled)
    VALUES
      (r.migration_key, r.migration_id, r.direction, r.file_rel,
       r.expected_sha256, r.step_order, TRUE)
    ON CONFLICT (migration_key) DO NOTHING;
  END LOOP;
END
$seed$;

REVOKE ALL ON FUNCTION public.gcos_migration_registry_seed_v2() FROM PUBLIC;

SELECT public.gcos_migration_registry_seed_v2();

COMMIT;
