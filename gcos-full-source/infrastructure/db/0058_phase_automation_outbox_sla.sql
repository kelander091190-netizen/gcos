-- GCOS next-commerce-media 0058: Outbox automatic worker v2 (durable backoff,
-- fencing, dead-letter, replay) + persistent SLA rule/instance/event store.
-- Isolated PG16 scratch verification only; NOT registered in the authoritative
-- V2 ledger (Phase B not authorized). Frozen 0001-0057 untouched.
-- Idempotent: ADD COLUMN IF NOT EXISTS / CREATE OR REPLACE / IF NOT EXISTS.

BEGIN;

/* ============================ Outbox worker v2 ============================ */

ALTER TABLE public.ops_outbox_entry
  ADD COLUMN IF NOT EXISTS next_attempt_at_ms BIGINT;

CREATE INDEX IF NOT EXISTS ops_outbox_due_v2_idx
  ON public.ops_outbox_entry (status, next_attempt_at_ms, lease_until_ms, created_at);

-- Claim due PENDING entries: lease expired (or never leased) AND backoff elapsed.
-- generation is monotonically increased; SKIP LOCKED gives multi-worker safety;
-- lease expiry gives crash recovery without manual intervention.
CREATE OR REPLACE FUNCTION public.gcos_ops_outbox_claim_v2(
  p_owner TEXT, p_limit INTEGER, p_now_ms BIGINT, p_lease_ms BIGINT
)
RETURNS SETOF public.ops_outbox_entry
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
BEGIN
  IF p_owner IS NULL OR length(p_owner) = 0 OR p_limit < 1 OR p_limit > 500
     OR p_lease_ms < 1000 OR p_lease_ms > 3600000 THEN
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

