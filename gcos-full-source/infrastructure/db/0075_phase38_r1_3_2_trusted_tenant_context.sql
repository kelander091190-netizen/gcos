-- GCOS Phase38 R1.3.2 - trusted tenant context via server-signed assertion (Up).
--
-- Fixes the P1 finding of R1.3.1: 0074 SECURITY DEFINER confirm/release trusted
-- the raw, caller-writable GUC `app.tenant_id` as tenant identity. Under the
-- shared `gcos_app` login, any SQL the merchant can issue can call
--   set_config('app.tenant_id', '<other tenant>', true)
-- and pass a matching p_tenant_id, defeating the equality check.
--
-- This migration does NOT modify frozen 0072/0073/0074 files. It CREATE OR
-- REPLACEs their quota function bodies, keeping the exact same signatures, and
-- adds a cryptographic identity boundary:
--   * a NOLOGIN/NOSUPERUSER/NOBYPASSRLS owner,
--   * a server-side HMAC secret readable only by that owner,
--   * a SECURITY DEFINER verifier with fixed search_path,
--   * quota confirm/release/release_by_key/meter_and_confirm require a valid
--     signed assertion for gcos_app callers (platform/admin keep the whitelist).
--
-- Token format:  v1|<tenant>|<user>|<expiry_ms>|<nonce>.<hex_hmac_sha256>
-- HMAC input:    the payload string "v1|<tenant>|<user>|<expiry_ms>|<nonce>"
-- HMAC key:      32-byte secret installed from psql variable
--                :'tenant_assertion_secret' (hex). The same value is supplied
--                to the trusted application tier via GCOS_TENANT_ASSERTION_SECRET.
--
-- The GUC `app.tenant_assertion` is only a TRANSPORT. It is never trusted as
-- identity by itself: the verifier ignores any value that is not correctly
-- signed with the server secret. gcos_app can rewrite the GUC but cannot forge
-- a valid HMAC whose key it cannot read.
--
-- Scope: ISOLATED PG16 scratch databases only. NOT a production migration, NOT
-- registered in the authoritative frozen ledger. Paired with a Down file.

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. Preconditions - fail closed.
-- ---------------------------------------------------------------------------
DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_app') THEN
    RAISE EXCEPTION 'R1_3_2_0075_PRECONDITION_FAILED: gcos_app missing' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_quota_definer_owner') THEN
    RAISE EXCEPTION 'R1_3_2_0075_PRECONDITION_FAILED: apply 0073 first' USING ERRCODE = '55000';
  END IF;
  IF to_regprocedure('public.gcos_quota_confirm(character,character)') IS NULL
     OR to_regprocedure('public.gcos_quota_release(character,character)') IS NULL THEN
    RAISE EXCEPTION 'R1_3_2_0075_PRECONDITION_FAILED: apply 0074 first' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pgcrypto') THEN
    RAISE EXCEPTION 'R1_3_2_0075_PRECONDITION_FAILED: pgcrypto unavailable' USING ERRCODE = '55000';
  END IF;
END
$pre$;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Dedicated non-privileged owner.
-- ---------------------------------------------------------------------------
DO $role$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_tenant_assert_owner') THEN
    CREATE ROLE gcos_tenant_assert_owner NOLOGIN NOSUPERUSER NOBYPASSRLS
      NOCREATEDB NOCREATEROLE NOREPLICATION;
  ELSE
    ALTER ROLE gcos_tenant_assert_owner NOLOGIN NOSUPERUSER NOBYPASSRLS
      NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
END
$role$;
GRANT USAGE ON SCHEMA public TO gcos_tenant_assert_owner;

