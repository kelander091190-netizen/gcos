-- GCOS MVP-05 · 0024 financial_ledger DOWN
--
-- SQL FILE CREATION / SOURCE REVIEW ONLY.
-- NOT EXECUTED. NO DATABASE CONNECTION. NO MIGRATION RUN. NO ROLE CHANGE.
--
-- Fail-closed Down migration. Financial history, journals, idempotency,
-- reversal state and audit records are append-only. A real execution MUST stop
-- rather than destroy evidence when any financial row exists. No frozen
-- Migration 0001–0023, V2 Ledger control file or historical DOWN database is
-- modified by this source file. Dedicated roles are intentionally retained.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Fail-closed evidence guard.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_count BIGINT := 0;
BEGIN
  SELECT
      (SELECT count(*) FROM public.financial_event) +
      (SELECT count(*) FROM public.financial_event_state_transition) +
      (SELECT count(*) FROM public.journal) +
      (SELECT count(*) FROM public.journal_line) +
      (SELECT count(*) FROM public.financial_observation) +
      (SELECT count(*) FROM public.financial_idempotency) +
      (SELECT count(*) FROM public.financial_operation) +
      (SELECT count(*) FROM public.financial_reversal_state) +
      (SELECT count(*) FROM public.ledger_recovery_task) +
      (SELECT count(*) FROM public.reconciliation_case) +
      (SELECT count(*) FROM public.financial_audit_log)
    INTO v_count;

  IF v_count > 0 THEN
    RAISE EXCEPTION 'FINANCIAL_LEDGER_DOWN_REFUSED_NONEMPTY'
      USING DETAIL = format('remaining_rows=%s', v_count), ERRCODE = '55000';
  END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- 2. Controlled DEFINER functions in reverse dependency order.
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.gcos_financial_open_reconciliation(JSONB);
DROP FUNCTION IF EXISTS public.gcos_financial_write_audit(JSONB);
DROP FUNCTION IF EXISTS public.gcos_financial_resolve_reversal_accounts(JSONB);
DROP FUNCTION IF EXISTS public.gcos_financial_upsert_reversal_state(JSONB);
DROP FUNCTION IF EXISTS public.gcos_financial_get_reversal_state(TEXT, TEXT, TEXT, BOOLEAN);
DROP FUNCTION IF EXISTS public.gcos_financial_record_observation(JSONB);
DROP FUNCTION IF EXISTS public.gcos_financial_get_journal(TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.gcos_financial_post_journal(JSONB);
DROP FUNCTION IF EXISTS public.gcos_financial_idempotency_finalize(TEXT, TEXT, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.gcos_financial_idempotency_insert(JSONB);
DROP FUNCTION IF EXISTS public.gcos_financial_idempotency_get(TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.gcos_financial_transition_event(JSONB);
DROP FUNCTION IF EXISTS public.gcos_financial_get_event(TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.gcos_financial_record_event(JSONB);

-- ---------------------------------------------------------------------------
-- 3. Triggers and policies are dropped with their tables, but are listed for
--    explicit fail-closed review.
-- ---------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_account_mapping_policy_immutable ON public.account_mapping_policy;
DROP TRIGGER IF EXISTS trg_financial_audit_immutable ON public.financial_audit_log;
DROP TRIGGER IF EXISTS trg_financial_observation_immutable ON public.financial_observation;
DROP TRIGGER IF EXISTS trg_journal_line_immutable ON public.journal_line;
DROP TRIGGER IF EXISTS trg_journal_immutable ON public.journal;
DROP TRIGGER IF EXISTS trg_financial_event_state_transition_immutable ON public.financial_event_state_transition;
DROP TRIGGER IF EXISTS trg_financial_event_immutable ON public.financial_event;

DROP POLICY IF EXISTS financial_idempotency_tenant_isolation ON public.financial_idempotency;
DROP POLICY IF EXISTS financial_event_tenant_isolation ON public.financial_event;
DROP POLICY IF EXISTS financial_event_state_transition_tenant_isolation ON public.financial_event_state_transition;
DROP POLICY IF EXISTS journal_tenant_isolation ON public.journal;
DROP POLICY IF EXISTS journal_line_tenant_isolation ON public.journal_line;
DROP POLICY IF EXISTS financial_observation_tenant_isolation ON public.financial_observation;
DROP POLICY IF EXISTS financial_operation_tenant_isolation ON public.financial_operation;
DROP POLICY IF EXISTS financial_reversal_state_tenant_isolation ON public.financial_reversal_state;
DROP POLICY IF EXISTS ledger_recovery_task_tenant_isolation ON public.ledger_recovery_task;
DROP POLICY IF EXISTS reconciliation_case_tenant_isolation ON public.reconciliation_case;
DROP POLICY IF EXISTS financial_audit_log_tenant_isolation ON public.financial_audit_log;

-- ---------------------------------------------------------------------------
-- 4. Tables in reverse dependency order. Roles are retained intentionally.
-- ---------------------------------------------------------------------------
DROP TABLE IF EXISTS public.financial_audit_log;
DROP TABLE IF EXISTS public.reconciliation_case;
DROP TABLE IF EXISTS public.settlement_report_batch;
DROP TABLE IF EXISTS public.ledger_recovery_task;
DROP TABLE IF EXISTS public.financial_reversal_state;
DROP TABLE IF EXISTS public.financial_operation;
DROP TABLE IF EXISTS public.financial_observation;
DROP TABLE IF EXISTS public.journal_line;
DROP TABLE IF EXISTS public.journal;
DROP TABLE IF EXISTS public.financial_event_state_transition;
DROP TABLE IF EXISTS public.financial_event;
DROP TABLE IF EXISTS public.financial_idempotency;
DROP TABLE IF EXISTS public.account_mapping_policy;
DROP TABLE IF EXISTS public.financial_account;

-- Helper functions are dropped only after dependent policies and triggers are
-- removed by the table DROP statements above.
DROP FUNCTION IF EXISTS public.gcos_financial_assert_owner_scope(TEXT, TEXT);
DROP FUNCTION IF EXISTS public.gcos_financial_assert_tenant(TEXT);
DROP FUNCTION IF EXISTS public.gcos_financial_platform_visible();
DROP FUNCTION IF EXISTS public.gcos_financial_immutable_guard();

COMMIT;
