-- GCOS unified package — 0057 restore full platform permission matrix
-- (0033 end-state + 0050 PLATFORM_SRE branch) (Up).
--
-- Defect: 0050_phase32_feature_flag.sql redefined gcos_platform_role_permissions
-- from the 0007 four-role baseline, dropping the 6 bits added by 0026
-- (refund:read/decide/submit/resolve, ledger:read, risk:read) and the 2 bits
-- added by 0033 (account:legal-hold, account:recovery-approve). 0050.down.sql
-- also reverts to 0007. Neither file is modified here (frozen boundary);
-- this migration appends a CREATE OR REPLACE that restores the authoritative
-- matrix and keeps the PLATFORM_SRE branch introduced by 0050.
--
-- Authoritative end-state:
--   PLATFORM_OWNER   16 bits
--   PLATFORM_ADMIN   15 bits
--   PLATFORM_SUPPORT 10 bits
--   PLATFORM_VIEWER   7 bits (0033 end-state: 5 base reads + refund:read + risk:read)
--   PLATFORM_SRE      2 bits (platform:dashboard:read, platform:role:manage)
--   any other value   empty array
-- Idempotent. Enum label comparison via p_role::text (safe in-transaction).

BEGIN;

DO $$
BEGIN
  IF to_regprocedure('public.gcos_platform_role_permissions(public.platform_role_name)') IS NULL THEN
    RAISE EXCEPTION 'UNIFIED_0057_PRECONDITION_FAILED: gcos_platform_role_permissions(platform_role_name) missing'
      USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
     WHERE t.typname = 'platform_role_name' AND e.enumlabel = 'PLATFORM_SRE'
  ) THEN
    RAISE EXCEPTION 'UNIFIED_0057_PRECONDITION_FAILED: platform_role_name has no PLATFORM_SRE label (0050 missing)'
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
