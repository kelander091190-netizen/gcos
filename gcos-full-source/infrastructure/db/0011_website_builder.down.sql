-- GCOS Website Builder W1-A — rollback for 0011_website_builder.sql.
-- Drops only W1-A objects; no historical schema or data is touched.

BEGIN;

DROP TRIGGER IF EXISTS trg_website_release_immutable ON website_release;
DROP TRIGGER IF EXISTS trg_website_version_immutable ON website_version;
DROP FUNCTION IF EXISTS gcos_website_immutable_guard();

DROP TRIGGER IF EXISTS trg_website_public_index ON website;
DROP TRIGGER IF EXISTS trg_website_publish_public_index ON website_publish;
DROP FUNCTION IF EXISTS gcos_sync_public_website_index();

DROP TABLE IF EXISTS public_website_index;
DROP TABLE IF EXISTS website_publish;
DROP TABLE IF EXISTS website_release;
DROP TABLE IF EXISTS website_version;
DROP TABLE IF EXISTS website_theme;
DROP TABLE IF EXISTS website_page;
DROP TABLE IF EXISTS website;

COMMIT;
