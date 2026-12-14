-- GCOS Website Builder W1-A — 0011 website builder migration.
--
-- Scope: Website / WebsitePage / WebsiteTheme / WebsiteVersion / WebsiteRelease /
-- WebsitePublish (tenant business tables, RLS ENABLE+FORCE) plus
-- public_website_index (NO RLS, public metadata only, SECURITY DEFINER synced).
--
-- Frozen basis: docs/GCOS_WEBSITE_BUILDER_W0_DESIGN.md (founder decisions
-- D-01..D-07 applied). NOT in scope: frontend editor, public render page,
-- custom domain table (website_domain NOT created in W1 per D-04), any payment.
--
-- Security invariants (MUST NOT be weakened):
--   * Every tenant business table has RLS ENABLE + FORCE with policy
--     tenant_id = gcos_tenant_id(); gcos_app is NOSUPERUSER NOBYPASSRLS (0001).
--   * tenant_id is NEVER accepted from the client; derived from SessionGuard.
--   * D-01: one active primary Website per tenant via a database UNIQUE index
--     (not only an application-layer check).
--   * D-06: WebsiteVersion and WebsiteRelease are immutable at the DATABASE
--     layer (BEFORE UPDATE/DELETE trigger) in addition to application checks.
--   * public_website_index holds ONLY public metadata (slug, ids, release
--     pointer, is_public). It is maintained by a SECURITY DEFINER trigger that
--     exposes no row content and keeps the index atomic with the publish txn.
--   * Composite FKs bind (store_id|page_id|website_id, tenant_id) so a row can
--     never point at another tenant's parent (defense in depth).
--
-- Idempotent: IF NOT EXISTS / CREATE OR REPLACE / DO guards. No historical
-- migration is modified. No data is deleted to make this migration pass.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. website (tenant business, RLS). D-01: one active primary site per tenant.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS website (
  id          CHAR(26)    PRIMARY KEY,
  tenant_id   CHAR(26)    NOT NULL REFERENCES tenant(id),
  store_id    CHAR(26)    NOT NULL,
  name        TEXT        NOT NULL,
  slug        TEXT        NOT NULL,
  status      TEXT        NOT NULL DEFAULT 'draft'
                          CHECK (status IN ('draft','published','unpublished')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at  TIMESTAMPTZ,
  CONSTRAINT website_id_tenant_uq UNIQUE (id, tenant_id),
  CONSTRAINT website_store_fk FOREIGN KEY (store_id, tenant_id)
    REFERENCES store(id, tenant_id),
  CONSTRAINT website_slug_fmt_chk CHECK (
    length(slug) BETWEEN 3 AND 40 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
  )
);
-- D-01: single active primary website per tenant (database-enforced).
CREATE UNIQUE INDEX IF NOT EXISTS website_tenant_active_uq
  ON website (tenant_id) WHERE deleted_at IS NULL;
-- Globally unique active public path segment.
CREATE UNIQUE INDEX IF NOT EXISTS website_slug_active_uq
  ON website (slug) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS website_tenant_idx ON website (tenant_id);

ALTER TABLE website ENABLE ROW LEVEL SECURITY;
ALTER TABLE website FORCE  ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='website' AND policyname='website_isolation') THEN
    CREATE POLICY website_isolation ON website
      USING (tenant_id = gcos_tenant_id())
      WITH CHECK (tenant_id = gcos_tenant_id());
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON website TO gcos_app;

-- ---------------------------------------------------------------------------
-- 2. website_page (tenant business, RLS). W1 uses one home page but the model
--    allows N pages (W2). draft_blocks is editable; never published directly.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS website_page (
  id            CHAR(26)    PRIMARY KEY,
  tenant_id     CHAR(26)    NOT NULL REFERENCES tenant(id),
  website_id    CHAR(26)    NOT NULL,
  slug          TEXT        NOT NULL,
  title         TEXT,
  is_home       BOOLEAN     NOT NULL DEFAULT FALSE,
  draft_blocks  JSONB       NOT NULL DEFAULT '[]'::jsonb,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at    TIMESTAMPTZ,
  CONSTRAINT website_page_id_tenant_uq UNIQUE (id, tenant_id),
  CONSTRAINT website_page_website_fk FOREIGN KEY (website_id, tenant_id)
    REFERENCES website(id, tenant_id),
  CONSTRAINT website_page_slug_fmt_chk CHECK (
    length(slug) BETWEEN 1 AND 40 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
  ),
  CONSTRAINT website_page_blocks_chk CHECK (jsonb_typeof(draft_blocks) = 'array'),
  CONSTRAINT website_page_blocks_size_chk CHECK (length(draft_blocks::text) <= 2097152)
);
CREATE UNIQUE INDEX IF NOT EXISTS website_page_site_slug_uq
  ON website_page (website_id, slug) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS website_page_home_uq
  ON website_page (website_id) WHERE is_home AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS website_page_tenant_site_idx
  ON website_page (tenant_id, website_id);

