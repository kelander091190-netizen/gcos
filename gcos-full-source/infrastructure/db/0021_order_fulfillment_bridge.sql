-- GCOS MVP-05 S5/S7 · 0021 order_fulfillment_bridge
--
-- NEW OBJECT ONLY. Does not modify frozen 0006 / 0013 / 0014 / 0015,
-- finalize signature, or the CONSUME / HISTORY_READ intent whitelist.
--
-- Runtime integration discovered that BuyerOrderService already inserted into
-- public.order_fulfillment_bridge, but no migration in the repository created
-- that table. This migration closes that gap for the D-7 same-transaction
-- Quote Checkout chain: anchor -> order_item -> order_access -> bridge.
--
-- D-13: no hard delete grant. RLS is ENABLE + FORCE with strict tenant policy.
-- The anchor binding is recorded by anchor_id, not by a client-supplied value.

BEGIN;

CREATE TABLE IF NOT EXISTS public.order_fulfillment_bridge (
  id                  CHAR(26)     PRIMARY KEY,
  tenant_id           CHAR(26)     NOT NULL REFERENCES public.tenant(id),
  order_id            CHAR(26)     NOT NULL,
  order_no            TEXT         NOT NULL,
  quote_id            CHAR(26)     NOT NULL,
  anchor_id           CHAR(26)     NOT NULL,
  checkout_attempt_id CHAR(26)     NULL,
  status              TEXT         NOT NULL DEFAULT 'pending'
                      CHECK (status IN ('pending','ready','fulfilled')),
  created_at          TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CONSTRAINT order_fulfillment_bridge_id_tenant_uq
    UNIQUE (id, tenant_id),
  CONSTRAINT order_fulfillment_bridge_order_uq
    UNIQUE (order_id, order_no, tenant_id),
  CONSTRAINT order_fulfillment_bridge_order_no_uq
    UNIQUE (order_no),
  CONSTRAINT order_fulfillment_bridge_order_triple_fk
    FOREIGN KEY (order_id, order_no, tenant_id)
      REFERENCES public.customer_order(id, order_no, tenant_id)
      MATCH FULL ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT order_fulfillment_bridge_quote_tenant_fk
    FOREIGN KEY (quote_id, tenant_id)
      REFERENCES public.quote(id, tenant_id)
      MATCH FULL ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT order_fulfillment_bridge_anchor_fk
    FOREIGN KEY (anchor_id) REFERENCES public.guest_order_trust_anchor(id)
      ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT order_fulfillment_bridge_attempt_fk
    FOREIGN KEY (checkout_attempt_id) REFERENCES public.checkout_attempt(id)
      ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT order_fulfillment_bridge_order_no_chk
    CHECK (order_no ~ '^GC-[0-9]{8}-[A-Z0-9]{8}$')
);

CREATE INDEX IF NOT EXISTS order_fulfillment_bridge_tenant_order_idx
  ON public.order_fulfillment_bridge (tenant_id, order_no);
CREATE INDEX IF NOT EXISTS order_fulfillment_bridge_anchor_idx
  ON public.order_fulfillment_bridge (anchor_id);

ALTER TABLE public.order_fulfillment_bridge ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_fulfillment_bridge FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS order_fulfillment_bridge_isolation ON public.order_fulfillment_bridge;
CREATE POLICY order_fulfillment_bridge_isolation ON public.order_fulfillment_bridge
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());

REVOKE ALL ON TABLE public.order_fulfillment_bridge FROM PUBLIC;
REVOKE ALL ON TABLE public.order_fulfillment_bridge FROM gcos_test_app;
GRANT SELECT, INSERT ON public.order_fulfillment_bridge TO gcos_app;
GRANT UPDATE (status, updated_at) ON public.order_fulfillment_bridge TO gcos_app;
REVOKE DELETE ON public.order_fulfillment_bridge FROM gcos_app;

COMMENT ON TABLE public.order_fulfillment_bridge IS
  'MVP-05 D-7: same-transaction hand-off from consumed Quote order to server-derived Guest Principal trust anchor. No hard delete.';

COMMIT;
