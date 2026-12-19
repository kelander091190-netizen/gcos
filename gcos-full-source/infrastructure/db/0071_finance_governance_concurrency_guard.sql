-- GCOS internal-closure CONSOLIDATED-REMEDIATION-001 / P0-03 - finance
-- governance database-level concurrency guard (Up).
--
-- Problem: finance-governance.service.ts decided an approval and a period lock
-- with a read-then-write sequence against the append-only
-- ops_idempotency_request table. Because every append used a fresh ULID and a
-- fresh idempotency_key, the existing ops_idempotency_request_uq could never
-- collide for two decisions on the same applicationId or two locks on the same
-- period. Two concurrent reviewers could both persist a final decision.
--
-- What this migration DOES:
--   * Adds two tiny, platform-scoped guard tables whose primary keys express
--     the invariant directly:
--       - one final APPROVAL_DECISION per application_id
--       - at most one state row per (period, state), so OPEN->LOCKED->CLOSED is
--         monotonic and no state can be claimed twice
--   * Claims are taken with INSERT ... ON CONFLICT DO NOTHING RETURNING inside
--     the SAME transaction as the audit event INSERT. rowCount 0 means the
--     caller lost the race and must fail with an explicit finance error code;
--     it must never write a second event.
--   * gcos_app / gcos_test_app get SELECT + INSERT only. No UPDATE/DELETE, so
--     a decision or period state can never be silently overwritten or reversed.
--
-- RLS impact: NONE on existing relations. These two new tables have no tenant
--   column, no list/read HTTP API and are never joined to tenant data; they
--   mirror the existing ops_idempotency_request posture (platform-scoped,
--   server-derived keys, no RLS). No frozen tenant-isolation policy is touched.
-- Permission impact: additive only - SELECT/INSERT on two new tables for the
--   two existing app roles. No grant is widened on any existing table, no
--   superuser/BYPASSRLS role is introduced.
--
-- Execution scope: ISOLATED PG16 scratch databases only. NOT production.
--   Idempotent (IF NOT EXISTS / guarded GRANTs). Down drops exactly these
--   objects; Re-Up is supported.

BEGIN;

DO $pre$
BEGIN
  IF to_regclass('public.ops_idempotency_request') IS NULL THEN
    RAISE EXCEPTION 'P0_03_0071_PRECONDITION_FAILED: ops_idempotency_request missing' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_app') THEN
    RAISE EXCEPTION 'P0_03_0071_PRECONDITION_FAILED: gcos_app missing' USING ERRCODE = '55000';
  END IF;
END
$pre$;

-- 1. One final decision per application. Keeps the losing reviewer's status
--    and event id for traceability of the guard itself; the full audit event
--    remains in ops_idempotency_request.
CREATE TABLE IF NOT EXISTS public.finance_governance_decision_guard (
  application_id     CHAR(26) PRIMARY KEY,
  decision_event_id  CHAR(26) NOT NULL,
  status             TEXT NOT NULL CHECK (status IN ('APPROVED', 'REJECTED')),
  decided_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.finance_governance_decision_guard IS
  'P0-03: DB-level claim that exactly one final APPROVAL_DECISION exists per application_id. Append-only for app roles.';

-- 2. One row per (period, state). Monotonicity is enforced by the domain rule
--    evaluated under a transaction-scoped advisory lock; this key additionally
--    guarantees no state can be claimed twice by any code path.
CREATE TABLE IF NOT EXISTS public.finance_governance_period_guard (
  period               TEXT NOT NULL,
  state                TEXT NOT NULL CHECK (state IN ('LOCKED', 'CLOSED')),
  transition_event_id  CHAR(26) NOT NULL,
  changed_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (period, state)
);

COMMENT ON TABLE public.finance_governance_period_guard IS
  'P0-03: DB-level claim for monotonic accounting-period transitions (OPEN->LOCKED->CLOSED). No reopen path.';

REVOKE ALL ON TABLE public.finance_governance_decision_guard FROM PUBLIC;
REVOKE ALL ON TABLE public.finance_governance_period_guard FROM PUBLIC;
GRANT SELECT, INSERT ON TABLE public.finance_governance_decision_guard TO gcos_app;
GRANT SELECT, INSERT ON TABLE public.finance_governance_period_guard TO gcos_app;
DO $grant$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_test_app') THEN
    GRANT SELECT, INSERT ON TABLE public.finance_governance_decision_guard TO gcos_test_app;
    GRANT SELECT, INSERT ON TABLE public.finance_governance_period_guard TO gcos_test_app;
  END IF;
END
$grant$;

COMMIT;
