-- GCOS MVP-04.1 — 0007 rollback.
-- Removes ONLY the platform admin capability. Merchant tenants, membership,
-- stores, products, orders, entitlements and file safety are NOT touched.
-- No download capability is granted or restored by this rollback.

BEGIN;

DROP FUNCTION IF EXISTS gcos_platform_revoke_session(CHAR(64));
DROP FUNCTION IF EXISTS gcos_platform_create_session(CHAR(26), CHAR(26), CHAR(64), TIMESTAMPTZ);
DROP FUNCTION IF EXISTS gcos_platform_audit_list(TEXT, INT);
DROP FUNCTION IF EXISTS gcos_platform_set_tenant_status(TEXT, CHAR(26), TEXT, TEXT);
DROP FUNCTION IF EXISTS gcos_platform_orders(TEXT, TEXT);
DROP FUNCTION IF EXISTS gcos_platform_products(TEXT);
DROP FUNCTION IF EXISTS gcos_platform_stores(TEXT);
DROP FUNCTION IF EXISTS gcos_platform_merchant_detail(TEXT, CHAR(26));
DROP FUNCTION IF EXISTS gcos_platform_merchants(TEXT, TEXT);
DROP FUNCTION IF EXISTS gcos_platform_dashboard(TEXT);
DROP FUNCTION IF EXISTS gcos_tenant_is_active(CHAR(26));
DROP FUNCTION IF EXISTS gcos_platform_require(TEXT, TEXT);
DROP FUNCTION IF EXISTS gcos_platform_role_for_user(CHAR(26));
DROP FUNCTION IF EXISTS gcos_platform_resolve_session(TEXT);
DROP FUNCTION IF EXISTS gcos_platform_role_permissions(platform_role_name);

DROP TABLE IF EXISTS platform_audit_log;
DROP TABLE IF EXISTS platform_session;
DROP TABLE IF EXISTS platform_role;

DO $$ BEGIN
  DROP TYPE platform_role_name;
EXCEPTION WHEN dependent_objects_still_exist THEN NULL; END $$;

COMMIT;
