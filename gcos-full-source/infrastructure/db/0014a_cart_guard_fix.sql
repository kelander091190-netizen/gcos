-- GCOS MVP-05 S2 - 0014a Cart guard fix (Up)
--
-- FILE CREATION ONLY. NOT EXECUTED. NO DATABASE CONNECTION.
--
-- Purpose:
--   Prepare the additive unique constraint required by frozen 0014_cart.sql
--   without modifying that frozen file. This patch must be executed after
--   0013_quote_access_write.patch.sql and before 0014_cart.sql.
--
-- Fail-closed policy:
--   * Missing prerequisite object/role/function -> exception 55000.
--   * Wrong constraint definition -> exception 55000.
--   * Duplicate/colliding constraint or index name -> exception 55000.
--   * The frozen 0014 file is never edited or replaced.
--
-- Safety note:
--   All object existence checks use to_regclass() and catalog variables. No
--   literal 'public.<object>'::regclass cast is used inside PL/pgSQL, so this
--   patch does not reproduce the parse-time failure seen in 24号 execution.

BEGIN;

DO $$
DECLARE
  v_tenant_oid        oid := to_regclass('public.tenant');
  v_store_oid         oid := to_regclass('public.store');
  v_product_oid       oid := to_regclass('public.product');
  v_quote_oid         oid := to_regclass('public.quote');
  v_tenant_fn_oid     oid;
  v_id_attnum         smallint;
  v_store_attnum      smallint;
  v_tenant_attnum     smallint;
  v_constraint_count  integer;
  v_conflict_count    integer;
  v_index_oid         oid;
  v_expected_key      smallint[];
