-- GCOS Phase38 R1.3 - quota SECURITY DEFINER least-privilege boundary (Up).
--
-- Does not modify frozen 0072. This migration supersedes only the unsafe
-- authorization behaviour of three quota functions:
--   * public.gcos_quota_release_by_key(CHAR(26), TEXT)
--   * public.gcos_quota_expire_stale(TIMESTAMPTZ)
--   * public.gcos_meter_and_confirm(CHAR(26), TEXT, TEXT, TIMESTAMPTZ)
--
-- R1.2 audit finding: those functions were owned by migadmin (superuser) and
-- trusted settable GUCs. gcos_app could set app.platform_ops_scope=1 and call
-- the global expiry sweep under FORCE RLS, and tenant functions did not verify
-- that app.tenant_id matched their tenant parameter.
--
-- R1.3 rule:
--   * authorization is by session_user (the login role), never by a GUC;
--   * tenant functions require app.tenant_id == p_tenant_id for gcos_app;
--   * gcos_platform_app is the only business role allowed to run the global
--     stale-reservation sweep; EXECUTE is revoked from gcos_app;
--   * functions are owned by a dedicated NOLOGIN NOBYPASSRLS role whose
--     current_user is used by RLS policies, so no superuser ownership remains;
--   * migadmin is accepted only as the isolated test/bootstrap identity.
--
-- Scope: isolated PG16 scratch databases only. NOT registered in the frozen
-- migration ledger. Idempotent and paired with a down file.

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. Preconditions.
-- ---------------------------------------------------------------------------
DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_app') THEN
    RAISE EXCEPTION 'R1_3_0073_PRECONDITION_FAILED: role gcos_app missing' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_platform_app') THEN
    RAISE EXCEPTION 'R1_3_0073_PRECONDITION_FAILED: role gcos_platform_app missing' USING ERRCODE = '55000';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_roles
    WHERE rolname IN ('gcos_app', 'gcos_platform_app') AND (rolsuper OR rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'R1_3_0073_PRECONDITION_FAILED: app roles must be NOSUPERUSER NOBYPASSRLS'
      USING ERRCODE = '55000';
  END IF;
  IF to_regclass('public.quota_reservation') IS NULL
     OR to_regclass('public.usage_event') IS NULL
     OR to_regclass('public.media_distribution') IS NULL THEN
    RAISE EXCEPTION 'R1_3_0073_PRECONDITION_FAILED: quota/metering tables missing'
      USING ERRCODE = '55000';
  END IF;
  IF to_regprocedure('public.gcos_quota_release_by_key(character,text)') IS NULL
     OR to_regprocedure('public.gcos_quota_expire_stale(timestamptz)') IS NULL
     OR to_regprocedure('public.gcos_meter_and_confirm(character,text,text,timestamptz)') IS NULL
     OR to_regprocedure('public.gcos_quota_confirm(character,character)') IS NULL THEN
    RAISE EXCEPTION 'R1_3_0073_PRECONDITION_FAILED: 0072 quota functions missing'
      USING ERRCODE = '55000';
  END IF;
END
$pre$;

-- ---------------------------------------------------------------------------
-- 1. Dedicated non-login, non-bypass owner.
-- ---------------------------------------------------------------------------
DO $role$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_quota_definer_owner') THEN
    CREATE ROLE gcos_quota_definer_owner
      NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
  ELSE
    ALTER ROLE gcos_quota_definer_owner
      NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
END
$role$;

REVOKE gcos_quota_definer_owner FROM gcos_app;
REVOKE gcos_quota_definer_owner FROM gcos_platform_app;
REVOKE gcos_platform_app FROM gcos_app;

GRANT USAGE ON SCHEMA public TO gcos_quota_definer_owner;
GRANT SELECT, UPDATE ON public.quota_reservation TO gcos_quota_definer_owner;
GRANT SELECT, INSERT ON public.usage_event TO gcos_quota_definer_owner;
GRANT SELECT ON public.media_distribution TO gcos_quota_definer_owner;
GRANT EXECUTE ON FUNCTION public.gcos_quota_confirm(CHAR(26), CHAR(26))
  TO gcos_quota_definer_owner;

-- ---------------------------------------------------------------------------
-- 2. RLS policies: remove settable-GUC platform branches. FORCE RLS still
--    applies to the definer owner, so the owner needs an explicit current_user
--    branch. current_user cannot be forged by gcos_app through a GUC.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS quota_reservation_isolation ON public.quota_reservation;
CREATE POLICY quota_reservation_isolation ON public.quota_reservation
  USING (
       tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::CHARACTER(26)
    OR current_user = 'gcos_platform_app'::name
    OR current_user = 'gcos_quota_definer_owner'::name
  )
  WITH CHECK (
       tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::CHARACTER(26)
    OR current_user = 'gcos_platform_app'::name
    OR current_user = 'gcos_quota_definer_owner'::name
  );

DROP POLICY IF EXISTS usage_event_isolation ON public.usage_event;
CREATE POLICY usage_event_isolation ON public.usage_event
  USING (
       tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::CHARACTER(26)
    OR current_user = 'gcos_quota_definer_owner'::name
  )
  WITH CHECK (
       tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::CHARACTER(26)
    OR current_user = 'gcos_quota_definer_owner'::name
  );

DROP POLICY IF EXISTS media_distribution_tenant_platform_isolation ON public.media_distribution;
CREATE POLICY media_distribution_tenant_platform_isolation ON public.media_distribution
  USING (
       tenant_id = public.gcos_tenant_id()
    OR current_user = 'gcos_platform_app'::name
    OR current_user = 'gcos_quota_definer_owner'::name
  )
  WITH CHECK (
       tenant_id = public.gcos_tenant_id()
    OR current_user = 'gcos_platform_app'::name
    OR current_user = 'gcos_quota_definer_owner'::name
  );

-- ---------------------------------------------------------------------------
-- 3. release_by_key: tenant callers must bind app.tenant_id to p_tenant_id.
--    Full-key exact-match semantics are unchanged.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_quota_release_by_key(
  p_tenant_id       CHAR(26),
  p_idempotency_key TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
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
    IF NULLIF(current_setting('app.tenant_id', true), '') IS DISTINCT FROM p_tenant_id::text THEN
      RAISE EXCEPTION 'QUOTA_TENANT_CONTEXT_MISMATCH'
        USING ERRCODE = '42501';
    END IF;
  ELSIF session_user NOT IN ('gcos_platform_app'::name, 'migadmin'::name) THEN
    RAISE EXCEPTION 'QUOTA_RELEASE_FORBIDDEN'
      USING ERRCODE = '42501';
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
  IF v_res.tenant_id    IS DISTINCT FROM p_tenant_id
     OR v_res.metric    IS DISTINCT FROM v_key_metric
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

-- ---------------------------------------------------------------------------
-- 4. expire_stale: platform-only global sweep. No GUC self-assertion, no
--    gcos_app EXECUTE. Global advisory lock and RESERVED-only guard unchanged.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_quota_expire_stale(p_older_than TIMESTAMPTZ)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_count INTEGER;
BEGIN
  IF session_user NOT IN ('gcos_platform_app'::name, 'migadmin'::name) THEN
    RAISE EXCEPTION 'QUOTA_EXPIRE_FORBIDDEN'
      USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('gcos|quota_expire_stale', 0));

  UPDATE public.quota_reservation AS qr
     SET state = 'EXPIRED', decided_at = now()
   WHERE qr.state = 'RESERVED'
     AND qr.created_at < p_older_than
     AND NOT EXISTS (
       SELECT 1
         FROM public.media_distribution AS md
        WHERE md.id = qr.business_ref
          AND md.tenant_id = qr.tenant_id
          AND (
            md.status IN ('RETRY_WAIT', 'UNKNOWN_RESULT', 'PROCESSING', 'PUBLISHING')
            OR (md.status = 'QUEUED' AND md.next_attempt_at > now())
          )
     );
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END
$fn$;

-- ---------------------------------------------------------------------------
-- 5. meter_and_confirm: exact full key, strict confirm contract. Tenant
--    callers must bind app.tenant_id; the cross-tenant platform worker is
--    authorized by its database role only.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_meter_and_confirm(
  p_tenant_id       CHAR(26),
  p_idempotency_key TEXT,
  p_event_id        TEXT,
  p_occurred_at     TIMESTAMPTZ
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_res         public.quota_reservation%ROWTYPE;
  v_ins         INTEGER;
  v_conf        JSONB;
  v_metric      TEXT;
  v_qty         INTEGER;
  v_key_metric  TEXT;
  v_key_ref     TEXT;
  v_conf_ok     BOOLEAN;
  v_prev_tenant TEXT;
  v_found       BOOLEAN;
BEGIN
  IF session_user = 'gcos_app'::name THEN
    IF NULLIF(current_setting('app.tenant_id', true), '') IS DISTINCT FROM p_tenant_id::text THEN
      RAISE EXCEPTION 'QUOTA_TENANT_CONTEXT_MISMATCH'
        USING ERRCODE = '42501';
    END IF;
  ELSIF session_user NOT IN ('gcos_platform_app'::name, 'migadmin'::name) THEN
    RAISE EXCEPTION 'QUOTA_METER_FORBIDDEN'
      USING ERRCODE = '42501';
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
    RETURN jsonb_build_object('ok', FALSE, 'code', 'RESERVATION_NOT_FOUND');
  END IF;

  v_key_metric := split_part(p_idempotency_key, ':', 1);
  v_key_ref    := substr(p_idempotency_key, length(v_key_metric) + 2);
  IF v_res.tenant_id      IS DISTINCT FROM p_tenant_id
     OR v_res.metric      IS DISTINCT FROM v_key_metric
     OR v_res.business_ref IS DISTINCT FROM v_key_ref THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'IDEMPOTENCY_CONFLICT');
  END IF;

  IF v_res.state = 'CONFIRMED' THEN
    RETURN jsonb_build_object(
      'ok', TRUE, 'code', 'ALREADY_CONFIRMED', 'usage_inserted', 0,
      'event_id', p_event_id, 'metric', v_res.metric, 'quantity', v_res.quantity,
      'confirm', jsonb_build_object('ok', TRUE, 'code', 'ALREADY_CONFIRMED')
    );
  END IF;

  IF v_res.state <> 'RESERVED' THEN
    RETURN jsonb_build_object(
      'ok', FALSE, 'code', 'INVALID_STATE', 'state', v_res.state,
      'confirm', jsonb_build_object('ok', FALSE, 'code', 'INVALID_STATE', 'state', v_res.state)
    );
  END IF;

  v_metric := v_res.metric;
  v_qty    := v_res.quantity;
  PERFORM set_config('app.tenant_id', p_tenant_id::text, true);

  INSERT INTO public.usage_event (id, tenant_id, event_id, metric, quantity, occurred_at)
  VALUES (
    'M' || substr(replace(p_event_id, '-', ''), 1, 25),
    p_tenant_id, p_event_id, v_metric, v_qty, COALESCE(p_occurred_at, now())
  )
  ON CONFLICT (tenant_id, event_id) DO NOTHING;
  GET DIAGNOSTICS v_ins = ROW_COUNT;

  v_conf := public.gcos_quota_confirm(p_tenant_id, v_res.id);
  v_conf_ok := (v_conf->>'ok') = 'true'
               AND (v_conf->>'code') IN ('CONFIRMED', 'ALREADY_CONFIRMED');

  IF NOT v_conf_ok THEN
    PERFORM set_config('app.tenant_id', COALESCE(v_prev_tenant, ''), true);
    RETURN jsonb_build_object(
      'ok', FALSE, 'code', 'CONFIRM_FAILED', 'usage_inserted', v_ins,
      'event_id', p_event_id, 'metric', v_metric, 'quantity', v_qty,
      'confirm', v_conf
    );
  END IF;

  PERFORM set_config('app.tenant_id', COALESCE(v_prev_tenant, ''), true);
  RETURN jsonb_build_object(
    'ok', TRUE, 'code', 'CONFIRMED', 'usage_inserted', v_ins,
    'event_id', p_event_id, 'metric', v_metric, 'quantity', v_qty,
    'confirm', v_conf
  );
END
$fn$;

-- ---------------------------------------------------------------------------
-- 6. Ownership and EXECUTE convergence.
-- ---------------------------------------------------------------------------
ALTER FUNCTION public.gcos_quota_release_by_key(CHAR(26), TEXT)
  OWNER TO gcos_quota_definer_owner;
ALTER FUNCTION public.gcos_quota_expire_stale(TIMESTAMPTZ)
  OWNER TO gcos_quota_definer_owner;
ALTER FUNCTION public.gcos_meter_and_confirm(CHAR(26), TEXT, TEXT, TIMESTAMPTZ)
  OWNER TO gcos_quota_definer_owner;

REVOKE ALL ON FUNCTION public.gcos_quota_release_by_key(CHAR(26), TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.gcos_quota_expire_stale(TIMESTAMPTZ) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.gcos_meter_and_confirm(CHAR(26), TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC;

REVOKE EXECUTE ON FUNCTION public.gcos_quota_expire_stale(TIMESTAMPTZ) FROM gcos_app;
GRANT EXECUTE ON FUNCTION public.gcos_quota_expire_stale(TIMESTAMPTZ) TO gcos_platform_app;

GRANT EXECUTE ON FUNCTION public.gcos_quota_release_by_key(CHAR(26), TEXT)
  TO gcos_app, gcos_platform_app;
GRANT EXECUTE ON FUNCTION public.gcos_meter_and_confirm(CHAR(26), TEXT, TEXT, TIMESTAMPTZ)
  TO gcos_app, gcos_platform_app;

-- ---------------------------------------------------------------------------
-- 7. Migration assertions: fail loud, never leave a partially hardened state.
-- ---------------------------------------------------------------------------
DO $assert$
DECLARE
  v_guc_policies   INTEGER;
  v_bad_owner      INTEGER;
  v_app_expire     BOOLEAN;
  v_platform_expire BOOLEAN;
  v_owner_attrs    RECORD;
BEGIN
  SELECT count(*) INTO v_guc_policies
    FROM pg_policies
   WHERE schemaname = 'public'
     AND tablename IN ('quota_reservation', 'usage_event', 'media_distribution')
     AND (COALESCE(qual, '') ~ 'platform_ops_scope|platform_actor_id'
          OR COALESCE(with_check, '') ~ 'platform_ops_scope|platform_actor_id');
  IF v_guc_policies <> 0 THEN
    RAISE EXCEPTION 'R1_3_0073_ASSERT_FAILED: % quota policy still trusts platform GUC', v_guc_policies
      USING ERRCODE = '55000';
  END IF;

  SELECT count(*) INTO v_bad_owner
    FROM pg_proc p
    JOIN pg_roles r ON r.oid = p.proowner
   WHERE p.oid IN (
      'public.gcos_quota_release_by_key(character,text)'::regprocedure,
      'public.gcos_quota_expire_stale(timestamptz)'::regprocedure,
      'public.gcos_meter_and_confirm(character,text,text,timestamptz)'::regprocedure
   )
     AND r.rolname <> 'gcos_quota_definer_owner';
  IF v_bad_owner <> 0 THEN
    RAISE EXCEPTION 'R1_3_0073_ASSERT_FAILED: % function(s) not owned by dedicated definer owner', v_bad_owner
      USING ERRCODE = '55000';
  END IF;

  SELECT rolsuper, rolbypassrls, rolcanlogin INTO v_owner_attrs
    FROM pg_roles WHERE rolname = 'gcos_quota_definer_owner';
  IF v_owner_attrs.rolsuper OR v_owner_attrs.rolbypassrls OR v_owner_attrs.rolcanlogin THEN
    RAISE EXCEPTION 'R1_3_0073_ASSERT_FAILED: definer owner must be NOLOGIN NOSUPERUSER NOBYPASSRLS'
      USING ERRCODE = '55000';
  END IF;

  v_app_expire := has_function_privilege(
    'gcos_app', 'public.gcos_quota_expire_stale(timestamptz)', 'EXECUTE');
  v_platform_expire := has_function_privilege(
    'gcos_platform_app', 'public.gcos_quota_expire_stale(timestamptz)', 'EXECUTE');
  IF v_app_expire OR NOT v_platform_expire THEN
    RAISE EXCEPTION 'R1_3_0073_ASSERT_FAILED: expiry EXECUTE must be platform-only'
      USING ERRCODE = '55000';
  END IF;

  IF has_table_privilege('gcos_app', 'public.quota_reservation', 'UPDATE') THEN
    RAISE EXCEPTION 'R1_3_0073_ASSERT_FAILED: gcos_app must not hold direct UPDATE on quota_reservation'
      USING ERRCODE = '55000';
  END IF;
END
$assert$;

COMMIT;
