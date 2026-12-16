-- GCOS next-platform-security-commerce-media — 0061 Outbox fencing v3 (Up).
--
-- Context: GCOS-NEXT-PLATFORM-SECURITY-COMMERCE-AND-MEDIA-CLOSURE-001 (A group).
--
-- Defect closed (measured on the delivery branch):
--   * 0058 gcos_ops_outbox_complete_v2 / gcos_ops_outbox_fail_v2 only check
--     `lease_owner`; they never check `generation` nor `lease_until_ms`, so a
--     stale worker whose lease already expired (and whose entry was re-claimed
--     by a second worker) can still overwrite state.
--   * 0058 gcos_ops_outbox_replay(CHAR(26)) has NO platform authorization
--     boundary at all: gcos_app may EXECUTE it directly, so any tenant-scoped
--     request path that reaches the function can resurrect a DEAD_LETTER entry.
--
-- Scope of this file (append-only; no frozen 0001..0060 file is modified):
--   1. new table  public.ops_outbox_delivery_attempt (per-attempt audit trail)
--   2. new functions gcos_ops_outbox_{claim,renew,complete,fail,dead_letter,replay}_v3
--   3. REVOKE EXECUTE on the three unsafe 0058 functions from gcos_app
--   4. indexes for due-scan and fencing verification
--
-- ERRCODE contract: 22023 invalid parameter, 40001 fencing conflict,
-- 42501 authorization failure.
--
-- Idempotent: CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS /
-- CREATE OR REPLACE FUNCTION / DROP TRIGGER IF EXISTS + CREATE TRIGGER.
-- Down: 0061_phase_outbox_fencing_v3.down.sql restores the exact pre-0061 ACL
-- (re-GRANT EXECUTE of the three 0058 functions to gcos_app).
-- Execution: isolated PG16 scratch databases only; ledger registration is a
-- separate decision (Phase B not authorized).

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. Preconditions (raise, never silently continue).
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_app') THEN
    RAISE EXCEPTION 'NEXT_0061_PRECONDITION_FAILED: role gcos_app missing' USING ERRCODE = '55000';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_app' AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'NEXT_0061_PRECONDITION_FAILED: gcos_app must be NOSUPERUSER NOBYPASSRLS' USING ERRCODE = '55000';
  END IF;
  IF to_regclass('public.ops_outbox_entry') IS NULL
     OR to_regclass('public.ops_audit_entry') IS NULL THEN
    RAISE EXCEPTION 'NEXT_0061_PRECONDITION_FAILED: ops_outbox_entry / ops_audit_entry missing (0031/0032)' USING ERRCODE = '55000';
  END IF;
  IF to_regprocedure('public.gcos_ops_outbox_claim_v2(text,integer,bigint,bigint)') IS NULL
     OR to_regprocedure('public.gcos_ops_outbox_complete_v2(character,text)') IS NULL
     OR to_regprocedure('public.gcos_ops_outbox_fail_v2(character,text,text,bigint,integer)') IS NULL
     OR to_regprocedure('public.gcos_ops_outbox_replay(character)') IS NULL THEN
    RAISE EXCEPTION 'NEXT_0061_PRECONDITION_FAILED: 0058 outbox v2 functions missing' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'ops_outbox_entry'
                    AND column_name = 'next_attempt_at_ms') THEN
    RAISE EXCEPTION 'NEXT_0061_PRECONDITION_FAILED: ops_outbox_entry.next_attempt_at_ms missing (0058)' USING ERRCODE = '55000';
  END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- 1. public.ops_outbox_delivery_attempt
