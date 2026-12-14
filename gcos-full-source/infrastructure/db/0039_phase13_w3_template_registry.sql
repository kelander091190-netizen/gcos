-- GCOS Phase 13 W3 — append-only website template registry.
--
-- Scope: a tenant-owned CATALOGUE of validated site templates. It is NOT part
-- of the publish chain: website_release never references website_template and
-- public reads never query it. Templates are saved from the CURRENT draft via
-- the existing exportTemplate validator and imported back through the existing
-- WebsiteService.importTemplate draft chain (never auto-published).
--
-- Security invariants:
--   * RLS ENABLE + FORCE with tenant_id = gcos_tenant_id() policy.
--   * gcos_app receives ONLY SELECT + INSERT (no UPDATE/DELETE/TRUNCATE).
--   * DB trigger rejects UPDATE/DELETE for every role (defense in depth).
--   * immutable_hash is a SHA-256 of canonical JSON computed server-side; the
--     client never submits it, nor tenant_id.
--   * No template market / cross-tenant sharing / public exposure.

BEGIN;

CREATE TABLE IF NOT EXISTS website_template (
  id             CHAR(26)    PRIMARY KEY,
  tenant_id      CHAR(26)    NOT NULL REFERENCES tenant(id),
  name           TEXT        NOT NULL,
  slug           TEXT        NOT NULL,
  version        INT         NOT NULL CHECK (version > 0),
  schema_version INT         NOT NULL CHECK (schema_version > 0),
  site_template  JSONB       NOT NULL,
  immutable_hash CHAR(64)    NOT NULL CHECK (immutable_hash ~ '^[0-9a-f]{64}$'),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT website_template_id_tenant_uq UNIQUE (id, tenant_id),
  CONSTRAINT website_template_tenant_slug_version_uq UNIQUE (tenant_id, slug, version),
  CONSTRAINT website_template_name_chk CHECK (length(name) BETWEEN 1 AND 120),
  CONSTRAINT website_template_slug_chk CHECK (
    length(slug) BETWEEN 3 AND 40 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
  ),
  CONSTRAINT website_template_site_chk CHECK (jsonb_typeof(site_template) = 'object'),
  CONSTRAINT website_template_site_size_chk CHECK (length(site_template::text) <= 2097152)
);
CREATE INDEX IF NOT EXISTS website_template_tenant_idx
  ON website_template (tenant_id, created_at DESC);

ALTER TABLE website_template ENABLE ROW LEVEL SECURITY;
ALTER TABLE website_template FORCE  ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'website_template' AND policyname = 'website_template_isolation'
  ) THEN
    CREATE POLICY website_template_isolation ON website_template
      USING (tenant_id = gcos_tenant_id())
      WITH CHECK (tenant_id = gcos_tenant_id());
  END IF;
END $$;

-- Append-only: no UPDATE / DELETE grant, plus a database-level guard.
REVOKE UPDATE, DELETE, TRUNCATE ON website_template FROM PUBLIC;
REVOKE UPDATE, DELETE, TRUNCATE ON website_template FROM gcos_app;
GRANT SELECT, INSERT ON website_template TO gcos_app;

CREATE OR REPLACE FUNCTION gcos_website_template_immutable_guard() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'IMMUTABLE_ROW: website_template rows are append-only'
    USING ERRCODE = 'check_violation';
END;
$$;

DROP TRIGGER IF EXISTS trg_website_template_immutable ON website_template;
CREATE TRIGGER trg_website_template_immutable
  BEFORE UPDATE OR DELETE ON website_template
  FOR EACH ROW EXECUTE FUNCTION gcos_website_template_immutable_guard();

COMMIT;
