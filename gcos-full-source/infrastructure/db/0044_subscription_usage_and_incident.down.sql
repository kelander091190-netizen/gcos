-- GCOS 0044 DOWN — reverse of 0044_subscription_usage_and_incident.sql.
--
-- Strict reverse order: incident event/history first, then incident state,
-- then usage, then subscription event, then subscription. No frozen object is
-- referenced and no other migration is touched.

BEGIN;

DROP TABLE IF EXISTS public.ops_incident_event;
DROP TABLE IF EXISTS public.ops_incident;

DROP TABLE IF EXISTS public.usage_event;

DROP TABLE IF EXISTS public.merchant_subscription_event;
DROP TABLE IF EXISTS public.merchant_subscription;

COMMIT;
