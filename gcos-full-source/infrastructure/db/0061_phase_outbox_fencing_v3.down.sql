-- GCOS next-platform-security-commerce-media — 0061 Outbox fencing v3 (Down).
-- Strict reverse of 0061_phase_outbox_fencing_v3.sql: restores the exact
-- pre-0061 state (no delivery_attempt table, no v3 functions, the three 0058
-- functions executable by gcos_app again).
-- Isolated PG16 scratch databases only.

BEGIN;

DO $$
BEGIN
  IF to_regclass('public.ops_outbox_entry') IS NULL THEN
    RAISE EXCEPTION 'NEXT_0061_DOWN_PRECONDITION_FAILED: ops_outbox_entry missing' USING ERRCODE = '55000';
  END IF;
  IF to_regclass('public.ops_outbox_delivery_attempt') IS NULL THEN
    RAISE EXCEPTION 'NEXT_0061_DOWN_PRECONDITION_FAILED: ops_outbox_delivery_attempt missing (0061 not applied?)' USING ERRCODE = '55000';
  END IF;
END
$$;

-- 4. Indexes created by the Up.
DROP INDEX IF EXISTS public.ops_outbox_fencing_v3_idx;
DROP INDEX IF EXISTS public.ops_outbox_pending_due_v3_idx;

-- 3. Restore the 0058 grants revoked by the Up (PUBLIC stays revoked).
GRANT EXECUTE ON FUNCTION public.gcos_ops_outbox_complete_v2(CHAR(26), TEXT) TO gcos_app;
GRANT EXECUTE ON FUNCTION public.gcos_ops_outbox_fail_v2(CHAR(26), TEXT, TEXT, BIGINT, INTEGER) TO gcos_app;
GRANT EXECUTE ON FUNCTION public.gcos_ops_outbox_replay(CHAR(26)) TO gcos_app;

-- 2. v3 functions.
DROP FUNCTION IF EXISTS public.gcos_ops_outbox_replay_v3(CHAR(26), TEXT);
DROP FUNCTION IF EXISTS public.gcos_ops_outbox_dead_letter_v3(CHAR(26), TEXT, BIGINT, TEXT, BIGINT);
DROP FUNCTION IF EXISTS public.gcos_ops_outbox_fail_v3(CHAR(26), TEXT, BIGINT, TEXT, BIGINT, INTEGER, BIGINT);
DROP FUNCTION IF EXISTS public.gcos_ops_outbox_complete_v3(CHAR(26), TEXT, BIGINT, BIGINT);
DROP FUNCTION IF EXISTS public.gcos_ops_outbox_renew_v3(CHAR(26), TEXT, BIGINT, BIGINT, BIGINT);
DROP FUNCTION IF EXISTS public.gcos_ops_outbox_claim_v3(TEXT, INTEGER, BIGINT, BIGINT);

-- 1. delivery attempt table + guard trigger/function.
DROP TRIGGER IF EXISTS ops_outbox_delivery_attempt_guard_trg ON public.ops_outbox_delivery_attempt;
DROP TABLE IF EXISTS public.ops_outbox_delivery_attempt;
DROP FUNCTION IF EXISTS public.gcos_ops_outbox_delivery_attempt_guard();

COMMIT;
