-- GCOS Commercial V1 Phase 2 · 0026 commercial_v1_operations — DOWN (fail-closed)
--
-- Authority: GCOS-COMMERCIAL-V1-PHASE2-IMPLEMENTATION-001
--
-- This DOWN refuses to proceed if merchant_review contains ANY row whose state
-- is other than NOT_SUBMITTED (i.e. a real KYB decision exists). It never
-- deletes audit/ledger/refund history. Dedicated role is preserved (no DROP ROLE)
-- consistent with 0024.down.sql and 0025.down.sql.
--
-- The permission matrix function is restored to the exact pre-0026 definition
-- (0007 original: 8/7/6/5 bits, no Phase 2 bits).

BEGIN;

DO $$
DECLARE
  v_bad BIGINT := 0;
BEGIN
  IF to_regclass('public.merchant_review') IS NOT NULL THEN
    SELECT count(*) INTO v_bad
      FROM public.merchant_review
     WHERE state <> 'NOT_SUBMITTED';
    IF v_bad > 0 THEN
      RAISE EXCEPTION 'COMMERCIAL_V1_0026_DOWN_REFUSED_NONEMPTY: merchant_review_non_not_submitted=%',
        v_bad USING ERRCODE = '55000';
    END IF;
  END IF;
END
$$;

-- Strict reverse order: functions -> grants -> policy -> table -> type.

-- 1. Revoke bounded grants first.
REVOKE EXECUTE ON FUNCTION public.gcos_platform_merchant_review_list(TEXT, INT),
  public.gcos_platform_merchant_review_decide(TEXT, CHAR(26), TEXT, TEXT, CHAR(26)),
  public.gcos_financial_platform_list_events(TEXT, CHAR(26), INT, TEXT),
  public.gcos_financial_platform_list_journals(TEXT, CHAR(26), INT, TEXT),
  public.gcos_refund_platform_get_v2(TEXT, CHAR(26)),
  public.gcos_refund_platform_list_v2(TEXT, CHAR(26), INT, TEXT)
  FROM gcos_app, gcos_test_app;

REVOKE EXECUTE ON FUNCTION public.gcos_platform_require(TEXT, TEXT)
  FROM gcos_commercial_v1_definer;
REVOKE SELECT ON public.financial_event, public.journal, public.refund_request
  FROM gcos_commercial_v1_definer;
REVOKE SELECT, INSERT ON public.financial_audit_log FROM gcos_commercial_v1_definer;

-- 2. Drop new functions.
DROP FUNCTION IF EXISTS public.gcos_platform_merchant_review_list(TEXT, INT);
DROP FUNCTION IF EXISTS public.gcos_platform_merchant_review_decide(TEXT, CHAR(26), TEXT, TEXT, CHAR(26));
DROP FUNCTION IF EXISTS public.gcos_financial_platform_list_events(TEXT, CHAR(26), INT, TEXT);
DROP FUNCTION IF EXISTS public.gcos_financial_platform_list_journals(TEXT, CHAR(26), INT, TEXT);
DROP FUNCTION IF EXISTS public.gcos_refund_platform_get_v2(TEXT, CHAR(26));
DROP FUNCTION IF EXISTS public.gcos_refund_platform_list_v2(TEXT, CHAR(26), INT, TEXT);
DROP FUNCTION IF EXISTS public.gcos_commercial_v1_write_audit(JSONB);

-- 3. Restore the exact pre-0026 permission matrix (0007 original).
CREATE OR REPLACE FUNCTION public.gcos_platform_role_permissions(p_role platform_role_name)
RETURNS TEXT[]
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE p_role
    WHEN 'PLATFORM_OWNER' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read','platform:merchant:suspend',
      'platform:audit:read','platform:role:manage']
    WHEN 'PLATFORM_ADMIN' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read','platform:merchant:suspend',
      'platform:audit:read']
    WHEN 'PLATFORM_SUPPORT' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read','platform:merchant:suspend']
    WHEN 'PLATFORM_VIEWER' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read']
    ELSE ARRAY[]::TEXT[]
  END::TEXT[];
$$;

-- Restore the comment to its historical (pre-Phase-2) neutral state.
COMMENT ON FUNCTION public.gcos_platform_role_permissions(platform_role_name) IS NULL;

-- 4. Merchant review table + policy + type.
DROP POLICY IF EXISTS merchant_review_tenant_isolation ON public.merchant_review;
DROP TABLE IF EXISTS public.merchant_review;
DROP TYPE IF EXISTS public.merchant_review_state;

-- Dedicated role intentionally preserved (no DROP ROLE), consistent with
-- 0024.down.sql and 0025.down.sql. USAGE/SELECT grants are revoked above.

COMMIT;
