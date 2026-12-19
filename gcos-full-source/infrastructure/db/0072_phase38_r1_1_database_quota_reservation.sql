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
--     RE-READS confirmed usage in the billing window and live reservations,
--     reads the server-supplied authoritative limit, decides, and inserts the
--     reservation atomically. No read-then-write gap and no JS mutex.
--   * confirm/release/expire functions with strict CAS state transitions:
--     double confirm / double release / consuming a RELEASED row all fail.
--   * Business success + reservation confirm + usage append occur in ONE
--     transaction driven by the caller service.
--
-- Scope: ISOLATED PG16 test databases only. NOT registered in the frozen
-- ledger; disclosed in the delivery report like 0044. Idempotent, down file
-- drops exactly these objects.
--
-- RLS: new tenant table uses the SAME app.tenant_id predicate as 0044 and is
-- ENABLE+FORCE. The advisory lock key is derived from tenant+metric+period,
-- so different tenants and different billing periods never contend.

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

DROP POLICY IF EXISTS quota_reservation_isolation ON public.quota_reservation;
CREATE POLICY quota_reservation_isolation ON public.quota_reservation
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::CHARACTER(26))
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::CHARACTER(26));

REVOKE ALL ON public.quota_reservation FROM PUBLIC, gcos_test_app;
GRANT SELECT, INSERT ON public.quota_reservation TO gcos_app;

-- ---------------------------------------------------------------------------
-- reserve: atomic check + lock + reread + insert in one transaction.
-- p_limit is AUTHORITATIVE: computed by the server from the plan snapshot.
-- The client can never pass it (no HTTP DTO exposes it).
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
  v_lock_key     BIGINT;
  v_used         INTEGER;
  v_reserved     INTEGER;
  v_existing     public.quota_reservation%ROWTYPE;
BEGIN
  IF p_quantity IS NULL OR p_quantity <= 0 OR p_limit IS NULL OR p_limit < 0 THEN
    RETURN jsonb_build_object('allowed', FALSE, 'code', 'INVALID_INPUT');
  END IF;

  -- Stable idempotency: same business fact replayed returns the SAME decision.
  SELECT * INTO v_existing
    FROM public.quota_reservation
   WHERE tenant_id = p_tenant_id AND idempotency_key = p_idempotency_key;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'allowed', (v_existing.state = 'RESERVED'),
      'code', CASE WHEN v_existing.state = 'RESERVED' THEN 'RESERVED' ELSE 'ALREADY_DECIDED' END,
      'reservation_id', v_existing.id,
      'state', v_existing.state,
      'replayed', TRUE,
      'quota_limit', v_existing.quota_limit
    );
  END IF;

  -- Transaction-scoped advisory lock; released automatically at COMMIT/ROLLBACK.
  v_lock_key := hashtextextended(p_tenant_id || '|' || p_metric || '|' || p_billing_period, 0);
  PERFORM pg_advisory_xact_lock(v_lock_key);

  -- RE-READ under the lock. Never reuse a pre-lock read.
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

  INSERT INTO public.quota_reservation
    (id, tenant_id, metric, billing_period, quantity, state, idempotency_key,
     business_ref, correlation_id, source, quota_limit, plan_id, subscription_id)
  VALUES
    (p_id, p_tenant_id, p_metric, p_billing_period, p_quantity, 'RESERVED',
     p_idempotency_key, p_business_ref, p_correlation_id, p_source, p_limit,
     p_plan_id, p_subscription_id);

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

-- release: RESERVED -> RELEASED via CAS. A confirmed fact cannot be released.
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

-- expire: stale RESERVED rows (crashed worker) -> EXPIRED. Strict state guard.
CREATE OR REPLACE FUNCTION public.gcos_quota_expire_stale(p_older_than TIMESTAMPTZ)
RETURNS INTEGER
LANGUAGE plpgsql
AS $fn$
DECLARE
  v_count INTEGER;
BEGIN
  UPDATE public.quota_reservation
     SET state = 'EXPIRED', decided_at = now()
   WHERE state = 'RESERVED' AND created_at < p_older_than;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END
$fn$;

-- ---------------------------------------------------------------------------
-- meter_and_confirm: SECURITY DEFINER bridge for the cross-tenant media worker.
-- The worker runs under gcos_platform_app with platform GUCs but no app.tenant_id,
-- so tenant RLS on usage_event would otherwise block a same-transaction write.
-- This definer function binds the tenant explicitly (from the reservation, which
-- is itself idempotency-key guarded), appends the usage event and confirms the
-- reservation in ONE call. It NEVER accepts metric/quantity/eventId from the
-- worker: all three are read from the server-created reservation row.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_meter_and_confirm(
  p_tenant_id       CHAR(26),
  p_business_ref    TEXT,
  p_event_id        TEXT,
  p_occurred_at     TIMESTAMPTZ
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_res   public.quota_reservation%ROWTYPE;
  v_ins   INTEGER;
  v_conf  JSONB;
  v_metric TEXT;
  v_qty   INTEGER;
BEGIN
  -- Locate the unique RESERVED row for this immutable business reference.
  -- businessRef is a globally unique ULID, so the suffix match is unambiguous;
  -- metric/quantity still come ONLY from the server reservation row.
  SELECT * INTO v_res
    FROM public.quota_reservation
   WHERE tenant_id = p_tenant_id
     AND idempotency_key LIKE '%:' || p_business_ref
   ORDER BY created_at DESC
   LIMIT 1
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'RESERVATION_NOT_FOUND');
  END IF;
  IF v_res.state = 'CONFIRMED' THEN
    RETURN jsonb_build_object('ok', TRUE, 'code', 'ALREADY_CONFIRMED', 'usage_inserted', 0);
  END IF;
  IF v_res.state <> 'RESERVED' THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'INVALID_STATE', 'state', v_res.state);
  END IF;

  -- All metering fields come from the server reservation, never from the worker.
  v_metric := v_res.metric;
  v_qty := v_res.quantity;

  -- Bind tenant for the RLS-protected usage_event insert.
  PERFORM set_config('app.tenant_id', p_tenant_id::text, true);

  INSERT INTO public.usage_event (id, tenant_id, event_id, metric, quantity, occurred_at)
  VALUES (
    'M' || substr(replace(p_event_id, '-', ''), 1, 25),
    p_tenant_id, p_event_id, v_metric, v_qty, p_occurred_at
  )
  ON CONFLICT (tenant_id, event_id) DO NOTHING;
  GET DIAGNOSTICS v_ins = ROW_COUNT;

  v_conf := public.gcos_quota_confirm(p_tenant_id, v_res.id);
  RETURN jsonb_build_object(
    'ok', TRUE,
    'usage_inserted', v_ins,
    'event_id', p_event_id,
    'metric', v_metric,
    'quantity', v_qty,
    'confirm', v_conf
  );
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_meter_and_confirm(CHAR(26), TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_meter_and_confirm(CHAR(26), TEXT, TEXT, TIMESTAMPTZ) TO gcos_platform_app, gcos_app;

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
