-- GCOS S1 Buyer Session Down script — FILE CREATION ONLY / NOT EXECUTED
-- Execution requires separate founder authorisation. Down removes only S1
-- temporary session/rate objects. buyer_audit_log is intentionally retained
-- because D-13 requires audit preservation; no transaction table is deleted.

BEGIN;

DROP TABLE IF EXISTS public.buyer_claim_rate;
DROP TABLE IF EXISTS public.buyer_session;

COMMIT;
