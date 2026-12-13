-- GCOS Phase32 / WG32-06 — DOWN for 0050_phase32_feature_flag.sql.
-- Strict reverse of the UP migration. Isolated PG16 only.
--
-- NOTE: PostgreSQL cannot DROP an enum label. The additive 'PLATFORM_SRE' value
-- added to public.platform_role_name is intentionally LEFT IN PLACE by DOWN.
-- This is documented as an irreducible residue of the UP; re-running UP is
-- idempotent (ADD VALUE IF NOT EXISTS). The gcos_platform_role_permissions
-- function is restored byte-for-byte to its 0007 four-role definition.

BEGIN;

DROP TRIGGER IF EXISTS platform_feature_flag_event_append_only
  ON public.platform_feature_flag_event;

DROP POLICY IF EXISTS platform_feature_flag_event_scope_isolation
  ON public.platform_feature_flag_event;
DROP POLICY IF EXISTS platform_feature_flag_scope_scope_isolation
  ON public.platform_feature_flag_scope;
DROP POLICY IF EXISTS platform_feature_flag_scope_isolation
  ON public.platform_feature_flag;
DROP POLICY IF EXISTS ops_platform_setting_scope_isolation
  ON public.ops_platform_setting;
DROP POLICY IF EXISTS ops_platform_user_scope_isolation
  ON public.ops_platform_user;

DROP TABLE IF EXISTS public.platform_feature_flag_event;
DROP TABLE IF EXISTS public.platform_feature_flag_scope;
DROP TABLE IF EXISTS public.platform_feature_flag;
DROP TABLE IF EXISTS public.ops_platform_setting;
DROP TABLE IF EXISTS public.ops_platform_user;

-- Restore the frozen 0007 permissions function exactly (four roles only).
CREATE OR REPLACE FUNCTION public.gcos_platform_role_permissions(p_role public.platform_role_name)
RETURNS TEXT[]
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE p_role
    WHEN 'PLATFORM_OWNER' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read','platform:merchant:suspend',
      'platform:audit:read','platform:role:manage']
    WHEN 'PLATFORM_ADMIN' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read','platform:merchant:suspend',
      'platform:audit:read']
    WHEN 'PLATFORM_SUPPORT' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read','platform:merchant:suspend']
    WHEN 'PLATFORM_VIEWER' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:order:read']
    ELSE ARRAY[]::TEXT[]
  END::TEXT[];
$$;

COMMIT;
