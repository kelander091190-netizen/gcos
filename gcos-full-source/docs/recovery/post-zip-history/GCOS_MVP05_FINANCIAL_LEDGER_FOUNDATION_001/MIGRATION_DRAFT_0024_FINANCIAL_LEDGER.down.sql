-- DESIGN DRAFT ONLY — DO NOT EXECUTE
-- GCOS-MVP05-FINANCIAL-LEDGER-FOUNDATION-001
-- Proposed Migration: 0024_financial_ledger.down.sql
--
-- Fail-closed Down migration for the financial ledger foundation.
-- This file has NOT been executed. It does not delete audit data and does not
-- modify 0001-0023 or the V2 Ledger control file.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Refuse Down if any financial fact, state transition or audit record exists.
--    Financial history is append-only; a non-empty ledger requires an explicit
--    founder/finance-approved data-retention procedure, not a routine Down.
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
      (SELECT count(*) FROM public.financial_audit_log) +
      (SELECT count(*) FROM public.reconciliation_case)
    INTO v_count;

  IF v_count > 0 THEN
    RAISE EXCEPTION 'FINANCIAL_LEDGER_DOWN_REFUSED_NONEMPTY'
      USING DETAIL = format('remaining_rows=%s', v_count);
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Drop triggers and functions in reverse dependency order.
-- ---------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_account_mapping_policy_immutable ON account_mapping_policy;
DROP TRIGGER IF EXISTS trg_financial_audit_immutable ON financial_audit_log;
DROP TRIGGER IF EXISTS trg_journal_line_immutable ON journal_line;
DROP TRIGGER IF EXISTS trg_journal_immutable ON journal;
DROP TRIGGER IF EXISTS trg_financial_event_state_transition_immutable ON financial_event_state_transition;
DROP TRIGGER IF EXISTS trg_financial_event_immutable ON financial_event;

DROP FUNCTION IF EXISTS public.gcos_financial_assert_tenant(CHAR(26));
DROP FUNCTION IF EXISTS public.gcos_financial_immutable_guard();

-- Authorized implementation functions must be listed here at source-implementation time.

-- ---------------------------------------------------------------------------
-- 3. Drop policies.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS financial_audit_log_tenant_isolation ON financial_audit_log;
DROP POLICY IF EXISTS reconciliation_case_tenant_isolation ON reconciliation_case;
DROP POLICY IF EXISTS ledger_recovery_task_tenant_isolation ON ledger_recovery_task;
DROP POLICY IF EXISTS financial_operation_tenant_isolation ON financial_operation;
DROP POLICY IF EXISTS financial_observation_tenant_isolation ON financial_observation;
DROP POLICY IF EXISTS journal_line_tenant_isolation ON journal_line;
DROP POLICY IF EXISTS journal_tenant_isolation ON journal;
DROP POLICY IF EXISTS financial_event_state_transition_tenant_isolation ON financial_event_state_transition;
DROP POLICY IF EXISTS financial_event_tenant_isolation ON financial_event;

-- ---------------------------------------------------------------------------
-- 4. Drop tables in reverse dependency order.
-- ---------------------------------------------------------------------------
DROP TABLE IF EXISTS financial_audit_log;
DROP TABLE IF EXISTS reconciliation_case;
DROP TABLE IF EXISTS settlement_report_batch;
DROP TABLE IF EXISTS ledger_recovery_task;
DROP TABLE IF EXISTS financial_operation;
DROP TABLE IF EXISTS financial_observation;
DROP TABLE IF EXISTS journal_line;
DROP TABLE IF EXISTS journal;
DROP TABLE IF EXISTS financial_event_state_transition;
DROP TABLE IF EXISTS financial_event;
DROP TABLE IF EXISTS financial_idempotency;
DROP TABLE IF EXISTS account_mapping_policy;
DROP TABLE IF EXISTS financial_account;

COMMIT;
