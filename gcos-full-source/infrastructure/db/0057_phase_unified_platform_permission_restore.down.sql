-- GCOS unified package — 0057 platform permission restore (Down).
-- Restores the exact 0050 function body (0007 four-role matrix + SRE branch).
-- The PLATFORM_SRE enum label is never removed (PG enum labels are additive).

BEGIN;

CREATE OR REPLACE FUNCTION public.gcos_platform_role_permissions(p_role public.platform_role_name)
RETURNS TEXT[]
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE p_role::text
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
    WHEN 'PLATFORM_SRE' THEN ARRAY[
      'platform:dashboard:read','platform:role:manage']
    ELSE ARRAY[]::TEXT[]
  END::TEXT[];
$$;

COMMIT;
