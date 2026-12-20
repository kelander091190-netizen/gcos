-- GCOS Phase38 R1.3.1 - rollback of 0074 only.
--
-- Restores the delivered 0073 state: gcos_quota_confirm / gcos_quota_release
-- are SECURITY INVOKER with the 0072 function body, owner migadmin, EXECUTE
-- for gcos_app and gcos_quota_definer_owner, and no fixed search_path.
--
-- SECURITY WARNING: this down migration intentionally restores the pre-R1.3.1
-- invoker-rights conflict. It is for isolated rollback drills only and MUST NOT
-- be described as a secure production state. Keeping gcos_app without direct
-- UPDATE on quota_reservation means merchant confirm/release fail closed after
-- this rollback; that is the honest rollback semantics.

BEGIN;

CREATE OR REPLACE FUNCTION public.gcos_quota_confirm(
  p_tenant_id      CHAR(26),
  p_reservation_id CHAR(26)
) RETURNS JSONB
LANGUAGE plpgsql
AS $fn$
DECLARE
  v_state   TEXT;
  v_updated INTEGER;
BEGIN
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

CREATE OR REPLACE FUNCTION public.gcos_quota_release(
  p_tenant_id      CHAR(26),
  p_reservation_id CHAR(26)
) RETURNS JSONB
LANGUAGE plpgsql
AS $fn$
DECLARE
  v_state   TEXT;
  v_updated INTEGER;
BEGIN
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

ALTER FUNCTION public.gcos_quota_confirm(CHAR(26), CHAR(26)) RESET search_path;
ALTER FUNCTION public.gcos_quota_release(CHAR(26), CHAR(26)) RESET search_path;

ALTER FUNCTION public.gcos_quota_confirm(CHAR(26), CHAR(26)) OWNER TO migadmin;
ALTER FUNCTION public.gcos_quota_release(CHAR(26), CHAR(26)) OWNER TO migadmin;

REVOKE ALL ON FUNCTION public.gcos_quota_confirm(CHAR(26), CHAR(26)) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.gcos_quota_release(CHAR(26), CHAR(26)) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.gcos_quota_confirm(CHAR(26), CHAR(26)) FROM gcos_platform_app;
REVOKE EXECUTE ON FUNCTION public.gcos_quota_release(CHAR(26), CHAR(26)) FROM gcos_platform_app;

GRANT EXECUTE ON FUNCTION public.gcos_quota_confirm(CHAR(26), CHAR(26))
  TO gcos_app, gcos_quota_definer_owner;
GRANT EXECUTE ON FUNCTION public.gcos_quota_release(CHAR(26), CHAR(26))
  TO gcos_app, gcos_quota_definer_owner;

DO $assert$
DECLARE
  v_definer INTEGER;
BEGIN
  SELECT count(*) INTO v_definer
    FROM pg_proc
   WHERE oid IN (
      'public.gcos_quota_confirm(character,character)'::regprocedure,
      'public.gcos_quota_release(character,character)'::regprocedure
   ) AND prosecdef;
  IF v_definer <> 0 THEN
    RAISE EXCEPTION 'R1_3_1_0074_DOWN_ASSERT_FAILED: confirm/release must be restored to invoker rights'
      USING ERRCODE = '55000';
  END IF;

  IF has_function_privilege('gcos_app', 'public.gcos_quota_expire_stale(timestamptz)', 'EXECUTE') THEN
    RAISE EXCEPTION 'R1_3_1_0074_DOWN_ASSERT_FAILED: gcos_app must not gain global expire EXECUTE'
      USING ERRCODE = '55000';
  END IF;
END
$assert$;

COMMIT;
