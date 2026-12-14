-- GCOS MVP-05 S3 · 0018 quote_line — Down migration
--
-- FILE CREATION + STATIC REVIEW ONLY. NOT EXECUTED.
--
-- D-13: no transaction hard delete of business rows. This Down is a schema
-- rollback artifact only; it is NOT authorized for execution against any
-- deployed database. If 0018 is ever applied and later rolled back, the
-- operator must first verify quote_line has no rows tied to live Quotes.

BEGIN;

DROP TRIGGER IF EXISTS quote_line_no_update_no_delete ON public.quote_line;
DROP FUNCTION IF EXISTS public.gcos_quote_line_immutable();
DROP POLICY IF EXISTS quote_line_isolation ON public.quote_line;
DROP TABLE IF EXISTS public.quote_line;

COMMIT;
