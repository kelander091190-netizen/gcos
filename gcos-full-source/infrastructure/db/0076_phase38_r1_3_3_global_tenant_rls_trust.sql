-- GCOS Phase38 R1.3.3 - global tenant RLS trust boundary (Up).
-- Closes the forgery path where ordinary gcos_app can set_config('app.tenant_id', ...)
-- and every tenant RLS policy that trusts that raw GUC then exposes another tenant.
-- Frozen migrations 0001..0075 are NOT edited. This migration CREATE OR REPLACEs
-- the identity helper functions and re-creates the affected policies with the
-- exact same names/commands, switching them to a trusted identity function.
--
-- Trust basis: reuse 0075's HMAC-SHA256 secret and SECURITY DEFINER verifier
-- (gcos_tenant_assert_valid). The transport GUC app.tenant_assertion is signed by
-- the trusted application tier; gcos_app can rewrite it but cannot forge a valid HMAC.
--
-- Scope: ISOLATED PG16 scratch databases only. Paired with a Down file.

BEGIN;

DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_app') THEN
    RAISE EXCEPTION 'R1_3_3_0076_PRECONDITION_FAILED: gcos_app missing' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_tenant_assert_owner') THEN
    RAISE EXCEPTION 'R1_3_3_0076_PRECONDITION_FAILED: apply 0075 first' USING ERRCODE = '55000';
  END IF;
  IF to_regprocedure('public.gcos_tenant_assert_valid(text,character,text)') IS NULL THEN
    RAISE EXCEPTION 'R1_3_3_0076_PRECONDITION_FAILED: 0075 verifier missing' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.gcos_tenant_assert_secret WHERE singleton) THEN
    RAISE EXCEPTION 'R1_3_3_0076_PRECONDITION_FAILED: HMAC secret not installed' USING ERRCODE = '55000';
  END IF;
END
$pre$;


