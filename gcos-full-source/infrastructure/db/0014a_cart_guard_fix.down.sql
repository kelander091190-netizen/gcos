-- GCOS MVP-05 S2 - 0014a Cart guard fix (Down)
--
-- FILE CREATION ONLY. NOT EXECUTED. NO DATABASE CONNECTION.
--
-- Rollback order:
--   frozen 0014_cart.down.sql -> 0014a_cart_guard_fix.down.sql
--
-- This Down only removes the additive constraint created by 0014a Up. It never
-- alters store_id_tenant_uq, 0001-0013 objects, roles, grants, cart data,
-- product data, or the frozen 0014 files.
--
-- Fail-closed policy:
--   * Unexpected missing public.product -> exception 55000.
--   * Constraint exists with an unexpected definition -> exception 55000.
--   * Any active FK/dependency still references the constraint -> exception 55000.
--   * public.cart / public.cart_item still present -> exception 55000.
--   * If the constraint is absent and no collision exists, this file is a no-op.

BEGIN;

DO $$
DECLARE
  v_product_oid       oid := to_regclass('public.product');
  v_cart_oid          oid := to_regclass('public.cart');
  v_cart_item_oid     oid := to_regclass('public.cart_item');
  v_constraint_oid    oid;
  v_id_attnum         smallint;
  v_store_attnum      smallint;
  v_tenant_attnum     smallint;
  v_expected_key      smallint[];
  v_conflict_count    integer;
  v_dependency_count  integer;
BEGIN
  IF v_product_oid IS NULL THEN
    RAISE EXCEPTION 'MIGRATION_DOWN_PRECONDITION_FAILED: public.product missing; refusing ambiguous 0014a down'
      USING ERRCODE = '55000';
  END IF;

  IF v_cart_oid IS NOT NULL OR v_cart_item_oid IS NOT NULL THEN
    RAISE EXCEPTION 'MIGRATION_DOWN_DEPENDENCY_ACTIVE: public.cart or public.cart_item still exists; run frozen 0014 down first'
      USING ERRCODE = '55000';
  END IF;

  SELECT a.attnum
    INTO v_id_attnum
    FROM pg_attribute a
   WHERE a.attrelid = v_product_oid
     AND a.attname = 'id'
     AND NOT a.attisdropped
     AND format_type(a.atttypid, a.atttypmod) = 'character(26)';

  SELECT a.attnum
    INTO v_store_attnum
    FROM pg_attribute a
   WHERE a.attrelid = v_product_oid
     AND a.attname = 'store_id'
     AND NOT a.attisdropped
     AND format_type(a.atttypid, a.atttypmod) = 'character(26)';

  SELECT a.attnum
    INTO v_tenant_attnum
    FROM pg_attribute a
   WHERE a.attrelid = v_product_oid
     AND a.attname = 'tenant_id'
     AND NOT a.attisdropped
     AND format_type(a.atttypid, a.atttypmod) = 'character(26)';

  IF v_id_attnum IS NULL OR v_store_attnum IS NULL OR v_tenant_attnum IS NULL THEN
    RAISE EXCEPTION 'MIGRATION_DOWN_PRECONDITION_FAILED: public.product no longer has the expected CHAR(26) anchor columns'
      USING ERRCODE = '55000';
  END IF;

  v_expected_key := ARRAY[v_id_attnum, v_store_attnum, v_tenant_attnum]::smallint[];

  SELECT c.oid
    INTO v_constraint_oid
    FROM pg_constraint c
   WHERE c.conname = 'product_id_store_tenant_uq'
     AND c.conrelid = v_product_oid;

  IF v_constraint_oid IS NULL THEN
    SELECT count(*)
      INTO v_conflict_count
      FROM pg_constraint c
     WHERE c.conname = 'product_id_store_tenant_uq'
       AND c.conrelid <> v_product_oid;
    IF v_conflict_count > 0 THEN
      RAISE EXCEPTION 'MIGRATION_DOWN_PRECONDITION_FAILED: product_id_store_tenant_uq exists on another relation; refusing ambiguous down'
        USING ERRCODE = '55000';
    END IF;
    RAISE NOTICE '0014a down: product_id_store_tenant_uq absent; no-op';
    RETURN;
  END IF;

  -- Never drop an object whose definition differs from what 0014a Up creates.
  SELECT count(*)
    INTO v_conflict_count
    FROM pg_constraint c
   WHERE c.oid = v_constraint_oid
     AND (c.contype <> 'u'
          OR c.conkey IS DISTINCT FROM v_expected_key
          OR NOT c.convalidated
          OR c.condeferrable
          OR c.condeferred);

  IF v_conflict_count > 0 THEN
    RAISE EXCEPTION 'MIGRATION_DOWN_PRECONDITION_FAILED: product_id_store_tenant_uq definition mismatch; refusing drop'
      USING ERRCODE = '55000';
  END IF;

  -- Any FK still referencing this unique key must be handled by a separate
  -- authorized migration. Dropping here would cascade into unrelated objects.
  SELECT count(*)
    INTO v_dependency_count
    FROM pg_constraint fk
   WHERE fk.confrelid = v_product_oid
     AND fk.confkey = v_expected_key
     AND fk.oid <> v_constraint_oid;

  IF v_dependency_count > 0 THEN
    RAISE EXCEPTION 'MIGRATION_DOWN_DEPENDENCY_ACTIVE: foreign keys still reference product_id_store_tenant_uq'
      USING ERRCODE = '55000';
  END IF;

  SELECT count(*)
    INTO v_dependency_count
    FROM pg_depend d
   WHERE d.refclassid = 'pg_constraint'::regclass
     AND d.refobjid = v_constraint_oid
     AND d.objid <> v_constraint_oid
     AND d.deptype <> 'i';

  IF v_dependency_count > 0 THEN
    RAISE EXCEPTION 'MIGRATION_DOWN_DEPENDENCY_ACTIVE: catalog dependencies still reference product_id_store_tenant_uq'
      USING ERRCODE = '55000';
  END IF;

  ALTER TABLE public.product
    DROP CONSTRAINT product_id_store_tenant_uq;

  RAISE NOTICE '0014a down: product_id_store_tenant_uq removed';
END
$$;

COMMIT;