--    Authorization follows ops_outbox_entry (0031): NOT tenant data, it is the
--    internal notification relay, therefore NO RLS here (same documented
--    platform-intent exception as ops_outbox_entry). gcos_app gets
--    SELECT/INSERT/UPDATE only — never DELETE, never TRUNCATE.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ops_outbox_delivery_attempt (
  id              CHAR(26) PRIMARY KEY,
  entry_id        CHAR(26) NOT NULL REFERENCES public.ops_outbox_entry(id),
  attempt_no      INTEGER  NOT NULL CHECK (attempt_no >= 1),
  generation      BIGINT   NOT NULL,
  worker_owner    TEXT     NOT NULL CHECK (length(worker_owner) BETWEEN 1 AND 200),
  idempotency_key TEXT     NOT NULL CHECK (length(idempotency_key) BETWEEN 1 AND 200),
  sink_name       TEXT,
  status          TEXT     NOT NULL
                    CHECK (status IN ('IN_PROGRESS','SUCCEEDED','FAILED','UNKNOWN','FENCED')),
  external_ref    TEXT,
  error_code      TEXT,
  error_message   TEXT,
  started_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ops_outbox_delivery_attempt_entry_attempt_uq UNIQUE (entry_id, attempt_no)
);

COMMENT ON TABLE public.ops_outbox_delivery_attempt IS
  'Per-attempt delivery trail for ops_outbox_entry (0061). One row per worker attempt; IN_PROGRESS -> terminal only; DELETE forbidden by trigger.';
COMMENT ON COLUMN public.ops_outbox_delivery_attempt.generation IS
  'ops_outbox_entry.generation observed by the worker when the attempt started (fencing token).';
COMMENT ON COLUMN public.ops_outbox_delivery_attempt.status IS
  'IN_PROGRESS -> SUCCEEDED | FAILED | UNKNOWN | FENCED. FENCED = the worker lost the lease (generation/lease CAS failed).';

CREATE INDEX IF NOT EXISTS ops_outbox_delivery_attempt_entry_started_idx
  ON public.ops_outbox_delivery_attempt (entry_id, started_at DESC);
CREATE INDEX IF NOT EXISTS ops_outbox_delivery_attempt_in_progress_idx
  ON public.ops_outbox_delivery_attempt (entry_id)
  WHERE status = 'IN_PROGRESS';
CREATE INDEX IF NOT EXISTS ops_outbox_delivery_attempt_worker_idx
  ON public.ops_outbox_delivery_attempt (worker_owner, started_at DESC);

REVOKE ALL ON TABLE public.ops_outbox_delivery_attempt FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON TABLE public.ops_outbox_delivery_attempt TO gcos_app;
REVOKE DELETE, TRUNCATE ON TABLE public.ops_outbox_delivery_attempt FROM gcos_app;

-- Append-only-per-attempt guard: IN_PROGRESS may only move to a terminal state
-- and only status / finished_at / external_ref / error_code / error_message may
-- change. DELETE is refused for every role (triggers fire for superusers too).
CREATE OR REPLACE FUNCTION public.gcos_ops_outbox_delivery_attempt_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $fn$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'OPS_OUTBOX_ATTEMPT_DELETE_FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  IF OLD.status <> 'IN_PROGRESS' THEN
    RAISE EXCEPTION 'OPS_OUTBOX_ATTEMPT_UPDATE_FORBIDDEN: attempt already final (status=%)', OLD.status
      USING ERRCODE = '22023';
  END IF;
  IF NEW.status NOT IN ('SUCCEEDED','FAILED','UNKNOWN','FENCED') THEN
    RAISE EXCEPTION 'OPS_OUTBOX_ATTEMPT_UPDATE_FORBIDDEN: status must move IN_PROGRESS -> terminal (got %)', NEW.status
      USING ERRCODE = '22023';
  END IF;
  IF NEW.id               IS DISTINCT FROM OLD.id
     OR NEW.entry_id      IS DISTINCT FROM OLD.entry_id
     OR NEW.attempt_no    IS DISTINCT FROM OLD.attempt_no
     OR NEW.generation    IS DISTINCT FROM OLD.generation
     OR NEW.worker_owner  IS DISTINCT FROM OLD.worker_owner
     OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
     OR NEW.sink_name     IS DISTINCT FROM OLD.sink_name
     OR NEW.started_at    IS DISTINCT FROM OLD.started_at
     OR NEW.created_at    IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'OPS_OUTBOX_ATTEMPT_UPDATE_FORBIDDEN: only status/finished_at/external_ref/error_code/error_message may change'
      USING ERRCODE = '22023';
  END IF;
  IF NEW.finished_at IS NULL THEN
    RAISE EXCEPTION 'OPS_OUTBOX_ATTEMPT_UPDATE_FORBIDDEN: finished_at is required on a terminal transition'
      USING ERRCODE = '22023';
  END IF;

  RETURN NEW;
