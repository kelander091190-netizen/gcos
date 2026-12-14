-- GCOS Phase 13 W3 — reverse of 0039. Drops only objects created by 0039.
BEGIN;
DROP TRIGGER IF EXISTS trg_website_template_immutable ON website_template;
DROP FUNCTION IF EXISTS gcos_website_template_immutable_guard();
DROP TABLE IF EXISTS website_template;
COMMIT;
