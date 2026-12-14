-- GCOS Phase 10 — remove Ops idempotency table.
-- Isolation-environment rollback only. Dropping this table removes idempotency
-- claims but does NOT modify business rows, audit entries or outbox entries.
BEGIN;
DROP TABLE IF EXISTS public.ops_idempotency_request;
COMMIT;
