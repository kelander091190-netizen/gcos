-- GCOS Phase31 0049 DOWN — reverse of 0049_phase31_merchant_operating_config.sql.
--
-- Drops the single RLS policy, revokes grants and removes the table.
-- Only for isolated scratch databases; never run on production or any
-- database holding merchant configuration. No frozen object is referenced.

BEGIN;

DROP POLICY IF EXISTS merchant_operating_config_tenant_isolation
  ON public.merchant_operating_config;

REVOKE ALL ON public.merchant_operating_config FROM gcos_app;

DROP TABLE IF EXISTS public.merchant_operating_config;

COMMIT;