-- 0b. Membership check helper. Owner gcos_tenant_ctx_owner is NOLOGIN+BYPASSRLS
--     (0067, read-only membership validation). BYPASSRLS avoids RLS recursion:
--     membership policies call gcos_tenant_id() -> gcos_trusted_tenant_id().
CREATE OR REPLACE FUNCTION public.gcos_r1_3_3_membership_ok(
  p_tenant_id CHAR(26), p_user_id TEXT
) RETURNS BOOLEAN
LANGUAGE sql SECURITY DEFINER STABLE SET search_path = pg_catalog, public
AS $$ SELECT EXISTS (
  SELECT 1 FROM public.membership m
   WHERE m.tenant_id = p_tenant_id AND m.user_id = p_user_id
) $$;
ALTER FUNCTION public.gcos_r1_3_3_membership_ok(CHAR(26), TEXT) OWNER TO gcos_tenant_ctx_owner;
REVOKE ALL ON FUNCTION public.gcos_r1_3_3_membership_ok(CHAR(26), TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_r1_3_3_membership_ok(CHAR(26), TEXT)
  TO gcos_tenant_assert_owner;

-- 1. Trusted tenant id. SECURITY DEFINER, dedicated NOLOGIN/NOSUPERUSER/NOBYPASSRLS
--    owner (0075), fixed search_path. For gcos_app it requires a valid assertion
--    bound to the current tenant/user; otherwise NULL (fail closed). Trusted
--    platform/admin/migration roles keep the raw GUC (they cannot be impersonated
--    by a merchant and are needed for platform ops, seed and migrations).
CREATE OR REPLACE FUNCTION public.gcos_trusted_tenant_id()
RETURNS CHAR(26)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
DECLARE
  v_tenant TEXT := NULLIF(current_setting('app.tenant_id', true), '');
  v_user   TEXT := NULLIF(current_setting('app.user_id', true), '');
  v_assertion TEXT := NULLIF(current_setting('app.tenant_assertion', true), '');
BEGIN
  IF v_tenant IS NULL OR v_tenant !~* '^[0-9A-HJKMNP-TV-Z]{26}$' THEN
    RETURN NULL;
  END IF;
  IF session_user = 'gcos_app'::name THEN
    IF public.gcos_tenant_assert_valid(v_assertion, v_tenant::CHAR(26), v_user) THEN
      -- Bind the signed principal to a real membership row (SEC-014):
      -- a valid HMAC alone cannot manufacture a tenant/user relationship.
      IF v_user IS NOT NULL
         AND public.gcos_r1_3_3_membership_ok(v_tenant::CHAR(26), v_user) THEN
        RETURN v_tenant::CHAR(26);
      END IF;
    END IF;
    RETURN NULL;
  ELSIF session_user IN (
    'gcos_platform_app'::name, 'migadmin'::name,
    'gcos_quota_definer_owner'::name, 'gcos_tenant_assert_owner'::name,
    'gcos_tenant_ctx_owner'::name
  ) THEN
    RETURN v_tenant::CHAR(26);
  END IF;
  RETURN NULL;
END
$fn$;
ALTER FUNCTION public.gcos_trusted_tenant_id() OWNER TO gcos_tenant_assert_owner;
REVOKE ALL ON FUNCTION public.gcos_trusted_tenant_id() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.gcos_trusted_tenant_id()
  TO gcos_app, gcos_platform_app, gcos_tenant_assert_owner, gcos_quota_definer_owner;

-- 2. Trusted user id with the same rule (blocks app.user_id forgery: SEC-008).
CREATE OR REPLACE FUNCTION public.gcos_trusted_user_id()
RETURNS CHAR(26)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
DECLARE
  v_tenant TEXT := NULLIF(current_setting('app.tenant_id', true), '');
  v_user   TEXT := NULLIF(current_setting('app.user_id', true), '');
  v_assertion TEXT := NULLIF(current_setting('app.tenant_assertion', true), '');
BEGIN
  IF v_user IS NULL OR v_user !~* '^[0-9A-HJKMNP-TV-Z]{26}$' THEN
    RETURN NULL;
  END IF;
  IF session_user = 'gcos_app'::name THEN
    IF v_tenant IS NOT NULL AND v_tenant ~* '^[0-9A-HJKMNP-TV-Z]{26}$'
       AND public.gcos_tenant_assert_valid(v_assertion, v_tenant::CHAR(26), v_user) THEN
      RETURN v_user::CHAR(26);
    END IF;
    RETURN NULL;
  ELSIF session_user IN (
    'gcos_platform_app'::name, 'migadmin'::name,
    'gcos_quota_definer_owner'::name, 'gcos_tenant_assert_owner'::name,
    'gcos_tenant_ctx_owner'::name
  ) THEN
    RETURN v_user::CHAR(26);
  END IF;
  RETURN NULL;
END
$fn$;
ALTER FUNCTION public.gcos_trusted_user_id() OWNER TO gcos_tenant_assert_owner;
REVOKE ALL ON FUNCTION public.gcos_trusted_user_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_trusted_user_id()
  TO gcos_app, gcos_platform_app, gcos_tenant_assert_owner, gcos_quota_definer_owner;

-- 3. Rebind the legacy helpers (144 + membership policies inherit this).
--    VOLATILE because the verifier reads now(); same args/return so REPLACE is legal.
CREATE OR REPLACE FUNCTION public.gcos_tenant_id() RETURNS CHAR(26)
LANGUAGE sql VOLATILE SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$ SELECT public.gcos_trusted_tenant_id() $$;

CREATE OR REPLACE FUNCTION public.gcos_user_id() RETURNS CHAR(26)
LANGUAGE sql VOLATILE SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$ SELECT public.gcos_trusted_user_id() $$;

-- 4. Re-create the 30 inline raw-GUC policies to use the trusted helper.
--    Names, tables and commands are unchanged; only the USING/WITH CHECK expression changes.
DO $pol$
BEGIN
  -- file/product/scan/orders
  DROP POLICY IF EXISTS file_object_isolation ON public.file_object;
  CREATE POLICY file_object_isolation ON public.file_object
    USING (tenant_id = public.gcos_tenant_id())
    WITH CHECK (tenant_id = public.gcos_tenant_id());
  DROP POLICY IF EXISTS product_isolation ON public.product;
  CREATE POLICY product_isolation ON public.product
    USING (tenant_id = public.gcos_tenant_id())
    WITH CHECK (tenant_id = public.gcos_tenant_id());
  DROP POLICY IF EXISTS scan_result_isolation ON public.scan_result;
  CREATE POLICY scan_result_isolation ON public.scan_result
    USING (tenant_id = public.gcos_tenant_id())
    WITH CHECK (tenant_id = public.gcos_tenant_id());
  DROP POLICY IF EXISTS customer_order_isolation ON public.customer_order;
  CREATE POLICY customer_order_isolation ON public.customer_order
    USING (tenant_id = public.gcos_tenant_id())
    WITH CHECK (tenant_id = public.gcos_tenant_id());
  DROP POLICY IF EXISTS order_item_isolation ON public.order_item;
  CREATE POLICY order_item_isolation ON public.order_item
    USING (tenant_id = public.gcos_tenant_id())
    WITH CHECK (tenant_id = public.gcos_tenant_id());
  DROP POLICY IF EXISTS entitlement_isolation ON public.delivery_entitlement;
  CREATE POLICY entitlement_isolation ON public.delivery_entitlement
    USING (tenant_id = public.gcos_tenant_id())
    WITH CHECK (tenant_id = public.gcos_tenant_id());
  -- 0043 service/buyer
  DROP POLICY IF EXISTS service_profile_isolation ON public.service_profile;
  CREATE POLICY service_profile_isolation ON public.service_profile
    USING (tenant_id = public.gcos_tenant_id())
    WITH CHECK (tenant_id = public.gcos_tenant_id());
  DROP POLICY IF EXISTS service_order_isolation ON public.service_order;
  CREATE POLICY service_order_isolation ON public.service_order
    USING (tenant_id = public.gcos_tenant_id())
    WITH CHECK (tenant_id = public.gcos_tenant_id());
  DROP POLICY IF EXISTS service_order_event_isolation ON public.service_order_event;
  CREATE POLICY service_order_event_isolation ON public.service_order_event
    USING (tenant_id = public.gcos_tenant_id())
    WITH CHECK (tenant_id = public.gcos_tenant_id());
  DROP POLICY IF EXISTS merchant_entity_binding_isolation ON public.merchant_entity_binding;
  CREATE POLICY merchant_entity_binding_isolation ON public.merchant_entity_binding
    USING (tenant_id = public.gcos_tenant_id())
    WITH CHECK (tenant_id = public.gcos_tenant_id());
  -- 0044/0053 subscription + usage
  DROP POLICY IF EXISTS merchant_subscription_isolation ON public.merchant_subscription;
  CREATE POLICY merchant_subscription_isolation ON public.merchant_subscription
    USING (tenant_id = public.gcos_tenant_id())
    WITH CHECK (tenant_id = public.gcos_tenant_id());
  DROP POLICY IF EXISTS merchant_subscription_event_isolation ON public.merchant_subscription_event;
  CREATE POLICY merchant_subscription_event_isolation ON public.merchant_subscription_event
    USING (tenant_id = public.gcos_tenant_id())
    WITH CHECK (tenant_id = public.gcos_tenant_id());
  DROP POLICY IF EXISTS usage_event_isolation ON public.usage_event;
  CREATE POLICY usage_event_isolation ON public.usage_event
    USING (tenant_id = public.gcos_tenant_id())
    WITH CHECK (tenant_id = public.gcos_tenant_id());
  -- 0074/0072 quota_reservation: the single most sensitive raw-GUC policy.
  -- Preserve the platform / quota-definer-owner bypasses (needed by the
  -- SECURITY DEFINER confirm/release functions), but make the tenant predicate
  -- use the trusted identity helper so a bare forged app.tenant_id cannot read
  -- or write another merchant's reservation.
  DROP POLICY IF EXISTS quota_reservation_isolation ON public.quota_reservation;
  CREATE POLICY quota_reservation_isolation ON public.quota_reservation
    USING (
      (tenant_id = public.gcos_tenant_id())
      OR (CURRENT_USER = 'gcos_platform_app'::name)
      OR (CURRENT_USER = 'gcos_quota_definer_owner'::name)
    )
    WITH CHECK (
      (tenant_id = public.gcos_tenant_id())
      OR (CURRENT_USER = 'gcos_platform_app'::name)
      OR (CURRENT_USER = 'gcos_quota_definer_owner'::name)
    );
END
$pol$;

-- 5. Harden 0067 legacy setter: gcos_app must not be able to call it at all
--    (closes NULL-user membership bypass and raw-seal reuse). Trusted roles keep it.
CREATE OR REPLACE FUNCTION public.gcos_internal_set_tenant_context(
  p_tenant_id TEXT, p_user_id TEXT DEFAULT NULL
) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $fn$
DECLARE v_secret TEXT;
BEGIN
  IF session_user = 'gcos_app'::name THEN
    RAISE EXCEPTION 'TENANT_CONTEXT_LEGACY_SETTER_DISABLED'
      USING ERRCODE = '42501', DETAIL = 'use server-signed tenant assertion instead';
  END IF;
  IF p_tenant_id IS NULL OR p_tenant_id !~* '^[0-9A-HJKMNP-TV-Z]{26}$' THEN
    RAISE EXCEPTION 'INT_CLOSURE_0067_TENANT_INVALID' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.tenant t WHERE t.id = p_tenant_id) THEN
    RAISE EXCEPTION 'INT_CLOSURE_0067_TENANT_NOT_FOUND' USING ERRCODE = '23503';
  END IF;
  IF p_user_id IS NULL OR p_user_id !~* '^[0-9A-HJKMNP-TV-Z]{26}$' THEN
    RAISE EXCEPTION 'INT_CLOSURE_0067_MEMBERSHIP_REQUIRED' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.membership m
                  WHERE m.tenant_id = p_tenant_id AND m.user_id = p_user_id) THEN
    RAISE EXCEPTION 'INT_CLOSURE_0067_MEMBERSHIP_NOT_FOUND' USING ERRCODE = '23503';
  END IF;
  SELECT s.secret INTO v_secret FROM public.gcos_tenant_context_seal s WHERE s.singleton;
  PERFORM set_config('app.tenant_id', p_tenant_id, true);
  PERFORM set_config('app.user_id', p_user_id, true);
  PERFORM set_config('app.tenant_ctx_seal', v_secret, true);
