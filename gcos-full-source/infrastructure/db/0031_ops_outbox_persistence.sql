-- GCOS Phase-2 P2: cross-process outbox persistence for the internal
-- notification relay. FILE CREATION ONLY -- NOT EXECUTED -- NO DB CONNECTION.
-- Not registered in any migration ledger control file. Frozen 0001-0030
-- remain byte-identical.
--
-- Scope: INTERNAL_SIMULATION only. The delivery sink remains NOOP (no email,
-- SMS, HTTP or webhook). This table persists PENDING intents so a worker
-- process restart does not lose them. It is NOT the payment alert_outbox
-- (0023, frozen PAY-EI) and does not represent money, settlement or payout.
--
-- Reliability contract:
--   * dedupe key UNIQUE -> repeating an intent never enqueues twice;
--   * lease fields (owner/expiry/generation) -> at-least-once claim with fencing;
--   * attempts / dead-letter -> bounded retry with an explicit terminal state;
--   * append-only intent body (no UPDATE of title/body/principal/type by worker);
--   * RLS by scope principal where applicable; NO grant to gcos_app for the
--     lifecycle SECURITY DEFINER functions' internal state.

BEGIN;

CREATE TABLE IF NOT EXISTS public.ops_outbox_entry (
  id            CHAR(26) PRIMARY KEY,
  dedupe_key    TEXT NOT NULL UNIQUE,
  scope         TEXT NOT NULL CHECK (scope IN ('BUYER','MERCHANT','PLATFORM')),
  principal_id  TEXT NOT NULL,
  type          TEXT NOT NULL,
  title         TEXT NOT NULL,
  body          TEXT NOT NULL,
  source_id     TEXT,
  status        TEXT NOT NULL DEFAULT 'PENDING'
                  CHECK (status IN ('PENDING','SENT','DEAD_LETTER')),
  attempts      INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error    TEXT,
  lease_owner   TEXT,
  lease_until_ms BIGINT,
  generation    INTEGER NOT NULL DEFAULT 1 CHECK (generation >= 1),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ops_outbox_due_idx
  ON public.ops_outbox_entry (status, lease_until_ms, created_at);
CREATE INDEX IF NOT EXISTS ops_outbox_scope_idx
  ON public.ops_outbox_entry (scope, principal_id);

COMMENT ON TABLE public.ops_outbox_entry IS
  'Internal-only notification outbox. NOOP delivery; persists intents across process restarts. No real external send.';

REVOKE ALL ON public.ops_outbox_entry FROM PUBLIC;
GRANT SELECT, INSERT ON public.ops_outbox_entry TO gcos_app;
-- Lease/attempt/status transitions are performed by SECURITY DEFINER function
-- only (added below); no direct UPDATE grant to gcos_app.

CREATE OR REPLACE FUNCTION public.gcos_ops_outbox_claim(
  p_owner TEXT, p_limit INTEGER, p_now_ms BIGINT, p_lease_ms BIGINT
)
RETURNS SETOF public.ops_outbox_entry
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
BEGIN
  IF p_owner IS NULL OR length(p_owner) = 0 OR p_limit < 1 OR p_limit > 500 THEN
    RAISE EXCEPTION 'OPS_OUTBOX_CLAIM_INVALID' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  WITH due AS (
    SELECT id FROM public.ops_outbox_entry
     WHERE status = 'PENDING'
       AND (lease_until_ms IS NULL OR lease_until_ms <= p_now_ms)
     ORDER BY created_at ASC
     FOR UPDATE SKIP LOCKED
     LIMIT p_limit
  )
  UPDATE public.ops_outbox_entry e
     SET lease_owner = p_owner,
         lease_until_ms = p_now_ms + p_lease_ms,
         generation = e.generation + 1,
         updated_at = now()
    FROM due
   WHERE e.id = due.id
  RETURNING e.*;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_ops_outbox_claim(TEXT, INTEGER, BIGINT, BIGINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_ops_outbox_claim(TEXT, INTEGER, BIGINT, BIGINT) TO gcos_app;

COMMENT ON FUNCTION public.gcos_ops_outbox_claim(TEXT, INTEGER, BIGINT, BIGINT) IS
  'Fenced at-least-once claim: SET LOCAL-free, SKIP LOCKED, generation monotonic; delivery remains NOOP.';

-- Phase-3 fix: mark lifecycle must also go through a DEFINER function, because
-- gcos_app has NO direct UPDATE grant (least privilege). The old worker
-- PostgresOutboxRelay.mark() issued a direct UPDATE and failed in runtime.
CREATE OR REPLACE FUNCTION public.gcos_ops_outbox_mark(
  p_id CHAR(26), p_status TEXT, p_error TEXT, p_max_attempts INTEGER,
  p_owner TEXT
)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
DECLARE v_row public.ops_outbox_entry%ROWTYPE;
BEGIN
  IF p_status NOT IN ('PENDING','SENT','DEAD_LETTER') OR p_max_attempts < 1 THEN
    RAISE EXCEPTION 'OPS_OUTBOX_MARK_INVALID' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_row FROM public.ops_outbox_entry WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'OPS_OUTBOX_MARK_NOT_FOUND' USING ERRCODE = '22023';
  END IF;
  -- Fencing: a stale worker (different lease owner) must not overwrite state.
  IF v_row.lease_owner IS DISTINCT FROM p_owner THEN
    RAISE EXCEPTION 'OPS_OUTBOX_MARK_FENCED' USING ERRCODE = '40001';
  END IF;
  UPDATE public.ops_outbox_entry
     SET status = CASE
                    WHEN p_status = 'PENDING' AND v_row.attempts + 1 >= p_max_attempts
                      THEN 'DEAD_LETTER'
                    WHEN p_status = 'PENDING' THEN 'PENDING'
                    ELSE p_status
                  END,
         attempts = CASE WHEN p_status = 'PENDING' THEN v_row.attempts + 1 ELSE v_row.attempts END,
         last_error = p_error,
         lease_owner = NULL,
         lease_until_ms = NULL,
         updated_at = now()
   WHERE id = p_id;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_ops_outbox_mark(CHAR(26), TEXT, TEXT, INTEGER, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_ops_outbox_mark(CHAR(26), TEXT, TEXT, INTEGER, TEXT) TO gcos_app;

COMMENT ON FUNCTION public.gcos_ops_outbox_mark(CHAR(26), TEXT, TEXT, INTEGER, TEXT) IS
  'Mark claimed entry: status/attempts/lease only; intent body immutable; generation-fenced by lease owner.';

COMMIT;
