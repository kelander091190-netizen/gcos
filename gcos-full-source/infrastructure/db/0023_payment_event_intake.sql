-- GCOS MVP-05 PAY-EI · 0023 payment_event_intake — PostgreSQL persistence
--
-- SQL FILE CREATION / SOURCE REVIEW ONLY.
-- NOT EXECUTED. NO DATABASE CONNECTION. NO MIGRATION RUN. NO ROLE CHANGE.
--
-- Authority: GCOS-MVP05-PAYMENT-EVENT-PERSISTENCE-POSTGRES-001
--            FOUNDER APPROVED — SOURCE IMPLEMENTATION ONLY.
--
-- Frozen boundaries preserved:
--   * 0001–0022 Up/Down files are NOT modified.
--   * postgres_migration_ledger_control_v2.sql and its baseline extension are
--     NOT modified. This migration is NOT registered in the frozen 48-row
--     registry; registration requires separate execution authorization.
--   * PAY-SM reducer, payment.ts, webhook.ts, amount.ts, order.service.ts are
--     NOT modified.
--   * Existing roles, table privileges and RLS policies are NOT changed; only
--     NEW objects receive grants.
--   * New DEFINER functions require a SEPARATE acceptance script; existing
--     DEF-27 / DEF-30 scripts are not weakened or renumbered.
--   * Append-only guards are SECURITY INVOKER trigger functions and do not
--     enter the DEFINER count.
--
-- Conventions:
--   * tenant-scoped tables: RLS ENABLE + FORCE, policy tenant_id = gcos_tenant_id()
--   * worker maintenance tables are reached by controlled SECURITY DEFINER
--     functions owned by gcos_platform_definer_rls (BYPASSRLS) with fixed
--     search_path = pg_catalog, public, pg_temp.
--   * 23505 classification is by constraint name in the adapter, never by
--     SQLSTATE alone.
--   * Lock order: operation_control -> operation_attempt.
--   * UNKNOWN is never interpreted as COMMITTED or ROLLED_BACK.

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. Preconditions. No role is created or altered here.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_s1_owner') THEN
    RAISE EXCEPTION 'PAY_EI_PRECONDITION_FAILED: gcos_s1_owner missing' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_app') THEN
    RAISE EXCEPTION 'PAY_EI_PRECONDITION_FAILED: gcos_app missing' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_test_app') THEN
    RAISE EXCEPTION 'PAY_EI_PRECONDITION_FAILED: gcos_test_app missing' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_platform_definer_rls') THEN
    RAISE EXCEPTION 'PAY_EI_PRECONDITION_FAILED: gcos_platform_definer_rls missing' USING ERRCODE = '55000';
  END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- 1. Provider event identity. L1 = (provider, external_event_id).
--    First digest/summary are immutable by trigger and by REVOKE.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.provider_event_inbox (
  l1_key            TEXT        NOT NULL,
  provider          TEXT        NOT NULL,
  external_event_id TEXT        NOT NULL,
  tenant_id         CHAR(26)    NOT NULL,
  payment_intent_id CHAR(26)    NOT NULL,
  first_digest      CHAR(64)    NOT NULL,
  first_summary     TEXT        NOT NULL,
  event_type        TEXT        NOT NULL,
  created_at_ms     BIGINT      NOT NULL,
  immutable         BOOLEAN     NOT NULL DEFAULT TRUE,

  CONSTRAINT provider_event_inbox_pkey PRIMARY KEY (l1_key),
  CONSTRAINT provider_event_inbox_l1_uq UNIQUE (provider, external_event_id),
  CONSTRAINT provider_event_inbox_digest_chk
    CHECK (first_digest ~ '^[0-9a-f]{64}$'),
  CONSTRAINT provider_event_inbox_immutable_chk CHECK (immutable IS TRUE)
);

CREATE INDEX IF NOT EXISTS provider_event_inbox_tenant_idx
  ON public.provider_event_inbox (tenant_id, payment_intent_id, created_at_ms DESC);

