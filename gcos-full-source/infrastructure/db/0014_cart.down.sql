-- Rollback for 0014_cart.sql.
--
-- SQL FILE IMPLEMENTATION + STATIC REVIEW ONLY.
-- NOT EXECUTED. NO DATABASE CONNECTION. NO DATA MIGRATION.
--
-- Drops ONLY objects created by 0014, in reverse dependency order:
--   2 policies -> cart_item -> cart -> product_id_store_tenant_uq.
-- Does NOT touch 0001-0013 objects, existing business data outside these two
-- new tables, or the gcos_app / gcos_s1_owner roles.
--
-- DATA LOSS WARNING: executing this down migration drops public.cart and
-- public.cart_item with all rows. It is irreversible unless the data was
-- separately exported. This warning is documentation only; nothing is executed.

BEGIN;

-- 1. Row-level security policies (children first for clarity).
DROP POLICY IF EXISTS cart_item_isolation ON public.cart_item;
DROP POLICY IF EXISTS cart_isolation ON public.cart;

-- 2. New tables (child before parent). Grants are removed with the tables.
DROP TABLE IF EXISTS public.cart_item;
DROP TABLE IF EXISTS public.cart;

-- 3. Additive supporting unique constraint on existing product table.
--    Only removed if it exists; no historical 0004 object is otherwise touched.
DO $$
BEGIN
  IF to_regclass('public.product') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM pg_constraint
       WHERE conname = 'product_id_store_tenant_uq'
         AND conrelid = 'public.product'::regclass
     ) THEN
    ALTER TABLE public.product
      DROP CONSTRAINT product_id_store_tenant_uq;
  END IF;
END
$$;

COMMIT;
