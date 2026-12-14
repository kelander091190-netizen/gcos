-- GCOS MVP-05 PAY-EI · 0023 payment_event_intake DOWN
--
-- SQL FILE CREATION / SOURCE REVIEW ONLY.
-- NOT EXECUTED. NO DATABASE CONNECTION. NO MIGRATION RUN.
--
-- This Down is fail-closed for append-only evidence tables. If any audit or
-- event identity row exists, a real execution MUST stop rather than destroy
-- payment evidence. No frozen Migration 0001–0022 is modified.

BEGIN;

-- Fail-closed evidence guard.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.provider_event_inbox) THEN
    RAISE EXCEPTION 'PAY_EI_DOWN_EVENT_EVIDENCE_NOT_EMPTY' USING ERRCODE = '55000';
  END IF;
  IF EXISTS (SELECT 1 FROM public.event_conflict_record) THEN
    RAISE EXCEPTION 'PAY_EI_DOWN_CONFLICT_EVIDENCE_NOT_EMPTY' USING ERRCODE = '55000';
  END IF;
  IF EXISTS (SELECT 1 FROM public.payment_state_transition_audit) THEN
    RAISE EXCEPTION 'PAY_EI_DOWN_TRANSITION_AUDIT_NOT_EMPTY' USING ERRCODE = '55000';
  END IF;
  IF EXISTS (SELECT 1 FROM public.recovery_audit) THEN
    RAISE EXCEPTION 'PAY_EI_DOWN_RECOVERY_AUDIT_NOT_EMPTY' USING ERRCODE = '55000';
  END IF;
END
$$;

-- Controlled DEFINER functions first.
DROP FUNCTION IF EXISTS public.gcos_pay_ei_list_unknown_operations();
DROP FUNCTION IF EXISTS public.gcos_pay_ei_get_operation(TEXT);
DROP FUNCTION IF EXISTS public.gcos_pay_ei_list_due_alerts(BIGINT, INTEGER);
DROP FUNCTION IF EXISTS public.gcos_pay_ei_claim_alert(TEXT, TEXT, BIGINT, BIGINT);
DROP FUNCTION IF EXISTS public.gcos_pay_ei_mark_alert_sent(TEXT, TEXT, INTEGER);
DROP FUNCTION IF EXISTS public.gcos_pay_ei_mark_alert_failed(TEXT, TEXT, INTEGER, TEXT, INTEGER, BIGINT, BIGINT);
DROP FUNCTION IF EXISTS public.gcos_pay_ei_list_due_tasks(BIGINT, INTEGER);
DROP FUNCTION IF EXISTS public.gcos_pay_ei_claim_task(TEXT, TEXT, BIGINT, BIGINT);
DROP FUNCTION IF EXISTS public.gcos_pay_ei_complete_task(TEXT, TEXT, INTEGER);
DROP FUNCTION IF EXISTS public.gcos_pay_ei_fail_task(TEXT, TEXT, INTEGER, TEXT);
DROP FUNCTION IF EXISTS public.gcos_pay_ei_reap_expired_tasks(BIGINT);
DROP FUNCTION IF EXISTS public.gcos_pay_ei_append_only_guard();

-- Tables in reverse dependency order. Policies and triggers are dropped with
-- their tables.
DROP TABLE IF EXISTS public.recovery_audit;
DROP TABLE IF EXISTS public.worker_task;
DROP TABLE IF EXISTS public.alert_outbox;
DROP TABLE IF EXISTS public.payment_state_transition_audit;
DROP TABLE IF EXISTS public.operation_attempt;
DROP TABLE IF EXISTS public.operation_control;
DROP TABLE IF EXISTS public.payment_operation;
DROP TABLE IF EXISTS public.payment_state;
DROP TABLE IF EXISTS public.event_conflict_record;
DROP TABLE IF EXISTS public.provider_event_inbox;

COMMIT;