-- ---------------------------------------------------------------------------
-- 2. DEC-003-1 conflict isolation. First summary is never overwritten.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.event_conflict_record (
  conflict_id       TEXT        NOT NULL,
  tenant_id         CHAR(26)    NOT NULL,
  provider          TEXT        NOT NULL,
  external_event_id TEXT        NOT NULL,
  first_digest      CHAR(64)    NOT NULL,
  conflict_digest   CHAR(64)    NOT NULL,
  reason            TEXT        NOT NULL,
  created_at_ms     BIGINT      NOT NULL,

  CONSTRAINT event_conflict_record_pkey PRIMARY KEY (conflict_id),
  CONSTRAINT event_conflict_first_conflict_uq
    UNIQUE (tenant_id, provider, external_event_id, conflict_digest),
  CONSTRAINT event_conflict_digests_chk
    CHECK (first_digest ~ '^[0-9a-f]{64}$' AND conflict_digest ~ '^[0-9a-f]{64}$')
);

-- ---------------------------------------------------------------------------
-- 3. PAY-SM state projection. seenEventIds/seenEventDigests are jsonb.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payment_state (
  tenant_id          CHAR(26)    NOT NULL,
  payment_intent_id  CHAR(26)    NOT NULL,
  state              TEXT        NOT NULL,
  seen_event_ids     JSONB       NOT NULL DEFAULT '[]'::jsonb,
  seen_event_digests JSONB       NOT NULL DEFAULT '{}'::jsonb,
  updated_at_ms      BIGINT      NOT NULL,

  CONSTRAINT payment_state_pkey PRIMARY KEY (tenant_id, payment_intent_id),
  CONSTRAINT payment_state_name_chk CHECK (
    state IN (
      'requires_payment','processing','succeeded','failed','cancelled',
      'unknown_review','needs_review'
    )
  )
);

-- ---------------------------------------------------------------------------
-- 4. Operation / control / attempt. Unified lock order:
--    operation_control -> operation_attempt.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payment_operation (
  operation_id      TEXT        NOT NULL,
  tenant_id         CHAR(26)    NOT NULL,
  provider          TEXT        NOT NULL,
  external_event_id TEXT        NOT NULL,
  payment_intent_id CHAR(26)    NOT NULL,
  l1_key            TEXT        NOT NULL,
  expected_generation INTEGER   NOT NULL DEFAULT 1,
  active_attempt_id TEXT        NOT NULL,
  status            TEXT        NOT NULL,
  side_effect_status TEXT       NOT NULL,
  updated_at_ms     BIGINT      NOT NULL,

  CONSTRAINT payment_operation_pkey PRIMARY KEY (operation_id),
  CONSTRAINT payment_operation_expected_generation_chk CHECK (expected_generation >= 1),
  CONSTRAINT payment_operation_status_chk CHECK (
    status IN ('IN_PROGRESS','CONFIRMED_COMMITTED','CONFIRMED_ROLLED_BACK','UNKNOWN')
  ),
  CONSTRAINT payment_operation_side_effect_chk CHECK (
    side_effect_status IN ('NONE','FULFILLED','ALREADY_FULFILLED','REJECTED','DEFERRED')
  )
);

CREATE INDEX IF NOT EXISTS payment_operation_event_idx
  ON public.payment_operation (tenant_id, external_event_id, updated_at_ms DESC);

CREATE TABLE IF NOT EXISTS public.operation_control (
  operation_id      TEXT        NOT NULL,
  tenant_id         CHAR(26)    NOT NULL,
  expected_generation INTEGER   NOT NULL DEFAULT 1,
  active_attempt_id TEXT        NOT NULL,
  status            TEXT        NOT NULL,
  updated_at_ms     BIGINT      NOT NULL,

  CONSTRAINT operation_control_pkey PRIMARY KEY (operation_id),
  CONSTRAINT operation_control_generation_chk CHECK (expected_generation >= 1),
  CONSTRAINT operation_control_status_chk CHECK (
    status IN ('IN_PROGRESS','CONFIRMED_COMMITTED','CONFIRMED_ROLLED_BACK','UNKNOWN')
  )
);

CREATE TABLE IF NOT EXISTS public.operation_attempt (
  attempt_id        TEXT        NOT NULL,
  tenant_id         CHAR(26)    NOT NULL,
  operation_id      TEXT        NOT NULL,
  generation        INTEGER     NOT NULL,
  state             TEXT        NOT NULL,
  lease_owner       TEXT        NULL,
  lease_until_ms    BIGINT      NULL,
  created_at_ms     BIGINT      NOT NULL,
  updated_at_ms     BIGINT      NOT NULL,

  CONSTRAINT operation_attempt_pkey PRIMARY KEY (attempt_id),
  CONSTRAINT operation_attempt_operation_generation_uq UNIQUE (operation_id, generation),
  CONSTRAINT operation_attempt_generation_chk CHECK (generation >= 1),
  CONSTRAINT operation_attempt_state_chk CHECK (
    state IN ('PENDING','IN_PROGRESS','DONE','FAILED')
  )
);

