-- GCOS Phase38 R1.3.3 - global tenant RLS trust boundary (Down).
-- TEST-ONLY rollback. Restores the pre-0076 (forgeable) identity helpers and
-- policies. After Down the tenant RLS is back to trusting raw GUCs: NOT SAFE
-- for business operation. Never deploy Down to a live environment.

BEGIN;

-- 1. Restore raw-GUC helpers (0001 definitions).
CREATE OR REPLACE FUNCTION public.gcos_tenant_id() RETURNS CHAR(26)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public
AS $$ SELECT NULLIF(current_setting('app.tenant_id', true), '')::character(26) $$;

CREATE OR REPLACE FUNCTION public.gcos_user_id() RETURNS CHAR(26)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public
AS $$ SELECT NULLIF(current_setting('app.user_id', true), '')::character(26) $$;

-- 2. Restore 30 inline raw-GUC policies.
DO $pol$
BEGIN
  DROP POLICY IF EXISTS file_object_isolation ON public.file_object;
  CREATE POLICY file_object_isolation ON public.file_object
    USING (tenant_id = NULLIF(current_setting('app.tenant_id',true),'')::character(26))
    WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id',true),'')::character(26));
  DROP POLICY IF EXISTS product_isolation ON public.product;
  CREATE POLICY product_isolation ON public.product
    USING (tenant_id = NULLIF(current_setting('app.tenant_id',true),'')::character(26))
    WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id',true),'')::character(26));
  DROP POLICY IF EXISTS scan_result_isolation ON public.scan_result;
  CREATE POLICY scan_result_isolation ON public.scan_result
    USING (tenant_id = NULLIF(current_setting('app.tenant_id',true),'')::character(26))
    WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id',true),'')::character(26));
  DROP POLICY IF EXISTS customer_order_isolation ON public.customer_order;
  CREATE POLICY customer_order_isolation ON public.customer_order
    USING (tenant_id = NULLIF(current_setting('app.tenant_id',true),'')::character(26))
    WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id',true),'')::character(26));
  DROP POLICY IF EXISTS order_item_isolation ON public.order_item;
  CREATE POLICY order_item_isolation ON public.order_item
    USING (tenant_id = NULLIF(current_setting('app.tenant_id',true),'')::character(26))
    WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id',true),'')::character(26));
  DROP POLICY IF EXISTS entitlement_isolation ON public.delivery_entitlement;
  CREATE POLICY entitlement_isolation ON public.delivery_entitlement
    USING (tenant_id = NULLIF(current_setting('app.tenant_id',true),'')::character(26))
    WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id',true),'')::character(26));
  DROP POLICY IF EXISTS service_profile_isolation ON public.service_profile;
  CREATE POLICY service_profile_isolation ON public.service_profile
    USING (tenant_id = NULLIF(current_setting('app.tenant_id',true),'')::character(26))
    WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id',true),'')::character(26));
  DROP POLICY IF EXISTS service_order_isolation ON public.service_order;
  CREATE POLICY service_order_isolation ON public.service_order
    USING (tenant_id = NULLIF(current_setting('app.tenant_id',true),'')::character(26))
    WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id',true),'')::character(26));
  DROP POLICY IF EXISTS service_order_event_isolation ON public.service_order_event;
  CREATE POLICY service_order_event_isolation ON public.service_order_event
    USING (tenant_id = NULLIF(current_setting('app.tenant_id',true),'')::character(26))
    WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id',true),'')::character(26));
  DROP POLICY IF EXISTS merchant_entity_binding_isolation ON public.merchant_entity_binding;
  CREATE POLICY merchant_entity_binding_isolation ON public.merchant_entity_binding
    USING (tenant_id = NULLIF(current_setting('app.tenant_id',true),'')::character(26))
    WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id',true),'')::character(26));
  DROP POLICY IF EXISTS merchant_subscription_isolation ON public.merchant_subscription;
  CREATE POLICY merchant_subscription_isolation ON public.merchant_subscription
    USING (tenant_id = NULLIF(current_setting('app.tenant_id',true),'')::character(26))
    WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id',true),'')::character(26));
  DROP POLICY IF EXISTS merchant_subscription_event_isolation ON public.merchant_subscription_event;
  CREATE POLICY merchant_subscription_event_isolation ON public.merchant_subscription_event
    USING (tenant_id = NULLIF(current_setting('app.tenant_id',true),'')::character(26))
    WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id',true),'')::character(26));
  DROP POLICY IF EXISTS usage_event_isolation ON public.usage_event;
  CREATE POLICY usage_event_isolation ON public.usage_event
    USING (tenant_id = NULLIF(current_setting('app.tenant_id',true),'')::character(26))
    WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id',true),'')::character(26));
  -- Restore the forgeable pre-0076 quota_reservation policy (TEST-ONLY).
  DROP POLICY IF EXISTS quota_reservation_isolation ON public.quota_reservation;
  CREATE POLICY quota_reservation_isolation ON public.quota_reservation
    USING (
      (tenant_id = NULLIF(current_setting('app.tenant_id',true),'')::character(26))
      OR (CURRENT_USER = 'gcos_platform_app'::name)
      OR (CURRENT_USER = 'gcos_quota_definer_owner'::name)
    )
    WITH CHECK (
      (tenant_id = NULLIF(current_setting('app.tenant_id',true),'')::character(26))
      OR (CURRENT_USER = 'gcos_platform_app'::name)
      OR (CURRENT_USER = 'gcos_quota_definer_owner'::name)
    );
