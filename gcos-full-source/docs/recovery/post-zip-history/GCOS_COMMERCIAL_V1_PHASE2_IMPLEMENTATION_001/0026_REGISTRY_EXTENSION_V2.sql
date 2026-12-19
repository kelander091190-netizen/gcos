-- Commercial V1 Phase 2 — V2 registry extension for 0026 only.
-- This file does NOT modify the frozen successor control SQL or baseline
-- extension. It only adds the two 0026 registry rows required by the formal
-- V2 ledger functions, in the isolated target database
-- gcos_commercial_v1_pg16_rt_001. Migration id and step_order 28 follow
-- 0023=25 / 0024=26 / 0025=27.
--
-- Target DB: gcos_commercial_v1_pg16_rt_001 (D-4 approved).
-- Authority: GCOS-COMMERCIAL-V1-PHASE2-IMPLEMENTATION-001.

BEGIN;

CREATE OR REPLACE FUNCTION public.gcos_migration_registry_extend_0026_commercial_v1_operations()
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  v_up_sha   CONSTANT TEXT := 'fd8525059b31a1083cb082bb16bd2c97e5f0479116539b9e7fa8f9caeb94685e';
  v_down_sha CONSTANT TEXT := '79f2346d2f1b55fb35ef99ff78c2421e2cc5ef1ed84b66f9e956af2ab6d3a2b9';
  r RECORD;
BEGIN
  FOR r IN
    SELECT *
      FROM (VALUES
        ('0026_commercial_v1_operations:UP',
         '0026_commercial_v1_operations', 'UP',
         'infrastructure/db/0026_commercial_v1_operations.sql', v_up_sha, 28),
        ('0026_commercial_v1_operations:DOWN',
         '0026_commercial_v1_operations', 'DOWN',
         'infrastructure/db/0026_commercial_v1_operations.down.sql', v_down_sha, 28)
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
        RAISE EXCEPTION 'MIGRATION_REGISTRY_0026_CONFLICT: %', r.migration_key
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

REVOKE ALL ON FUNCTION public.gcos_migration_registry_extend_0026_commercial_v1_operations() FROM PUBLIC;

SELECT public.gcos_migration_registry_extend_0026_commercial_v1_operations();

COMMIT;
