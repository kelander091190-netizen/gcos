-- GCOS Phase31 0046 DOWN — reverse of 0046_phase31_merchant_invitation.sql.
--
-- Strict reverse order: drop the append-only guard trigger and both RLS
-- policies, revoke grants, then drop the event table before its parent.
-- Only for isolated scratch databases; never run on production or any
-- database holding merchant data. No frozen object is referenced.

BEGIN;

DROP TRIGGER IF EXISTS merchant_invitation_event_append_only
  ON public.merchant_invitation_event;

DROP POLICY IF EXISTS merchant_invitation_event_tenant_isolation
  ON public.merchant_invitation_event;
DROP POLICY IF EXISTS merchant_invitation_tenant_isolation
  ON public.merchant_invitation;

REVOKE ALL ON public.merchant_invitation_event FROM gcos_app;
REVOKE ALL ON public.merchant_invitation FROM gcos_app;

DROP TABLE IF EXISTS public.merchant_invitation_event;
DROP TABLE IF EXISTS public.merchant_invitation;

COMMIT;