BEGIN
  -- 1. Explicit prerequisites.
  IF v_tenant_oid IS NULL THEN
    RAISE EXCEPTION 'MIGRATION_PRECONDITION_FAILED: public.tenant missing'
      USING ERRCODE = '55000';
  END IF;
  IF v_store_oid IS NULL THEN
    RAISE EXCEPTION 'MIGRATION_PRECONDITION_FAILED: public.store missing'
      USING ERRCODE = '55000';
  END IF;
  IF v_product_oid IS NULL THEN
    RAISE EXCEPTION 'MIGRATION_PRECONDITION_FAILED: public.product missing'
      USING ERRCODE = '55000';
  END IF;
  IF v_quote_oid IS NULL THEN
    RAISE EXCEPTION 'MIGRATION_PRECONDITION_FAILED: public.quote missing'
      USING ERRCODE = '55000';
  END IF;

  SELECT p.oid
    INTO v_tenant_fn_oid
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND p.proname = 'gcos_tenant_id'
     AND p.pronargs = 0;
  IF v_tenant_fn_oid IS NULL THEN
    RAISE EXCEPTION 'MIGRATION_PRECONDITION_FAILED: public.gcos_tenant_id() missing'
      USING ERRCODE = '55000';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_app') THEN
    RAISE EXCEPTION 'MIGRATION_PRECONDITION_FAILED: role gcos_app missing'
      USING ERRCODE = '55000';
  END IF;

  -- 2. Product column shape. The frozen 0014 composite FK references
  --    (id, store_id, tenant_id) in exactly this order.
  SELECT a.attnum
    INTO v_id_attnum
    FROM pg_attribute a
   WHERE a.attrelid = v_product_oid
     AND a.attname = 'id'
     AND NOT a.attisdropped
     AND format_type(a.atttypid, a.atttypmod) = 'character(26)';
  IF v_id_attnum IS NULL THEN
    RAISE EXCEPTION 'MIGRATION_PRECONDITION_FAILED: public.product.id is not CHAR(26)'
      USING ERRCODE = '55000';
  END IF;

  SELECT a.attnum
    INTO v_store_attnum
    FROM pg_attribute a
   WHERE a.attrelid = v_product_oid
     AND a.attname = 'store_id'
     AND NOT a.attisdropped
     AND format_type(a.atttypid, a.atttypmod) = 'character(26)';
  IF v_store_attnum IS NULL THEN
    RAISE EXCEPTION 'MIGRATION_PRECONDITION_FAILED: public.product.store_id is not CHAR(26)'
      USING ERRCODE = '55000';
  END IF;

  SELECT a.attnum
    INTO v_tenant_attnum
    FROM pg_attribute a
   WHERE a.attrelid = v_product_oid
     AND a.attname = 'tenant_id'
     AND NOT a.attisdropped
     AND format_type(a.atttypid, a.atttypmod) = 'character(26)';
  IF v_tenant_attnum IS NULL THEN
    RAISE EXCEPTION 'MIGRATION_PRECONDITION_FAILED: public.product.tenant_id is not CHAR(26)'
      USING ERRCODE = '55000';
  END IF;

  v_expected_key := ARRAY[v_id_attnum, v_store_attnum, v_tenant_attnum]::smallint[];

  -- 3. Name-collision guard. Constraint names are per relation, but the
  --    backing index name is schema-wide. Any collision is fail-closed.
  SELECT count(*)
    INTO v_conflict_count
    FROM pg_constraint c
   WHERE c.conname = 'product_id_store_tenant_uq'
     AND c.conrelid <> v_product_oid;
  IF v_conflict_count > 0 THEN
    RAISE EXCEPTION 'MIGRATION_PRECONDITION_FAILED: constraint name product_id_store_tenant_uq exists on another relation'
      USING ERRCODE = '55000';
  END IF;

  SELECT c.oid
    INTO v_index_oid
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public'
     AND c.relname = 'product_id_store_tenant_uq'
     AND c.relkind = 'i';

  -- 4. Existing constraint: validate exactly; never silently replace.
  SELECT count(*)
    INTO v_constraint_count
    FROM pg_constraint c
   WHERE c.conname = 'product_id_store_tenant_uq'
     AND c.conrelid = v_product_oid;

  IF v_constraint_count > 1 THEN
    RAISE EXCEPTION 'MIGRATION_PRECONDITION_FAILED: duplicate product_id_store_tenant_uq on public.product'
      USING ERRCODE = '55000';
  END IF;

  IF v_constraint_count = 1 THEN
    SELECT count(*)
      INTO v_conflict_count
      FROM pg_constraint c
     WHERE c.conname = 'product_id_store_tenant_uq'
       AND c.conrelid = v_product_oid
       AND (c.contype <> 'u'
            OR c.conkey IS DISTINCT FROM v_expected_key
            OR NOT c.convalidated
            OR c.condeferrable
            OR c.condeferred);

    IF v_conflict_count > 0 THEN
      RAISE EXCEPTION 'MIGRATION_PRECONDITION_FAILED: product_id_store_tenant_uq definition mismatch; expected UNIQUE (id, store_id, tenant_id)'
        USING ERRCODE = '55000';
    END IF;

    IF v_index_oid IS NULL THEN
      RAISE EXCEPTION 'MIGRATION_PRECONDITION_FAILED: backing index for product_id_store_tenant_uq missing'
        USING ERRCODE = '55000';
    END IF;

    IF NOT EXISTS (
      SELECT 1
        FROM pg_depend d
        JOIN pg_constraint c ON c.oid = d.objid
       WHERE d.classid = 'pg_constraint'::regclass
         AND d.refclassid = 'pg_class'::regclass
         AND d.refobjid = v_index_oid
         AND d.deptype = 'i'
         AND c.conname = 'product_id_store_tenant_uq'
         AND c.conrelid = v_product_oid
    ) THEN
      RAISE EXCEPTION 'MIGRATION_PRECONDITION_FAILED: public.product_id_store_tenant_uq index is not owned by the expected constraint'
        USING ERRCODE = '55000';
    END IF;

    RAISE NOTICE '0014a: product_id_store_tenant_uq already exists with the expected definition';
  ELSE
    IF v_index_oid IS NOT NULL THEN
      RAISE EXCEPTION 'MIGRATION_PRECONDITION_FAILED: index product_id_store_tenant_uq exists without the expected constraint'
        USING ERRCODE = '55000';
    END IF;

    ALTER TABLE public.product
      ADD CONSTRAINT product_id_store_tenant_uq UNIQUE (id, store_id, tenant_id);

    SELECT count(*)
      INTO v_conflict_count
      FROM pg_constraint c
     WHERE c.conname = 'product_id_store_tenant_uq'
       AND c.conrelid = v_product_oid
       AND c.contype = 'u'
       AND c.conkey = v_expected_key
       AND c.convalidated
       AND NOT c.condeferrable
       AND NOT c.condeferred;

    IF v_conflict_count <> 1 THEN
      RAISE EXCEPTION 'MIGRATION_PRECONDITION_FAILED: post-add verification of product_id_store_tenant_uq failed'
        USING ERRCODE = '55000';
    END IF;

    RAISE NOTICE '0014a: product_id_store_tenant_uq created';
  END IF;
END
$$;

COMMIT;
