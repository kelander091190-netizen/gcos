-- Rollback for 0013_quote_fee.sql.
--
-- Drops ONLY 0013-created objects, in reverse dependency order. Touches no
-- historical schema (0001-0012), no 0011 guard function, and no data outside
-- 0013 tables. Does NOT re-grant PUBLIC CREATE on schema public (that would
-- weaken the security baseline) and does NOT touch database TEMP privileges.
--
-- MED-3 is NOT addressed here: gcos_app's legacy direct INSERT on customer_order
-- (0006) is pre-existing and intentionally left unchanged.
-- The gcos_s1_owner role is dropped only after all objects it owns are removed.

BEGIN;

-- 1. Triggers (0013-created only).
DROP TRIGGER IF EXISTS trg_fee_line_immutable ON fee_line;
DROP TRIGGER IF EXISTS trg_quote_column_guard ON quote;
DROP TRIGGER IF EXISTS trg_fee_policy_global_guard ON fee_policy_global;
DROP TRIGGER IF EXISTS trg_fee_policy_region_guard ON fee_policy_region;

-- 2. Functions (reverse of creation; owner role dropped after these).
DROP FUNCTION IF EXISTS public.gcos_fee_line_build(CHAR(26),CHAR(26),TIMESTAMPTZ,CHAR(2),VARCHAR(3),CHAR(26)[]);
DROP FUNCTION IF EXISTS public.gcos_quote_order_finalize(CHAR(26),CHAR(26),CHAR(26),TEXT,TEXT,BIGINT,TEXT,TEXT,CHAR(64),CHAR(64));
DROP FUNCTION IF EXISTS public.gcos_quote_cancel(CHAR(26),CHAR(26));
DROP FUNCTION IF EXISTS public.gcos_quote_consume(CHAR(26),CHAR(26),CHAR(26));
DROP FUNCTION IF EXISTS public.gcos_quote_order_bind(CHAR(26),CHAR(26),CHAR(26));
DROP FUNCTION IF EXISTS public.gcos_quote_column_guard();
DROP FUNCTION IF EXISTS public.gcos_quote_access_lookup(CHAR(64),CHAR(26),TEXT);
DROP FUNCTION IF EXISTS public.gcos_fee_policy_guard();
DROP FUNCTION IF EXISTS public.gcos_fee_policy_require(TEXT,TEXT);

-- 3. Tables (reverse FK dependency order).
DROP TABLE IF EXISTS quote_access;
DROP TABLE IF EXISTS fee_line;
DROP TABLE IF EXISTS quote_order_binding;
DROP TABLE IF EXISTS quote;
DROP TABLE IF EXISTS fee_policy_region;
DROP TABLE IF EXISTS fee_policy_global;
DROP TABLE IF EXISTS approved_currency;

-- 4. Revoke owner privileges on frozen tables, then drop the dedicated role.
REVOKE SELECT, INSERT ON public.customer_order FROM gcos_s1_owner;
REVOKE SELECT ON public.product FROM gcos_s1_owner;
REVOKE SELECT ON public.platform_session FROM gcos_s1_owner;
REVOKE SELECT ON public.platform_role FROM gcos_s1_owner;
REVOKE SELECT ON public.app_user FROM gcos_s1_owner;
DROP ROLE IF EXISTS gcos_s1_owner;

COMMIT;
