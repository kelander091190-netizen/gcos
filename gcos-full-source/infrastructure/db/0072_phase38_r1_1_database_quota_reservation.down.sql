-- GCOS Phase38 R1.1 - database-level quota reservation (Down).
-- Drops exactly the objects created by the Up migration. No existing object touched.
BEGIN;
DROP FUNCTION IF EXISTS public.gcos_meter_and_confirm(CHAR(26), TEXT, TEXT, TIMESTAMPTZ);
DROP FUNCTION IF EXISTS public.gcos_quota_reserve(CHAR(26),CHAR(26),TEXT,TEXT,TIMESTAMPTZ,TIMESTAMPTZ,INTEGER,TEXT,INTEGER,TEXT,TEXT,TEXT,TEXT,TEXT);
DROP FUNCTION IF EXISTS public.gcos_quota_confirm(CHAR(26),CHAR(26));
DROP FUNCTION IF EXISTS public.gcos_quota_release(CHAR(26),CHAR(26));
DROP FUNCTION IF EXISTS public.gcos_quota_release_by_key(CHAR(26),TEXT);
DROP FUNCTION IF EXISTS public.gcos_quota_expire_stale(TIMESTAMPTZ);
DROP TABLE IF EXISTS public.quota_reservation;
COMMIT;
