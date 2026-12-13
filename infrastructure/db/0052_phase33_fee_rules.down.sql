-- GCOS Phase33 / C-FINOPS — 0052 DOWN — strict reverse of 0052_phase33_fee_rules.sql.
--
-- Only for isolated scratch databases; never run on production or any
-- database holding fee observation data. No payment state machine, refund
-- semantics or frozen migration is referenced.

BEGIN;

DROP POLICY IF EXISTS fee_snapshot_scope_isolation ON public.fee_snapshot;

REVOKE ALL ON public.fee_snapshot FROM gcos_app;
REVOKE ALL ON public.fee_snapshot FROM gcos_test_app;
REVOKE ALL ON public.fee_snapshot FROM PUBLIC;

DROP TABLE IF EXISTS public.fee_snapshot;

COMMIT;
