-- GCOS MVP-02 · 0002 store migration (batch 1: store management only)
-- Scope: merchant store CRUD. Tenant-scoped, RLS ENABLE + FORCE.
-- Frozen basis: docs/02 §STORE-001, docs/04 §2.2 (Store.tenant_id active-unique,
--   Store.slug normalized lowercase ASCII 3-40 + soft-delete cooldown).
-- NOT in scope: Product / ProductVersion / PriceOption / ProductFile / ObjectAsset
--   (batch 2), Payment* / ProviderEvent / Refund / Ledger (M1-A.2, NOT AUTHORIZED).
-- Idempotent: safe to re-run (IF NOT EXISTS / CREATE OR REPLACE).

-- 1. Enum for store visibility is avoided (boolean is sufficient at MVP);
--    slug is validated in the application layer (reserved words, ASCII rules).

CREATE TABLE IF NOT EXISTS store (
  id           CHAR(26)     PRIMARY KEY,
  tenant_id    CHAR(26)     NOT NULL REFERENCES tenant(id),
  name         TEXT         NOT NULL,
  slug         TEXT         NOT NULL,
  logo_url     TEXT,
  description  TEXT,
  is_public    BOOLEAN      NOT NULL DEFAULT FALSE,
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
  deleted_at   TIMESTAMPTZ,
  CONSTRAINT store_slug_format_chk CHECK (
    length(slug) BETWEEN 3 AND 40 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
  )
);

-- One active (non-deleted) store per tenant; STORE-001.
CREATE UNIQUE INDEX IF NOT EXISTS store_tenant_active_uq
  ON store (tenant_id) WHERE deleted_at IS NULL;
-- Globally unique active slug; slug reservation/cooldown enforced in app layer.
CREATE UNIQUE INDEX IF NOT EXISTS store_slug_active_uq
  ON store (slug) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS store_tenant_idx ON store (tenant_id);

-- 2. RLS: ENABLE + FORCE (defense in depth; app layer is primary boundary).
ALTER TABLE store ENABLE ROW LEVEL SECURITY;
ALTER TABLE store FORCE  ROW LEVEL SECURITY;

DROP POLICY IF EXISTS store_isolation ON store;
CREATE POLICY store_isolation ON store
  USING (tenant_id = gcos_tenant_id())
  WITH CHECK (tenant_id = gcos_tenant_id());

-- 3. Least privilege for runtime role (no RLS bypass).
GRANT SELECT, INSERT, UPDATE, DELETE ON store TO gcos_app;

COMMENT ON TABLE store IS 'Merchant store (STORE-001). One active store per tenant. RLS FORCE.';
COMMENT ON COLUMN store.slug IS 'Normalized lowercase ASCII 3-40; reserved words rejected in app layer.';
