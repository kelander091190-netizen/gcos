-- GCOS Phase 20 down migration. FILE CREATION ONLY. NOT EXECUTED.

BEGIN;

DROP FUNCTION IF EXISTS public.gcos_buyer_fulfillment_view(TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.gcos_buyer_order_resolve_internal(TEXT, TEXT, TEXT);

DROP TABLE IF EXISTS public.merchant_entity_binding;
DROP TABLE IF EXISTS public.service_order_event;
DROP TABLE IF EXISTS public.service_order;
DROP TABLE IF EXISTS public.service_profile;

COMMIT;
