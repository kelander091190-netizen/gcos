-- Refund Lifecycle R2 — V2 registry extension for 0025 only.
-- This file does NOT modify the frozen successor control SQL or baseline
-- extension. It only adds the two 0025 registry rows required by the formal
-- V2 ledger functions, in the isolated target database. Migration id and
-- step_order 27 follow 0023=25 / 0024=26.

BEGIN;

CREATE OR REPLACE FUNCTION public.gcos_migration_registry_extend_0025_refund_lifecycle()
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  v_up_sha   CONSTANT TEXT := '9adf2d08254dd7487db6e1cc00a10b164b2c2da26dfc7fb27edc634d27ae557e';
  v_down_sha CONSTANT TEXT := '4ccf49aac053c84ece16a91201400b267c4ca3bbc7d7a7cc449f75df5f0a328f';
  r RECORD;
BEGIN
  FOR r IN
    SELECT *
      FROM (VALUES
        ('0025_refund_lifecycle:UP',
         '0025_refund_lifecycle', 'UP',
         'infrastructure/db/0025_refund_lifecycle.sql', v_up_sha, 27),
        ('0025_refund_lifecycle:DOWN',
         '0025_refund_lifecycle', 'DOWN',
         'infrastructure/db/0025_refund_lifecycle.down.sql', v_down_sha, 27)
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
        RAISE EXCEPTION 'MIGRATION_REGISTRY_0025_CONFLICT: %', r.migration_key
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

REVOKE ALL ON FUNCTION public.gcos_migration_registry_extend_0025_refund_lifecycle() FROM PUBLIC;

SELECT public.gcos_migration_registry_extend_0025_refund_lifecycle();

COMMIT;
