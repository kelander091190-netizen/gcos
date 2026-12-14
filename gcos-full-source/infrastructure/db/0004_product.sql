-- GCOS MVP-02 batch 2 — product catalog (STORE/PRODUCT domain).
-- Money: invariant 12 — the merchandise domain stores ONLY pricing_currency
-- (the merchant's original listing currency) + amount_minor (integer minor
-- units, no float). display/transaction/settlement currencies and FX snapshots
-- belong to the Quote/Payment domain (M1-A.2, NOT opened this round).
--
-- Tenant isolation:
--   * RLS ENABLE + FORCE; gcos_app has NO BYPASSRLS.
--   * Composite FK (store_id, tenant_id) -> store(id, tenant_id) prevents a
--     product pointing at another tenant's store (defense in depth).
--   * Composite FK (cover_file_id, tenant_id) -> file_object(id, tenant_id)
--     prevents using another tenant's file as cover.
--   * Archived is a soft state (status + archived_at), NEVER a physical delete,
--     preserving order/history references.

-- Additive unique constraint needed as the target of the composite FK. Does
-- NOT modify the historical 0002_store.sql migration.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'store_id_tenant_uq' AND conrelid = 'public.store'::regclass
  ) THEN
    ALTER TABLE store ADD CONSTRAINT store_id_tenant_uq UNIQUE (id, tenant_id);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS product (
  id                CHAR(26)     PRIMARY KEY,
  tenant_id         CHAR(26)     NOT NULL REFERENCES tenant(id),
  store_id          CHAR(26)     NOT NULL,
  name              TEXT         NOT NULL,
  description       TEXT,
  cover_file_id     CHAR(26),
  digital_file_id   CHAR(26),
  category          TEXT,
  amount_minor      BIGINT       NOT NULL
                    CHECK (amount_minor >= 0 AND amount_minor <= 9007199254740991),
  pricing_currency  CHAR(3)      NOT NULL
                    CHECK (pricing_currency ~ '^[A-Z]{3}$'),
  type              TEXT         NOT NULL DEFAULT 'digital'
                    CHECK (type IN ('digital', 'physical')),
  status            TEXT         NOT NULL DEFAULT 'draft'
                    CHECK (status IN ('draft', 'active', 'archived')),
  created_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
  archived_at       TIMESTAMPTZ,
  CONSTRAINT product_id_tenant_uq UNIQUE (id, tenant_id),
  CONSTRAINT product_store_fk FOREIGN KEY (store_id, tenant_id)
    REFERENCES store(id, tenant_id),
  CONSTRAINT product_cover_file_fk FOREIGN KEY (cover_file_id, tenant_id)
    REFERENCES file_object(id, tenant_id),
  CONSTRAINT product_digital_file_fk FOREIGN KEY (digital_file_id, tenant_id)
    REFERENCES file_object(id, tenant_id)
);

ALTER TABLE product ENABLE ROW LEVEL SECURITY;
ALTER TABLE product FORCE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'product' AND policyname = 'product_isolation') THEN
    CREATE POLICY product_isolation ON product
      USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::character(26))
      WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::character(26));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS product_tenant_store_idx
  ON product (tenant_id, store_id, status);

GRANT SELECT, INSERT, UPDATE, DELETE ON product TO gcos_app;