-- ---------------------------------------------------------------------------
-- 2. Server-side HMAC secret. No application role can read it.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.gcos_tenant_assert_secret (
  singleton BOOLEAN PRIMARY KEY DEFAULT true CHECK (singleton),
  secret    BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
REVOKE ALL ON TABLE public.gcos_tenant_assert_secret FROM PUBLIC, gcos_app, gcos_platform_app, gcos_test_app;
ALTER TABLE public.gcos_tenant_assert_secret OWNER TO gcos_tenant_assert_owner;

-- Idempotent install: only insert when empty; never overwrite an existing key.
-- psql :'variable' interpolation works only outside dollar-quoted DO bodies,
-- so this is a plain INSERT ... WHERE NOT EXISTS.
INSERT INTO public.gcos_tenant_assert_secret(singleton, secret)
SELECT true, decode(:'tenant_assertion_secret', 'hex')
WHERE NOT EXISTS (SELECT 1 FROM public.gcos_tenant_assert_secret);

-- ---------------------------------------------------------------------------
-- 3. SECURITY DEFINER verifier.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_tenant_assert_valid(
  p_assertion TEXT,
  p_tenant_id CHAR(26),
  p_user_id   TEXT DEFAULT NULL
) RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
DECLARE
  v_dot       INTEGER;
  v_payload   TEXT;
  v_sig       TEXT;
  v_expected  TEXT;
  v_parts     TEXT[];
  v_version   TEXT;
  v_tenant    TEXT;
  v_user      TEXT;
  v_expiry    TEXT;
  v_nonce     TEXT;
  v_secret    BYTEA;
  v_diff      INTEGER := 0;
  v_i         INTEGER;
  v_len_a     INTEGER;
  v_len_b     INTEGER;
BEGIN
  -- Missing / malformed token: fail closed, never raise.
  IF p_assertion IS NULL OR length(p_assertion) < 40 OR length(p_assertion) > 4096 THEN
    RETURN false;
  END IF;
  v_dot := strpos(p_assertion, '.');
  IF v_dot < 10 OR v_dot >= length(p_assertion) THEN
    RETURN false;
  END IF;
  v_payload := substr(p_assertion, 1, v_dot - 1);
  v_sig     := substr(p_assertion, v_dot + 1);

  v_parts := string_to_array(v_payload, '|');
  IF array_length(v_parts, 1) IS DISTINCT FROM 5 THEN
    RETURN false;
  END IF;
  v_version := v_parts[1];
  v_tenant  := v_parts[2];
  v_user    := v_parts[3];
  v_expiry  := v_parts[4];
  v_nonce   := v_parts[5];

  IF v_version <> 'v1' THEN
    RETURN false;
  END IF;
  IF v_tenant IS NULL OR v_tenant !~* '^[0-9A-HJKMNP-TV-Z]{26}$' THEN
    RETURN false;
  END IF;
  IF v_tenant IS DISTINCT FROM p_tenant_id::text THEN
    RETURN false;
  END IF;
  IF p_user_id IS NOT NULL AND p_user_id <> '' AND v_user IS DISTINCT FROM p_user_id THEN
    RETURN false;
  END IF;
  IF v_user <> '' AND v_user !~* '^[0-9A-HJKMNP-TV-Z]{26}$' THEN
    RETURN false;
  END IF;
  IF v_expiry IS NULL OR v_expiry !~ '^[0-9]{13}$' THEN
    RETURN false;
  END IF;
  IF v_nonce IS NULL OR length(v_nonce) < 8 THEN
    RETURN false;
  END IF;
  -- Expired credential -> reject.
  IF v_expiry::BIGINT <= (extract(epoch FROM now())::BIGINT * 1000) THEN
    RETURN false;
  END IF;

  SELECT s.secret INTO v_secret FROM public.gcos_tenant_assert_secret s WHERE s.singleton;
  IF v_secret IS NULL OR octet_length(v_secret) <> 32 THEN
    RETURN false;
  END IF;

  v_expected := encode(hmac(v_payload::bytea, v_secret, 'sha256'), 'hex');

  -- Constant-time comparison over the full hex digest length.
  v_len_a := length(v_expected);
  v_len_b := length(v_sig);
  v_diff := v_len_a # v_len_b;
  FOR v_i IN 1..greatest(v_len_a, v_len_b) LOOP
    v_diff := v_diff # (ascii(substr(v_expected, v_i, 1)) # ascii(substr(v_sig, v_i, 1)));
  END LOOP;
  IF v_diff <> 0 THEN
    RETURN false;
  END IF;

  RETURN true;
END
$fn$;
ALTER FUNCTION public.gcos_tenant_assert_valid(TEXT, CHAR(26), TEXT)
  OWNER TO gcos_tenant_assert_owner;
REVOKE ALL ON FUNCTION public.gcos_tenant_assert_valid(TEXT, CHAR(26), TEXT) FROM PUBLIC, gcos_app, gcos_platform_app, gcos_test_app;
GRANT EXECUTE ON FUNCTION public.gcos_tenant_assert_valid(TEXT, CHAR(26), TEXT)
  TO gcos_tenant_assert_owner, gcos_quota_definer_owner;

-- ---------------------------------------------------------------------------
-- 4a. Gate helper used by definer-owned quota functions.
--     Raises SQLSTATE 42501 with a code-bearing message on failure.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_r1_3_2_require_tenant_assertion(
  p_tenant_id CHAR(26),
  p_user_id   TEXT
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
BEGIN
  IF NOT public.gcos_tenant_assert_valid(
       NULLIF(current_setting('app.tenant_assertion', true), ''),
       p_tenant_id,
       NULLIF(p_user_id, '')
     ) THEN
    RAISE EXCEPTION 'QUOTA_TENANT_ASSERTION_INVALID'
      USING ERRCODE = '42501',
            DETAIL = 'missing, expired, mismatched or forged tenant assertion';
  END IF;
END
$fn$;
ALTER FUNCTION public.gcos_r1_3_2_require_tenant_assertion(CHAR(26), TEXT)
  OWNER TO gcos_quota_definer_owner;
REVOKE ALL ON FUNCTION public.gcos_r1_3_2_require_tenant_assertion(CHAR(26), TEXT)
  FROM PUBLIC, gcos_app, gcos_platform_app, gcos_test_app;
GRANT EXECUTE ON FUNCTION public.gcos_r1_3_2_require_tenant_assertion(CHAR(26), TEXT)
  TO gcos_quota_definer_owner;

-- ---------------------------------------------------------------------------
-- 4b. Replace confirm body (signature unchanged). Keep platform whitelist.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_quota_confirm(
  p_tenant_id      CHAR(26),
  p_reservation_id CHAR(26)
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
DECLARE
  v_state   TEXT;
  v_updated INTEGER;
BEGIN
  IF session_user = 'gcos_app'::name THEN
    PERFORM public.gcos_r1_3_2_require_tenant_assertion(
      p_tenant_id, NULLIF(current_setting('app.user_id', true), ''));
  ELSIF session_user NOT IN (
    'gcos_platform_app'::name, 'migadmin'::name, 'gcos_quota_definer_owner'::name
  ) THEN
    RAISE EXCEPTION 'QUOTA_CONFIRM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  SELECT state INTO v_state
    FROM public.quota_reservation
   WHERE tenant_id = p_tenant_id AND id = p_reservation_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'NOT_FOUND');
  END IF;
  IF v_state = 'CONFIRMED' THEN
    RETURN jsonb_build_object('ok', TRUE, 'code', 'ALREADY_CONFIRMED');
  END IF;
  IF v_state <> 'RESERVED' THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'INVALID_STATE', 'state', v_state);
  END IF;

  UPDATE public.quota_reservation
     SET state = 'CONFIRMED', decided_at = now()
   WHERE tenant_id = p_tenant_id AND id = p_reservation_id AND state = 'RESERVED';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'CONFIRM_RACE_LOST');
  END IF;
  RETURN jsonb_build_object('ok', TRUE, 'code', 'CONFIRMED');
