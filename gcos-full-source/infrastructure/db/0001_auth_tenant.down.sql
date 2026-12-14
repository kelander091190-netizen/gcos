-- GCOS MVP · 0001 rollback (DEV / isolated test DB only)
-- Drops ONLY the auth/tenant MVP objects. Never run against Production.
DROP TABLE IF EXISTS merchant_profile;
DROP TABLE IF EXISTS membership;
DROP TABLE IF EXISTS tenant;
DROP TABLE IF EXISTS app_session;
DROP TABLE IF EXISTS app_user;
DROP FUNCTION IF EXISTS gcos_tenant_id();
DROP FUNCTION IF EXISTS gcos_user_id();
DROP TYPE IF EXISTS membership_role;
DROP TYPE IF EXISTS tenant_status;
-- NOTE: role gcos_app is intentionally kept (shared infra); drop manually if needed.
