-- GCOS next-commerce-media 0059 (Down): restore exact pre-0059 state.
BEGIN;

DO $$
BEGIN
  IF to_regclass('public.file_security_event') IS NULL THEN
    RAISE EXCEPTION 'NEXT_0059_DOWN_PRECONDITION_FAILED: file_security_event missing'
      USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema='public' AND table_name='file_object'
                    AND column_name='detected_mime') THEN
    RAISE EXCEPTION 'NEXT_0059_DOWN_PRECONDITION_FAILED: file_object.detected_mime missing'
      USING ERRCODE = '55000';
  END IF;
END
$$;

DROP TABLE IF EXISTS public.file_security_event;

ALTER TABLE public.file_object DROP COLUMN IF EXISTS quarantine_reason;
ALTER TABLE public.file_object DROP COLUMN IF EXISTS scan_attempts;
ALTER TABLE public.file_object DROP COLUMN IF EXISTS extension;
ALTER TABLE public.file_object DROP COLUMN IF EXISTS detected_mime;

REVOKE ALL ON FUNCTION public.gcos_file_scan_claim(TEXT, INTEGER) FROM PUBLIC;
DROP FUNCTION IF EXISTS public.gcos_file_scan_claim(TEXT, INTEGER);

COMMIT;
