-- GCOS S1 Buyer identity Down script — FILE CREATION ONLY / NOT EXECUTED
-- Execution requires separate founder authorisation. Down removes only S1
-- temporary identity objects; no order, payment, ledger or audit history is touched.

BEGIN;

DROP TABLE IF EXISTS public.claim_token;
DROP TABLE IF EXISTS public.buyer_identity_link;

COMMIT;