-- ---------------------------------------------------------------------------
-- 5. Append-only transition audit. fact.to is stored as to_state.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payment_state_transition_audit (
  audit_id           TEXT        NOT NULL,
  tenant_id          CHAR(26)    NOT NULL,
  payment_intent_id  CHAR(26)    NOT NULL,
  external_event_id  TEXT        NOT NULL,
  operation_id       TEXT        NOT NULL,
  from_state         TEXT        NOT NULL,
  to_state           TEXT        NOT NULL,
  event_type         TEXT        NOT NULL,
  reason             TEXT        NOT NULL,
  fulfillment_signal TEXT        NOT NULL,
  result_kind        TEXT        NOT NULL,
  requires_alert     BOOLEAN     NOT NULL,
  recorded_at_ms     BIGINT      NOT NULL,

  CONSTRAINT payment_state_transition_audit_pkey PRIMARY KEY (audit_id),
  CONSTRAINT payment_state_transition_audit_event_uq
    UNIQUE (tenant_id, external_event_id, operation_id),
  CONSTRAINT payment_state_transition_fulfillment_chk
    CHECK (fulfillment_signal IN ('NONE','CANDIDATE'))
);

CREATE INDEX IF NOT EXISTS payment_state_transition_audit_intent_idx
  ON public.payment_state_transition_audit (tenant_id, payment_intent_id, recorded_at_ms DESC);

-- ---------------------------------------------------------------------------
-- 6. Alert outbox. Dedupe key is unique; external delivery is at-least-once.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.alert_outbox (
  alert_id           TEXT        NOT NULL,
  tenant_id          CHAR(26)    NOT NULL,
  dedupe_key         TEXT        NOT NULL,
  type               TEXT        NOT NULL,
  external_event_id  TEXT        NOT NULL,
  payment_intent_id  CHAR(26)    NOT NULL,
  payload            JSONB       NOT NULL DEFAULT '{}'::jsonb,
  state              TEXT        NOT NULL,
  attempts           INTEGER     NOT NULL DEFAULT 0,
  available_at_ms    BIGINT      NOT NULL DEFAULT 0,
  lease_owner        TEXT        NULL,
  lease_until_ms     BIGINT      NULL,
  generation         INTEGER     NOT NULL DEFAULT 1,
  last_error         TEXT        NULL,
  created_at_ms      BIGINT      NOT NULL DEFAULT 0,

  CONSTRAINT alert_outbox_pkey PRIMARY KEY (alert_id),
  CONSTRAINT alert_outbox_dedupe_uq UNIQUE (tenant_id, dedupe_key),
  CONSTRAINT alert_outbox_state_chk CHECK (
    state IN ('PENDING','SENDING','SENT','DEAD_LETTER')
  ),
  CONSTRAINT alert_outbox_attempts_chk CHECK (attempts >= 0),
  CONSTRAINT alert_outbox_generation_chk CHECK (generation >= 1),
  CONSTRAINT alert_outbox_type_chk CHECK (
    type IN ('EVENT_ID_CONFLICT','EVIDENCE_MISMATCH_QUARANTINE','UNKNOWN_RECOVERY')
  )
);

CREATE INDEX IF NOT EXISTS alert_outbox_due_idx
  ON public.alert_outbox (state, available_at_ms, lease_until_ms);

