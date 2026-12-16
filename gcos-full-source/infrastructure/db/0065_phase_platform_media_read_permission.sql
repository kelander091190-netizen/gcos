-- GCOS next-platform-security-commerce-media — 0065 platform Media read
-- permission (Up).
--
-- Context: GCOS-NEXT-PLATFORM-SECURITY-COMMERCE-AND-MEDIA-CLOSURE-001 (A group),
--          team-lead decision after the 0062 spec was already issued and is
--          referenced by apps/api (ops.constants.ts) and apps/web
--          (lib/platform-permissions.ts). 0062 is therefore NOT modified; this
--          file appends exactly one new read-only bit.
--
-- New bit: platform:ops:media:read
--   * READ-ONLY platform cross-tenant Media monitoring (taskbook §7.10).
--   * NO media:manage / write bit is introduced: platform Media stays
--     read-only, every write stays in the merchant scope.
--   * Granted to all five platform roles (monitoring read, consistent with the
--     VIEWER model of read-only bits).
--
-- End-state counts:
--   PLATFORM_OWNER   20 + 1 = 21
--   PLATFORM_ADMIN   19 + 1 = 20
--   PLATFORM_SUPPORT 12 + 1 = 13
--   PLATFORM_VIEWER   7 + 1 = 8
--   PLATFORM_SRE      6 + 1 = 7
--   any other value   empty array
-- Function signature / attributes / owner / grants unchanged from 0057+0062:
-- LANGUAGE sql IMMUTABLE SET search_path = public.
-- Down: 0065_phase_platform_media_read_permission.down.sql restores the 0062
-- body verbatim. No frozen 0001..0064 file is modified.

BEGIN;

DO $$
BEGIN
  IF to_regprocedure('public.gcos_platform_role_permissions(public.platform_role_name)') IS NULL THEN
    RAISE EXCEPTION 'NEXT_0065_PRECONDITION_FAILED: gcos_platform_role_permissions(platform_role_name) missing'
      USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
     WHERE t.typname = 'platform_role_name' AND e.enumlabel = 'PLATFORM_SRE'
  ) THEN
    RAISE EXCEPTION 'NEXT_0065_PRECONDITION_FAILED: platform_role_name has no PLATFORM_SRE label'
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
      'platform:ops:sla:read','platform:ops:sla:manage',
      'platform:ops:media:read']
    WHEN 'PLATFORM_ADMIN' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read','platform:merchant:suspend',
      'platform:audit:read',
      'platform:refund:read','platform:refund:decide','platform:refund:submit',
      'platform:refund:resolve','platform:ledger:read','platform:risk:read',
      'platform:account:legal-hold','platform:account:recovery-approve',
      'platform:ops:outbox:read','platform:ops:outbox:manage',
      'platform:ops:sla:read','platform:ops:sla:manage',
      'platform:ops:media:read']
    WHEN 'PLATFORM_SUPPORT' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read','platform:merchant:suspend',
      'platform:refund:read','platform:refund:decide','platform:refund:submit',
      'platform:risk:read',
      'platform:ops:outbox:read','platform:ops:sla:read',
      'platform:ops:media:read']
    WHEN 'PLATFORM_VIEWER' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read',
      'platform:refund:read','platform:risk:read',
      'platform:ops:media:read']
    WHEN 'PLATFORM_SRE' THEN ARRAY[
      'platform:dashboard:read','platform:role:manage',
      'platform:ops:outbox:read','platform:ops:outbox:manage',
      'platform:ops:sla:read','platform:ops:sla:manage',
      'platform:ops:media:read']
    ELSE ARRAY[]::TEXT[]
  END::TEXT[];
$$;

COMMENT ON FUNCTION public.gcos_platform_role_permissions(public.platform_role_name) IS
  '0062 end-state matrix + 0065 platform:ops:media:read (read-only platform Media monitoring); OWNER 21 / ADMIN 20 / SUPPORT 13 / VIEWER 8 / SRE 7.';

COMMIT;
