-- GCOS internal-closure - 0069 read-all RLS policy scoping (Up).
--
-- Requirement: NEW_GAP-003 - "ops_sla_rule / media_channel_provider carry
-- SELECT USING (true) global read policies."
--
-- Problem: 0058 created ops_sla_rule_read SELECT USING (true) and 0060 created
-- media_channel_provider_read_all SELECT USING (true). Both let a bare
-- gcos_app connection read the whole table (7 / 3 rows in the audit scratch DB)
-- with no tenant or platform context. These are platform-owned tables.
--
-- What this migration DOES (scoped, not blanket-deny):
--   * ops_sla_rule_read: USING (true) -> USING (current_user='gcos_platform_app').
--     The SLA worker/service use PLATFORM_DATABASE_POOL exclusively (no shared
--     pool fallback since 0066), so platform reads remain intact. gcos_app
--     direct reads become 0 rows.
--   * media_channel_provider_read_all: USING (true) ->
--       USING (current_user = 'gcos_platform_app'
--              OR (NULLIF(current_setting('app.tenant_id', true),'') IS NOT NULL
--                  AND enabled = true)).
--     Merchant flows go through withTenant(), so legit bound-tenant reads of
--     enabled providers keep working; a bare gcos_app connection sees 0 rows.
--     Platform role keeps full catalog visibility (incl. disabled rows).
--
-- RLS impact: two SELECT policies are tightened. ENABLE/FORCE is unchanged.
--   Tenant-isolation policies on tenant-owned tables are NOT touched.
-- Permission impact: NONE. No GRANT/REVOKE is issued here; both roles already
--   received exactly the table privileges they need in 0058/0060/0066.
--
-- Execution scope: ISOLATED PG16 scratch databases only. NOT production.
--   Product decision recorded: these two tables are treated as platform
--   sensitive; the merchant exception above is the minimal break-glass read
--   needed to keep media channel binding functional.

BEGIN;

DO $pre$
BEGIN
  IF to_regclass('public.ops_sla_rule') IS NULL OR to_regclass('public.media_channel_provider') IS NULL THEN
    RAISE EXCEPTION 'INT_CLOSURE_0069_PRECONDITION_FAILED: target tables missing' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_platform_app') THEN
    RAISE EXCEPTION 'INT_CLOSURE_0069_PRECONDITION_FAILED: gcos_platform_app missing (0066)' USING ERRCODE = '55000';
  END IF;
END
$pre$;

-- 1. ops_sla_rule: platform role only.
DROP POLICY IF EXISTS ops_sla_rule_read ON public.ops_sla_rule;
CREATE POLICY ops_sla_rule_read ON public.ops_sla_rule
  FOR SELECT
  USING (current_user = 'gcos_platform_app'::name);

-- 2. media_channel_provider: platform role full catalog, or an active tenant
--    context reading only enabled providers. No tenant context => no rows.
DROP POLICY IF EXISTS media_channel_provider_read_all ON public.media_channel_provider;
CREATE POLICY media_channel_provider_read_all ON public.media_channel_provider
  FOR SELECT
  USING (
    current_user = 'gcos_platform_app'::name
    OR (
      NULLIF(current_setting('app.tenant_id', true), '') IS NOT NULL
      AND enabled = true
    )
  );

COMMIT;
