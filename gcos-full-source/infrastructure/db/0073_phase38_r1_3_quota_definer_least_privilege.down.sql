-- GCOS Phase38 R1.3 - quota SECURITY DEFINER least-privilege boundary (Down).
--
-- Restores the exact 0072 function bodies, policies and grants that 0073
-- superseded. Isolated PG16 scratch databases only.

BEGIN;

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'migadmin') THEN
    RAISE EXCEPTION 'R1_3_0073_DOWN_PRECONDITION_FAILED: role migadmin missing'
      USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_quota_definer_owner') THEN
    RAISE EXCEPTION 'R1_3_0073_DOWN_PRECONDITION_FAILED: definer owner missing'
      USING ERRCODE = '55000';
  END IF;
END
$pre$;

-- ---------------------------------------------------------------------------
-- 1. Restore 0072 quota_reservation policy (GUC platform branch included).
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS quota_reservation_isolation ON public.quota_reservation;
CREATE POLICY quota_reservation_isolation ON public.quota_reservation
  USING (
       tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::CHARACTER(26)
    OR (current_setting('app.platform_ops_scope', true) = '1'
        AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL)
  )
  WITH CHECK (
       tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::CHARACTER(26)
    OR (current_setting('app.platform_ops_scope', true) = '1'
        AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL)
  );

-- ---------------------------------------------------------------------------
-- 2. Restore 0044 usage_event policy.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS usage_event_isolation ON public.usage_event;
CREATE POLICY usage_event_isolation ON public.usage_event
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::CHARACTER(26))
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::CHARACTER(26));

-- ---------------------------------------------------------------------------
-- 3. Restore 0066 media_distribution policy (role based platform branch).
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS media_distribution_tenant_platform_isolation ON public.media_distribution;
CREATE POLICY media_distribution_tenant_platform_isolation ON public.media_distribution
  USING (
       tenant_id = public.gcos_tenant_id()
    OR current_user = 'gcos_platform_app'::name
  )
  WITH CHECK (
       tenant_id = public.gcos_tenant_id()
    OR current_user = 'gcos_platform_app'::name
  );

-- ---------------------------------------------------------------------------
-- 4. Restore original 0072 function bodies.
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

CREATE OR REPLACE FUNCTION public.gcos_quota_expire_stale(p_older_than TIMESTAMPTZ)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_count       INTEGER;
  v_prev_scope  TEXT;
  v_prev_actor  TEXT;
BEGIN
  v_prev_scope := current_setting('app.platform_ops_scope', true);
  v_prev_actor := current_setting('app.platform_actor_id', true);
  PERFORM set_config('app.platform_ops_scope', '1', true);
  PERFORM set_config('app.platform_actor_id', 'system:quota-expiry-worker', true);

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

  PERFORM set_config('app.platform_ops_scope', COALESCE(v_prev_scope, ''), true);
  PERFORM set_config('app.platform_actor_id', COALESCE(v_prev_actor, ''), true);
  RETURN v_count;
END
$fn$;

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
-- 5. Restore ownership and grants.
-- ---------------------------------------------------------------------------
ALTER FUNCTION public.gcos_quota_release_by_key(CHAR(26), TEXT) OWNER TO migadmin;
ALTER FUNCTION public.gcos_quota_expire_stale(TIMESTAMPTZ) OWNER TO migadmin;
ALTER FUNCTION public.gcos_meter_and_confirm(CHAR(26), TEXT, TEXT, TIMESTAMPTZ) OWNER TO migadmin;

REVOKE ALL ON FUNCTION public.gcos_quota_release_by_key(CHAR(26), TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.gcos_quota_expire_stale(TIMESTAMPTZ) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.gcos_meter_and_confirm(CHAR(26), TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC;

REVOKE EXECUTE ON FUNCTION public.gcos_quota_expire_stale(TIMESTAMPTZ) FROM gcos_platform_app;
GRANT EXECUTE ON FUNCTION public.gcos_quota_expire_stale(TIMESTAMPTZ) TO gcos_app;

GRANT EXECUTE ON FUNCTION public.gcos_quota_release_by_key(CHAR(26), TEXT)
  TO gcos_app, gcos_platform_app;
GRANT EXECUTE ON FUNCTION public.gcos_meter_and_confirm(CHAR(26), TEXT, TEXT, TIMESTAMPTZ)
  TO gcos_app, gcos_platform_app;

REVOKE SELECT, UPDATE ON public.quota_reservation FROM gcos_quota_definer_owner;
REVOKE SELECT, INSERT ON public.usage_event FROM gcos_quota_definer_owner;
REVOKE SELECT ON public.media_distribution FROM gcos_quota_definer_owner;
REVOKE EXECUTE ON FUNCTION public.gcos_quota_confirm(CHAR(26), CHAR(26))
  FROM gcos_quota_definer_owner;
REVOKE USAGE ON SCHEMA public FROM gcos_quota_definer_owner;

DROP ROLE IF EXISTS gcos_quota_definer_owner;

COMMIT;
