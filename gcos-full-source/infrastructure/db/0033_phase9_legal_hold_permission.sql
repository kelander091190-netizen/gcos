-- GCOS Phase 9 — least-privilege platform permissions for legal hold and
-- manual MFA recovery review.
--
-- Scope: redefines ONLY gcos_platform_role_permissions(). No role, table,
-- session, guard, RLS grant or business-state semantics are changed.
-- The two new permission bits are granted to PLATFORM_OWNER and PLATFORM_ADMIN
-- only. PLATFORM_SUPPORT and PLATFORM_VIEWER are deliberately NOT expanded.
-- Merchant roles are untouched; platform identity remains independent from
-- tenant membership. Reversible by 0033 down (restores the 0026 matrix).

BEGIN;

CREATE OR REPLACE FUNCTION public.gcos_platform_role_permissions(p_role platform_role_name)
RETURNS TEXT[]
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE p_role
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
    ELSE ARRAY[]::TEXT[]
  END::TEXT[];
$$;

COMMENT ON FUNCTION public.gcos_platform_role_permissions(platform_role_name) IS
  'Phase 9 least-privilege matrix: legal-hold and recovery-approve are OWNER/ADMIN only.';

COMMIT;
