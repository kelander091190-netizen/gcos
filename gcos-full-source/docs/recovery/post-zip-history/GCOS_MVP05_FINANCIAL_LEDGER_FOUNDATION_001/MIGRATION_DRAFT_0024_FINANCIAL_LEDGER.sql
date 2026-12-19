-- DESIGN DRAFT ONLY — DO NOT EXECUTE
-- GCOS-MVP05-FINANCIAL-LEDGER-FOUNDATION-001
-- Proposed Migration: 0024_financial_ledger.sql
--
-- This file is a design artifact. It has NOT been executed. It does NOT create
-- roles, alter existing roles, modify 0001-0023, modify V2 Ledger control files,
-- connect to a database, or move funds.
--
-- Preconditions for a future authorized implementation:
--  1. Founder authorization for source implementation and Migration 0024.
--  2. V2 Ledger confirms 0023 is UP CURRENT and 0024 is the next registered version.
--  3. Finance confirms account mapping policy and revenue recognition timing.
--  4. Decision on DR-FL-003 / OPEN-2 amount mapping is recorded.
--  5. Decision on a dedicated financial owner role and grants is recorded.
--  6. Decision on DR-FL-009 / DR-FL-010 is recorded before production posting.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Platform configuration: Chart of Accounts and mapping policy
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS financial_account (
  account_id        CHAR(26) PRIMARY KEY,
  code              TEXT NOT NULL,
  name              TEXT NOT NULL,
  account_type      TEXT NOT NULL CHECK (account_type IN (
    'ASSET','LIABILITY','EQUITY','REVENUE','CONTRA_REVENUE',
    'EXPENSE','CLEARING','MEMO_OBSERVATION')),
  normal_balance    TEXT NOT NULL CHECK (normal_balance IN ('DEBIT','CREDIT','NONE')),
  posting_enabled   BOOLEAN NOT NULL,
  requires_reason   BOOLEAN NOT NULL DEFAULT false,
  status            TEXT NOT NULL CHECK (status IN ('DRAFT','ENABLED','DISABLED','HISTORY')),
  policy_version    INT NOT NULL CHECK (policy_version > 0),
  effective_from    TIMESTAMPTZ NOT NULL,
  effective_to      TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT financial_account_memo_no_posting_chk CHECK (
    account_type <> 'MEMO_OBSERVATION' OR posting_enabled = false),
  CONSTRAINT financial_account_normal_balance_chk CHECK (
    (account_type = 'MEMO_OBSERVATION' AND normal_balance = 'NONE') OR
    (account_type <> 'MEMO_OBSERVATION' AND normal_balance IN ('DEBIT','CREDIT'))
  ),
  CONSTRAINT financial_account_code_version_uq
    UNIQUE (code, policy_version, effective_from),
  CONSTRAINT financial_account_period_chk
    CHECK (effective_to IS NULL OR effective_to > effective_from)
);

CREATE TABLE IF NOT EXISTS account_mapping_policy (
  policy_id           CHAR(26) PRIMARY KEY,
  policy_version      INT NOT NULL CHECK (policy_version > 0),
  event_type          TEXT NOT NULL,
  source_domain       TEXT NOT NULL CHECK (source_domain IN (
    'ORDER','PAYMENT','REFUND','PROVIDER','SETTLEMENT','FEE','RECONCILIATION')),
  fee_responsibility  TEXT,
  debit_account_code  TEXT NOT NULL,
  credit_account_code TEXT NOT NULL,
  currency_scope      TEXT NOT NULL DEFAULT 'TRANSACTION',
  status              TEXT NOT NULL CHECK (status IN ('DRAFT','ENABLED','DISABLED','HISTORY')),
  effective_from      TIMESTAMPTZ NOT NULL,
  effective_to        TIMESTAMPTZ,
  requires_reason     BOOLEAN NOT NULL DEFAULT false,
  created_by          CHAR(26),
  approved_by         CHAR(26),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT account_mapping_policy_period_chk
    CHECK (effective_to IS NULL OR effective_to > effective_from)
);
CREATE UNIQUE INDEX IF NOT EXISTS account_mapping_policy_version_uq
  ON account_mapping_policy (
    policy_version, event_type, source_domain,
    COALESCE(fee_responsibility, ''::text),
    debit_account_code, credit_account_code
  );