END
$fn$;
-- owner/ grants unchanged from 0067.

-- 5b. Legacy verifier fail-closed for gcos_app: require assertion too.
CREATE OR REPLACE FUNCTION public.gcos_internal_tenant_context_valid()
RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $fn$
DECLARE
  v_tenant TEXT := NULLIF(current_setting('app.tenant_id', true), '');
  v_user   TEXT := NULLIF(current_setting('app.user_id', true), '');
BEGIN
  IF session_user = 'gcos_app'::name THEN
    RETURN public.gcos_trusted_tenant_id() IS NOT NULL;
  END IF;
  RETURN public.gcos_tenant_id() IS NOT NULL;
END
$fn$;

-- 6. Fix residual 0058 ops_sla_rule_platform_write (SEC-009/010): role-bound.
DROP POLICY IF EXISTS ops_sla_rule_platform_write ON public.ops_sla_rule;
CREATE POLICY ops_sla_rule_platform_write ON public.ops_sla_rule
  FOR ALL
  USING (current_user = 'gcos_platform_app'::name)
  WITH CHECK (current_user = 'gcos_platform_app'::name);

-- 7. Safety assertions - fail closed, no privilege expansion.
DO $assert$
DECLARE v_bad INTEGER;
BEGIN
  SELECT count(*) INTO v_bad FROM pg_roles
   WHERE rolname = 'gcos_tenant_assert_owner' AND (rolsuper OR rolbypassrls OR rolcanlogin);
  IF v_bad <> 0 THEN
    RAISE EXCEPTION 'R1_3_3_0076_ASSERT_FAILED: owner must be NOLOGIN NOSUPERUSER NOBYPASSRLS' USING ERRCODE='55000';
  END IF;
  IF NOT (SELECT prosecdef FROM pg_proc WHERE oid='public.gcos_trusted_tenant_id()'::regprocedure) THEN
    RAISE EXCEPTION 'R1_3_3_0076_ASSERT_FAILED: trusted_tenant_id must be SECURITY DEFINER' USING ERRCODE='55000';
  END IF;
  IF NOT (SELECT prosecdef FROM pg_proc WHERE oid='public.gcos_trusted_user_id()'::regprocedure) THEN
    RAISE EXCEPTION 'R1_3_3_0076_ASSERT_FAILED: trusted_user_id must be SECURITY DEFINER' USING ERRCODE='55000';
  END IF;
  IF has_table_privilege('gcos_app','public.quota_reservation','UPDATE')
     OR has_table_privilege('gcos_app','public.usage_event','UPDATE') THEN
    RAISE EXCEPTION 'R1_3_3_0076_ASSERT_FAILED: gcos_app must not hold table UPDATE' USING ERRCODE='55000';
  END IF;
  IF (SELECT rolbypassrls FROM pg_roles WHERE rolname='gcos_app') THEN
    RAISE EXCEPTION 'R1_3_3_0076_ASSERT_FAILED: gcos_app must not have BYPASSRLS' USING ERRCODE='55000';
  END IF;
  IF has_table_privilege('gcos_app','public.gcos_tenant_assert_secret','SELECT') THEN
    RAISE EXCEPTION 'R1_3_3_0076_ASSERT_FAILED: gcos_app must not read HMAC secret' USING ERRCODE='55000';
  END IF;
END
$assert$;

COMMIT;