-- ---------------------------------------------------------------------------
-- 7. Worker task / T-reap. claim does not advance generation; reap does.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.worker_task (
  task_id            TEXT        NOT NULL,
  type               TEXT        NOT NULL,
  tenant_id          CHAR(26)    NOT NULL,
  operation_id       TEXT        NOT NULL,
  external_event_id  TEXT        NOT NULL,
  payment_intent_id  CHAR(26)    NOT NULL,
  state              TEXT        NOT NULL,
  generation         INTEGER     NOT NULL DEFAULT 1,
  attempt_id         TEXT        NULL,
  lease_owner        TEXT        NULL,
  lease_until_ms     BIGINT      NULL,
  attempts           INTEGER     NOT NULL DEFAULT 0,
  last_error         TEXT        NULL,
  created_at_ms      BIGINT      NOT NULL,

  CONSTRAINT worker_task_pkey PRIMARY KEY (task_id),
  CONSTRAINT worker_task_type_chk CHECK (type IN ('RECOVER_UNKNOWN','FULFILLMENT')),
  CONSTRAINT worker_task_state_chk CHECK (state IN ('PENDING','IN_PROGRESS','DONE')),
  CONSTRAINT worker_task_generation_chk CHECK (generation >= 1),
  CONSTRAINT worker_task_attempts_chk CHECK (attempts >= 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS worker_task_recover_uq
  ON public.worker_task (operation_id, type)
  WHERE type = 'RECOVER_UNKNOWN' AND state <> 'DONE';

CREATE INDEX IF NOT EXISTS worker_task_due_idx
  ON public.worker_task (state, lease_until_ms, created_at_ms);

-- ---------------------------------------------------------------------------
-- 8. Recovery audit. Append-only; evidence_ref is globally unique.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.recovery_audit (
  recovery_id        TEXT        NOT NULL,
  tenant_id          CHAR(26)    NOT NULL,
  operation_id       TEXT        NOT NULL,
  generation         INTEGER     NOT NULL,
  attempt_id         TEXT        NOT NULL,
  recovery_type      TEXT        NOT NULL,
  evidence_ref       TEXT        NOT NULL,
  decision           TEXT        NOT NULL,
  created_at_ms      BIGINT      NOT NULL,

  CONSTRAINT recovery_audit_pkey PRIMARY KEY (recovery_id),
  CONSTRAINT recovery_audit_evidence_ref_uq UNIQUE (evidence_ref),
  CONSTRAINT recovery_audit_decision_chk CHECK (
    decision IN ('CONFIRMED_COMMITTED','CONFIRMED_ROLLED_BACK','STILL_UNKNOWN')
  )
);

-- ---------------------------------------------------------------------------
-- 9. RLS ENABLE + FORCE on every tenant-scoped table.
-- ---------------------------------------------------------------------------
ALTER TABLE public.provider_event_inbox          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_event_inbox          FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS pay_ei_provider_event_inbox_isolation ON public.provider_event_inbox;
CREATE POLICY pay_ei_provider_event_inbox_isolation ON public.provider_event_inbox
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());

ALTER TABLE public.event_conflict_record         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_conflict_record         FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS pay_ei_event_conflict_isolation ON public.event_conflict_record;
CREATE POLICY pay_ei_event_conflict_isolation ON public.event_conflict_record
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());

ALTER TABLE public.payment_state                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_state                 FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS pay_ei_payment_state_isolation ON public.payment_state;
CREATE POLICY pay_ei_payment_state_isolation ON public.payment_state
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());

ALTER TABLE public.payment_operation             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_operation             FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS pay_ei_payment_operation_isolation ON public.payment_operation;
CREATE POLICY pay_ei_payment_operation_isolation ON public.payment_operation
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());

ALTER TABLE public.operation_control             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operation_control             FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS pay_ei_operation_control_isolation ON public.operation_control;
CREATE POLICY pay_ei_operation_control_isolation ON public.operation_control
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());

ALTER TABLE public.operation_attempt             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operation_attempt             FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS pay_ei_operation_attempt_isolation ON public.operation_attempt;
CREATE POLICY pay_ei_operation_attempt_isolation ON public.operation_attempt
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());

ALTER TABLE public.payment_state_transition_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_state_transition_audit FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS pay_ei_transition_audit_isolation ON public.payment_state_transition_audit;
CREATE POLICY pay_ei_transition_audit_isolation ON public.payment_state_transition_audit
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());

ALTER TABLE public.alert_outbox                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alert_outbox                  FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS pay_ei_alert_outbox_isolation ON public.alert_outbox;
CREATE POLICY pay_ei_alert_outbox_isolation ON public.alert_outbox
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());

ALTER TABLE public.worker_task                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.worker_task                   FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS pay_ei_worker_task_isolation ON public.worker_task;
CREATE POLICY pay_ei_worker_task_isolation ON public.worker_task
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());

ALTER TABLE public.recovery_audit                ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recovery_audit                FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS pay_ei_recovery_audit_isolation ON public.recovery_audit;
CREATE POLICY pay_ei_recovery_audit_isolation ON public.recovery_audit
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());

