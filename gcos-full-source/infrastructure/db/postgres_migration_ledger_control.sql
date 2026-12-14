-- GCOS PostgreSQL Migration Ledger Control
--
-- FILE CREATION ONLY. NOT EXECUTED. NO DATABASE CONNECTION.
--
-- Purpose:
--   Provide the control tables and non-SECURITY-DEFINER helpers needed to bind
--   each migration attempt to a unique migration id, direction, file SHA-256,
--   execution timestamp and transaction result. The control is designed for a
--   two-phase harness: an external connection opens/closes attempt records,
--   while the migration transaction atomically records APPLIED state.
--
-- Critical rules:
--   1. 0009_platform_owner_lifecycle:UP is refused after
--      0010_platform_owner_audit_identity:UP is applied.
--   2. A migration id already applied with a different SHA-256 is refused.
--   3. A migration id already applied with the same SHA-256 is refused as a
--      replay; idempotent re-execution is intentionally not supported.
--   4. Any terminal attempt with status UNKNOWN blocks all further attempts
--      for that migration id/direction until founder-authorized human
--      resolution records evidence.
--   5. All functions created here are ordinary INVOKER functions, not
--      SECURITY DEFINER, so they do not alter the 27-function owner matrix
--      finalized in 26E/26G.
--   6. Execution order is defined solely by step_order: UP ascending, DOWN
--      descending. step_order is unique per direction. UP order is
--      0001..0012, 0013_quote_fee(13), 0013_patch(14), 0014a(15),
--      0014(16), 0015(17); DOWN is the exact reverse. Ties are forbidden.
--
-- Execution model (for a future authorized run only):
--   A. External harness connection: SELECT gcos_migration_attempt_begin(...)
--      and COMMIT that connection.
--   B. Migration transaction: SELECT gcos_migration_assert_allowed(...);
--      run the migration file; SELECT gcos_migration_mark_applied(...);
--      then COMMIT.
--   C. External harness connection: SELECT gcos_migration_attempt_finish(...)
--      with SUCCEEDED, FAILED, or UNKNOWN, and COMMIT.
--   D. If step C records UNKNOWN, stop. Do not retry. Only a separately
--      authorized human review may call gcos_migration_attempt_resolve(...).

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Registry: authoritative migration id, direction, file path and SHA-256.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.gcos_migration_sha_registry (
  migration_key   TEXT        PRIMARY KEY,
  migration_id    TEXT        NOT NULL,
  direction       TEXT        NOT NULL CHECK (direction IN ('UP','DOWN')),
  file_rel        TEXT        NOT NULL,
  expected_sha256 CHAR(64)    NOT NULL CHECK (expected_sha256 ~ '^[0-9a-f]{64}$'),
  step_order      INTEGER     NOT NULL,
  enabled         BOOLEAN     NOT NULL DEFAULT TRUE,
  CHECK (migration_key = migration_id || ':' || direction),
  UNIQUE (direction, step_order)
);

-- ---------------------------------------------------------------------------
-- 2. Applied state. Written inside the same transaction as the migration.
--    Therefore a rolled-back migration leaves no APPLIED row.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.gcos_migration_applied (
  migration_id       TEXT        PRIMARY KEY,
  direction          TEXT        NOT NULL CHECK (direction IN ('UP','DOWN')),
  file_rel           TEXT        NOT NULL,
  file_sha256        CHAR(64)    NOT NULL CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  applied_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  transaction_result TEXT        NOT NULL DEFAULT 'COMMITTED'
                                 CHECK (transaction_result = 'COMMITTED'),
  recorded_by        TEXT        NOT NULL DEFAULT session_user,
  evidence_ref       TEXT
);

-- ---------------------------------------------------------------------------
-- 3. Attempt audit. Written by the external harness so that rolled-back
--    transactions and UNKNOWN outcomes remain visible.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.gcos_migration_attempt (
  attempt_id               BIGSERIAL   PRIMARY KEY,
  migration_id             TEXT        NOT NULL,
  direction                TEXT        NOT NULL CHECK (direction IN ('UP','DOWN')),
  file_sha256              CHAR(64)    NOT NULL CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  attempt_status           TEXT        NOT NULL DEFAULT 'ATTEMPTING'
                                       CHECK (attempt_status IN
                                         ('ATTEMPTING','SUCCEEDED','FAILED','UNKNOWN')),
  transaction_result       TEXT        NOT NULL DEFAULT 'UNKNOWN'
                                       CHECK (transaction_result IN
                                         ('UNKNOWN','COMMITTED','ROLLED_BACK')),
  started_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at              TIMESTAMPTZ,
  sqlstate                 TEXT,
  error_message            TEXT,
  evidence_ref             TEXT,
  operator                 TEXT        NOT NULL DEFAULT session_user,
  resolved_by              TEXT,
  resolved_at              TIMESTAMPTZ,
  resolution_evidence_ref  TEXT
);

