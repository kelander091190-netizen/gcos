-- GCOS MVP-05 S4 · 0019 checkout_attempt — Down migration
--
-- FILE CREATION + STATIC REVIEW ONLY. NOT EXECUTED.
--
-- D-13: no transaction hard delete of business rows. This Down is a schema
-- rollback artifact only, NOT authorized for execution. Verify no live
-- attempts/orders exist before any future rollback.

BEGIN;

DROP POLICY IF EXISTS checkout_attempt_isolation ON public.checkout_attempt;
DROP TABLE IF EXISTS public.checkout_attempt;

COMMIT;
