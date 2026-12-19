-- PAY-EI PG16 runtime validation — V2 registry extension for 0023 only.
-- This file does NOT modify the frozen successor control SQL or baseline extension.
-- It only adds the two 0023 registry rows required by the formal V2 ledger functions.

BEGIN;

CREATE OR REPLACE FUNCTION public.gcos_migration_registry_extend_0023_pay_ei()
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $fn$
DECLARE
  v_up_sha   CONSTANT TEXT := '7aee7f8f390eb80668e1665af984c4fe87978f95474cecfc62b0877d75268ee8';
  v_down_sha CONSTANT TEXT := '82bdc0a91a0b931f61fd5c052ab2aba0e24aa67924b22cc783b96e373e217de4';
  r RECORD;
BEGIN
  FOR r IN
    SELECT *
      FROM (VALUES
        ('0023_payment_event_intake:UP',
         '0023_payment_event_intake', 'UP',
         'infrastructure/db/0023_payment_event_intake.sql', v_up_sha, 25),
        ('0023_payment_event_intake:DOWN',
         '0023_payment_event_intake', 'DOWN',
         'infrastructure/db/0023_payment_event_intake.down.sql', v_down_sha, 25)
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
        RAISE EXCEPTION 'MIGRATION_REGISTRY_0023_CONFLICT: %', r.migration_key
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

REVOKE ALL ON FUNCTION public.gcos_migration_registry_extend_0023_pay_ei() FROM PUBLIC;

SELECT public.gcos_migration_registry_extend_0023_pay_ei();

COMMIT;