-- ---------------------------------------------------------------------------
-- 10. Ownership and minimal grants on NEW objects only.
-- ---------------------------------------------------------------------------
ALTER TABLE public.provider_event_inbox          OWNER TO gcos_s1_owner;
ALTER TABLE public.event_conflict_record         OWNER TO gcos_s1_owner;
ALTER TABLE public.payment_state                 OWNER TO gcos_s1_owner;
ALTER TABLE public.payment_operation             OWNER TO gcos_s1_owner;
ALTER TABLE public.operation_control             OWNER TO gcos_s1_owner;
ALTER TABLE public.operation_attempt             OWNER TO gcos_s1_owner;
ALTER TABLE public.payment_state_transition_audit OWNER TO gcos_s1_owner;
ALTER TABLE public.alert_outbox                  OWNER TO gcos_s1_owner;
ALTER TABLE public.worker_task                   OWNER TO gcos_s1_owner;
ALTER TABLE public.recovery_audit                OWNER TO gcos_s1_owner;

REVOKE ALL ON public.provider_event_inbox FROM PUBLIC, gcos_app, gcos_test_app;
GRANT SELECT, INSERT ON public.provider_event_inbox TO gcos_app;

REVOKE ALL ON public.event_conflict_record FROM PUBLIC, gcos_app, gcos_test_app;
GRANT SELECT, INSERT ON public.event_conflict_record TO gcos_app;

REVOKE ALL ON public.payment_state FROM PUBLIC, gcos_app, gcos_test_app;
GRANT SELECT, INSERT ON public.payment_state TO gcos_app;
GRANT UPDATE (state, seen_event_ids, seen_event_digests, updated_at_ms) ON public.payment_state TO gcos_app;

REVOKE ALL ON public.payment_operation FROM PUBLIC, gcos_app, gcos_test_app;
GRANT SELECT, INSERT ON public.payment_operation TO gcos_app;
GRANT UPDATE (status, side_effect_status, updated_at_ms) ON public.payment_operation TO gcos_app;

REVOKE ALL ON public.operation_control FROM PUBLIC, gcos_app, gcos_test_app;
GRANT SELECT, INSERT ON public.operation_control TO gcos_app;
GRANT UPDATE (expected_generation, active_attempt_id, status, updated_at_ms) ON public.operation_control TO gcos_app;

REVOKE ALL ON public.operation_attempt FROM PUBLIC, gcos_app, gcos_test_app;
GRANT SELECT, INSERT ON public.operation_attempt TO gcos_app;
GRANT UPDATE (state, lease_owner, lease_until_ms, updated_at_ms) ON public.operation_attempt TO gcos_app;

REVOKE ALL ON public.payment_state_transition_audit FROM PUBLIC, gcos_app, gcos_test_app;
GRANT SELECT, INSERT ON public.payment_state_transition_audit TO gcos_app;

REVOKE ALL ON public.alert_outbox FROM PUBLIC, gcos_app, gcos_test_app;
GRANT SELECT, INSERT ON public.alert_outbox TO gcos_app;

REVOKE ALL ON public.worker_task FROM PUBLIC, gcos_app, gcos_test_app;
GRANT SELECT, INSERT ON public.worker_task TO gcos_app;

REVOKE ALL ON public.recovery_audit FROM PUBLIC, gcos_app, gcos_test_app;
GRANT SELECT, INSERT ON public.recovery_audit TO gcos_app;

-- Worker-facing DEFINER functions need controlled DML on new tables only.
GRANT SELECT, UPDATE ON public.payment_operation TO gcos_platform_definer_rls;
GRANT SELECT, UPDATE ON public.alert_outbox TO gcos_platform_definer_rls;
GRANT SELECT, UPDATE ON public.worker_task TO gcos_platform_definer_rls;

-- ---------------------------------------------------------------------------
-- 11. Append-only guards. SECURITY INVOKER trigger functions; not DEF-counted.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_pay_ei_append_only_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $fn$
BEGIN
  RAISE EXCEPTION 'PAY_EI_APPEND_ONLY_VIOLATION'
    USING ERRCODE = '55000',
          DETAIL = format('table=%s op=%s', TG_TABLE_NAME, TG_OP);
END
$fn$;

