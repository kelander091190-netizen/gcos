-- GCOS MVP-03 — digital product orders & delivery (ORDER-DELIVERY-001).
--
-- Scope: one order buys one digital product; mock (dev/test-only) payment;
-- a high-entropy buyer access credential; an independent delivery entitlement;
-- and a buyer download authorization path SEPARATE from the merchant path.
--
-- Frozen contract basis: PRD v2.2 AUTH-001/003, FILE-001; docs/04 §2.x;
-- M0 invariants 6/7/11/12 (no Mor, no wallet, integer minor money, no float).
-- NOT in scope: real payment / Airwallex / Payment* tables / refund / ledger /
-- payout (M1-A.2, NOT AUTHORIZED). No real money is received or held by GCOS.
--
-- Security invariants (must NOT be weakened):
--   * Business tables (customer_order / order_item / delivery_entitlement) have
--     RLS ENABLE + FORCE; gcos_app is NOSUPERUSER NOBYPASSRLS (from 0001).
--   * tenant_id is NEVER accepted from the client; it is derived server-side
--     from the session (merchant) or from the high-entropy token lookup (buyer).
--   * The buyer credential is stored ONLY as a SHA-256 hash in order_access;
--     the plaintext is returned once and never persisted or logged.
--   * Download requires: order paid + valid credential + active entitlement
--     + file snapshot match + file status=available + scan_status=clean
--     + final object key/version/sha256 verified (same file-safety bar as MVP-02.1).
--   * Payment is idempotent: UNIQUE(order_id) on entitlement; payment transition
--     is a guarded CAS; concurrent payments are serialized with FOR UPDATE.
--   * Money uses integer minor units (BIGINT) snapshotted from the product.
--   * Rollback (0006 down) grants NO download capability: without an entitlement
--     a buyer cannot download; merchant file safety is untouched.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Public store index (NOT tenant-RLS). Mirrors the pattern of app_session:
--    a non-business lookup keyed by a PUBLIC identifier (slug). Holds ONLY
--    public store metadata (slug, store_id, tenant_id, is_public). Business data
--    (store row, products) is still re-read under RLS after resolving the tenant.
--    Maintained by a trigger on store; no client writes it directly for reads.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public_store_index (
  slug        TEXT        PRIMARY KEY,
  store_id    CHAR(26)    NOT NULL,
  tenant_id   CHAR(26)    NOT NULL,
  is_public   BOOLEAN     NOT NULL DEFAULT FALSE,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS public_store_index_tenant_idx
  ON public_store_index (tenant_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public_store_index TO gcos_app;

-- Trigger function syncs the public index from the authoritative store row.
-- SECURITY DEFINER so the write is atomic with the store write regardless of
-- the invoker's table grants; it exposes only whitelisted public columns.
CREATE OR REPLACE FUNCTION gcos_sync_public_store_index() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  DELETE FROM public_store_index
   WHERE store_id = NEW.id OR (TG_OP = 'UPDATE' AND slug = OLD.slug);
  IF NEW.deleted_at IS NULL THEN
    INSERT INTO public_store_index (slug, store_id, tenant_id, is_public, updated_at)
    VALUES (NEW.slug, NEW.id, NEW.tenant_id, NEW.is_public, now())
    ON CONFLICT (slug) DO UPDATE SET
      store_id  = EXCLUDED.store_id,
      tenant_id = EXCLUDED.tenant_id,
      is_public = EXCLUDED.is_public,
      updated_at = now();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_store_public_index ON store;
CREATE TRIGGER trg_store_public_index
  AFTER INSERT OR UPDATE ON store
  FOR EACH ROW EXECUTE FUNCTION gcos_sync_public_store_index();

-- Backfill from existing stores (idempotent).
INSERT INTO public_store_index (slug, store_id, tenant_id, is_public, updated_at)
SELECT slug, id, tenant_id, is_public, now()
  FROM store WHERE deleted_at IS NULL
ON CONFLICT (slug) DO UPDATE SET
  store_id = EXCLUDED.store_id, tenant_id = EXCLUDED.tenant_id,
  is_public = EXCLUDED.is_public, updated_at = now();

-- ---------------------------------------------------------------------------
-- 2. customer_order (RLS, tenant-scoped). One order = one digital product.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS customer_order (
  id                     CHAR(26)    PRIMARY KEY,
  tenant_id              CHAR(26)    NOT NULL REFERENCES tenant(id),
  order_no               TEXT        NOT NULL UNIQUE
                                     CHECK (order_no ~ '^GC-[0-9]{8}-[A-Z0-9]{8}$'),
  store_id               CHAR(26)    NOT NULL,
  product_id             CHAR(26)    NOT NULL,
  status                 TEXT        NOT NULL DEFAULT 'pending_payment'
                                     CHECK (status IN ('pending_payment','paid','cancelled','payment_failed')),
  buyer_email            TEXT        NOT NULL,
  amount_minor           BIGINT      NOT NULL
                                     CHECK (amount_minor >= 0 AND amount_minor <= 9007199254740991),
  pricing_currency       CHAR(3)     NOT NULL CHECK (pricing_currency ~ '^[A-Z]{3}$'),
  product_name_snapshot  TEXT        NOT NULL,
  product_desc_snapshot  TEXT,
  is_mock_payment        BOOLEAN     NOT NULL DEFAULT TRUE,
  paid_at                TIMESTAMPTZ,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT customer_order_id_tenant_uq   UNIQUE (id, tenant_id),
  CONSTRAINT customer_order_store_fk       FOREIGN KEY (store_id, tenant_id)
    REFERENCES store(id, tenant_id),
  CONSTRAINT customer_order_product_fk     FOREIGN KEY (product_id, tenant_id)
    REFERENCES product(id, tenant_id)
);
ALTER TABLE customer_order ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_order FORCE  ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='customer_order' AND policyname='customer_order_isolation') THEN
    CREATE POLICY customer_order_isolation ON customer_order
      USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::character(26))
      WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::character(26));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS customer_order_tenant_created_idx
  ON customer_order (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS customer_order_tenant_status_idx
  ON customer_order (tenant_id, status);
GRANT SELECT, INSERT, UPDATE, DELETE ON customer_order TO gcos_app;

-- ---------------------------------------------------------------------------
-- 3. order_item (RLS). Purchase-time snapshot; one item per order in phase 1.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS order_item (
  id                  CHAR(26)    PRIMARY KEY,
  tenant_id           CHAR(26)    NOT NULL REFERENCES tenant(id),
  order_id            CHAR(26)    NOT NULL,
  product_id          CHAR(26)    NOT NULL,
  product_name        TEXT        NOT NULL,
  product_description TEXT,
  amount_minor        BIGINT      NOT NULL
                                  CHECK (amount_minor >= 0 AND amount_minor <= 9007199254740991),
  pricing_currency    CHAR(3)     NOT NULL CHECK (pricing_currency ~ '^[A-Z]{3}$'),
  digital_file_id     CHAR(26),
  cover_file_id       CHAR(26),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT order_item_id_tenant_uq  UNIQUE (id, tenant_id),
  CONSTRAINT order_item_order_uq      UNIQUE (order_id),
  CONSTRAINT order_item_order_fk      FOREIGN KEY (order_id, tenant_id)
    REFERENCES customer_order(id, tenant_id),
  CONSTRAINT order_item_file_fk       FOREIGN KEY (digital_file_id, tenant_id)
    REFERENCES file_object(id, tenant_id)
);
ALTER TABLE order_item ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_item FORCE  ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='order_item' AND policyname='order_item_isolation') THEN
    CREATE POLICY order_item_isolation ON order_item
      USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::character(26))
      WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::character(26));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS order_item_tenant_order_idx ON order_item (tenant_id, order_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON order_item TO gcos_app;

-- ---------------------------------------------------------------------------
-- 4. delivery_entitlement (RLS). INDEPENDENT from order.status; created only by
--    the server after a verified paid transition. UNIQUE(order_id) = idempotency.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS delivery_entitlement (
  id            CHAR(26)    PRIMARY KEY,
  tenant_id     CHAR(26)    NOT NULL REFERENCES tenant(id),
  order_id      CHAR(26)    NOT NULL UNIQUE,
  order_item_id CHAR(26)    NOT NULL,
  file_id       CHAR(26)    NOT NULL,
  buyer_email   TEXT        NOT NULL,
  status        TEXT        NOT NULL DEFAULT 'active'
                            CHECK (status IN ('active','revoked')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT entitlement_id_tenant_uq UNIQUE (id, tenant_id),
  CONSTRAINT entitlement_order_fk     FOREIGN KEY (order_id, tenant_id)
    REFERENCES customer_order(id, tenant_id),
  CONSTRAINT entitlement_item_fk      FOREIGN KEY (order_item_id, tenant_id)
    REFERENCES order_item(id, tenant_id),
  CONSTRAINT entitlement_file_fk      FOREIGN KEY (file_id, tenant_id)
    REFERENCES file_object(id, tenant_id)
);
ALTER TABLE delivery_entitlement ENABLE ROW LEVEL SECURITY;
ALTER TABLE delivery_entitlement FORCE  ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='delivery_entitlement' AND policyname='entitlement_isolation') THEN
    CREATE POLICY entitlement_isolation ON delivery_entitlement
      USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::character(26))
      WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::character(26));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS entitlement_tenant_order_idx
  ON delivery_entitlement (tenant_id, order_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON delivery_entitlement TO gcos_app;

-- ---------------------------------------------------------------------------
-- 5. order_access (NOT tenant-RLS). Buyer credential index, same shape of trust
--    as app_session: an UNauthenticated buyer presents order_no + token; the
--    server hashes the token and looks up (order_no, token_hash) here to obtain
--    tenant_id + order_id, then ALL business reads happen under withTenant/RLS.
--    Stores NO plaintext, NO amount, NO email, NO file id.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS order_access (
  token_hash  CHAR(64)    PRIMARY KEY,
  order_no    TEXT        NOT NULL UNIQUE,
  order_id    CHAR(26)    NOT NULL,
  tenant_id   CHAR(26)    NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS order_access_order_idx ON order_access (order_no);
GRANT SELECT, INSERT, UPDATE, DELETE ON order_access TO gcos_app;

COMMIT;
