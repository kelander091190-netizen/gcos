-- GCOS Phase38 R1.3.2 - trusted tenant context rollback (Down).
--
-- Reverses 0075:
--   * restores the 0074 (R1.3.1) confirm/release bodies, which trust the raw
--     app.tenant_id GUC - INSECURE by design and NOT usable for business
--     runtime while 0075 is absent (see delivery doc 06).
--   * restores the 0072 release_by_key body and the gcos_app meter_and_confirm
--     EXECUTE grant.
--   * drops the verifier, gate helper, secret table and owner role.
--
-- Frozen 0072/0073/0074 files are not edited. This file only restores the
-- function bodies they installed, so that a subsequent 0074 Down is clean.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Restore 0074 confirm body (raw GUC trust - insecure, rollback only).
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
    IF NULLIF(current_setting('app.tenant_id', true), '') IS DISTINCT FROM p_tenant_id::text THEN
      RAISE EXCEPTION 'QUOTA_TENANT_CONTEXT_MISMATCH' USING ERRCODE = '42501';
    END IF;
  ELSIF session_user NOT IN (
    'gcos_platform_app'::name, 'migadmin'::name, 'gcos_quota_definer_owner'::name
  ) THEN
    RAISE EXCEPTION 'QUOTA_CONFIRM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  SELECT state INTO v_state FROM public.quota_reservation
   WHERE tenant_id = p_tenant_id AND id = p_reservation_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', FALSE, 'code', 'NOT_FOUND'); END IF;
  IF v_state = 'CONFIRMED' THEN RETURN jsonb_build_object('ok', TRUE, 'code', 'ALREADY_CONFIRMED'); END IF;
  IF v_state <> 'RESERVED' THEN RETURN jsonb_build_object('ok', FALSE, 'code', 'INVALID_STATE', 'state', v_state); END IF;
  UPDATE public.quota_reservation SET state = 'CONFIRMED', decided_at = now()
   WHERE tenant_id = p_tenant_id AND id = p_reservation_id AND state = 'RESERVED';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN RETURN jsonb_build_object('ok', FALSE, 'code', 'CONFIRM_RACE_LOST'); END IF;
  RETURN jsonb_build_object('ok', TRUE, 'code', 'CONFIRMED');
END
$fn$;
ALTER FUNCTION public.gcos_quota_confirm(CHAR(26), CHAR(26)) OWNER TO gcos_quota_definer_owner;

-- ---------------------------------------------------------------------------
-- 2. Restore 0074 release body.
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
    IF NULLIF(current_setting('app.tenant_id', true), '') IS DISTINCT FROM p_tenant_id::text THEN
      RAISE EXCEPTION 'QUOTA_TENANT_CONTEXT_MISMATCH' USING ERRCODE = '42501';
    END IF;
  ELSIF session_user NOT IN (
    'gcos_platform_app'::name, 'migadmin'::name, 'gcos_quota_definer_owner'::name
  ) THEN
    RAISE EXCEPTION 'QUOTA_RELEASE_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  SELECT state INTO v_state FROM public.quota_reservation
   WHERE tenant_id = p_tenant_id AND id = p_reservation_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', FALSE, 'code', 'NOT_FOUND'); END IF;
  IF v_state = 'RELEASED' THEN RETURN jsonb_build_object('ok', TRUE, 'code', 'ALREADY_RELEASED'); END IF;
  IF v_state <> 'RESERVED' THEN RETURN jsonb_build_object('ok', FALSE, 'code', 'INVALID_STATE', 'state', v_state); END IF;
  UPDATE public.quota_reservation SET state = 'RELEASED', decided_at = now()
   WHERE tenant_id = p_tenant_id AND id = p_reservation_id AND state = 'RESERVED';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN RETURN jsonb_build_object('ok', FALSE, 'code', 'RELEASE_RACE_LOST'); END IF;
  RETURN jsonb_build_object('ok', TRUE, 'code', 'RELEASED');
END
$fn$;
ALTER FUNCTION public.gcos_quota_release(CHAR(26), CHAR(26)) OWNER TO gcos_quota_definer_owner;

-- ---------------------------------------------------------------------------
-- 3. Restore 0072 release_by_key body.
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
  IF session_user <> 'gcos_platform_app'::name
     AND session_user <> 'gcos_app'::name
     AND session_user <> 'migadmin'::name
     AND session_user <> 'gcos_quota_definer_owner'::name THEN
    RAISE EXCEPTION 'QUOTA_RELEASE_BY_KEY_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  v_prev_tenant := current_setting('app.tenant_id', true);
  PERFORM set_config('app.tenant_id', p_tenant_id::text, true);
  SELECT * INTO v_res FROM public.quota_reservation
   WHERE tenant_id = p_tenant_id AND idempotency_key = p_idempotency_key FOR UPDATE;
  v_found := FOUND;
  PERFORM set_config('app.tenant_id', COALESCE(v_prev_tenant, ''), true);
  IF NOT v_found THEN RETURN jsonb_build_object('ok', TRUE, 'code', 'NO_RESERVATION'); END IF;
  v_key_metric := split_part(p_idempotency_key, ':', 1);
  v_key_ref    := substr(p_idempotency_key, length(v_key_metric) + 2);
  IF v_res.tenant_id IS DISTINCT FROM p_tenant_id
     OR v_res.metric IS DISTINCT FROM v_key_metric
     OR v_res.business_ref IS DISTINCT FROM v_key_ref THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'IDEMPOTENCY_CONFLICT');
  END IF;
  IF v_res.state = 'CONFIRMED' THEN RETURN jsonb_build_object('ok', FALSE, 'code', 'INVALID_STATE', 'state', v_res.state); END IF;
  IF v_res.state IN ('RELEASED', 'EXPIRED') THEN RETURN jsonb_build_object('ok', TRUE, 'code', 'ALREADY_RELEASED', 'state', v_res.state); END IF;
  IF v_res.state <> 'RESERVED' THEN RETURN jsonb_build_object('ok', FALSE, 'code', 'INVALID_STATE', 'state', v_res.state); END IF;
  UPDATE public.quota_reservation SET state = 'RELEASED', decided_at = now()
   WHERE tenant_id = p_tenant_id AND idempotency_key = p_idempotency_key AND state = 'RESERVED';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN RETURN jsonb_build_object('ok', FALSE, 'code', 'RELEASE_RACE_LOST'); END IF;
  RETURN jsonb_build_object('ok', TRUE, 'code', 'RELEASED');
END
$fn$;
ALTER FUNCTION public.gcos_quota_release_by_key(CHAR(26), TEXT) OWNER TO gcos_quota_definer_owner;

-- ---------------------------------------------------------------------------
-- 4. Restore gcos_app meter_and_confirm EXECUTE (0072 state).
-- ---------------------------------------------------------------------------
GRANT EXECUTE ON FUNCTION public.gcos_meter_and_confirm(CHAR(26), TEXT, TEXT, TIMESTAMPTZ)
  TO gcos_app;

-- ---------------------------------------------------------------------------
-- 5. Drop 0075 objects.
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.gcos_r1_3_2_require_tenant_assertion(CHAR(26), TEXT);
DROP FUNCTION IF EXISTS public.gcos_tenant_assert_valid(TEXT, CHAR(26), TEXT);
DROP TABLE IF EXISTS public.gcos_tenant_assert_secret;

DO $role$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_tenant_assert_owner') THEN
    REVOKE ALL ON SCHEMA public FROM gcos_tenant_assert_owner;
    DROP ROLE gcos_tenant_assert_owner;
  END IF;
END
$role$;

COMMIT;