ALTER FUNCTION public.gcos_pay_ei_append_only_guard() OWNER TO gcos_s1_owner;
REVOKE ALL ON FUNCTION public.gcos_pay_ei_append_only_guard() FROM PUBLIC, gcos_app, gcos_test_app;

DROP TRIGGER IF EXISTS pay_ei_provider_event_inbox_append_only ON public.provider_event_inbox;
CREATE TRIGGER pay_ei_provider_event_inbox_append_only
  BEFORE UPDATE OR DELETE ON public.provider_event_inbox
  FOR EACH ROW EXECUTE FUNCTION public.gcos_pay_ei_append_only_guard();

DROP TRIGGER IF EXISTS pay_ei_event_conflict_record_append_only ON public.event_conflict_record;
CREATE TRIGGER pay_ei_event_conflict_record_append_only
  BEFORE UPDATE OR DELETE ON public.event_conflict_record
  FOR EACH ROW EXECUTE FUNCTION public.gcos_pay_ei_append_only_guard();

DROP TRIGGER IF EXISTS pay_ei_transition_audit_append_only ON public.payment_state_transition_audit;
CREATE TRIGGER pay_ei_transition_audit_append_only
  BEFORE UPDATE OR DELETE ON public.payment_state_transition_audit
  FOR EACH ROW EXECUTE FUNCTION public.gcos_pay_ei_append_only_guard();

DROP TRIGGER IF EXISTS pay_ei_recovery_audit_append_only ON public.recovery_audit;
CREATE TRIGGER pay_ei_recovery_audit_append_only
  BEFORE UPDATE OR DELETE ON public.recovery_audit
  FOR EACH ROW EXECUTE FUNCTION public.gcos_pay_ei_append_only_guard();

-- ---------------------------------------------------------------------------
-- 12. Controlled SECURITY DEFINER worker functions.
--     All use fixed search_path. All are REVOKE PUBLIC/test; only gcos_app
--     receives EXECUTE. No function modifies existing roles or objects.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_pay_ei_list_unknown_operations()
RETURNS SETOF public.payment_operation
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
  SELECT * FROM public.payment_operation
   WHERE status = 'UNKNOWN'
   ORDER BY updated_at_ms ASC
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_pay_ei_get_operation(p_operation_id TEXT)
RETURNS public.payment_operation
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
  SELECT * FROM public.payment_operation WHERE operation_id = p_operation_id
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_pay_ei_list_due_alerts(p_now_ms BIGINT, p_limit INTEGER)
RETURNS SETOF public.alert_outbox
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
  SELECT * FROM public.alert_outbox
   WHERE (state = 'PENDING' OR (state = 'SENDING' AND lease_until_ms <= p_now_ms))
     AND available_at_ms <= p_now_ms
   ORDER BY available_at_ms ASC
   LIMIT p_limit
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_pay_ei_claim_alert(
  p_alert_id TEXT, p_worker_id TEXT, p_now_ms BIGINT, p_lease_ms BIGINT
)
RETURNS public.alert_outbox
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_row public.alert_outbox;
BEGIN
  UPDATE public.alert_outbox
     SET state = 'SENDING',
         lease_owner = p_worker_id,
         lease_until_ms = p_now_ms + p_lease_ms,
         generation = generation + 1
   WHERE alert_id = p_alert_id
     AND state NOT IN ('SENT','DEAD_LETTER')
     AND (state = 'PENDING' OR lease_until_ms <= p_now_ms)
  RETURNING * INTO v_row;
  RETURN v_row;
