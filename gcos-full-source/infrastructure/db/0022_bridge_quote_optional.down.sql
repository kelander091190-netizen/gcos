-- GCOS MVP-05 S7 · 0022 down
--
-- Restores NOT NULL only when no NULL quote_id rows exist; otherwise fail
-- closed instead of deleting or fabricating a Quote binding (D-13).

BEGIN;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.order_fulfillment_bridge WHERE quote_id IS NULL
  ) THEN
    RAISE EXCEPTION 'BRIDGE_QUOTE_NULL_ROWS_PRESENT'
      USING ERRCODE = '55000';
  END IF;
END
$$;

ALTER TABLE public.order_fulfillment_bridge
  ALTER COLUMN quote_id SET NOT NULL;

COMMIT;
