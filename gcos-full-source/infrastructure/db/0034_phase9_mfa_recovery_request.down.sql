-- Rollback: remove the Phase 9 device-loss recovery request table.
-- Destructive only in an isolated database; never execute on production.

BEGIN;

DROP TABLE IF EXISTS public.mfa_recovery_request;

COMMIT;
