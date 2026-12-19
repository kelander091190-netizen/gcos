-- Financial Ledger PG16 runtime validation — V2 registry extension for 0024 only.
-- This file does NOT modify the frozen successor control SQL or baseline extension.
-- It only adds the two 0024 registry rows required by the formal V2 ledger functions.

BEGIN;

CREATE OR REPLACE FUNCTION public.gcos_migration_registry_extend_0024_financial_ledger()
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  v_up_sha   CONSTANT TEXT := 'f7ab0570caf2e3c41ed2d86454ccfe01e9c1c2a1fc103790455ed67135fca80d';
  v_down_sha CONSTANT TEXT := 'fe9db5128204e4e94887239e178b23c74a5234a08a8e70bea5886b077c4005d5';
  r RECORD;
BEGIN
  FOR r IN
    SELECT *
      FROM (VALUES
        ('0024_financial_ledger:UP',
         '0024_financial_ledger', 'UP',
         'infrastructure/db/0024_financial_ledger.sql', v_up_sha, 26),
        ('0024_financial_ledger:DOWN',
         '0024_financial_ledger', 'DOWN',
         'infrastructure/db/0024_financial_ledger.down.sql', v_down_sha, 26)
      ) AS x(migration_key, migration_id, direction, file_rel, expected_sha256, step_order)
  LOOP
    IF EXISTS (
      SELECT 1 FROM public.gcos_migration_registry_v2 s
       WHERE s.migration_key = r.migration_key
    ) THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.gcos_migration_registry_v2 s
         WHERE s.migration_key = r.migration_key
           AND s.migration_id = r.migration_id
           AND s.direction = r.direction
           AND s.file_rel = r.file_rel
           AND s.expected_sha256 = r.expected_sha256
           AND s.step_order = r.step_order
      ) THEN
        RAISE EXCEPTION 'MIGRATION_REGISTRY_0024_CONFLICT: %', r.migration_key
          USING ERRCODE = '55000';
      END IF;
    ELSE
      INSERT INTO public.gcos_migration_registry_v2
        (migration_key, migration_id, direction, file_rel, expected_sha256, step_order, enabled)
      VALUES
        (r.migration_key, r.migration_id, r.direction, r.file_rel,
         r.expected_sha256, r.step_order, TRUE);
    END IF;
  END LOOP;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_migration_registry_extend_0024_financial_ledger() FROM PUBLIC;

SELECT public.gcos_migration_registry_extend_0024_financial_ledger();

COMMIT;