END
$fn$;
ALTER FUNCTION public.gcos_quota_confirm(CHAR(26), CHAR(26)) OWNER TO gcos_quota_definer_owner;

-- ---------------------------------------------------------------------------
-- 4c. Replace release body (signature unchanged).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_quota_release(
  p_tenant_id      CHAR(26),
  p_reservation_id CHAR(26)
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
DECLARE
  v_state   TEXT;
  v_updated INTEGER;
BEGIN
  IF session_user = 'gcos_app'::name THEN
    PERFORM public.gcos_r1_3_2_require_tenant_assertion(
      p_tenant_id, NULLIF(current_setting('app.user_id', true), ''));
  ELSIF session_user NOT IN (
    'gcos_platform_app'::name, 'migadmin'::name, 'gcos_quota_definer_owner'::name
  ) THEN
    RAISE EXCEPTION 'QUOTA_RELEASE_FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  SELECT state INTO v_state
    FROM public.quota_reservation
   WHERE tenant_id = p_tenant_id AND id = p_reservation_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'NOT_FOUND');
  END IF;
  IF v_state = 'RELEASED' THEN
    RETURN jsonb_build_object('ok', TRUE, 'code', 'ALREADY_RELEASED');
  END IF;
  IF v_state <> 'RESERVED' THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'INVALID_STATE', 'state', v_state);
  END IF;

  UPDATE public.quota_reservation
     SET state = 'RELEASED', decided_at = now()
   WHERE tenant_id = p_tenant_id AND id = p_reservation_id AND state = 'RESERVED';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'RELEASE_RACE_LOST');
  END IF;
  RETURN jsonb_build_object('ok', TRUE, 'code', 'RELEASED');
