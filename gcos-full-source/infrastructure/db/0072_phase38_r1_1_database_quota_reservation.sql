-- GCOS Phase38 R1.1 - database-level atomic quota reservation (Up).
--
-- Problem R1 left open: QuotaReservationLedger was an in-process Map/Mutex,
-- so two application instances could both pass a near-limit check and both
-- confirm usage, exceeding the plan limit.
--
-- What this migration ADDS (nothing existing is rewritten):
--   * public.quota_reservation - tenant-scoped reservation rows with an
--     explicit RESERVED -> CONFIRMED|RELEASED|EXPIRED state machine and a
--     UNIQUE (tenant_id, idempotency_key) idempotency guard.
--   * public.gcos_quota_reserve(...) - one PostgreSQL function that, INSIDE A
--     SINGLE TRANSACTION, takes pg_advisory_xact_lock(tenant,metric,period),
--     RE-READS confirmed usage and live reservations, re-checks idempotency
--     UNDER THE LOCK, validates every business field on a replay, catches a
--     unique_violation by re-reading instead of treating 23505 as success, and
--     inserts the reservation atomically. No read-then-write gap, no JS mutex.
--   * confirm/release/release_by_key/expire functions with strict CAS state
--     transitions: double confirm / double release / consuming a RELEASED row
--     all fail. release_by_key matches the FULL idempotency key exactly.
--   * gcos_meter_and_confirm - 4-arg SECURITY DEFINER bridge whose 2nd arg is
--     the FULL key (metric:businessRef). Exact match, key/row consistency
--     validation, and a strict nested-confirm success contract.
--   * gcos_quota_expire_stale - global advisory lock, RESERVED-only cleanup
--     that never touches CONFIRMED and never expires an active media publish.
--
-- Scope: ISOLATED PG16 test databases only. NOT registered in the frozen
-- ledger; disclosed in the delivery report like 0044. Idempotent, down file
-- drops exactly these objects.
--
-- RLS: new tenant table uses the SAME app.tenant_id predicate as 0044 and is
-- ENABLE+FORCE. The advisory lock key is derived from tenant+metric+period,
-- so different tenants and different billing periods never contend. The
-- platform-expiry function additionally uses the established
-- app.platform_ops_scope/app.platform_actor_id platform GUCs (same as 0060/0066)
-- so a SECURITY DEFINER sweep can see all tenants under FORCE RLS. NO role is
-- granted the BYPASSRLS attribute by this migration.

BEGIN;

DO $pre$
BEGIN
  IF to_regclass('public.usage_event') IS NULL THEN
    RAISE EXCEPTION 'R1_1_0072_PRECONDITION_FAILED: usage_event missing'
      USING ERRCODE = '55000';
  END IF;
END
$pre$;