END
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_pay_ei_mark_alert_sent(
  p_alert_id TEXT, p_worker_id TEXT, p_generation INTEGER
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_count INTEGER;
BEGIN
  UPDATE public.alert_outbox
     SET state = 'SENT', lease_owner = NULL, lease_until_ms = NULL
   WHERE alert_id = p_alert_id
     AND lease_owner = p_worker_id
     AND generation = p_generation
     AND state = 'SENDING';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count > 0;
END
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_pay_ei_mark_alert_failed(
  p_alert_id TEXT, p_worker_id TEXT, p_generation INTEGER,
  p_error TEXT, p_max_attempts INTEGER, p_retry_delay_ms BIGINT, p_now_ms BIGINT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_count INTEGER;
BEGIN
  UPDATE public.alert_outbox
     SET attempts = attempts + 1,
         last_error = p_error,
         lease_owner = NULL,
         lease_until_ms = NULL,
         state = CASE
           WHEN attempts + 1 >= p_max_attempts THEN 'DEAD_LETTER'
           ELSE 'PENDING'
         END,
         available_at_ms = CASE
           WHEN attempts + 1 >= p_max_attempts THEN available_at_ms
           ELSE p_now_ms + p_retry_delay_ms
         END
   WHERE alert_id = p_alert_id
     AND lease_owner = p_worker_id
     AND generation = p_generation
     AND state = 'SENDING';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count > 0;
END
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_pay_ei_list_due_tasks(p_now_ms BIGINT, p_limit INTEGER)
RETURNS SETOF public.worker_task
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
  SELECT * FROM public.worker_task
   WHERE state = 'PENDING'
      OR (state = 'IN_PROGRESS' AND lease_until_ms <= p_now_ms)
   ORDER BY created_at_ms ASC
   LIMIT p_limit
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_pay_ei_claim_task(
  p_task_id TEXT, p_worker_id TEXT, p_now_ms BIGINT, p_lease_ms BIGINT
)
RETURNS public.worker_task
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_row public.worker_task;
BEGIN
  UPDATE public.worker_task
     SET state = 'IN_PROGRESS',
         lease_owner = p_worker_id,
         lease_until_ms = p_now_ms + p_lease_ms,
         attempt_id = p_task_id || '-attempt-' || generation
   WHERE task_id = p_task_id
     AND state <> 'DONE'
     AND (state = 'PENDING' OR lease_until_ms <= p_now_ms)
  RETURNING * INTO v_row;
  RETURN v_row;
END
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_pay_ei_complete_task(
  p_task_id TEXT, p_worker_id TEXT, p_generation INTEGER
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_count INTEGER;
BEGIN
  UPDATE public.worker_task
     SET state = 'DONE', lease_owner = NULL, lease_until_ms = NULL
   WHERE task_id = p_task_id
     AND state = 'IN_PROGRESS'
     AND lease_owner = p_worker_id
     AND generation = p_generation;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count > 0;
END
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_pay_ei_fail_task(
  p_task_id TEXT, p_worker_id TEXT, p_generation INTEGER, p_error TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_count INTEGER;
BEGIN
  UPDATE public.worker_task
     SET state = 'PENDING',
         lease_owner = NULL,
         lease_until_ms = NULL,
         attempt_id = NULL,
         attempts = attempts + 1,
         last_error = p_error
   WHERE task_id = p_task_id
     AND state = 'IN_PROGRESS'
     AND lease_owner = p_worker_id
     AND generation = p_generation;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count > 0;
END
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_pay_ei_reap_expired_tasks(p_now_ms BIGINT)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_count INTEGER;
BEGIN
  UPDATE public.worker_task
     SET state = 'PENDING',
         lease_owner = NULL,
         lease_until_ms = NULL,
         attempt_id = NULL,
         generation = generation + 1
   WHERE state = 'IN_PROGRESS'
     AND lease_until_ms <= p_now_ms;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END
$fn$;

-- Owner/ACL of all new DEFINER functions.
DO $$
DECLARE
  f RECORD;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS sig
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND p.proname IN (
         'gcos_pay_ei_list_unknown_operations',
         'gcos_pay_ei_get_operation',
         'gcos_pay_ei_list_due_alerts',
         'gcos_pay_ei_claim_alert',
         'gcos_pay_ei_mark_alert_sent',
         'gcos_pay_ei_mark_alert_failed',
         'gcos_pay_ei_list_due_tasks',
         'gcos_pay_ei_claim_task',
         'gcos_pay_ei_complete_task',
         'gcos_pay_ei_fail_task',
         'gcos_pay_ei_reap_expired_tasks'
       )
  LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO gcos_platform_definer_rls', f.sig);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, gcos_test_app', f.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO gcos_app', f.sig);
  END LOOP;
END
$$;

COMMENT ON TABLE public.provider_event_inbox IS
  'PAY-EI L1 provider event identity. First digest/summary immutable; 23505 name provider_event_inbox_l1_uq.';
COMMENT ON TABLE public.operation_control IS
  'PAY-EI operation control row. Always lock before operation_attempt.';
COMMENT ON TABLE public.payment_state_transition_audit IS
  'Append-only PAY-SM fact projection. fact.to stored as to_state.';

COMMIT;
