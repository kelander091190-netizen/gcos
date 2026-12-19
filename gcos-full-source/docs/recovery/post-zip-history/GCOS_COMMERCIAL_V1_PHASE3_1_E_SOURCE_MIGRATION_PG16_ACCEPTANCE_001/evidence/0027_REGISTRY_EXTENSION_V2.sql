-- Commercial V1 Phase 3.1 E — V2 registry extension for 0027 only.
-- This file does NOT modify the frozen successor control SQL or baseline
-- extension. It adds the two 0027 registry rows required by the formal V2
-- ledger functions in the isolated target database.
-- Migration id and step_order 29 follow 0023=25 / 0024=26 / 0025=27 / 0026=28.
--
-- Target DB: gcos_phase3_1_e_mock_binding_pg16_rt_001.
-- Authority: GCOS-COMMERCIAL-V1-PHASE3-1-E-IMPLEMENTATION-AUTHORIZATION-001.

BEGIN;

CREATE OR REPLACE FUNCTION public.gcos_migration_registry_extend_0027_mock_order_binding()
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  v_up_sha   CONSTANT TEXT := '67eb053b567d025cf3c39c2b2c64ed09379a45e0b4f4d49bdb663bf2c30820cb';
  v_down_sha CONSTANT TEXT := '6cc8259224d1c57a8db34602f7e1c89dce1c8db1ad164fbccecb4c75d6659ca9';
  r RECORD;
BEGIN
  FOR r IN
    SELECT *
      FROM (VALUES
        ('0027_mock_order_binding:UP',
         '0027_mock_order_binding', 'UP',
         'infrastructure/db/0027_mock_order_binding.sql', v_up_sha, 29),
        ('0027_mock_order_binding:DOWN',
         '0027_mock_order_binding', 'DOWN',
         'infrastructure/db/0027_mock_order_binding.down.sql', v_down_sha, 29)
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
        RAISE EXCEPTION 'MIGRATION_REGISTRY_0027_CONFLICT: %', r.migration_key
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

REVOKE ALL ON FUNCTION public.gcos_migration_registry_extend_0027_mock_order_binding() FROM PUBLIC;

SELECT public.gcos_migration_registry_extend_0027_mock_order_binding();

COMMIT;