CREATE TABLE IF NOT EXISTS public.quota_reservation (
  id               CHAR(26) PRIMARY KEY,
  tenant_id        CHAR(26) NOT NULL REFERENCES public.tenant(id),
  metric           TEXT NOT NULL CHECK (metric ~ '^[a-z0-9_.:-]{1,64}$'),
  billing_period   TEXT NOT NULL CHECK (length(billing_period) BETWEEN 1 AND 64),
  quantity         INTEGER NOT NULL CHECK (quantity > 0 AND quantity <= 1000000),
  state            TEXT NOT NULL CHECK (state IN ('RESERVED','CONFIRMED','RELEASED','EXPIRED')),
  idempotency_key  TEXT NOT NULL CHECK (length(idempotency_key) BETWEEN 1 AND 200),
  business_ref     TEXT,
  correlation_id   TEXT,
  source           TEXT NOT NULL DEFAULT 'SERVER_AUTHORITATIVE',
  quota_limit      INTEGER NOT NULL CHECK (quota_limit >= 0),
  plan_id          TEXT,
  subscription_id  TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at       TIMESTAMPTZ,
  CONSTRAINT quota_reservation_idem_uq UNIQUE (tenant_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS quota_reservation_active_idx
  ON public.quota_reservation (tenant_id, metric, billing_period, state)
  WHERE state = 'RESERVED';

ALTER TABLE public.quota_reservation ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quota_reservation FORCE ROW LEVEL SECURITY;

-- Tenant predicate plus the SAME platform-ops branch used by media_distribution
-- (0060) / platform tables (0066). Required so the SECURITY DEFINER expiry sweep
-- can update RESERVED rows across tenants; it does NOT grant BYPASSRLS to any
-- role and does NOT weaken the default tenant-isolation path.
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

REVOKE ALL ON public.quota_reservation FROM PUBLIC, gcos_test_app;
GRANT SELECT, INSERT ON public.quota_reservation TO gcos_app;

-- ---------------------------------------------------------------------------
-- reserve: lock FIRST, then idempotency re-check + usage re-read + insert in
-- ONE transaction. p_limit is AUTHORITATIVE (from the plan snapshot); no HTTP
-- DTO exposes it. A same-key replay with different business fields is a hard
-- IDEMPOTENCY_CONFLICT, never a silent success; a 23505 is caught by re-reading
-- and validating the existing row instead of being reported as a new win.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_quota_reserve(
  p_id              CHAR(26),
  p_tenant_id       CHAR(26),
  p_metric          TEXT,
  p_billing_period  TEXT,
  p_period_start    TIMESTAMPTZ,
  p_period_end      TIMESTAMPTZ,
  p_quantity        INTEGER,
  p_idempotency_key TEXT,
  p_limit           INTEGER,
  p_plan_id         TEXT,
  p_subscription_id TEXT,
  p_business_ref    TEXT,
  p_correlation_id  TEXT,
  p_source          TEXT
) RETURNS JSONB
LANGUAGE plpgsql
AS $fn$
DECLARE
  v_lock_key  BIGINT;
  v_used      INTEGER;
  v_reserved  INTEGER;
  v_existing  public.quota_reservation%ROWTYPE;
  v_conflict  BOOLEAN;
BEGIN
  IF p_quantity IS NULL OR p_quantity <= 0 OR p_limit IS NULL OR p_limit < 0 THEN
    RETURN jsonb_build_object('allowed', FALSE, 'code', 'INVALID_INPUT');
  END IF;

  -- Transaction-scoped advisory lock; released automatically at COMMIT/ROLLBACK.
  -- Taken BEFORE the idempotency read so the re-check below is inside the
  -- critical section (a pre-lock read was the original TOCTOU gap).
  v_lock_key := hashtextextended(p_tenant_id || '|' || p_metric || '|' || p_billing_period, 0);
  PERFORM pg_advisory_xact_lock(v_lock_key);

  -- Exact idempotency re-check under the lock.
  SELECT * INTO v_existing
    FROM public.quota_reservation
   WHERE tenant_id = p_tenant_id AND idempotency_key = p_idempotency_key;
  IF FOUND THEN
    v_conflict :=
         v_existing.tenant_id      IS DISTINCT FROM p_tenant_id
      OR v_existing.metric         IS DISTINCT FROM p_metric
      OR v_existing.business_ref   IS DISTINCT FROM p_business_ref
      OR v_existing.billing_period IS DISTINCT FROM p_billing_period
      OR v_existing.quantity       IS DISTINCT FROM p_quantity
      OR v_existing.quota_limit    IS DISTINCT FROM p_limit;
    IF v_conflict THEN
      RETURN jsonb_build_object(
        'allowed', FALSE, 'code', 'IDEMPOTENCY_CONFLICT',
        'reservation_id', v_existing.id, 'state', v_existing.state
      );
    END IF;
    RETURN jsonb_build_object(
      'allowed', (v_existing.state = 'RESERVED'),
      'code', CASE WHEN v_existing.state = 'RESERVED' THEN 'RESERVED' ELSE 'ALREADY_DECIDED' END,
      'reservation_id', v_existing.id,
      'state', v_existing.state,
      'replayed', TRUE,
      'quota_limit', v_existing.quota_limit
    );
  END IF;

  -- Re-read usage and live reservations under the lock. Never reuse a pre-lock read.
  SELECT COALESCE(SUM(quantity), 0)::INTEGER INTO v_used
    FROM public.usage_event
   WHERE tenant_id = p_tenant_id AND metric = p_metric
     AND occurred_at >= p_period_start AND occurred_at < p_period_end;

  SELECT COALESCE(SUM(quantity), 0)::INTEGER INTO v_reserved
    FROM public.quota_reservation
   WHERE tenant_id = p_tenant_id AND metric = p_metric
     AND billing_period = p_billing_period AND state = 'RESERVED';

  IF (v_used + v_reserved + p_quantity) > p_limit THEN
    RETURN jsonb_build_object(
      'allowed', FALSE, 'code', 'EXCEEDED',
      'quota_limit', p_limit, 'used', v_used,
      'reserved', v_reserved, 'requested', p_quantity
    );
  END IF;

  BEGIN
    INSERT INTO public.quota_reservation
      (id, tenant_id, metric, billing_period, quantity, state, idempotency_key,
       business_ref, correlation_id, source, quota_limit, plan_id, subscription_id)
    VALUES
      (p_id, p_tenant_id, p_metric, p_billing_period, p_quantity, 'RESERVED',
       p_idempotency_key, p_business_ref, p_correlation_id, p_source, p_limit,
       p_plan_id, p_subscription_id);
  EXCEPTION WHEN unique_violation THEN
    -- 23505 is NOT success: re-read the winner and validate it. Under the
    -- advisory lock this only happens for a same-key/different-period key; a
    -- genuine field mismatch must surface as IDEMPOTENCY_CONFLICT.
    SELECT * INTO v_existing
      FROM public.quota_reservation
     WHERE tenant_id = p_tenant_id AND idempotency_key = p_idempotency_key;
    IF NOT FOUND THEN
      RAISE;  -- unexpected conflict source; never swallow it
    END IF;
    v_conflict :=
         v_existing.tenant_id      IS DISTINCT FROM p_tenant_id
      OR v_existing.metric         IS DISTINCT FROM p_metric
      OR v_existing.business_ref   IS DISTINCT FROM p_business_ref
      OR v_existing.billing_period IS DISTINCT FROM p_billing_period
      OR v_existing.quantity       IS DISTINCT FROM p_quantity
      OR v_existing.quota_limit    IS DISTINCT FROM p_limit;
    IF v_conflict THEN
      RETURN jsonb_build_object(
        'allowed', FALSE, 'code', 'IDEMPOTENCY_CONFLICT',
        'reservation_id', v_existing.id, 'state', v_existing.state
      );
    END IF;
    RETURN jsonb_build_object(
      'allowed', (v_existing.state = 'RESERVED'),
      'code', CASE WHEN v_existing.state = 'RESERVED' THEN 'RESERVED' ELSE 'ALREADY_DECIDED' END,
      'reservation_id', v_existing.id,
      'state', v_existing.state,
      'replayed', TRUE,
      'quota_limit', v_existing.quota_limit
    );
  END;

  RETURN jsonb_build_object(
    'allowed', TRUE, 'code', 'RESERVED',
    'reservation_id', p_id, 'quota_limit', p_limit,
    'used', v_used, 'reserved', v_reserved + p_quantity,
    'replayed', FALSE
  );
END
$fn$;

-- confirm: RESERVED -> CONFIRMED via CAS. Double confirm cannot double count.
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

-- release by reservation id: RESERVED -> RELEASED via CAS.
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

-- ---------------------------------------------------------------------------
-- release_by_key: release by the FULL idempotency key (metric:businessRef).
-- SECURITY DEFINER with explicit search_path; exact key match; validates that
-- the resolved row's tenant/metric/businessRef agree with the caller's key.
-- RESERVED -> RELEASED; RELEASED/EXPIRED are idempotent ok=true; CONFIRMED is
-- a hard INVALID_STATE; a missing row is ok=true/NO_RESERVATION.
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
  -- Capture FOUND immediately: a subsequent PERFORM set_config() would reset it.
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
-- expire: stale RESERVED rows (crashed worker) -> EXPIRED. SECURITY DEFINER
-- with a GLOBAL advisory lock so only one sweep runs at a time. Strict guard:
-- only state='RESERVED' AND created_at < p_older_than; CONFIRMED is never
-- touched. Reservations backing an ACTIVE media publish are excluded by their
-- business_ref (== media_distribution.id): RETRY_WAIT / UNKNOWN_RESULT /
-- PROCESSING / PUBLISHING, and QUEUED with a future next_attempt_at. Idempotent.
-- ---------------------------------------------------------------------------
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

  -- One global sweep at a time; transaction-scoped lock, no cross-sweep races.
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

  -- Restore caller GUCs (is_local=true) so a long-lived caller transaction is
  -- not left with widened platform scope after this function returns.
  PERFORM set_config('app.platform_ops_scope', COALESCE(v_prev_scope, ''), true);
  PERFORM set_config('app.platform_actor_id', COALESCE(v_prev_actor, ''), true);
  RETURN v_count;
END
$fn$;

-- ---------------------------------------------------------------------------
-- meter_and_confirm: SECURITY DEFINER bridge for the cross-tenant media worker.
-- The worker runs under gcos_platform_app with platform GUCs but no app.tenant_id,
-- so tenant RLS on usage_event would otherwise block a same-transaction write.
--
-- 4-arg signature is UNCHANGED. The 2nd arg is now the FULL idempotency key
-- (metric:businessRef) — the bridge keeps passing that exact value. NO LIKE:
-- exact `idempotency_key = p_idempotency_key`. The key is parsed into
-- metric/businessRef and validated against the resolved reservation; every
-- ok=true branch (fresh confirm AND already-confirmed replay) carries a
-- `confirm` object whose ok=true and code ∈ {CONFIRMED, ALREADY_CONFIRMED}.
-- A nested gcos_quota_confirm that fails short-circuits the outer ok=false and
-- returns the confirm payload verbatim. All metering fields come from the
-- server reservation; the worker never supplies metric/quantity.
-- ---------------------------------------------------------------------------
-- The 2nd parameter was renamed from p_business_ref to p_idempotency_key in
-- R1.2; CREATE OR REPLACE cannot rename input parameters, so drop first.
DROP FUNCTION IF EXISTS public.gcos_meter_and_confirm(CHAR(26), TEXT, TEXT, TIMESTAMPTZ);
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

  -- Exact full-key match (NO LIKE suffix match).
  SELECT * INTO v_res
    FROM public.quota_reservation
   WHERE tenant_id = p_tenant_id AND idempotency_key = p_idempotency_key
   FOR UPDATE;
  -- Capture FOUND immediately: a subsequent PERFORM set_config() would reset it.
  v_found := FOUND;

  PERFORM set_config('app.tenant_id', COALESCE(v_prev_tenant, ''), true);

  IF NOT v_found THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'RESERVATION_NOT_FOUND');
  END IF;

  -- Parse metric:businessRef from the key and validate the resolved row.
  v_key_metric := split_part(p_idempotency_key, ':', 1);
  v_key_ref    := substr(p_idempotency_key, length(v_key_metric) + 2);
  IF v_res.tenant_id      IS DISTINCT FROM p_tenant_id
     OR v_res.metric      IS DISTINCT FROM v_key_metric
     OR v_res.business_ref IS DISTINCT FROM v_key_ref THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'IDEMPOTENCY_CONFLICT');
  END IF;

  -- Idempotent CONFIRMED replay: ok=true, zero usage inserted, WITH confirm.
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

  -- Bind tenant for the RLS-protected usage_event insert.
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

  -- Strict success contract: a failed nested confirm must NOT be reported as a
  -- successful meter-and-confirm. Return the confirm payload verbatim so the
  -- caller can fail closed with the exact reason.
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

