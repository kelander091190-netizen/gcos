-- Buyer order centre read path (isolated extension; NOT in frozen V2 control SQL).
-- FILE CREATION ONLY -- NOT EXECUTED -- NO DATABASE CONNECTION.
--
-- Returns only orders whose ACTIVE guest trust anchor matches BOTH the buyer
-- session's buyerRef and the SHA-256 digest of its trusted session email.
-- No direct table privilege is granted to gcos_app; the definer function is
-- STABLE, read-only and returns a bounded, safe projection (no tokens, hashes
-- or internal ids). Frozen 0023-0027 control SQL is untouched.

BEGIN;

CREATE OR REPLACE FUNCTION public.gcos_buyer_order_list(
  p_buyer_ref    TEXT,
  p_email_digest TEXT
)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_result JSONB;
BEGIN
  IF p_buyer_ref !~ '^guest_[0-9A-HJKMNP-TV-Z]{26}$'
     OR p_email_digest !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'BUYER_ORDER_LIST_INPUT_INVALID' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC), '[]'::jsonb)
    INTO v_result
    FROM (
      SELECT o.order_no,
             o.status,
             o.buyer_email,
             o.amount_minor,
             o.pricing_currency,
             o.product_name_snapshot AS product_name,
             o.is_mock_payment,
             o.paid_at,
             o.created_at
        FROM public.guest_order_trust_anchor a
        JOIN public.customer_order o
          ON o.id = a.order_id AND o.tenant_id = a.tenant_id
       WHERE a.buyer_ref = p_buyer_ref
         AND a.email_digest = p_email_digest::CHAR(64)
         AND a.anchor_state = 'ACTIVE'
       ORDER BY o.created_at DESC
       LIMIT 100
    ) x;

  RETURN v_result;
END
$fn$;

ALTER FUNCTION public.gcos_buyer_order_list(TEXT, TEXT) OWNER TO gcos_s1_owner;
REVOKE ALL ON FUNCTION public.gcos_buyer_order_list(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.gcos_buyer_order_list(TEXT, TEXT) FROM gcos_test_app;
GRANT EXECUTE ON FUNCTION public.gcos_buyer_order_list(TEXT, TEXT) TO gcos_app;

COMMIT;
