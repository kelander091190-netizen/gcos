-- GCOS next-platform-security-commerce-media — 0065 platform Media read
-- permission (Down). Restores the 0062 function body (and its COMMENT)
-- verbatim: OWNER 20 / ADMIN 19 / SUPPORT 12 / VIEWER 7 / SRE 6.
-- Isolated PG16 scratch databases only.

BEGIN;

DO $$
BEGIN
  IF to_regprocedure('public.gcos_platform_role_permissions(public.platform_role_name)') IS NULL THEN
    RAISE EXCEPTION 'NEXT_0065_DOWN_PRECONDITION_FAILED: gcos_platform_role_permissions missing'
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
      'platform:account:legal-hold','platform:account:recovery-approve',
      'platform:ops:outbox:read','platform:ops:outbox:manage',
      'platform:ops:sla:read','platform:ops:sla:manage']
    WHEN 'PLATFORM_ADMIN' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read','platform:merchant:suspend',
      'platform:audit:read',
      'platform:refund:read','platform:refund:decide','platform:refund:submit',
      'platform:refund:resolve','platform:ledger:read','platform:risk:read',
      'platform:account:legal-hold','platform:account:recovery-approve',
      'platform:ops:outbox:read','platform:ops:outbox:manage',
      'platform:ops:sla:read','platform:ops:sla:manage']
    WHEN 'PLATFORM_SUPPORT' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read','platform:merchant:suspend',
      'platform:refund:read','platform:refund:decide','platform:refund:submit',
      'platform:risk:read',
      'platform:ops:outbox:read','platform:ops:sla:read']
    WHEN 'PLATFORM_VIEWER' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read',
      'platform:refund:read','platform:risk:read']
    WHEN 'PLATFORM_SRE' THEN ARRAY[
      'platform:dashboard:read','platform:role:manage',
      'platform:ops:outbox:read','platform:ops:outbox:manage',
      'platform:ops:sla:read','platform:ops:sla:manage']
    ELSE ARRAY[]::TEXT[]
  END::TEXT[];
$$;

COMMENT ON FUNCTION public.gcos_platform_role_permissions(public.platform_role_name) IS
  '0057 end-state matrix + 0062 platform ops bits; OWNER 20 / ADMIN 19 / SUPPORT 12 / VIEWER 7 / SRE 6.';

COMMIT;