END
$fn$;
ALTER FUNCTION public.gcos_quota_release(CHAR(26), CHAR(26)) OWNER TO gcos_quota_definer_owner;

-- ---------------------------------------------------------------------------
-- 4d. Replace release_by_key body (signature unchanged).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_quota_release_by_key(
  p_tenant_id       CHAR(26),
  p_idempotency_key TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
DECLARE
  v_res       public.quota_reservation%ROWTYPE;
  v_updated   INTEGER;
  v_key_metric TEXT;
  v_key_ref    TEXT;
  v_prev_tenant TEXT;
  v_found     BOOLEAN;
BEGIN
  IF session_user = 'gcos_app'::name THEN
    PERFORM public.gcos_r1_3_2_require_tenant_assertion(
      p_tenant_id, NULLIF(current_setting('app.user_id', true), ''));
  ELSIF session_user NOT IN (
    'gcos_platform_app'::name, 'migadmin'::name, 'gcos_quota_definer_owner'::name
  ) THEN
    RAISE EXCEPTION 'QUOTA_RELEASE_BY_KEY_FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  v_prev_tenant := current_setting('app.tenant_id', true);
  PERFORM set_config('app.tenant_id', p_tenant_id::text, true);

  SELECT * INTO v_res
    FROM public.quota_reservation
   WHERE tenant_id = p_tenant_id AND idempotency_key = p_idempotency_key
   FOR UPDATE;
  v_found := FOUND;
  PERFORM set_config('app.tenant_id', COALESCE(v_prev_tenant, ''), true);

  IF NOT v_found THEN
    RETURN jsonb_build_object('ok', TRUE, 'code', 'NO_RESERVATION');
  END IF;
  v_key_metric := split_part(p_idempotency_key, ':', 1);
  v_key_ref    := substr(p_idempotency_key, length(v_key_metric) + 2);
  IF v_res.tenant_id IS DISTINCT FROM p_tenant_id
     OR v_res.metric IS DISTINCT FROM v_key_metric
     OR v_res.business_ref IS DISTINCT FROM v_key_ref THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'IDEMPOTENCY_CONFLICT');
  END IF;
  IF v_res.state = 'CONFIRMED' THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'INVALID_STATE', 'state', v_res.state);
  END IF;
  IF v_res.state IN ('RELEASED', 'EXPIRED') THEN
    RETURN jsonb_build_object('ok', TRUE, 'code', 'ALREADY_RELEASED', 'state', v_res.state);
  END IF;
  IF v_res.state <> 'RESERVED' THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'INVALID_STATE', 'state', v_res.state);
  END IF;

  UPDATE public.quota_reservation
     SET state = 'RELEASED', decided_at = now()
   WHERE tenant_id = p_tenant_id AND idempotency_key = p_idempotency_key
     AND state = 'RESERVED';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'RELEASE_RACE_LOST');
  END IF;
  RETURN jsonb_build_object('ok', TRUE, 'code', 'RELEASED');