REVOKE ALL ON FUNCTION public.gcos_ops_outbox_claim_v2(TEXT, INTEGER, BIGINT, BIGINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_ops_outbox_claim_v2(TEXT, INTEGER, BIGINT, BIGINT) TO gcos_app;

-- Complete a claimed entry. Fenced by lease owner; only owner can mark.
CREATE OR REPLACE FUNCTION public.gcos_ops_outbox_complete_v2(
  p_id CHAR(26), p_owner TEXT
)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
DECLARE v_row public.ops_outbox_entry%ROWTYPE;
BEGIN
  SELECT * INTO v_row FROM public.ops_outbox_entry WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'OPS_OUTBOX_NOT_FOUND' USING ERRCODE = '22023';
  END IF;
  IF v_row.lease_owner IS DISTINCT FROM p_owner THEN
    RAISE EXCEPTION 'OPS_OUTBOX_FENCED' USING ERRCODE = '40001';
  END IF;
  IF v_row.status <> 'PENDING' THEN
    RAISE EXCEPTION 'OPS_OUTBOX_NOT_PENDING' USING ERRCODE = '22023';
  END IF;
  UPDATE public.ops_outbox_entry
     SET status = 'SENT',
         attempts = attempts + 1,
         last_error = NULL,
         lease_owner = NULL,
         lease_until_ms = NULL,
         next_attempt_at_ms = NULL,
         updated_at = now()
   WHERE id = p_id;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_ops_outbox_complete_v2(CHAR(26), TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_ops_outbox_complete_v2(CHAR(26), TEXT) TO gcos_app;

-- Record a failed attempt. attempts+1 >= max -> DEAD_LETTER (terminal, no
-- auto retry). Otherwise stay PENDING with next_attempt_at_ms = now + backoff.
CREATE OR REPLACE FUNCTION public.gcos_ops_outbox_fail_v2(
  p_id CHAR(26), p_owner TEXT, p_error TEXT, p_backoff_ms BIGINT, p_max_attempts INTEGER
)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
DECLARE v_row public.ops_outbox_entry%ROWTYPE;
        v_next INTEGER;
        v_status TEXT;
BEGIN
  IF p_max_attempts < 1 OR p_max_attempts > 50 OR p_backoff_ms < 0 OR p_backoff_ms > 86400000 THEN
    RAISE EXCEPTION 'OPS_OUTBOX_FAIL_INVALID' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_row FROM public.ops_outbox_entry WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'OPS_OUTBOX_NOT_FOUND' USING ERRCODE = '22023';
  END IF;
  IF v_row.lease_owner IS DISTINCT FROM p_owner THEN
    RAISE EXCEPTION 'OPS_OUTBOX_FENCED' USING ERRCODE = '40001';
  END IF;
  v_next := v_row.attempts + 1;
  IF v_next >= p_max_attempts THEN
    v_status := 'DEAD_LETTER';
  ELSE
    v_status := 'PENDING';
  END IF;
  UPDATE public.ops_outbox_entry
     SET status = v_status,
         attempts = v_next,
         last_error = left(coalesce(p_error, 'UNKNOWN'), 1000),
         lease_owner = NULL,
         lease_until_ms = NULL,
         next_attempt_at_ms = CASE WHEN v_status = 'PENDING'
                                   THEN (extract(epoch FROM now()) * 1000)::BIGINT + p_backoff_ms
                                   ELSE NULL END,
         updated_at = now()
   WHERE id = p_id;
  RETURN v_status;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_ops_outbox_fail_v2(CHAR(26), TEXT, TEXT, BIGINT, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_ops_outbox_fail_v2(CHAR(26), TEXT, TEXT, BIGINT, INTEGER) TO gcos_app;

-- Manual replay: DEAD_LETTER -> PENDING, attempts reset, backoff cleared.
CREATE OR REPLACE FUNCTION public.gcos_ops_outbox_replay(p_id CHAR(26))
RETURNS SETOF public.ops_outbox_entry
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
DECLARE v_row public.ops_outbox_entry%ROWTYPE;
BEGIN
  SELECT * INTO v_row FROM public.ops_outbox_entry WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'OPS_OUTBOX_NOT_FOUND' USING ERRCODE = '22023';
  END IF;
  IF v_row.status <> 'DEAD_LETTER' THEN
    RAISE EXCEPTION 'OPS_OUTBOX_REPLAY_NOT_DEAD_LETTER' USING ERRCODE = '22023';
  END IF;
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

REVOKE ALL ON FUNCTION public.gcos_ops_outbox_replay(CHAR(26)) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_ops_outbox_replay(CHAR(26)) TO gcos_app;

/* =============================== SLA engine =============================== */

CREATE TABLE IF NOT EXISTS public.ops_sla_rule (
  id                 CHAR(26) PRIMARY KEY,
  code               TEXT NOT NULL,
  version            INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  business_type      TEXT NOT NULL,
  trigger_event      TEXT NOT NULL,
  duration_seconds   INTEGER CHECK (duration_seconds IS NULL OR duration_seconds > 0),
  pause_allowed      BOOLEAN NOT NULL DEFAULT false,
  priority           TEXT NOT NULL DEFAULT 'MEDIUM' CHECK (priority IN ('LOW','MEDIUM','HIGH','URGENT')),
  warn_ratio         NUMERIC(4,3) NOT NULL DEFAULT 0.800 CHECK (warn_ratio > 0 AND warn_ratio <= 1),
  escalation_role    TEXT,
  enabled            BOOLEAN NOT NULL DEFAULT false,
  decision_status    TEXT NOT NULL DEFAULT 'PENDING_BUSINESS_DECISION'
                       CHECK (decision_status IN ('APPROVED','PENDING_BUSINESS_DECISION')),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (code, version)
);

CREATE TABLE IF NOT EXISTS public.ops_sla_instance (
  id                   CHAR(26) PRIMARY KEY,
  rule_id              CHAR(26) NOT NULL REFERENCES public.ops_sla_rule(id),
  rule_code            TEXT NOT NULL,
  rule_version         INTEGER NOT NULL,
  business_type        TEXT NOT NULL,
  business_ref         TEXT NOT NULL,
  tenant_id            CHAR(26),
  status               TEXT NOT NULL DEFAULT 'RUNNING'
                         CHECK (status IN ('RUNNING','PAUSED','WARNED','BREACHED','MET','CANCELLED')),
  started_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  due_at               TIMESTAMPTZ,
  paused_at            TIMESTAMPTZ,
  paused_total_seconds BIGINT NOT NULL DEFAULT 0 CHECK (paused_total_seconds >= 0),
  warned_at            TIMESTAMPTZ,
  breached_at          TIMESTAMPTZ,
  escalated_at         TIMESTAMPTZ,
  completed_at         TIMESTAMPTZ,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (rule_code, business_type, business_ref)
);
CREATE INDEX IF NOT EXISTS ops_sla_instance_due_idx
  ON public.ops_sla_instance (status, due_at);
CREATE INDEX IF NOT EXISTS ops_sla_instance_tenant_idx
  ON public.ops_sla_instance (tenant_id, status);

CREATE TABLE IF NOT EXISTS public.ops_sla_event (
  id              CHAR(26) PRIMARY KEY,
  instance_id     CHAR(26) NOT NULL REFERENCES public.ops_sla_instance(id),
  tenant_id       CHAR(26),
  event_type      TEXT NOT NULL
                    CHECK (event_type IN ('STARTED','WARNED','BREACHED','ESCALATED','PAUSED','RESUMED','MET','CANCELLED')),
  detail          JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ops_sla_event_instance_idx
  ON public.ops_sla_event (instance_id, created_at);

COMMENT ON TABLE public.ops_sla_rule IS
  'SLA rule definitions (versioned). Seeded disabled with decision_status=PENDING_BUSINESS_DECISION: no time limits are invented without business sign-off.';
COMMENT ON TABLE public.ops_sla_instance IS
  'One SLA clock per business entity (rule_code+business_type+business_ref unique). Pause/resume adjusts due_at.';
COMMENT ON TABLE public.ops_sla_event IS
  'Append-only SLA lifecycle events (STARTED/WARNED/BREACHED/ESCALATED/PAUSED/RESUMED/MET/CANCELLED).';

REVOKE ALL ON public.ops_sla_rule FROM PUBLIC;
ALTER TABLE public.ops_sla_rule ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ops_sla_rule FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ops_sla_rule_read ON public.ops_sla_rule;
CREATE POLICY ops_sla_rule_read ON public.ops_sla_rule
  FOR SELECT USING (true);
DROP POLICY IF EXISTS ops_sla_rule_platform_write ON public.ops_sla_rule;
CREATE POLICY ops_sla_rule_platform_write ON public.ops_sla_rule
  FOR ALL
  USING (current_setting('app.platform_ops_scope', true) = '1'
         AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL)
  WITH CHECK (current_setting('app.platform_ops_scope', true) = '1'
              AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL);
GRANT SELECT, INSERT, UPDATE ON public.ops_sla_rule TO gcos_app;

REVOKE ALL ON public.ops_sla_instance FROM PUBLIC;
ALTER TABLE public.ops_sla_instance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ops_sla_instance FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ops_sla_instance_tenant_platform_isolation ON public.ops_sla_instance;
CREATE POLICY ops_sla_instance_tenant_platform_isolation ON public.ops_sla_instance
  USING ((tenant_id IS NOT NULL AND tenant_id = public.gcos_tenant_id())
         OR (current_setting('app.platform_ops_scope', true) = '1'
             AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL))
  WITH CHECK ((tenant_id IS NOT NULL AND tenant_id = public.gcos_tenant_id())
              OR (current_setting('app.platform_ops_scope', true) = '1'
                  AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL));
GRANT SELECT, INSERT, UPDATE ON public.ops_sla_instance TO gcos_app;

REVOKE ALL ON public.ops_sla_event FROM PUBLIC;
ALTER TABLE public.ops_sla_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ops_sla_event FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ops_sla_event_tenant_platform_isolation ON public.ops_sla_event;
CREATE POLICY ops_sla_event_tenant_platform_isolation ON public.ops_sla_event
  FOR SELECT USING ((tenant_id IS NOT NULL AND tenant_id = public.gcos_tenant_id())
                    OR (current_setting('app.platform_ops_scope', true) = '1'
                        AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL));
DROP POLICY IF EXISTS ops_sla_event_insert_isolation ON public.ops_sla_event;
CREATE POLICY ops_sla_event_insert_isolation ON public.ops_sla_event
  FOR INSERT WITH CHECK ((tenant_id IS NOT NULL AND tenant_id = public.gcos_tenant_id())
                         OR (current_setting('app.platform_ops_scope', true) = '1'
                             AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL));
GRANT SELECT, INSERT ON public.ops_sla_event TO gcos_app;

-- Seed: rule shapes with NO invented durations. All disabled + pending decision.
INSERT INTO public.ops_sla_rule
  (id, code, version, business_type, trigger_event, duration_seconds, pause_allowed, priority, escalation_role, enabled, decision_status)
VALUES
  ('01J000000000000000000SLA01','REFUND_PROCESSING',1,'REFUND','refund.requested',NULL,true,'HIGH','PLATFORM_ADMIN',false,'PENDING_BUSINESS_DECISION'),
  ('01J000000000000000000SLA02','DISPUTE_PROCESSING',1,'DISPUTE','dispute.opened',NULL,false,'HIGH','PLATFORM_ADMIN',false,'PENDING_BUSINESS_DECISION'),
  ('01J000000000000000000SLA03','AFTERSALES_TASK',1,'OPS_TASK','task.created',NULL,true,'MEDIUM','PLATFORM_SUPPORT',false,'PENDING_BUSINESS_DECISION'),
  ('01J000000000000000000SLA04','TICKET_FIRST_RESPONSE',1,'TICKET','ticket.created',NULL,false,'MEDIUM','PLATFORM_SUPPORT',false,'PENDING_BUSINESS_DECISION'),
  ('01J000000000000000000SLA05','FILE_SCAN',1,'FILE','file.uploaded',NULL,false,'MEDIUM','PLATFORM_SRE',false,'PENDING_BUSINESS_DECISION'),
  ('01J000000000000000000SLA06','DISTRIBUTION_PUBLISH',1,'DISTRIBUTION','distribution.queued',NULL,false,'LOW','PLATFORM_SRE',false,'PENDING_BUSINESS_DECISION'),
  ('01J000000000000000000SLA07','OUTBOX_EVENT_DELIVERY',1,'OUTBOX','outbox.enqueued',NULL,false,'LOW','PLATFORM_SRE',false,'PENDING_BUSINESS_DECISION')
ON CONFLICT (code, version) DO NOTHING;

COMMIT;