CREATE INDEX IF NOT EXISTS gcos_migration_attempt_lookup_idx
  ON public.gcos_migration_attempt (migration_id, direction, attempt_id DESC);

-- ---------------------------------------------------------------------------
-- 4. Helpers. All are INVOKER rights; PUBLIC EXECUTE is revoked.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_migration_assert_no_unknown_attempt(
  p_migration_id TEXT,
  p_direction    TEXT
) RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM public.gcos_migration_attempt a
     WHERE a.migration_id = p_migration_id
       AND a.direction = p_direction
       AND a.attempt_status = 'UNKNOWN'
  ) THEN
    RAISE EXCEPTION 'MIGRATION_OUTCOME_UNKNOWN: %/% has an unresolved UNKNOWN attempt',
      p_migration_id, p_direction
      USING ERRCODE = '55000';
  END IF;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_migration_assert_no_unknown_attempt(TEXT,TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.gcos_migration_validate_registry(
  p_migration_id TEXT,
  p_direction    TEXT,
  p_file_sha256  TEXT
) RETURNS TEXT
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  v_expected_sha  CHAR(64);
  v_file_rel      TEXT;
BEGIN
  IF p_file_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'MIGRATION_SHA_INVALID: %/% supplied SHA-256 is not lowercase hex(64)',
      p_migration_id, p_direction
      USING ERRCODE = '55000';
  END IF;

  SELECT r.expected_sha256, r.file_rel
    INTO v_expected_sha, v_file_rel
    FROM public.gcos_migration_sha_registry r
   WHERE r.migration_key = p_migration_id || ':' || p_direction
     AND r.enabled;

  IF v_expected_sha IS NULL THEN
    RAISE EXCEPTION 'MIGRATION_NOT_REGISTERED: %/% is not in the enabled SHA registry',
      p_migration_id, p_direction
      USING ERRCODE = '55000';
  END IF;

  IF v_expected_sha <> p_file_sha256 THEN
    RAISE EXCEPTION 'MIGRATION_SHA_MISMATCH: %/% expected %, got %',
      p_migration_id, p_direction, v_expected_sha, p_file_sha256
      USING ERRCODE = '55000';
  END IF;

  RETURN v_file_rel;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_migration_validate_registry(TEXT,TEXT,TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.gcos_migration_assert_allowed(
  p_migration_id TEXT,
  p_direction    TEXT,
  p_file_sha256  TEXT
) RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  v_file_rel       TEXT;
  v_applied_sha    CHAR(64);
  v_open_attempt   BIGINT;
BEGIN
  v_file_rel := public.gcos_migration_validate_registry(
    p_migration_id, p_direction, p_file_sha256);

  PERFORM public.gcos_migration_assert_no_unknown_attempt(p_migration_id, p_direction);

  SELECT a.file_sha256
    INTO v_applied_sha
    FROM public.gcos_migration_applied a
   WHERE a.migration_id = p_migration_id;

  IF FOUND THEN
    IF v_applied_sha <> p_file_sha256 THEN
      RAISE EXCEPTION 'MIGRATION_SHA_MISMATCH: % already applied with SHA %, cannot treat % as executed',
        p_migration_id, v_applied_sha, p_file_sha256
        USING ERRCODE = '55000';
    END IF;
    RAISE EXCEPTION 'MIGRATION_ALREADY_APPLIED: % is already applied; replay is forbidden',
      p_migration_id
      USING ERRCODE = '55000';
  END IF;

  -- 0009/0010 replay and ordering gate.
  IF p_migration_id = '0009_platform_owner_lifecycle' AND p_direction = 'UP'
     AND EXISTS (
       SELECT 1
         FROM public.gcos_migration_applied a
        WHERE a.migration_id = '0010_platform_owner_audit_identity'
          AND a.direction = 'UP'
     ) THEN
    RAISE EXCEPTION 'MIGRATION_REPLAY_FORBIDDEN_AFTER_0010: 0009 cannot be replayed after 0010'
      USING ERRCODE = '55000';
  END IF;

  IF p_migration_id = '0010_platform_owner_audit_identity' AND p_direction = 'UP'
     AND NOT EXISTS (
       SELECT 1
         FROM public.gcos_migration_applied a
        WHERE a.migration_id = '0009_platform_owner_lifecycle'
          AND a.direction = 'UP'
     ) THEN
    RAISE EXCEPTION 'MIGRATION_PRECONDITION_FAILED: 0010 requires 0009 UP to be applied first'
      USING ERRCODE = '55000';
  END IF;

  SELECT a.attempt_id
    INTO v_open_attempt
    FROM public.gcos_migration_attempt a
   WHERE a.migration_id = p_migration_id
     AND a.direction = p_direction
     AND a.file_sha256 = p_file_sha256
     AND a.attempt_status = 'ATTEMPTING'
   ORDER BY a.attempt_id DESC
   LIMIT 1;

  IF v_open_attempt IS NULL THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_NOT_REGISTERED: %/% has no open external attempt',
      p_migration_id, p_direction
      USING ERRCODE = '55000';
  END IF;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_migration_assert_allowed(TEXT,TEXT,TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.gcos_migration_attempt_begin(
  p_migration_id TEXT,
  p_direction    TEXT,
  p_file_sha256  TEXT,
  p_evidence_ref TEXT DEFAULT NULL
) RETURNS BIGINT
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  v_file_rel      TEXT;
  v_applied_sha   CHAR(64);
  v_attempt_id    BIGINT;
BEGIN
  v_file_rel := public.gcos_migration_validate_registry(
    p_migration_id, p_direction, p_file_sha256);

  PERFORM public.gcos_migration_assert_no_unknown_attempt(p_migration_id, p_direction);

  SELECT a.file_sha256
    INTO v_applied_sha
    FROM public.gcos_migration_applied a
   WHERE a.migration_id = p_migration_id;

  IF FOUND THEN
    IF v_applied_sha <> p_file_sha256 THEN
      RAISE EXCEPTION 'MIGRATION_SHA_MISMATCH: % already applied with SHA %, cannot treat % as executed',
        p_migration_id, v_applied_sha, p_file_sha256
        USING ERRCODE = '55000';
    END IF;
    RAISE EXCEPTION 'MIGRATION_ALREADY_APPLIED: % is already applied; replay is forbidden',
      p_migration_id
      USING ERRCODE = '55000';
  END IF;

  IF p_migration_id = '0009_platform_owner_lifecycle' AND p_direction = 'UP'
     AND EXISTS (
       SELECT 1
         FROM public.gcos_migration_applied a
        WHERE a.migration_id = '0010_platform_owner_audit_identity'
          AND a.direction = 'UP'
     ) THEN
    RAISE EXCEPTION 'MIGRATION_REPLAY_FORBIDDEN_AFTER_0010: 0009 cannot be replayed after 0010'
      USING ERRCODE = '55000';
  END IF;

  IF p_migration_id = '0010_platform_owner_audit_identity' AND p_direction = 'UP'
     AND NOT EXISTS (
       SELECT 1
         FROM public.gcos_migration_applied a
        WHERE a.migration_id = '0009_platform_owner_lifecycle'
          AND a.direction = 'UP'
     ) THEN
    RAISE EXCEPTION 'MIGRATION_PRECONDITION_FAILED: 0010 requires 0009 UP to be applied first'
      USING ERRCODE = '55000';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.gcos_migration_attempt a
     WHERE a.migration_id = p_migration_id
       AND a.direction = p_direction
       AND a.attempt_status = 'ATTEMPTING'
  ) THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_ALREADY_OPEN: %/% already has an ATTEMPTING record',
      p_migration_id, p_direction
      USING ERRCODE = '55000';
  END IF;

  INSERT INTO public.gcos_migration_attempt
    (migration_id, direction, file_sha256, attempt_status,
     transaction_result, evidence_ref, operator)
  VALUES
    (p_migration_id, p_direction, p_file_sha256, 'ATTEMPTING',
     'UNKNOWN', p_evidence_ref, session_user)
  RETURNING attempt_id INTO v_attempt_id;

  RETURN v_attempt_id;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_migration_attempt_begin(TEXT,TEXT,TEXT,TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.gcos_migration_mark_applied(
  p_migration_id TEXT,
  p_direction    TEXT,
  p_file_sha256  TEXT,
  p_evidence_ref TEXT DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  v_file_rel TEXT;
BEGIN
  PERFORM public.gcos_migration_assert_allowed(
    p_migration_id, p_direction, p_file_sha256);

  SELECT r.file_rel
    INTO v_file_rel
    FROM public.gcos_migration_sha_registry r
   WHERE r.migration_key = p_migration_id || ':' || p_direction;

  INSERT INTO public.gcos_migration_applied
    (migration_id, direction, file_rel, file_sha256,
     applied_at, transaction_result, recorded_by, evidence_ref)
  VALUES
    (p_migration_id, p_direction, v_file_rel, p_file_sha256,
     now(), 'COMMITTED', session_user, p_evidence_ref);
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_migration_mark_applied(TEXT,TEXT,TEXT,TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.gcos_migration_attempt_finish(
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
  v_attempt        public.gcos_migration_attempt%ROWTYPE;
  v_new_status     TEXT;
  v_new_txn_result TEXT;
BEGIN
  IF p_outcome NOT IN ('SUCCEEDED','FAILED','UNKNOWN') THEN
    RAISE EXCEPTION 'MIGRATION_OUTCOME_INVALID: outcome must be SUCCEEDED, FAILED or UNKNOWN'
      USING ERRCODE = '55000';
  END IF;

  SELECT * INTO v_attempt
    FROM public.gcos_migration_attempt
   WHERE attempt_id = p_attempt_id
     AND attempt_status IN ('ATTEMPTING','UNKNOWN')
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_NOT_OPEN: attempt % is absent or already terminal', p_attempt_id
      USING ERRCODE = '55000';
  END IF;

  IF p_outcome = 'SUCCEEDED' THEN
    IF NOT EXISTS (
      SELECT 1
        FROM public.gcos_migration_applied a
       WHERE a.migration_id = v_attempt.migration_id
         AND a.direction = v_attempt.direction
         AND a.file_sha256 = v_attempt.file_sha256
    ) THEN
      RAISE EXCEPTION 'MIGRATION_OUTCOME_INCONSISTENT: attempt % reports success but no APPLIED row exists',
        p_attempt_id
        USING ERRCODE = '55000';
    END IF;
    v_new_status := 'SUCCEEDED';
    v_new_txn_result := 'COMMITTED';
  ELSIF p_outcome = 'FAILED' THEN
    IF EXISTS (
      SELECT 1
        FROM public.gcos_migration_applied a
       WHERE a.migration_id = v_attempt.migration_id
         AND a.direction = v_attempt.direction
         AND a.file_sha256 = v_attempt.file_sha256
    ) THEN
      RAISE EXCEPTION 'MIGRATION_OUTCOME_INCONSISTENT: attempt % reports failure but an APPLIED row exists',
        p_attempt_id
        USING ERRCODE = '55000';
    END IF;
    v_new_status := 'FAILED';
    v_new_txn_result := 'ROLLED_BACK';
  ELSE
    v_new_status := 'UNKNOWN';
    v_new_txn_result := 'UNKNOWN';
  END IF;

  UPDATE public.gcos_migration_attempt a
     SET attempt_status = v_new_status,
         transaction_result = v_new_txn_result,
         finished_at = CASE WHEN p_outcome = 'UNKNOWN' THEN NULL ELSE now() END,
         sqlstate = p_sqlstate,
         error_message = p_error_message,
         evidence_ref = COALESCE(p_evidence_ref, a.evidence_ref)
   WHERE a.attempt_id = p_attempt_id;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_migration_attempt_finish(BIGINT,TEXT,TEXT,TEXT,TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.gcos_migration_attempt_resolve(
  p_attempt_id          BIGINT,
  p_resolved_status     TEXT,
  p_resolution_evidence TEXT
) RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  v_attempt        public.gcos_migration_attempt%ROWTYPE;
  v_new_txn_result TEXT;
BEGIN
  IF p_resolved_status NOT IN ('SUCCEEDED','FAILED') THEN
    RAISE EXCEPTION 'MIGRATION_RESOLUTION_INVALID: resolved status must be SUCCEEDED or FAILED'
      USING ERRCODE = '55000';
  END IF;

  IF p_resolution_evidence IS NULL OR length(btrim(p_resolution_evidence)) = 0 THEN
    RAISE EXCEPTION 'MIGRATION_RESOLUTION_EVIDENCE_REQUIRED: founder-authorized evidence reference is mandatory'
      USING ERRCODE = '55000';
  END IF;

  SELECT * INTO v_attempt
    FROM public.gcos_migration_attempt
   WHERE attempt_id = p_attempt_id
     AND attempt_status = 'UNKNOWN'
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MIGRATION_ATTEMPT_NOT_UNKNOWN: attempt % is absent or not UNKNOWN', p_attempt_id
      USING ERRCODE = '55000';
  END IF;

  IF p_resolved_status = 'SUCCEEDED' THEN
    IF NOT EXISTS (
      SELECT 1
        FROM public.gcos_migration_applied a
       WHERE a.migration_id = v_attempt.migration_id
         AND a.direction = v_attempt.direction
         AND a.file_sha256 = v_attempt.file_sha256
    ) THEN
      RAISE EXCEPTION 'MIGRATION_RESOLUTION_INCONSISTENT: no APPLIED row supports SUCCEEDED resolution'
        USING ERRCODE = '55000';
    END IF;
    v_new_txn_result := 'COMMITTED';
  ELSE
    IF EXISTS (
      SELECT 1
        FROM public.gcos_migration_applied a
       WHERE a.migration_id = v_attempt.migration_id
         AND a.direction = v_attempt.direction
         AND a.file_sha256 = v_attempt.file_sha256
    ) THEN
      RAISE EXCEPTION 'MIGRATION_RESOLUTION_INCONSISTENT: APPLIED row exists; cannot resolve as FAILED'
        USING ERRCODE = '55000';
    END IF;
    v_new_txn_result := 'ROLLED_BACK';
  END IF;

  UPDATE public.gcos_migration_attempt a
     SET attempt_status = p_resolved_status,
         transaction_result = v_new_txn_result,
         finished_at = now(),
         resolved_by = session_user,
         resolved_at = now(),
         resolution_evidence_ref = p_resolution_evidence
   WHERE a.attempt_id = p_attempt_id;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_migration_attempt_resolve(BIGINT,TEXT,TEXT) FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- 5. Registry seeding. Conflicting SHA values are fail-closed.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_migration_registry_seed() RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $seed$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT *
      FROM (VALUES
        ('0001_auth_tenant:DOWN', '0001_auth_tenant', 'DOWN', 'infrastructure/db/0001_auth_tenant.down.sql', '66a16bb0e6f2f2aa713ffeff9f6f828c05596222cde77255ca97de871165cab2', 999),
        ('0001_auth_tenant:UP', '0001_auth_tenant', 'UP', 'infrastructure/db/0001_auth_tenant.sql', 'fd4dbfb266618d08f238768fd93e2a5a3085a9daccd44870766d54763ddaa87d', 1),
        ('0002_store:DOWN', '0002_store', 'DOWN', 'infrastructure/db/0002_store.down.sql', 'd5aebc5ad1d657ab66afa85413b37ab39fbab39bdcbcc51c7cfc84f4b3625498', 998),
        ('0002_store:UP', '0002_store', 'UP', 'infrastructure/db/0002_store.sql', '2994cefbdca18b46d3ce67832467650b0477e8c88ec9cb9fa603bb67a30513fa', 2),
        ('0003_file_object:DOWN', '0003_file_object', 'DOWN', 'infrastructure/db/0003_file_object.down.sql', '92789014b13e5c62fb4a7995d6f96cdcaff9a62a47a12b252bc597c913bd483f', 997),
        ('0003_file_object:UP', '0003_file_object', 'UP', 'infrastructure/db/0003_file_object.sql', '23a787ba88f583462a000dcafffd73ba23ee346ffd2258eebecd2e9c2195d3e4', 3),
        ('0004_product:DOWN', '0004_product', 'DOWN', 'infrastructure/db/0004_product.down.sql', '0b109ff7236116ac1c7e409293a7c05d8de15ff301402e4c2cf2013bcd176a2f', 996),
        ('0004_product:UP', '0004_product', 'UP', 'infrastructure/db/0004_product.sql', '2596fa964faf4b0fb5edcd04f336cf8ed51b5c6371d9c956343032578e4f88b9', 4),
        ('0005_file_scan_security:DOWN', '0005_file_scan_security', 'DOWN', 'infrastructure/db/0005_file_scan_security.down.sql', '9263cd42a69347db774dfd248a0c759c31ac34ba317a616c425fb279a635adb9', 995),
        ('0005_file_scan_security:UP', '0005_file_scan_security', 'UP', 'infrastructure/db/0005_file_scan_security.sql', 'b0efde0d4096140202e0b2422e87217f592e142fec4adf91d3f358d481b74a87', 5),
        ('0006_orders_delivery:DOWN', '0006_orders_delivery', 'DOWN', 'infrastructure/db/0006_orders_delivery.down.sql', 'f69d6f4ffed0db7760575ce27e695c4af8db9b9e4bbb8506e997c019fb60e01b', 994),
        ('0006_orders_delivery:UP', '0006_orders_delivery', 'UP', 'infrastructure/db/0006_orders_delivery.sql', '365d2cd457651b010144b277386de813ffd3dc17ea54107fbb98783a7f9b8627', 6),
        ('0007_platform_admin:DOWN', '0007_platform_admin', 'DOWN', 'infrastructure/db/0007_platform_admin.down.sql', 'b429ab36f896f135c767db363fd930ec658878ca451d5ee4d9a0c1d3f0b54a8a', 993),
        ('0007_platform_admin:UP', '0007_platform_admin', 'UP', 'infrastructure/db/0007_platform_admin.sql', '75a1453a8e9aea157db1ce5775fecd5e5f7b7a99e71a03da1bdee36e059b1cb7', 7),
        ('0008_platform_owner_uniqueness:DOWN', '0008_platform_owner_uniqueness', 'DOWN', 'infrastructure/db/0008_platform_owner_uniqueness.down.sql', 'c57fe146fd920981aa76cd8c804cdc99acde5489c49999d5a45122877e32cb35', 992),
        ('0008_platform_owner_uniqueness:UP', '0008_platform_owner_uniqueness', 'UP', 'infrastructure/db/0008_platform_owner_uniqueness.sql', 'd9c9cb2e04bb38c0ad444811486764077257195dbe42929e11b5c1b60abfbd3c', 8),
        ('0009_platform_owner_lifecycle:DOWN', '0009_platform_owner_lifecycle', 'DOWN', 'infrastructure/db/0009_platform_owner_lifecycle.down.sql', 'd42225d93c939fa92b6c3530b04427f00ec664f76037f56dbde36aec37b9eb4e', 991),
        ('0009_platform_owner_lifecycle:UP', '0009_platform_owner_lifecycle', 'UP', 'infrastructure/db/0009_platform_owner_lifecycle.sql', 'e2a6ef128204c5c8f56d00c06e8643d72a1ecee5a746067d8735c1e7158b4bc0', 9),
        ('0010_platform_owner_audit_identity:DOWN', '0010_platform_owner_audit_identity', 'DOWN', 'infrastructure/db/0010_platform_owner_audit_identity.down.sql', '3e52329b74deae842161b1bd3e000266386b270ed772f0e82baa1d7e3e2a60c9', 990),
        ('0010_platform_owner_audit_identity:UP', '0010_platform_owner_audit_identity', 'UP', 'infrastructure/db/0010_platform_owner_audit_identity.sql', 'b6f19c05a0fa9ce7d2dcf0f452ba971945a8499045860fc5d971c617363a4e94', 10),
        ('0011_website_builder:DOWN', '0011_website_builder', 'DOWN', 'infrastructure/db/0011_website_builder.down.sql', '25e944d7cb42fb4b40cee1f57bfee4a115789d628785c3322e8257f49c18ce3c', 989),
        ('0011_website_builder:UP', '0011_website_builder', 'UP', 'infrastructure/db/0011_website_builder.sql', 'fd61bcbdbc18ead55020ab8b138b2903cb347d6b1e4bda97e52d012f3ce0404d', 11),
        ('0012_website_public_index_acl:DOWN', '0012_website_public_index_acl', 'DOWN', 'infrastructure/db/0012_website_public_index_acl.down.sql', 'a099b2d237982a388d60f1ade97c02bfea8f99274332a58873eb1a0c9f702069', 988),
        ('0012_website_public_index_acl:UP', '0012_website_public_index_acl', 'UP', 'infrastructure/db/0012_website_public_index_acl.sql', '4d650c99122e12cf93d68b5980f55e90bf8ded4344a3fb09f7588b9ff29e8e51', 12),
        ('0013_quote_access_write.patch:DOWN', '0013_quote_access_write.patch', 'DOWN', 'infrastructure/db/0013_quote_access_write.patch.down.sql', 'a45f498a5eecee3d628367ad6396421f094b1976550d5204a4727112484c2334', 986),
        ('0013_quote_access_write.patch:UP', '0013_quote_access_write.patch', 'UP', 'infrastructure/db/0013_quote_access_write.patch.sql', '08f2669ee6204d9140942a4bd21c37f898fe8dd089b4ff66d4a0b95c85b8c5e4', 14),
        ('0013_quote_fee:DOWN', '0013_quote_fee', 'DOWN', 'infrastructure/db/0013_quote_fee.down.sql', '0c8c073e11f14b363a2d94b9344bbd015ae08e31d0c75fb9d7727a7e1ef9cdb0', 987),
        ('0013_quote_fee:UP', '0013_quote_fee', 'UP', 'infrastructure/db/0013_quote_fee.sql', 'a7ef1228d135921c3e29a0c80943c4cccb227e9e21471b978cef46f87adcc0bb', 13),
        ('0014a_cart_guard_fix:UP', '0014a_cart_guard_fix', 'UP', 'infrastructure/db/0014a_cart_guard_fix.sql', 'adf51a9315632572a972bc9117f046600fa8ec76905522a17c694d9c597bafed', 15),
        ('0014a_cart_guard_fix:DOWN', '0014a_cart_guard_fix', 'DOWN', 'infrastructure/db/0014a_cart_guard_fix.down.sql', '101d71f3e476ed7561280288ff877b170ed1057c9a7a823a014b9c45e71b8107', 985),
        ('0014_cart:DOWN', '0014_cart', 'DOWN', 'infrastructure/db/0014_cart.down.sql', '16265935cceb37adb82d094e03623a95bd8c01ba8a5ba09f5ff39b518871f6e4', 984),
        ('0014_cart:UP', '0014_cart', 'UP', 'infrastructure/db/0014_cart.sql', '5c8291cb0306d136f3ed08c6e4f344edf120cf3309663e13a487b0b4732bcf97', 16),
        ('0015_security_definer_owner_hardening:DOWN', '0015_security_definer_owner_hardening', 'DOWN', 'infrastructure/db/0015_security_definer_owner_hardening.down.sql', '0f6f07ac9bb429491ce9814ea3ccb5eed23434358c10b54789cba9da18920699', 983),
        ('0015_security_definer_owner_hardening:UP', '0015_security_definer_owner_hardening', 'UP', 'infrastructure/db/0015_security_definer_owner_hardening.sql', '9ee0c37a776ed9eb1c6dc623adb2ac185cc8f131046d89a57a8574e7d1c1e6e7', 17)
      ) AS v(migration_key, migration_id, direction, file_rel, expected_sha256, step_order)
  LOOP
    -- The real guard: r is the seed row; compare against stored registry row.
    IF EXISTS (
      SELECT 1
        FROM public.gcos_migration_sha_registry s
       WHERE s.migration_key = r.migration_key
         AND s.expected_sha256 <> r.expected_sha256
    ) THEN
      RAISE EXCEPTION 'MIGRATION_REGISTRY_SHA_CONFLICT: % already registered with a different SHA-256',
        r.migration_key
        USING ERRCODE = '55000';
    END IF;

    INSERT INTO public.gcos_migration_sha_registry
      (migration_key, migration_id, direction, file_rel, expected_sha256, step_order, enabled)
    VALUES
      (r.migration_key, r.migration_id, r.direction, r.file_rel, r.expected_sha256, r.step_order, TRUE)
    ON CONFLICT (migration_key) DO NOTHING;
  END LOOP;
END
$seed$;

REVOKE ALL ON FUNCTION public.gcos_migration_registry_seed() FROM PUBLIC;

SELECT public.gcos_migration_registry_seed();

COMMIT;
