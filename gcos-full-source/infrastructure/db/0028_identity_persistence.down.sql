-- Rollback for 0028_identity_persistence.sql.
-- FILE CREATION ONLY -- NOT EXECUTED -- NO DATABASE CONNECTION.
-- Drops identity persistence objects only. No frozen migration object is touched.

BEGIN;

-- Fail closed: identity records are business evidence and must never be
-- destroyed by an unconditional rollback. Operator must explicitly clear the
-- isolated database or use a named destructive recovery procedure first.
DO $guard$
DECLARE
  total bigint;
BEGIN
  SELECT
    (SELECT count(*) FROM public.identity_entity) +
    (SELECT count(*) FROM public.identity_person) +
    (SELECT count(*) FROM public.identity_person_relationship) +
    (SELECT count(*) FROM public.identity_case) +
    (SELECT count(*) FROM public.identity_kyb_submission) +
    (SELECT count(*) FROM public.identity_evidence) +
    (SELECT count(*) FROM public.identity_decision) +
    (SELECT count(*) FROM public.identity_review_history) +
    (SELECT count(*) FROM public.identity_encrypted_object) +
    (SELECT count(*) FROM public.identity_access_audit)
  INTO total;
  IF total > 0 THEN
    RAISE EXCEPTION 'IDENTITY_0028_DOWN_NONEMPTY_REFUSED: % rows remain', total
      USING ERRCODE = '55000';
  END IF;
END
$guard$;

DROP TABLE IF EXISTS public.identity_access_audit;
DROP TABLE IF EXISTS public.identity_encrypted_object;
DROP TABLE IF EXISTS public.identity_review_history;
DROP TABLE IF EXISTS public.identity_decision;
DROP TABLE IF EXISTS public.identity_evidence;
DROP TABLE IF EXISTS public.identity_kyb_submission;
DROP TABLE IF EXISTS public.identity_case;
DROP TABLE IF EXISTS public.identity_person_relationship;
DROP TABLE IF EXISTS public.identity_person;
DROP TABLE IF EXISTS public.identity_entity;

DROP FUNCTION IF EXISTS public.gcos_identity_append_only_guard();
DROP FUNCTION IF EXISTS public.gcos_identity_platform_review_visible();

COMMIT;