END
$fn$;

DROP TRIGGER IF EXISTS ops_outbox_delivery_attempt_guard_trg ON public.ops_outbox_delivery_attempt;
CREATE TRIGGER ops_outbox_delivery_attempt_guard_trg
  BEFORE UPDATE OR DELETE ON public.ops_outbox_delivery_attempt
  FOR EACH ROW EXECUTE FUNCTION public.gcos_ops_outbox_delivery_attempt_guard();

REVOKE ALL ON FUNCTION public.gcos_ops_outbox_delivery_attempt_guard() FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- 2. Outbox worker v3 functions (all SECURITY DEFINER, fixed search_path).
-- ---------------------------------------------------------------------------

-- 2.1 claim: same semantics as v2 (backoff + lease expiry + SKIP LOCKED),
--     generation monotonically increased so every claim is a new fencing token.
CREATE OR REPLACE FUNCTION public.gcos_ops_outbox_claim_v3(
  p_owner TEXT, p_limit INTEGER, p_now_ms BIGINT, p_lease_ms BIGINT
)
RETURNS SETOF public.ops_outbox_entry
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
BEGIN
  IF p_owner IS NULL OR length(p_owner) = 0 OR length(p_owner) > 200
     OR p_limit IS NULL OR p_limit < 1 OR p_limit > 500
     OR p_now_ms IS NULL OR p_now_ms < 0
     OR p_lease_ms IS NULL OR p_lease_ms < 1000 OR p_lease_ms > 3600000 THEN
    RAISE EXCEPTION 'OPS_OUTBOX_CLAIM_INVALID' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  WITH due AS (
    SELECT id FROM public.ops_outbox_entry
     WHERE status = 'PENDING'
       AND (lease_until_ms IS NULL OR lease_until_ms <= p_now_ms)
       AND (next_attempt_at_ms IS NULL OR next_attempt_at_ms <= p_now_ms)
     ORDER BY created_at ASC, id ASC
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

REVOKE ALL ON FUNCTION public.gcos_ops_outbox_claim_v3(TEXT, INTEGER, BIGINT, BIGINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_ops_outbox_claim_v3(TEXT, INTEGER, BIGINT, BIGINT) TO gcos_app;

COMMENT ON FUNCTION public.gcos_ops_outbox_claim_v3(TEXT, INTEGER, BIGINT, BIGINT) IS
  '0061 fenced claim: PENDING + lease expired + backoff elapsed, FOR UPDATE SKIP LOCKED, generation+1.';

-- 2.2 renew: CAS on (id, lease_owner, generation, status=PENDING) with a
--     NON-expired lease. Returns FALSE instead of raising so a worker can
--     abandon quietly; parameter errors still raise 22023.
CREATE OR REPLACE FUNCTION public.gcos_ops_outbox_renew_v3(
  p_id CHAR(26), p_owner TEXT, p_generation BIGINT, p_now_ms BIGINT, p_lease_ms BIGINT
)
RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
DECLARE v_ok BOOLEAN := false;
BEGIN
  IF p_id IS NULL OR length(btrim(p_id)) = 0
     OR p_owner IS NULL OR length(p_owner) = 0 OR length(p_owner) > 200
     OR p_generation IS NULL OR p_generation < 1
     OR p_now_ms IS NULL OR p_now_ms < 0
     OR p_lease_ms IS NULL OR p_lease_ms < 1000 OR p_lease_ms > 3600000 THEN
    RAISE EXCEPTION 'OPS_OUTBOX_RENEW_INVALID' USING ERRCODE = '22023';
  END IF;

  UPDATE public.ops_outbox_entry
     SET lease_until_ms = p_now_ms + p_lease_ms,
         updated_at = now()
   WHERE id = p_id
     AND lease_owner = p_owner
     AND generation = p_generation
     AND status = 'PENDING'
     AND lease_until_ms IS NOT NULL
     AND lease_until_ms > p_now_ms
  RETURNING true INTO v_ok;

  RETURN COALESCE(v_ok, false);
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_ops_outbox_renew_v3(CHAR(26), TEXT, BIGINT, BIGINT, BIGINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_ops_outbox_renew_v3(CHAR(26), TEXT, BIGINT, BIGINT, BIGINT) TO gcos_app;

COMMENT ON FUNCTION public.gcos_ops_outbox_renew_v3(CHAR(26), TEXT, BIGINT, BIGINT, BIGINT) IS
  '0061 lease renewal CAS (id+owner+generation+PENDING+unexpired lease). FALSE = lost the fence.';

-- 2.3 complete: full CAS (status + owner + generation + unexpired lease).
--     Any mismatch (including a missing row) raises OPS_OUTBOX_FENCED / 40001.
CREATE OR REPLACE FUNCTION public.gcos_ops_outbox_complete_v3(
  p_id CHAR(26), p_owner TEXT, p_generation BIGINT, p_now_ms BIGINT
)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
DECLARE v_status TEXT;
BEGIN
  IF p_id IS NULL OR length(btrim(p_id)) = 0
     OR p_owner IS NULL OR length(p_owner) = 0 OR length(p_owner) > 200
     OR p_generation IS NULL OR p_generation < 1
     OR p_now_ms IS NULL OR p_now_ms < 0 THEN
    RAISE EXCEPTION 'OPS_OUTBOX_COMPLETE_INVALID' USING ERRCODE = '22023';
  END IF;

  UPDATE public.ops_outbox_entry
     SET status = 'SENT',
         attempts = attempts + 1,
         last_error = NULL,
         lease_owner = NULL,
         lease_until_ms = NULL,
         next_attempt_at_ms = NULL,
         updated_at = now()
   WHERE id = p_id
     AND status = 'PENDING'
     AND lease_owner = p_owner
     AND generation = p_generation
     AND (lease_until_ms IS NULL OR lease_until_ms > p_now_ms)
  RETURNING status INTO v_status;

  IF v_status IS NULL THEN
    RAISE EXCEPTION 'OPS_OUTBOX_FENCED' USING ERRCODE = '40001';
  END IF;

  RETURN v_status;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_ops_outbox_complete_v3(CHAR(26), TEXT, BIGINT, BIGINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_ops_outbox_complete_v3(CHAR(26), TEXT, BIGINT, BIGINT) TO gcos_app;

COMMENT ON FUNCTION public.gcos_ops_outbox_complete_v3(CHAR(26), TEXT, BIGINT, BIGINT) IS
  '0061 fenced complete: CAS on status+lease_owner+generation+lease expiry; mismatch raises OPS_OUTBOX_FENCED (40001). Returns SENT.';

-- 2.4 fail: same CAS; attempts+1 >= max -> DEAD_LETTER, otherwise PENDING with
--     next_attempt_at_ms = p_now_ms + p_backoff_ms (deterministic, caller clock).
CREATE OR REPLACE FUNCTION public.gcos_ops_outbox_fail_v3(
  p_id CHAR(26), p_owner TEXT, p_generation BIGINT, p_error TEXT,
  p_backoff_ms BIGINT, p_max_attempts INTEGER, p_now_ms BIGINT
)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
DECLARE v_status TEXT;
BEGIN
  IF p_id IS NULL OR length(btrim(p_id)) = 0
     OR p_owner IS NULL OR length(p_owner) = 0 OR length(p_owner) > 200
     OR p_generation IS NULL OR p_generation < 1
     OR p_backoff_ms IS NULL OR p_backoff_ms < 0 OR p_backoff_ms > 86400000
     OR p_max_attempts IS NULL OR p_max_attempts < 1 OR p_max_attempts > 50
     OR p_now_ms IS NULL OR p_now_ms < 0 THEN
    RAISE EXCEPTION 'OPS_OUTBOX_FAIL_INVALID' USING ERRCODE = '22023';
  END IF;

  UPDATE public.ops_outbox_entry
     SET status = CASE WHEN attempts + 1 >= p_max_attempts THEN 'DEAD_LETTER' ELSE 'PENDING' END,
         attempts = attempts + 1,
         last_error = left(coalesce(p_error, 'UNKNOWN'), 1000),
         lease_owner = NULL,
         lease_until_ms = NULL,
         next_attempt_at_ms = CASE WHEN attempts + 1 >= p_max_attempts
                                   THEN NULL
                                   ELSE p_now_ms + p_backoff_ms END,
         updated_at = now()
   WHERE id = p_id
     AND status = 'PENDING'
     AND lease_owner = p_owner
     AND generation = p_generation
     AND (lease_until_ms IS NULL OR lease_until_ms > p_now_ms)
  RETURNING status INTO v_status;

  IF v_status IS NULL THEN
    RAISE EXCEPTION 'OPS_OUTBOX_FENCED' USING ERRCODE = '40001';
  END IF;

  RETURN v_status;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_ops_outbox_fail_v3(CHAR(26), TEXT, BIGINT, TEXT, BIGINT, INTEGER, BIGINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_ops_outbox_fail_v3(CHAR(26), TEXT, BIGINT, TEXT, BIGINT, INTEGER, BIGINT) TO gcos_app;

COMMENT ON FUNCTION public.gcos_ops_outbox_fail_v3(CHAR(26), TEXT, BIGINT, TEXT, BIGINT, INTEGER, BIGINT) IS
  '0061 fenced fail: CAS as complete_v3; returns PENDING (backoff) or DEAD_LETTER (attempts+1 >= max).';

-- 2.5 dead_letter: forced terminal transition under the same fence.
--     attempts is NOT incremented: a forced dead-letter is an operator/worker
--     decision, not a delivery attempt (last_error still records p_error).
CREATE OR REPLACE FUNCTION public.gcos_ops_outbox_dead_letter_v3(
  p_id CHAR(26), p_owner TEXT, p_generation BIGINT, p_error TEXT, p_now_ms BIGINT
)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
DECLARE v_status TEXT;
BEGIN
  IF p_id IS NULL OR length(btrim(p_id)) = 0
     OR p_owner IS NULL OR length(p_owner) = 0 OR length(p_owner) > 200
     OR p_generation IS NULL OR p_generation < 1
     OR p_now_ms IS NULL OR p_now_ms < 0 THEN
    RAISE EXCEPTION 'OPS_OUTBOX_DEAD_LETTER_INVALID' USING ERRCODE = '22023';
  END IF;

  UPDATE public.ops_outbox_entry
     SET status = 'DEAD_LETTER',
         last_error = left(coalesce(p_error, 'FORCED_DEAD_LETTER'), 1000),
         lease_owner = NULL,
         lease_until_ms = NULL,
         next_attempt_at_ms = NULL,
         updated_at = now()
   WHERE id = p_id
     AND status = 'PENDING'
     AND lease_owner = p_owner
     AND generation = p_generation
     AND (lease_until_ms IS NULL OR lease_until_ms > p_now_ms)
  RETURNING status INTO v_status;

  IF v_status IS NULL THEN
    RAISE EXCEPTION 'OPS_OUTBOX_FENCED' USING ERRCODE = '40001';
  END IF;

  RETURN v_status;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_ops_outbox_dead_letter_v3(CHAR(26), TEXT, BIGINT, TEXT, BIGINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_ops_outbox_dead_letter_v3(CHAR(26), TEXT, BIGINT, TEXT, BIGINT) TO gcos_app;

COMMENT ON FUNCTION public.gcos_ops_outbox_dead_letter_v3(CHAR(26), TEXT, BIGINT, TEXT, BIGINT) IS
  '0061 fenced forced dead-letter (attempts unchanged). Returns DEAD_LETTER.';

-- 2.6 replay: platform-only. Both platform GUCs are required INSIDE the
--     function; a tenant-scoped caller cannot resurrect a DEAD_LETTER entry.
--     The audit row is written in the same transaction as the state change.
CREATE OR REPLACE FUNCTION public.gcos_ops_outbox_replay_v3(
  p_id CHAR(26), p_reason TEXT
)
RETURNS SETOF public.ops_outbox_entry
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
DECLARE v_scope  TEXT := current_setting('app.platform_ops_scope', true);
        v_actor  TEXT := NULLIF(current_setting('app.platform_actor_id', true), '');
        v_role   TEXT := NULLIF(current_setting('app.platform_actor_role', true), '');
        v_req    TEXT := NULLIF(current_setting('app.request_id', true), '');
        v_status TEXT;
        v_audit  TEXT;
BEGIN
  IF v_scope IS DISTINCT FROM '1' OR v_actor IS NULL THEN
    RAISE EXCEPTION 'OPS_OUTBOX_REPLAY_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  IF p_id IS NULL OR length(btrim(p_id)) = 0
     OR p_reason IS NULL OR length(btrim(p_reason)) = 0 OR length(p_reason) > 1000 THEN
    RAISE EXCEPTION 'OPS_OUTBOX_REPLAY_INVALID' USING ERRCODE = '22023';
  END IF;

  SELECT status INTO v_status
    FROM public.ops_outbox_entry
   WHERE id = p_id
     FOR UPDATE;

  IF v_status IS NULL THEN
    RAISE EXCEPTION 'OPS_OUTBOX_NOT_FOUND' USING ERRCODE = '22023';
  END IF;
  IF v_status <> 'DEAD_LETTER' THEN
    RAISE EXCEPTION 'OPS_OUTBOX_REPLAY_NOT_DEAD_LETTER' USING ERRCODE = '22023';
  END IF;

  v_audit := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 26));
  INSERT INTO public.ops_audit_entry
    (id, actor_scope, actor_id, actor_role, action, target, reason, result, request_id)
  VALUES
    (v_audit, 'PLATFORM', v_actor, v_role, 'OUTBOX_REPLAY', p_id, p_reason, 'REPLAY', v_req);

  RETURN QUERY
  UPDATE public.ops_outbox_entry
     SET status = 'PENDING',
         attempts = 0,
         lease_owner = NULL,
         lease_until_ms = NULL,
         next_attempt_at_ms = NULL,
         updated_at = now()
   WHERE id = p_id
  RETURNING *;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_ops_outbox_replay_v3(CHAR(26), TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_ops_outbox_replay_v3(CHAR(26), TEXT) TO gcos_app;

COMMENT ON FUNCTION public.gcos_ops_outbox_replay_v3(CHAR(26), TEXT) IS
  '0061 platform-only replay: requires app.platform_ops_scope=1 AND non-empty app.platform_actor_id (else 42501); DEAD_LETTER only; writes ops_audit_entry in the same transaction.';

-- ---------------------------------------------------------------------------
-- 3. Remove the unsafe 0058 entry points from gcos_app.
--    (Down restores these three GRANTs; PUBLIC stays revoked as in 0058.)
-- ---------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.gcos_ops_outbox_complete_v2(CHAR(26), TEXT) FROM gcos_app;
REVOKE EXECUTE ON FUNCTION public.gcos_ops_outbox_fail_v2(CHAR(26), TEXT, TEXT, BIGINT, INTEGER) FROM gcos_app;
REVOKE EXECUTE ON FUNCTION public.gcos_ops_outbox_replay(CHAR(26)) FROM gcos_app;

-- ---------------------------------------------------------------------------
-- 4. Indexes for due scan / fencing verification.
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS ops_outbox_pending_due_v3_idx
  ON public.ops_outbox_entry (lease_until_ms, next_attempt_at_ms, created_at)
  WHERE status = 'PENDING';
CREATE INDEX IF NOT EXISTS ops_outbox_fencing_v3_idx
  ON public.ops_outbox_entry (id, lease_owner, generation);

COMMIT;
