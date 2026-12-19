-- GCOS internal-closure - 0068 SECURITY DEFINER owner hardening (Down).
-- Strict reverse of 0068 Up: re-owns logged functions to migadmin, removes the
-- dedicated owner role and the reassign log. Isolated PG16 scratch DBs only.

BEGIN;

DO $restore$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT func_oid, func_signature FROM public.gcos_internal_definer_owner_reassign
  LOOP
    -- The function may have been dropped by a later local script; skip safely.
    IF EXISTS (SELECT 1 FROM pg_proc WHERE oid = r.func_oid) THEN
      EXECUTE format('ALTER FUNCTION %s OWNER TO migadmin', r.func_signature);
    END IF;
  END LOOP;
END
$restore$;

REVOKE ALL ON TABLE public.gcos_internal_definer_owner_reassign FROM PUBLIC, gcos_app, gcos_platform_app;
DROP TABLE IF EXISTS public.gcos_internal_definer_owner_reassign;

REVOKE SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public FROM gcos_internal_definer_owner;
REVOKE USAGE ON ALL SEQUENCES IN SCHEMA public FROM gcos_internal_definer_owner;
REVOKE CREATE, USAGE ON SCHEMA public FROM gcos_internal_definer_owner;
DROP ROLE IF EXISTS gcos_internal_definer_owner;

COMMIT;
