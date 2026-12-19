-- GCOS internal-closure - 0068 SECURITY DEFINER owner hardening (Up).
--
-- Requirement: NEW_GAP-002 - "16 SECURITY DEFINER functions still owned by the
-- superuser role migadmin; a definer function owned by a superuser executes
-- with full superuser privileges."
--
-- Problem: functions created by earlier migrations ran as migadmin (superuser)
-- and were never re-owned. A flaw in any of them becomes a superuser-level
-- capability. 0066 did not cover these.
--
-- What this migration DOES:
--   * Creates a dedicated NOLOGIN / NOSUPERUSER owner role. It is granted
--     BYPASSRLS only to preserve existing definer writes under FORCE RLS;
--     migadmin (superuser) already had that, so this is strictly less
--     privilege, never more.
--   * Records every affected function (oid, signature, original owner) in a
--     small audit table so Down is an exact reverse.
--   * Re-owns ALL public SECURITY DEFINER functions currently owned by
--     migadmin to that role. Discovery is by pg_proc, not a hard-coded list,
--     so the exact set is captured without guessing.
--
-- RLS impact: NONE on policies. Definer functions keep BYPASSRLS behaviour via
--   the new owner's attribute; tenant/platform roles and policies unchanged.
-- Permission impact: affected functions no longer inherit superuser rights.
--   The new owner receives schema USAGE/CREATE and table DML so definer bodies
--   keep working; it is NOLOGIN and no login role is a member of it, so no
--   application role gains any new privilege.
--
-- Execution scope: ISOLATED PG16 scratch databases only. NOT a production
--   migration, NOT registered in the authoritative ledger. The Down file
--   reverses every object created here. Before any production adoption each
--   re-owned function body must be reviewed for superuser-only operations.

BEGIN;

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_app') THEN
    RAISE EXCEPTION 'INT_CLOSURE_0068_PRECONDITION_FAILED: gcos_app missing' USING ERRCODE = '55000';
  END IF;
END
$pre$;

-- 1. Dedicated non-superuser definer owner. NOLOGIN; BYPASSRLS preserves the
--    previous effective behaviour of these definer bodies under FORCE RLS.
DO $role$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_internal_definer_owner') THEN
    CREATE ROLE gcos_internal_definer_owner NOLOGIN NOSUPERUSER BYPASSRLS
      NOCREATEDB NOCREATEROLE NOREPLICATION;
  ELSE
    ALTER ROLE gcos_internal_definer_owner NOLOGIN NOSUPERUSER BYPASSRLS
      NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
END
$role$;
GRANT USAGE, CREATE ON SCHEMA public TO gcos_internal_definer_owner;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO gcos_internal_definer_owner;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO gcos_internal_definer_owner;

-- 2. Exact-reverse log. Owned by the migration role, never exposed to app roles.
CREATE TABLE IF NOT EXISTS public.gcos_internal_definer_owner_reassign (
  func_oid        OID PRIMARY KEY,
  func_signature  TEXT NOT NULL,
  original_owner  NAME NOT NULL,
  reassigned_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
REVOKE ALL ON TABLE public.gcos_internal_definer_owner_reassign FROM PUBLIC, gcos_app, gcos_platform_app;

-- 3. Re-own every public SECURITY DEFINER function currently owned by migadmin.
--    regprocedure renders schema-qualified name with argument types; using the
--    oid avoids parsing signature strings by hand.
DO $reown$
DECLARE
  r RECORD;
  v_count INTEGER := 0;
BEGIN
  FOR r IN
    SELECT p.oid AS func_oid,
           p.oid::regprocedure::text AS func_signature
      FROM pg_proc p
     WHERE p.prosecdef
       AND p.pronamespace = 'public'::regnamespace
       AND pg_get_userbyid(p.proowner) = 'migadmin'
  LOOP
    INSERT INTO public.gcos_internal_definer_owner_reassign(func_oid, func_signature, original_owner)
    VALUES (r.func_oid, r.func_signature, 'migadmin'::name)
    ON CONFLICT (func_oid) DO NOTHING;

    EXECUTE format('ALTER FUNCTION %s OWNER TO gcos_internal_definer_owner', r.func_signature);
    v_count := v_count + 1;
  END LOOP;
  RAISE NOTICE 'INT_CLOSURE_0068 reowned SECURITY DEFINER functions: %', v_count;
END
$reown$;

COMMIT;
