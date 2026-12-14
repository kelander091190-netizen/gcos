-- GCOS Phase-1 0030 rollback -- FILE CREATION ONLY -- NOT EXECUTED.
-- Fail-closed: refuse to roll back while any security/onboarding data exists.
BEGIN;

DO $guard$
DECLARE
  n BIGINT;
BEGIN
  SELECT
    (SELECT count(*) FROM public.email_verification_token) +
    (SELECT count(*) FROM public.password_reset_token) +
    (SELECT count(*) FROM public.mfa_enrollment) +
    (SELECT count(*) FROM public.auth_security_event) +
    (SELECT count(*) FROM public.merchant_onboarding) +
    (SELECT count(*) FROM public.merchant_onboarding_event) +
    (SELECT count(*) FROM public.provider_onboarding_status) +
    (SELECT count(*) FROM public.product_category_policy)
  INTO n;
  IF n > 0 THEN
    RAISE EXCEPTION 'PHASE1_0030_DOWN_NONEMPTY_REFUSED: % rows would be lost', n
      USING ERRCODE = '42501';
  END IF;
END
$guard$;

DROP TABLE IF EXISTS public.product_category_policy;
DROP TABLE IF EXISTS public.provider_onboarding_status;
DROP TABLE IF EXISTS public.merchant_onboarding_event;
DROP TABLE IF EXISTS public.merchant_onboarding;
DROP TABLE IF EXISTS public.auth_security_event;
DROP TABLE IF EXISTS public.mfa_recovery_code;
DROP TABLE IF EXISTS public.mfa_enrollment;
DROP TABLE IF EXISTS public.password_reset_token;
DROP TABLE IF EXISTS public.email_verification_token;

DROP INDEX IF EXISTS public.app_session_refresh_uniq;
ALTER TABLE public.app_session
  DROP COLUMN IF EXISTS replaced_by,
  DROP COLUMN IF EXISTS last_seen_at,
  DROP COLUMN IF EXISTS refresh_token_hash;
ALTER TABLE public.app_user
  DROP COLUMN IF EXISTS locked_until,
  DROP COLUMN IF EXISTS failed_login_attempts,
  DROP COLUMN IF EXISTS email_verified_at,
  DROP COLUMN IF EXISTS consent_at,
  DROP COLUMN IF EXISTS consent_language,
  DROP COLUMN IF EXISTS consent_privacy_version,
  DROP COLUMN IF EXISTS consent_tos_version;

DROP FUNCTION IF EXISTS public.gcos_phase1_append_only_guard();

COMMIT;
