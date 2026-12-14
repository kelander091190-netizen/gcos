-- GCOS MVP-05 S5 · 0020 guest_order_trust_anchor — Down migration
--
-- FILE CREATION + STATIC REVIEW ONLY. NOT EXECUTED.
--
-- D-13: no transaction hard delete. This Down is a schema rollback artifact,
-- NOT authorized for execution against any deployed DB. A real rollback must
-- first prove zero live anchors and take a logical backup; REVOKED anchors are
-- audit records and must not be discarded to bypass D-13.

BEGIN;

REVOKE ALL ON TABLE public.guest_order_trust_anchor FROM PUBLIC;
REVOKE ALL ON TABLE public.guest_order_trust_anchor FROM gcos_app;
REVOKE ALL ON TABLE public.guest_order_trust_anchor FROM gcos_test_app;

REVOKE ALL ON FUNCTION public.gcos_guest_order_trust_anchor_revoke(TEXT,TEXT,TEXT) FROM gcos_app;
REVOKE ALL ON FUNCTION public.gcos_guest_order_trust_anchor_lookup(TEXT,TEXT) FROM gcos_app;
REVOKE ALL ON FUNCTION public.gcos_guest_order_trust_anchor_create(
  CHAR(26),TEXT,CHAR(26),TEXT,CHAR(26),CHAR(64),BOOLEAN,TEXT,CHAR(26),CHAR(26)
) FROM gcos_app;

DROP FUNCTION IF EXISTS public.gcos_guest_order_trust_anchor_revoke(TEXT,TEXT,TEXT);
DROP FUNCTION IF EXISTS public.gcos_guest_order_trust_anchor_lookup(TEXT,TEXT);
DROP FUNCTION IF EXISTS public.gcos_guest_order_trust_anchor_create(
  CHAR(26),TEXT,CHAR(26),TEXT,CHAR(26),CHAR(64),BOOLEAN,TEXT,CHAR(26),CHAR(26)
);
DROP TRIGGER IF EXISTS guest_order_trust_anchor_immutable ON public.guest_order_trust_anchor;
DROP FUNCTION IF EXISTS public.gcos_guest_order_trust_anchor_immutable_guard();
DROP TABLE IF EXISTS public.guest_order_trust_anchor;
DROP INDEX IF EXISTS public.customer_order_id_no_tenant_uq;

COMMIT;
