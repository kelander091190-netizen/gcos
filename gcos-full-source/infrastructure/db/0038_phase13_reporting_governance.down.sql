-- GCOS Phase 13 rollback. Isolation-environment rollback only.
-- Dropping this append-only snapshot table never mutates business rows,
-- financial observations, Ops records, outbox entries or permission matrices.
BEGIN;
DROP POLICY IF EXISTS reporting_metric_snapshot_isolation ON public.reporting_metric_snapshot;
DROP TABLE IF EXISTS public.reporting_metric_snapshot;
COMMIT;
