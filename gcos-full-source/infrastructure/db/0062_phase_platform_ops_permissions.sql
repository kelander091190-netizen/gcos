-- GCOS next-platform-security-commerce-media — 0062 platform ops permissions (Up).
--
-- Context: GCOS-NEXT-PLATFORM-SECURITY-COMMERCE-AND-MEDIA-CLOSURE-001 (A group).
--
-- Purpose: the Outbox worker (0061 v3 functions + replay audit) and the SLA
-- engine (0058 tables) need platform permission bits. Without them a platform
-- operator cannot be authorized for outbox/SLA reads or management through the
-- existing permission model (gcos_platform_role_permissions), which would force
-- the API to bypass RBAC.
--
-- This file appends a CREATE OR REPLACE of public.gcos_platform_role_permissions
-- that keeps EVERY 0057 bit unchanged and adds exactly 4 new bits:
--   platform:ops:outbox:read, platform:ops:outbox:manage,
--   platform:ops:sla:read,    platform:ops:sla:manage
--
-- End-state counts:
--   PLATFORM_OWNER   16 + 4 = 20
--   PLATFORM_ADMIN   15 + 4 = 19
--   PLATFORM_SUPPORT 10 + 2 = 12 (only the two :read bits)
--   PLATFORM_VIEWER   7      (unchanged)
--   PLATFORM_SRE      2 + 4 = 6
--   any other value   empty array
-- Function attributes unchanged: LANGUAGE sql IMMUTABLE SET search_path = public.
-- Down: 0062_phase_platform_ops_permissions.down.sql restores the 0057 body
-- verbatim. No frozen 0001..0061 file is modified.

BEGIN;

DO $$
BEGIN
  IF to_regprocedure('public.gcos_platform_role_permissions(public.platform_role_name)') IS NULL THEN
    RAISE EXCEPTION 'NEXT_0062_PRECONDITION_FAILED: gcos_platform_role_permissions(platform_role_name) missing (0057 not applied?)'
      USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
     WHERE t.typname = 'platform_role_name' AND e.enumlabel = 'PLATFORM_SRE'
  ) THEN
    RAISE EXCEPTION 'NEXT_0062_PRECONDITION_FAILED: platform_role_name has no PLATFORM_SRE label'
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