CREATE TABLE IF NOT EXISTS financial_idempotency (
  id                CHAR(26) PRIMARY KEY,
  scope             TEXT NOT NULL,
  tenant_id         CHAR(26),
  idempotency_key   TEXT NOT NULL,
  request_hash      CHAR(64) NOT NULL,
  first_event_id    CHAR(26) NOT NULL,
  first_journal_id  CHAR(26),
  outcome           TEXT NOT NULL CHECK (outcome IN (
    'INSERTED','DUPLICATE_NOOP','FINANCIAL_IDEMPOTENCY_CONFLICT','NEEDS_REVIEW')),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS financial_idempotency_scope_tenant_key_uq
  ON financial_idempotency (scope, COALESCE(tenant_id, ''::text), idempotency_key);

-- ---------------------------------------------------------------------------
-- 2. Immutable financial facts, state transitions and journal
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS financial_event (
  event_id           CHAR(26) PRIMARY KEY,
  owner_scope        TEXT NOT NULL CHECK (owner_scope IN ('TENANT','PLATFORM')),
  tenant_id          CHAR(26),
  event_type         TEXT NOT NULL,
  source_domain      TEXT NOT NULL CHECK (source_domain IN (
    'ORDER','PAYMENT','REFUND','PROVIDER','SETTLEMENT','FEE','RECONCILIATION')),
  external_reference TEXT,
  idempotency_scope  TEXT NOT NULL,
  idempotency_key    TEXT NOT NULL,
  request_hash       CHAR(64) NOT NULL,
  first_digest       CHAR(64) NOT NULL,
  amount_minor       BIGINT NOT NULL CHECK (amount_minor >= 0 AND amount_minor <= 9007199254740991),
  currency           CHAR(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  source_currency    CHAR(3),
  settlement_currency CHAR(3),
  fx_rate            TEXT,
  fx_provider        TEXT,
  fx_timestamp       TIMESTAMPTZ,
  rounding_delta     BIGINT,
  effective_at       TIMESTAMPTZ NOT NULL,
  recorded_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  policy_version     INT NOT NULL,
  payload_sha256     CHAR(64) NOT NULL,
  recorded_state     TEXT NOT NULL CHECK (recorded_state IN ('OBSERVED','NEEDS_REVIEW')),
  CONSTRAINT financial_event_scope_chk CHECK (
    (owner_scope = 'TENANT' AND tenant_id IS NOT NULL) OR
    (owner_scope = 'PLATFORM' AND tenant_id IS NULL)
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS financial_event_scope_tenant_idem_uq
  ON financial_event (idempotency_scope, COALESCE(tenant_id, ''::text), idempotency_key);
CREATE INDEX IF NOT EXISTS financial_event_source_ref_idx
  ON financial_event (source_domain, external_reference);

CREATE TABLE IF NOT EXISTS financial_event_state_transition (
  transition_id   CHAR(26) PRIMARY KEY,
  event_id        CHAR(26) NOT NULL REFERENCES financial_event(event_id),
  owner_scope     TEXT NOT NULL CHECK (owner_scope IN ('TENANT','PLATFORM')),
  tenant_id       CHAR(26),
  state           TEXT NOT NULL CHECK (state IN (
    'OBSERVED','POSTED','REVERSED','SUPERSEDED','CANCELLED','NEEDS_REVIEW')),
  reason_code     TEXT,
  evidence_ref    TEXT,
  recorded_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT financial_event_transition_scope_chk CHECK (
    (owner_scope = 'TENANT' AND tenant_id IS NOT NULL) OR
    (owner_scope = 'PLATFORM' AND tenant_id IS NULL)
  ),
  CONSTRAINT financial_event_transition_once_uq UNIQUE (event_id, state)
);
CREATE INDEX IF NOT EXISTS financial_event_transition_event_idx
  ON financial_event_state_transition (event_id, recorded_at);

CREATE TABLE IF NOT EXISTS journal (
  journal_id             CHAR(26) PRIMARY KEY,
  owner_scope            TEXT NOT NULL CHECK (owner_scope IN ('TENANT','PLATFORM')),
  tenant_id              CHAR(26),
  journal_type           TEXT NOT NULL,
  currency               CHAR(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  business_date          DATE NOT NULL,
  posted_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  source_event_id        CHAR(26) NOT NULL REFERENCES financial_event(event_id),
  reversal_of_journal_id CHAR(26) REFERENCES journal(journal_id),
  idempotency_scope      TEXT NOT NULL,
  idempotency_key        TEXT NOT NULL,
  journal_digest         CHAR(64) NOT NULL,
  CONSTRAINT journal_scope_chk CHECK (
    (owner_scope = 'TENANT' AND tenant_id IS NOT NULL) OR
    (owner_scope = 'PLATFORM' AND tenant_id IS NULL)
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS journal_scope_tenant_idem_uq
  ON journal (idempotency_scope, COALESCE(tenant_id, ''::text), idempotency_key);
CREATE INDEX IF NOT EXISTS journal_source_event_idx ON journal (source_event_id);

CREATE TABLE IF NOT EXISTS journal_line (
  line_id          CHAR(26) PRIMARY KEY,
  journal_id       CHAR(26) NOT NULL REFERENCES journal(journal_id),
  owner_scope      TEXT NOT NULL CHECK (owner_scope IN ('TENANT','PLATFORM')),
  tenant_id        CHAR(26),
  line_no          INT NOT NULL CHECK (line_no > 0),
  account_id       CHAR(26) NOT NULL REFERENCES financial_account(account_id),
  direction        TEXT NOT NULL CHECK (direction IN ('DEBIT','CREDIT')),
  amount_minor     BIGINT NOT NULL CHECK (amount_minor > 0 AND amount_minor <= 9007199254740991),
  currency         CHAR(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  fee_type         TEXT,
  tax_code         TEXT,
  memo             TEXT,
  source_reference TEXT,
  CONSTRAINT journal_line_scope_chk CHECK (
    (owner_scope = 'TENANT' AND tenant_id IS NOT NULL) OR
    (owner_scope = 'PLATFORM' AND tenant_id IS NULL)
  ),
  CONSTRAINT journal_line_no_uq UNIQUE (journal_id, line_no)
);
CREATE INDEX IF NOT EXISTS journal_line_account_idx ON journal_line (account_id, currency);

-- ---------------------------------------------------------------------------
-- 3. Observations, operations, recovery, settlement, reconciliation, audit
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS financial_observation (
  observation_id     CHAR(26) PRIMARY KEY,
  owner_scope        TEXT NOT NULL CHECK (owner_scope IN ('TENANT','PLATFORM')),
  tenant_id          CHAR(26),
  account_code       TEXT NOT NULL,
  source_event_id    CHAR(26) NOT NULL REFERENCES financial_event(event_id),
  amount_minor       BIGINT CHECK (amount_minor >= 0),
  currency           CHAR(3),
  provider_reference TEXT,
  payload_sha256     CHAR(64) NOT NULL,
  observed_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT financial_observation_scope_chk CHECK (
    (owner_scope = 'TENANT' AND tenant_id IS NOT NULL) OR
    (owner_scope = 'PLATFORM' AND tenant_id IS NULL)
  ),
  CONSTRAINT financial_observation_memo_chk CHECK (account_code LIKE '9%')
);

CREATE TABLE IF NOT EXISTS financial_operation (
  operation_id       CHAR(26) PRIMARY KEY,
  owner_scope        TEXT NOT NULL CHECK (owner_scope IN ('TENANT','PLATFORM')),
  tenant_id          CHAR(26),
  idempotency_key    TEXT NOT NULL,
  status             TEXT NOT NULL CHECK (status IN (
    'IN_PROGRESS','CONFIRMED_COMMITTED','CONFIRMED_ROLLED_BACK','UNKNOWN')),
  expected_generation INT NOT NULL,
  active_attempt_id  TEXT,
  result_digest      CHAR(64),
  last_error         TEXT,
  completed_at       TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT financial_operation_scope_chk CHECK (
    (owner_scope = 'TENANT' AND tenant_id IS NOT NULL) OR
    (owner_scope = 'PLATFORM' AND tenant_id IS NULL)
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS financial_operation_scope_tenant_idem_uq
  ON financial_operation (owner_scope, COALESCE(tenant_id, ''::text), idempotency_key);

CREATE TABLE IF NOT EXISTS ledger_recovery_task (
  task_id        CHAR(26) PRIMARY KEY,
  operation_id   CHAR(26) NOT NULL REFERENCES financial_operation(operation_id),
  owner_scope    TEXT NOT NULL CHECK (owner_scope IN ('TENANT','PLATFORM')),
  tenant_id      CHAR(26),
  task_type      TEXT NOT NULL CHECK (task_type IN (
    'UNKNOWN_RECOVERY','POSTING_RETRY','RECONCILIATION')),
  state          TEXT NOT NULL CHECK (state IN ('PENDING','IN_PROGRESS','DONE','DEAD_LETTER')),
  generation     INT NOT NULL DEFAULT 1,
  attempts       INT NOT NULL DEFAULT 0,
  lease_owner    TEXT,
  lease_until    TIMESTAMPTZ,
  last_error     TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ledger_recovery_task_scope_chk CHECK (
    (owner_scope = 'TENANT' AND tenant_id IS NOT NULL) OR
    (owner_scope = 'PLATFORM' AND tenant_id IS NULL)
  )
);

CREATE TABLE IF NOT EXISTS settlement_report_batch (
  batch_id      CHAR(26) PRIMARY KEY,
  provider      TEXT NOT NULL,
  file_sha256   CHAR(64) NOT NULL,
  period_start  TIMESTAMPTZ NOT NULL,
  period_end    TIMESTAMPTZ NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('IMPORTED','PROCESSING','FAILED','CLOSED')),
  imported_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT settlement_batch_hash_uq UNIQUE (provider, file_sha256),
  CONSTRAINT settlement_batch_period_chk CHECK (period_end >= period_start)
);

CREATE TABLE IF NOT EXISTS reconciliation_case (
  case_id             CHAR(26) PRIMARY KEY,
  owner_scope         TEXT NOT NULL CHECK (owner_scope IN ('TENANT','PLATFORM')),
  tenant_id           CHAR(26),
  source_event_id     CHAR(26) REFERENCES financial_event(event_id),
  settlement_batch_id CHAR(26) REFERENCES settlement_report_batch(batch_id),
  expected_minor      BIGINT NOT NULL CHECK (expected_minor >= 0 AND expected_minor <= 9007199254740991),
  actual_minor        BIGINT NOT NULL CHECK (actual_minor >= 0 AND actual_minor <= 9007199254740991),
  currency            CHAR(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  difference_minor    BIGINT NOT NULL,
  reason_code         TEXT,
  status              TEXT NOT NULL CHECK (status IN ('OPEN','IN_REVIEW','RESOLVED','REJECTED')),
  owner               CHAR(26),
  evidence_refs       JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at         TIMESTAMPTZ,
  CONSTRAINT reconciliation_case_scope_chk CHECK (
    (owner_scope = 'TENANT' AND tenant_id IS NOT NULL) OR
    (owner_scope = 'PLATFORM' AND tenant_id IS NULL)
  )
);

CREATE TABLE IF NOT EXISTS financial_audit_log (
  audit_id       CHAR(26) PRIMARY KEY,
  owner_scope    TEXT NOT NULL CHECK (owner_scope IN ('TENANT','PLATFORM')),
  tenant_id      CHAR(26),
  actor_id       CHAR(26),
  action         TEXT NOT NULL,
  target_table   TEXT NOT NULL,
  target_id      TEXT NOT NULL,
  before_digest  CHAR(64),
  after_digest   CHAR(64),
  reason_code    TEXT,
  policy_version INT,
  request_id     TEXT,
  recorded_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT financial_audit_scope_chk CHECK (
    (owner_scope = 'TENANT' AND tenant_id IS NOT NULL) OR
    (owner_scope = 'PLATFORM' AND tenant_id IS NULL)
  )
);

-- ---------------------------------------------------------------------------
-- 4. RLS ENABLE + FORCE for tenant-owned tables
-- ---------------------------------------------------------------------------
ALTER TABLE financial_event                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE financial_event                  FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS financial_event_tenant_isolation ON financial_event;
CREATE POLICY financial_event_tenant_isolation ON financial_event
  USING (owner_scope = 'TENANT' AND tenant_id = gcos_tenant_id())
  WITH CHECK (owner_scope = 'TENANT' AND tenant_id = gcos_tenant_id());

ALTER TABLE financial_event_state_transition ENABLE ROW LEVEL SECURITY;
ALTER TABLE financial_event_state_transition FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS financial_event_state_transition_tenant_isolation ON financial_event_state_transition;
CREATE POLICY financial_event_state_transition_tenant_isolation ON financial_event_state_transition
  USING (owner_scope = 'TENANT' AND tenant_id = gcos_tenant_id())
  WITH CHECK (owner_scope = 'TENANT' AND tenant_id = gcos_tenant_id());

ALTER TABLE journal                          ENABLE ROW LEVEL SECURITY;
ALTER TABLE journal                          FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS journal_tenant_isolation ON journal;
CREATE POLICY journal_tenant_isolation ON journal
  USING (owner_scope = 'TENANT' AND tenant_id = gcos_tenant_id())
  WITH CHECK (owner_scope = 'TENANT' AND tenant_id = gcos_tenant_id());

ALTER TABLE journal_line                     ENABLE ROW LEVEL SECURITY;
ALTER TABLE journal_line                     FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS journal_line_tenant_isolation ON journal_line;
CREATE POLICY journal_line_tenant_isolation ON journal_line
  USING (owner_scope = 'TENANT' AND tenant_id = gcos_tenant_id())
  WITH CHECK (owner_scope = 'TENANT' AND tenant_id = gcos_tenant_id());

ALTER TABLE financial_observation            ENABLE ROW LEVEL SECURITY;
ALTER TABLE financial_observation            FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS financial_observation_tenant_isolation ON financial_observation;
CREATE POLICY financial_observation_tenant_isolation ON financial_observation
  USING (owner_scope = 'TENANT' AND tenant_id = gcos_tenant_id())
  WITH CHECK (owner_scope = 'TENANT' AND tenant_id = gcos_tenant_id());

ALTER TABLE financial_operation               ENABLE ROW LEVEL SECURITY;
ALTER TABLE financial_operation               FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS financial_operation_tenant_isolation ON financial_operation;
CREATE POLICY financial_operation_tenant_isolation ON financial_operation
  USING (owner_scope = 'TENANT' AND tenant_id = gcos_tenant_id())
  WITH CHECK (owner_scope = 'TENANT' AND tenant_id = gcos_tenant_id());

ALTER TABLE ledger_recovery_task              ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_recovery_task              FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ledger_recovery_task_tenant_isolation ON ledger_recovery_task;
CREATE POLICY ledger_recovery_task_tenant_isolation ON ledger_recovery_task
  USING (owner_scope = 'TENANT' AND tenant_id = gcos_tenant_id())
  WITH CHECK (owner_scope = 'TENANT' AND tenant_id = gcos_tenant_id());

ALTER TABLE reconciliation_case               ENABLE ROW LEVEL SECURITY;
ALTER TABLE reconciliation_case               FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS reconciliation_case_tenant_isolation ON reconciliation_case;
CREATE POLICY reconciliation_case_tenant_isolation ON reconciliation_case
  USING (owner_scope = 'TENANT' AND tenant_id = gcos_tenant_id())
  WITH CHECK (owner_scope = 'TENANT' AND tenant_id = gcos_tenant_id());

ALTER TABLE financial_audit_log               ENABLE ROW LEVEL SECURITY;
ALTER TABLE financial_audit_log               FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS financial_audit_log_tenant_isolation ON financial_audit_log;
CREATE POLICY financial_audit_log_tenant_isolation ON financial_audit_log
  USING (owner_scope = 'TENANT' AND tenant_id = gcos_tenant_id())
  WITH CHECK (owner_scope = 'TENANT' AND tenant_id = gcos_tenant_id());

-- ---------------------------------------------------------------------------
-- 5. Immutability guard
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_financial_immutable_guard()
RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'FINANCIAL_ROW_IMMUTABLE'
    USING ERRCODE = 'check_violation';
END; $$;
REVOKE ALL ON FUNCTION public.gcos_financial_immutable_guard() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_financial_event_immutable ON financial_event;
CREATE TRIGGER trg_financial_event_immutable
  BEFORE UPDATE OR DELETE ON financial_event
  FOR EACH ROW EXECUTE FUNCTION public.gcos_financial_immutable_guard();

DROP TRIGGER IF EXISTS trg_financial_event_state_transition_immutable ON financial_event_state_transition;
CREATE TRIGGER trg_financial_event_state_transition_immutable
  BEFORE UPDATE OR DELETE ON financial_event_state_transition
  FOR EACH ROW EXECUTE FUNCTION public.gcos_financial_immutable_guard();

DROP TRIGGER IF EXISTS trg_journal_immutable ON journal;
CREATE TRIGGER trg_journal_immutable
  BEFORE UPDATE OR DELETE ON journal
  FOR EACH ROW EXECUTE FUNCTION public.gcos_financial_immutable_guard();

DROP TRIGGER IF EXISTS trg_journal_line_immutable ON journal_line;
CREATE TRIGGER trg_journal_line_immutable
  BEFORE UPDATE OR DELETE ON journal_line
  FOR EACH ROW EXECUTE FUNCTION public.gcos_financial_immutable_guard();

DROP TRIGGER IF EXISTS trg_financial_audit_immutable ON financial_audit_log;
CREATE TRIGGER trg_financial_audit_immutable
  BEFORE UPDATE OR DELETE ON financial_audit_log
  FOR EACH ROW EXECUTE FUNCTION public.gcos_financial_immutable_guard();

DROP TRIGGER IF EXISTS trg_account_mapping_policy_immutable ON account_mapping_policy;
CREATE TRIGGER trg_account_mapping_policy_immutable
  BEFORE UPDATE OR DELETE ON account_mapping_policy
  FOR EACH ROW EXECUTE FUNCTION public.gcos_financial_immutable_guard();

-- ---------------------------------------------------------------------------
-- 6. SECURITY DEFINER function contracts
--    Bodies are to be implemented in the authorized source-implementation task
--    from SOURCE_IMPLEMENTATION_PLAN.md. All functions below MUST keep the
--    fixed search_path, public.-qualified objects, REVOKE PUBLIC, and explicit
--    tenant assertion against gcos_tenant_id().
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_financial_assert_tenant(p_tenant_id CHAR(26))
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF public.gcos_tenant_id() IS DISTINCT FROM p_tenant_id THEN
    RAISE EXCEPTION 'FINANCIAL_TENANT_MISMATCH' USING ERRCODE = '42501';
  END IF;
END; $$;
REVOKE ALL ON FUNCTION public.gcos_financial_assert_tenant(CHAR(26)) FROM PUBLIC;

-- Signatures only; implementation must be supplied in the authorized source task.
-- gcos_financial_record_event(...)
-- gcos_financial_transition_event(...)
-- gcos_financial_post_journal(...)
-- gcos_financial_create_reversal(...)
-- gcos_financial_open_reconciliation(...)
-- gcos_financial_resolve_reconciliation(...)
-- gcos_financial_platform_visible()

-- ---------------------------------------------------------------------------
-- 7. Minimal privilege notes (NO role creation or ALTER ROLE in this draft)
--    - gcos_app gets NO direct DML on immutable financial tables.
--    - gcos_app gets NO SELECT on platform-level configuration tables.
--    - EXECUTE on DEFINER functions is granted only after role decision DR-FL-005.
--    - DEFINER journal posting must verify journal_line scope/tenant equals parent journal.
-- ---------------------------------------------------------------------------

COMMIT;