ALTER TABLE website_page ENABLE ROW LEVEL SECURITY;
ALTER TABLE website_page FORCE  ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='website_page' AND policyname='website_page_isolation') THEN
    CREATE POLICY website_page_isolation ON website_page
      USING (tenant_id = gcos_tenant_id())
      WITH CHECK (tenant_id = gcos_tenant_id());
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON website_page TO gcos_app;

-- ---------------------------------------------------------------------------
-- 3. website_theme (tenant business, RLS). Token set maps to CSS variables.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS website_theme (
  id          CHAR(26)    PRIMARY KEY,
  tenant_id   CHAR(26)    NOT NULL REFERENCES tenant(id),
  website_id  CHAR(26)    NOT NULL,
  name        TEXT,
  tokens      JSONB       NOT NULL DEFAULT '{}'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT website_theme_website_fk FOREIGN KEY (website_id, tenant_id)
    REFERENCES website(id, tenant_id),
  CONSTRAINT website_theme_tokens_chk CHECK (jsonb_typeof(tokens) = 'object')
);
CREATE INDEX IF NOT EXISTS website_theme_tenant_site_idx
  ON website_theme (tenant_id, website_id);

ALTER TABLE website_theme ENABLE ROW LEVEL SECURITY;
ALTER TABLE website_theme FORCE  ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='website_theme' AND policyname='website_theme_isolation') THEN
    CREATE POLICY website_theme_isolation ON website_theme
      USING (tenant_id = gcos_tenant_id())
      WITH CHECK (tenant_id = gcos_tenant_id());
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON website_theme TO gcos_app;

-- ---------------------------------------------------------------------------
-- 4. website_version (tenant business, RLS). IMMUTABLE per page (D-06).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS website_version (
  id            CHAR(26)    PRIMARY KEY,
  tenant_id     CHAR(26)    NOT NULL REFERENCES tenant(id),
  website_id    CHAR(26)    NOT NULL,
  page_id       CHAR(26)    NOT NULL,
  version_no    INT         NOT NULL CHECK (version_no > 0),
  blocks        JSONB       NOT NULL,
  theme_tokens  JSONB       NOT NULL DEFAULT '{}'::jsonb,
  immutable     BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT website_version_website_fk FOREIGN KEY (website_id, tenant_id)
    REFERENCES website(id, tenant_id),
  CONSTRAINT website_version_page_fk FOREIGN KEY (page_id, tenant_id)
    REFERENCES website_page(id, tenant_id),
  CONSTRAINT website_version_page_no_uq UNIQUE (page_id, version_no),
  CONSTRAINT website_version_blocks_chk CHECK (jsonb_typeof(blocks) = 'array'),
  CONSTRAINT website_version_theme_chk CHECK (jsonb_typeof(theme_tokens) = 'object'),
  CONSTRAINT website_version_immutable_chk CHECK (immutable = TRUE)
);
CREATE INDEX IF NOT EXISTS website_version_tenant_site_idx
  ON website_version (tenant_id, website_id, page_id);

ALTER TABLE website_version ENABLE ROW LEVEL SECURITY;
ALTER TABLE website_version FORCE  ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='website_version' AND policyname='website_version_isolation') THEN
    CREATE POLICY website_version_isolation ON website_version
      USING (tenant_id = gcos_tenant_id())
      WITH CHECK (tenant_id = gcos_tenant_id());
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON website_version TO gcos_app;

-- ---------------------------------------------------------------------------
-- 5. website_release (tenant business, RLS). IMMUTABLE website-level snapshot.
--    pages JSONB shape: [{page_id, version_id}, ...] (W0 4.2 / 7.4).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS website_release (
  id              CHAR(26)    PRIMARY KEY,
  tenant_id       CHAR(26)    NOT NULL REFERENCES tenant(id),
  website_id      CHAR(26)    NOT NULL,
  release_no      BIGINT      NOT NULL CHECK (release_no > 0),
  pages           JSONB       NOT NULL,
  theme_snapshot  JSONB       NOT NULL DEFAULT '{}'::jsonb,
  note            TEXT,
  immutable       BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT website_release_website_fk FOREIGN KEY (website_id, tenant_id)
    REFERENCES website(id, tenant_id),
  CONSTRAINT website_release_no_uq UNIQUE (website_id, release_no),
  CONSTRAINT website_release_pages_chk CHECK (jsonb_typeof(pages) = 'array'),
  CONSTRAINT website_release_theme_chk CHECK (jsonb_typeof(theme_snapshot) = 'object'),
  CONSTRAINT website_release_immutable_chk CHECK (immutable = TRUE)
);
CREATE INDEX IF NOT EXISTS website_release_tenant_site_idx
  ON website_release (tenant_id, website_id, release_no DESC);

ALTER TABLE website_release ENABLE ROW LEVEL SECURITY;
ALTER TABLE website_release FORCE  ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='website_release' AND policyname='website_release_isolation') THEN
    CREATE POLICY website_release_isolation ON website_release
      USING (tenant_id = gcos_tenant_id())
      WITH CHECK (tenant_id = gcos_tenant_id());
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON website_release TO gcos_app;

