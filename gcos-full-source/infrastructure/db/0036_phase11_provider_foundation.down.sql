-- GCOS Phase 11 0036 DOWN. Destructive: drops Phase 11 Provider foundation
-- tables and resolver. Only for isolated scratch databases; never run on
-- production or any database holding real merchant/Provider data.

BEGIN;

DROP POLICY IF EXISTS provider_webhook_event_isolation ON public.provider_webhook_event;
DROP POLICY IF EXISTS provider_transaction_binding_isolation ON public.provider_transaction_binding;
DROP POLICY IF EXISTS merchant_provider_binding_isolation ON public.merchant_provider_binding;
DROP POLICY IF EXISTS provider_merchant_account_isolation ON public.provider_merchant_account;

REVOKE ALL ON FUNCTION public.gcos_provider_account_tenant(TEXT, TEXT) FROM gcos_app;
DROP FUNCTION IF EXISTS public.gcos_provider_account_tenant(TEXT, TEXT);

DROP TABLE IF EXISTS public.provider_webhook_event;
DROP TABLE IF EXISTS public.provider_transaction_binding;
DROP TABLE IF EXISTS public.merchant_provider_binding;
DROP TABLE IF EXISTS public.provider_merchant_account;

COMMIT;
