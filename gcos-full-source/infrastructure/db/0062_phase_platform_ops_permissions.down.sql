-- GCOS next-platform-security-commerce-media — 0062 platform ops permissions (Down).
-- Restores the 0057 function body (and its COMMENT) verbatim.
-- Isolated PG16 scratch databases only.

BEGIN;

DO $$
BEGIN
  IF to_regprocedure('public.gcos_platform_role_permissions(public.platform_role_name)') IS NULL THEN
    RAISE EXCEPTION 'NEXT_0062_DOWN_PRECONDITION_FAILED: gcos_platform_role_permissions missing'
      USING ERRCODE = '55000';
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION public.gcos_platform_role_permissions(p_role public.platform_role_name)
RETURNS TEXT[]
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE p_role::text
    WHEN 'PLATFORM_OWNER' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read','platform:merchant:suspend',
      'platform:audit:read','platform:role:manage',
      'platform:refund:read','platform:refund:decide','platform:refund:submit',
      'platform:refund:resolve','platform:ledger:read','platform:risk:read',
      'platform:account:legal-hold','platform:account:recovery-approve']
    WHEN 'PLATFORM_ADMIN' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read','platform:merchant:suspend',
      'platform:audit:read',
      'platform:refund:read','platform:refund:decide','platform:refund:submit',
      'platform:refund:resolve','platform:ledger:read','platform:risk:read',
      'platform:account:legal-hold','platform:account:recovery-approve']
    WHEN 'PLATFORM_SUPPORT' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read','platform:merchant:suspend',
      'platform:refund:read','platform:refund:decide','platform:refund:submit',
      'platform:risk:read']
    WHEN 'PLATFORM_VIEWER' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read',
      'platform:refund:read','platform:risk:read']
    WHEN 'PLATFORM_SRE' THEN ARRAY[
      'platform:dashboard:read','platform:role:manage']
    ELSE ARRAY[]::TEXT[]
  END::TEXT[];
$$;

COMMENT ON FUNCTION public.gcos_platform_role_permissions(public.platform_role_name) IS
  'Phase 9 end-state matrix (0033) + 0050 PLATFORM_SRE branch restored by 0057; OWNER 16 / ADMIN 15 / SUPPORT 10 / VIEWER 7 / SRE 2.';

COMMIT;