-- ---------------------------------------------------------------------------
-- 6. website_publish (tenant business, RLS). One row per website. Release
--    pointers only (NO current_version_id / previous_version_id per W0 D-07).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS website_publish (
  website_id           CHAR(26)    PRIMARY KEY,
  tenant_id            CHAR(26)    NOT NULL REFERENCES tenant(id),
  current_release_id   CHAR(26),
  previous_release_id  CHAR(26),
  status               TEXT        NOT NULL DEFAULT 'unpublished'
                                   CHECK (status IN ('published','unpublished','failed')),
  last_error           TEXT,
  published_at         TIMESTAMPTZ,
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT website_publish_id_tenant_uq UNIQUE (website_id, tenant_id),
  CONSTRAINT website_publish_website_fk FOREIGN KEY (website_id, tenant_id)
    REFERENCES website(id, tenant_id)
);
CREATE INDEX IF NOT EXISTS website_publish_tenant_idx ON website_publish (tenant_id);

ALTER TABLE website_publish ENABLE ROW LEVEL SECURITY;
ALTER TABLE website_publish FORCE  ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='website_publish' AND policyname='website_publish_isolation') THEN
    CREATE POLICY website_publish_isolation ON website_publish
      USING (tenant_id = gcos_tenant_id())
      WITH CHECK (tenant_id = gcos_tenant_id());
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON website_publish TO gcos_app;

-- ---------------------------------------------------------------------------
-- 7. public_website_index (NO RLS). Public metadata only; SECURITY DEFINER
--    trigger keeps it atomic with website_publish / website writes.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public_website_index (
  slug                TEXT        PRIMARY KEY,
  website_id          CHAR(26)    NOT NULL,
  tenant_id           CHAR(26)    NOT NULL,
  current_release_id  CHAR(26),
  is_public           BOOLEAN     NOT NULL DEFAULT FALSE,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS public_website_index_tenant_idx
  ON public_website_index (tenant_id);
CREATE INDEX IF NOT EXISTS public_website_index_site_idx
  ON public_website_index (website_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public_website_index TO gcos_app;

-- SECURITY DEFINER so the public index write is atomic with the authoritative
-- website/publish write regardless of the invoker's grants. Exposes ONLY
-- whitelisted public columns; row content stays behind RLS.
CREATE OR REPLACE FUNCTION gcos_sync_public_website_index() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_website_id CHAR(26);
BEGIN
  IF TG_TABLE_NAME = 'website_publish' THEN
    v_website_id := COALESCE(NEW.website_id, OLD.website_id);
  ELSE
    v_website_id := COALESCE(NEW.id, OLD.id);
  END IF;

  DELETE FROM public_website_index WHERE website_id = v_website_id;

  -- Insert only when the site is live AND published with a valid release.
  -- Otherwise the deleted state remains => anonymous access is 404 (fail-closed).
  INSERT INTO public_website_index
    (slug, website_id, tenant_id, current_release_id, is_public, updated_at)
  SELECT w.slug, w.id, w.tenant_id, p.current_release_id, TRUE, now()
    FROM website w
    JOIN website_publish p ON p.website_id = w.id
   WHERE w.id = v_website_id
     AND w.deleted_at IS NULL
     AND p.status = 'published'
     AND p.current_release_id IS NOT NULL;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_website_publish_public_index ON website_publish;
CREATE TRIGGER trg_website_publish_public_index
  AFTER INSERT OR UPDATE OR DELETE ON website_publish
  FOR EACH ROW EXECUTE FUNCTION gcos_sync_public_website_index();

DROP TRIGGER IF EXISTS trg_website_public_index ON website;
CREATE TRIGGER trg_website_public_index
  AFTER INSERT OR UPDATE OR DELETE ON website
  FOR EACH ROW EXECUTE FUNCTION gcos_sync_public_website_index();

-- ---------------------------------------------------------------------------
-- 8. Immutability guards (D-06). DATABASE-level: any UPDATE or DELETE of a
--    version/release row is rejected, for every role incl. gcos_app. INSERT
--    remains allowed. TRUNCATE is not granted to gcos_app (0001).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gcos_website_immutable_guard() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'IMMUTABLE_ROW: % rows are append-only and cannot be modified',
    TG_TABLE_NAME
    USING ERRCODE = 'check_violation';
END;
$$;

DROP TRIGGER IF EXISTS trg_website_version_immutable ON website_version;
CREATE TRIGGER trg_website_version_immutable
  BEFORE UPDATE OR DELETE ON website_version
  FOR EACH ROW EXECUTE FUNCTION gcos_website_immutable_guard();

DROP TRIGGER IF EXISTS trg_website_release_immutable ON website_release;
CREATE TRIGGER trg_website_release_immutable
  BEFORE UPDATE OR DELETE ON website_release
  FOR EACH ROW EXECUTE FUNCTION gcos_website_immutable_guard();

COMMIT;