REVOKE ALL ON FUNCTION public.gcos_meter_and_confirm(CHAR(26), TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_meter_and_confirm(CHAR(26), TEXT, TEXT, TIMESTAMPTZ) TO gcos_platform_app, gcos_app;

REVOKE ALL ON FUNCTION public.gcos_quota_release_by_key(CHAR(26), TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_quota_release_by_key(CHAR(26), TEXT) TO gcos_app, gcos_platform_app;

-- Test-only NOBYPASSRLS role needs SELECT to prove tenant RLS isolation.
DO $g$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_test_app') THEN
    GRANT SELECT ON public.usage_event, public.quota_reservation TO gcos_test_app;
  END IF;
END
$g$;

REVOKE ALL ON FUNCTION
  public.gcos_quota_reserve(CHAR(26),CHAR(26),TEXT,TEXT,TIMESTAMPTZ,TIMESTAMPTZ,INTEGER,TEXT,INTEGER,TEXT,TEXT,TEXT,TEXT,TEXT),
  public.gcos_quota_confirm(CHAR(26),CHAR(26)),
  public.gcos_quota_release(CHAR(26),CHAR(26)),
  public.gcos_quota_expire_stale(TIMESTAMPTZ)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  public.gcos_quota_reserve(CHAR(26),CHAR(26),TEXT,TEXT,TIMESTAMPTZ,TIMESTAMPTZ,INTEGER,TEXT,INTEGER,TEXT,TEXT,TEXT,TEXT,TEXT),
  public.gcos_quota_confirm(CHAR(26),CHAR(26)),
  public.gcos_quota_release(CHAR(26),CHAR(26)),
  public.gcos_quota_expire_stale(TIMESTAMPTZ)
  TO gcos_app;

COMMIT;
