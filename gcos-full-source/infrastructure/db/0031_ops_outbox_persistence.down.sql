-- GCOS Phase-2 P2 rollback -- FILE CREATION ONLY -- NOT EXECUTED.
BEGIN;

DO $guard$
DECLARE n BIGINT;
BEGIN
  SELECT count(*) INTO n FROM public.ops_outbox_entry;
  IF n > 0 THEN
    RAISE EXCEPTION 'OPS_0031_DOWN_NONEMPTY_REFUSED: % rows would be lost', n
      USING ERRCODE = '42501';
  END IF;
END
$guard$;

DROP FUNCTION IF EXISTS public.gcos_ops_outbox_mark(CHAR(26), TEXT, TEXT, INTEGER, TEXT);
DROP FUNCTION IF EXISTS public.gcos_ops_outbox_claim(TEXT, INTEGER, BIGINT, BIGINT);
DROP TABLE IF EXISTS public.ops_outbox_entry;

COMMIT;