END
$fn$;
ALTER FUNCTION public.gcos_quota_release_by_key(CHAR(26), TEXT) OWNER TO gcos_quota_definer_owner;

-- ---------------------------------------------------------------------------
-- 4e. meter_and_confirm: grant to gcos_app removed; the cross-tenant media
--     worker is a platform path. Revoke merchant EXECUTE so a merchant cannot
--     use it to meter/confirm another tenant without an assertion. The body's
--     nested gcos_quota_confirm already enforces the assertion for gcos_app.
--     We simply REVOKE gcos_app EXECUTE here (fail closed for merchants).
-- ---------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.gcos_meter_and_confirm(CHAR(26), TEXT, TEXT, TIMESTAMPTZ)
  FROM gcos_app;

-- ---------------------------------------------------------------------------
-- 5. Migration assertions.
-- ---------------------------------------------------------------------------
DO $assert$
DECLARE
  v_owner_attrs RECORD;
  v_bad         INTEGER;
  v_secret_len  INTEGER;
BEGIN
  SELECT rolsuper, rolbypassrls, rolcanlogin INTO v_owner_attrs
    FROM pg_roles WHERE rolname = 'gcos_tenant_assert_owner';
  IF v_owner_attrs.rolsuper OR v_owner_attrs.rolbypassrls OR v_owner_attrs.rolcanlogin THEN
    RAISE EXCEPTION 'R1_3_2_0075_ASSERT_FAILED: owner must be NOLOGIN NOSUPERUSER NOBYPASSRLS'
      USING ERRCODE = '55000';
  END IF;

  SELECT octet_length(secret) INTO v_secret_len
    FROM public.gcos_tenant_assert_secret WHERE singleton;
  IF v_secret_len IS DISTINCT FROM 32 THEN
    RAISE EXCEPTION 'R1_3_2_0075_ASSERT_FAILED: HMAC secret must be 32 bytes (got %)', v_secret_len
      USING ERRCODE = '55000';
  END IF;

  SELECT count(*) INTO v_bad FROM pg_proc
   WHERE oid = 'public.gcos_tenant_assert_valid(text,character,text)'::regprocedure
     AND NOT prosecdef;
  IF v_bad <> 0 THEN
    RAISE EXCEPTION 'R1_3_2_0075_ASSERT_FAILED: verifier must be SECURITY DEFINER'
      USING ERRCODE = '55000';
  END IF;

  IF has_function_privilege('gcos_app', 'public.gcos_tenant_assert_valid(text,character,text)', 'EXECUTE')
     OR has_function_privilege('public', 'public.gcos_tenant_assert_valid(text,character,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'R1_3_2_0075_ASSERT_FAILED: gcos_app/PUBLIC must not EXECUTE verifier'
      USING ERRCODE = '55000';
  END IF;

  IF has_table_privilege('gcos_app', 'public.gcos_tenant_assert_secret', 'SELECT') THEN
    RAISE EXCEPTION 'R1_3_2_0075_ASSERT_FAILED: gcos_app must not read HMAC secret'
      USING ERRCODE = '55000';
  END IF;

  IF has_table_privilege('gcos_app', 'public.quota_reservation', 'UPDATE')
     OR has_table_privilege('gcos_app', 'public.usage_event', 'UPDATE') THEN
    RAISE EXCEPTION 'R1_3_2_0075_ASSERT_FAILED: gcos_app must not hold table UPDATE'
      USING ERRCODE = '55000';
  END IF;

  IF has_function_privilege('gcos_app', 'public.gcos_quota_expire_stale(timestamptz)', 'EXECUTE') THEN
    RAISE EXCEPTION 'R1_3_2_0075_ASSERT_FAILED: gcos_app must not have global expire EXECUTE'
      USING ERRCODE = '55000';
  END IF;

  IF has_function_privilege('gcos_app', 'public.gcos_meter_and_confirm(character,text,text,timestamp with time zone)', 'EXECUTE') THEN
    RAISE EXCEPTION 'R1_3_2_0075_ASSERT_FAILED: gcos_app must not have meter_and_confirm EXECUTE'
      USING ERRCODE = '55000';
  END IF;
END
$assert$;

COMMIT;