END
$pol$;

-- 3. Restore 0058 ops_sla_rule_platform_write (GUC-based, pre-0076).
DROP POLICY IF EXISTS ops_sla_rule_platform_write ON public.ops_sla_rule;
CREATE POLICY ops_sla_rule_platform_write ON public.ops_sla_rule
  FOR ALL
  USING (current_setting('app.platform_ops_scope', true) = '1'
         AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL)
  WITH CHECK (current_setting('app.platform_ops_scope', true) = '1'
              AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL);

-- 4. Restore 0067 legacy setter/verifier (original definitions).
CREATE OR REPLACE FUNCTION public.gcos_internal_set_tenant_context(
  p_tenant_id TEXT, p_user_id TEXT DEFAULT NULL
) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE v_secret TEXT;
BEGIN
  IF p_tenant_id IS NULL OR p_tenant_id !~* '^[0-9A-HJKMNP-TV-Z]{26}$' THEN
    RAISE EXCEPTION 'INT_CLOSURE_0067_TENANT_INVALID' USING ERRCODE = '22023';
  END IF;
  IF p_user_id IS NOT NULL AND p_user_id !~* '^[0-9A-HJKMNP-TV-Z]{26}$' THEN
    RAISE EXCEPTION 'INT_CLOSURE_0067_USER_INVALID' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.tenant t WHERE t.id = p_tenant_id) THEN
    RAISE EXCEPTION 'INT_CLOSURE_0067_TENANT_NOT_FOUND' USING ERRCODE = '23503';
  END IF;
  IF p_user_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.membership m WHERE m.tenant_id=p_tenant_id AND m.user_id=p_user_id) THEN
    RAISE EXCEPTION 'INT_CLOSURE_0067_MEMBERSHIP_NOT_FOUND' USING ERRCODE = '23503';
  END IF;
  SELECT s.secret INTO v_secret FROM public.gcos_tenant_context_seal s WHERE s.singleton;
  PERFORM set_config('app.tenant_id', p_tenant_id, true);
  IF p_user_id IS NOT NULL THEN PERFORM set_config('app.user_id', p_user_id, true); END IF;
  PERFORM set_config('app.tenant_ctx_seal', v_secret, true);
END
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_internal_tenant_context_valid()
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE v_tenant TEXT := current_setting('app.tenant_id', true);
        v_seal TEXT := current_setting('app.tenant_ctx_seal', true);
        v_secret TEXT;
BEGIN
  IF v_tenant IS NULL OR v_tenant !~* '^[0-9A-HJKMNP-TV-Z]{26}$' THEN RETURN false; END IF;
  SELECT s.secret INTO v_secret FROM public.gcos_tenant_context_seal s WHERE s.singleton;
  IF v_seal IS NULL OR v_secret IS NULL OR v_seal <> v_secret THEN RETURN false; END IF;
  RETURN EXISTS (SELECT 1 FROM public.tenant t WHERE t.id = v_tenant);
END
$fn$;

-- 5. Drop the new trusted helpers (owned by gcos_tenant_assert_owner).
-- Revoke first so no dependency blocks the drop.
REVOKE ALL ON FUNCTION public.gcos_trusted_tenant_id() FROM gcos_app, gcos_platform_app, gcos_tenant_assert_owner, gcos_quota_definer_owner;
REVOKE ALL ON FUNCTION public.gcos_trusted_user_id() FROM gcos_app, gcos_platform_app, gcos_tenant_assert_owner, gcos_quota_definer_owner;
REVOKE ALL ON FUNCTION public.gcos_r1_3_3_membership_ok(CHAR(26), TEXT) FROM gcos_tenant_assert_owner;
DROP FUNCTION IF EXISTS public.gcos_r1_3_3_membership_ok(CHAR(26), TEXT);
DROP FUNCTION IF EXISTS public.gcos_trusted_tenant_id();
DROP FUNCTION IF EXISTS public.gcos_trusted_user_id();

COMMIT;
