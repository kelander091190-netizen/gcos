-- Down for 0027_mock_order_binding.sql
-- Fail-closed: refuse to remove an authoritative binding chain that is in use.

\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF to_regclass('public.order_settlement_evidence_binding') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.order_settlement_evidence_binding) THEN
      RAISE EXCEPTION 'ORDER_BINDING_DOWN_BLOCKED_ACTIVE_BINDINGS'
        USING ERRCODE = '22023';
    END IF;
  END IF;
END
$$;

DROP FUNCTION IF EXISTS public.gcos_order_binding_verify_v1(TEXT, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.gcos_refund_load_order_context_v2(TEXT, TEXT);
DROP FUNCTION IF EXISTS public.gcos_refund_insert_request_v2(JSONB);
DROP FUNCTION IF EXISTS public.gcos_order_binding_get_v1(TEXT, TEXT);
DROP FUNCTION IF EXISTS public.gcos_order_binding_insert_v1(JSONB);
DROP TRIGGER IF EXISTS order_binding_immutable_trg ON public.order_settlement_evidence_binding;
DROP FUNCTION IF EXISTS public.gcos_order_binding_reject_mutation();
DROP TABLE IF EXISTS public.order_settlement_evidence_binding;

REVOKE EXECUTE ON FUNCTION public.gcos_tenant_id() FROM gcos_order_binding_owner;
REVOKE EXECUTE ON FUNCTION public.gcos_refund_assert_tenant(TEXT) FROM gcos_order_binding_owner;
REVOKE EXECUTE ON FUNCTION public.gcos_refund_assert_ulid(TEXT, TEXT) FROM gcos_order_binding_owner;
REVOKE EXECUTE ON FUNCTION public.gcos_refund_occupancy(TEXT, TEXT) FROM gcos_order_binding_owner;
REVOKE EXECUTE ON FUNCTION public.gcos_refund_platform_visible() FROM gcos_order_binding_owner;
REVOKE EXECUTE ON FUNCTION public.gcos_financial_platform_visible() FROM gcos_order_binding_owner;
REVOKE SELECT, INSERT ON public.refund_request, public.refund_status_transition,
  public.refund_audit_log FROM gcos_order_binding_owner;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.refund_request WHERE original_journal_id IS NULL) THEN
    RAISE EXCEPTION 'ORDER_BINDING_DOWN_BLOCKED_NULL_ORIGINAL_JOURNAL'
      USING ERRCODE = '22023';
  END IF;
END
$$;
ALTER TABLE public.refund_request ALTER COLUMN original_journal_id SET NOT NULL;
ALTER TABLE public.refund_request DROP COLUMN IF EXISTS authoritative_binding_id;
REVOKE SELECT ON public.customer_order, public.order_item, public.quote,
  public.checkout_attempt, public.guest_order_trust_anchor,
  public.order_fulfillment_bridge, public.delivery_entitlement,
  public.provider_event_inbox, public.financial_event FROM gcos_order_binding_owner;
REVOKE USAGE ON SCHEMA public FROM gcos_order_binding_owner;
DROP ROLE IF EXISTS gcos_order_binding_owner;

COMMIT;
