-- GCOS next-commerce-media 0058 (Down): restore exact pre-0058 state.
-- Drops SLA tables/policies and all v2 outbox worker functions/column/index.
-- The original 0031 claim/mark functions are left untouched.

BEGIN;

DO $$
BEGIN
  IF to_regclass('public.ops_sla_rule') IS NULL
     OR to_regclass('public.ops_sla_instance') IS NULL
     OR to_regclass('public.ops_sla_event') IS NULL THEN
    RAISE EXCEPTION 'NEXT_0058_DOWN_PRECONDITION_FAILED: sla tables missing'
      USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema='public' AND table_name='ops_outbox_entry'
                    AND column_name='next_attempt_at_ms') THEN
    RAISE EXCEPTION 'NEXT_0058_DOWN_PRECONDITION_FAILED: outbox column missing'
      USING ERRCODE = '55000';
  END IF;
END
$$;

DROP TABLE IF EXISTS public.ops_sla_event;
DROP TABLE IF EXISTS public.ops_sla_instance;
DROP TABLE IF EXISTS public.ops_sla_rule;

REVOKE ALL ON FUNCTION public.gcos_ops_outbox_replay(CHAR(26)) FROM PUBLIC;
DROP FUNCTION IF EXISTS public.gcos_ops_outbox_replay(CHAR(26));
REVOKE ALL ON FUNCTION public.gcos_ops_outbox_fail_v2(CHAR(26), TEXT, TEXT, BIGINT, INTEGER) FROM PUBLIC;
DROP FUNCTION IF EXISTS public.gcos_ops_outbox_fail_v2(CHAR(26), TEXT, TEXT, BIGINT, INTEGER);
REVOKE ALL ON FUNCTION public.gcos_ops_outbox_complete_v2(CHAR(26), TEXT) FROM PUBLIC;
DROP FUNCTION IF EXISTS public.gcos_ops_outbox_complete_v2(CHAR(26), TEXT);
REVOKE ALL ON FUNCTION public.gcos_ops_outbox_claim_v2(TEXT, INTEGER, BIGINT, BIGINT) FROM PUBLIC;
DROP FUNCTION IF EXISTS public.gcos_ops_outbox_claim_v2(TEXT, INTEGER, BIGINT, BIGINT);

DROP INDEX IF EXISTS public.ops_outbox_due_v2_idx;
ALTER TABLE public.ops_outbox_entry DROP COLUMN IF EXISTS next_attempt_at_ms;

COMMIT;
