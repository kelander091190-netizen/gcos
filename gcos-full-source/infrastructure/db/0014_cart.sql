-- GCOS MVP-05 S2 · 0014 Cart persistence migration
--
-- SQL FILE IMPLEMENTATION + STATIC REVIEW ONLY.
-- NOT EXECUTED. NO DATABASE CONNECTION. NO DATA MIGRATION.
--
-- Basis: 15A §3/§4/§5/§6, 15B §4, 16A (Q-A / Q-03), 19 cart.postgres.ts,
--        19A T1-T12, and existing 0001/0002/0004/0013 schema patterns.
--
-- Business boundaries preserved:
--   * Single merchant cart: (tenant_id, store_id) anchor.
--   * Quote is a reference, NOT a credential (Q-A). Token verification remains
--     exclusively in gcos_quote_order_finalize; this migration adds no gate.
--   * No order, payment, ledger, wallet, fee or provider object is created.
--   * No BYPASSRLS role, no SECURITY DEFINER cart facade.
--
-- Idempotency: CREATE TABLE/INDEX IF NOT EXISTS; constraint additions guarded;
-- RLS policy recreated deterministically; GRANT is idempotent.

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. Additive supporting unique target for product/store anchor.
--    This does NOT modify the historical 0004_product.sql file. It adds a
--    logically implied unique key (product.id is already unique per tenant) so
--    cart_item can enforce "product belongs to this store" at DB level.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.product') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM pg_constraint
       WHERE conname = 'product_id_store_tenant_uq'
         AND conrelid = 'public.product'::regclass
     ) THEN
    ALTER TABLE public.product
      ADD CONSTRAINT product_id_store_tenant_uq UNIQUE (id, store_id, tenant_id);
  END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- 1. Cart header.
--    no soft-delete column: domain has only active/checked_out/cancelled and
--    no deleted_at/archive field. Terminal states are business states, not
--    physical deletes.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.cart (
  id          CHAR(26)      PRIMARY KEY,
  tenant_id   CHAR(26)      NOT NULL REFERENCES public.tenant(id),
  store_id    CHAR(26)      NOT NULL,
  buyer_ref   TEXT          NOT NULL,
  quote_id    CHAR(26)      NOT NULL,
  status      TEXT          NOT NULL DEFAULT 'active'
              CHECK (status IN ('active', 'checked_out', 'cancelled')),
  version     BIGINT        NOT NULL DEFAULT 1
              CHECK (version > 0 AND version <= 9007199254740991),
  created_at  TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ   NOT NULL DEFAULT now(),
  CONSTRAINT cart_id_tenant_uq UNIQUE (id, tenant_id),
  CONSTRAINT cart_id_store_tenant_uq UNIQUE (id, store_id, tenant_id),
  CONSTRAINT cart_store_tenant_fk FOREIGN KEY (store_id, tenant_id)
    REFERENCES public.store(id, tenant_id),
  CONSTRAINT cart_quote_tenant_fk FOREIGN KEY (quote_id, tenant_id)
    REFERENCES public.quote(id, tenant_id)
);

-- One active cart per tenant + store + normalized buyer email.
-- quote_id is deliberately NOT part of this key: Q-03 requires the application
-- to reject a different Quote instead of creating a second active cart.
CREATE UNIQUE INDEX IF NOT EXISTS cart_active_buyer_uq
  ON public.cart (tenant_id, store_id, buyer_ref)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS cart_lookup_idx
  ON public.cart (tenant_id, id);

-- ---------------------------------------------------------------------------
-- 2. Cart items.
--    All amount/currency/name/description values are server-side snapshots;
--    no client-supplied amount column exists.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.cart_item (
  id                   CHAR(26)     PRIMARY KEY,
  tenant_id            CHAR(26)     NOT NULL REFERENCES public.tenant(id),
  cart_id              CHAR(26)     NOT NULL,
  product_id           CHAR(26)     NOT NULL,
  store_id             CHAR(26)     NOT NULL,
  quantity             INTEGER      NOT NULL CHECK (quantity BETWEEN 1 AND 99),
  unit_amount_minor    BIGINT       NOT NULL
                       CHECK (unit_amount_minor >= 0
                              AND unit_amount_minor <= 9007199254740991),
  pricing_currency     CHAR(3)      NOT NULL CHECK (pricing_currency ~ '^[A-Z]{3}$'),
  name_snapshot        TEXT         NOT NULL,
  description_snapshot TEXT,
  version              BIGINT       NOT NULL DEFAULT 1
                       CHECK (version > 0 AND version <= 9007199254740991),
  created_at           TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CONSTRAINT cart_item_id_tenant_uq UNIQUE (id, tenant_id),
  CONSTRAINT cart_item_cart_product_uq UNIQUE (cart_id, product_id),
  CONSTRAINT cart_item_cart_product_tenant_uq UNIQUE (cart_id, product_id, tenant_id),
  CONSTRAINT cart_item_cart_tenant_fk FOREIGN KEY (cart_id, tenant_id)
    REFERENCES public.cart(id, tenant_id),
  CONSTRAINT cart_item_cart_store_tenant_fk FOREIGN KEY (cart_id, store_id, tenant_id)
    REFERENCES public.cart(id, store_id, tenant_id),
  CONSTRAINT cart_item_product_tenant_fk FOREIGN KEY (product_id, tenant_id)
    REFERENCES public.product(id, tenant_id),
  CONSTRAINT cart_item_product_store_tenant_fk FOREIGN KEY (product_id, store_id, tenant_id)
    REFERENCES public.product(id, store_id, tenant_id),
  CONSTRAINT cart_item_store_tenant_fk FOREIGN KEY (store_id, tenant_id)
    REFERENCES public.store(id, tenant_id)
);

-- cart.postgres.ts UPSERT target: ON CONFLICT (cart_id, product_id, tenant_id).
-- The two-column unique above is retained from 15A §3.2; the tenant-inclusive
-- key is the explicit conflict target used by the Repository.
CREATE INDEX IF NOT EXISTS cart_item_cart_idx
  ON public.cart_item (tenant_id, cart_id);

-- ---------------------------------------------------------------------------
-- 3. RLS: ENABLE + FORCE + strict tenant policy.
--    gcos_app is NOSUPERUSER NOBYPASSRLS from 0001; no grant changes that.
--    public.gcos_tenant_id() reads app.tenant_id set locally by withTenant().
-- ---------------------------------------------------------------------------
ALTER TABLE public.cart ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cart FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cart_isolation ON public.cart;
CREATE POLICY cart_isolation ON public.cart
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());

ALTER TABLE public.cart_item ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cart_item FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cart_item_isolation ON public.cart_item;
CREATE POLICY cart_item_isolation ON public.cart_item
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());

-- ---------------------------------------------------------------------------
-- 4. Least-privilege DML for the runtime role. Same pattern as 0001-0004.
-- ---------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cart, public.cart_item TO gcos_app;

COMMENT ON TABLE public.cart IS
  'MVP-05 S2 single-merchant cart header. RLS FORCE. Quote is a reference, not a credential.';
COMMENT ON TABLE public.cart_item IS
  'MVP-05 S2 cart item with server-side price/name snapshots. RLS FORCE.';
COMMENT ON CONSTRAINT cart_item_product_store_tenant_fk ON public.cart_item IS
  '0014-added DB anchor: an item product must belong to the item/cart store within its tenant.';

COMMIT;
