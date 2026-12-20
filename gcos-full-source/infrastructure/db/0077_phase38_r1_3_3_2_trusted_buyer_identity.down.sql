-- GCOS Phase38 R1.3.3.2 - 0077 Down (SAFE / FAIL-CLOSED).
--
-- This Down deliberately does NOT restore the pre-0077 raw `app.user_id`
-- buyer branch: that branch was the confirmed Buyer-to-Buyer forgery path.
-- Buyer-owned rows become invisible after Down (availability impact), while
-- merchant tenant and platform branches keep working. No known-unsafe
-- identity boundary is restored.
--
-- 0076's trusted tenant helper is restored to its user-bound-only form:
-- tenant-only assertions stop working after Down (R1.3.3.1 behaviour).

BEGIN;

-- Restore buyer policies to a fail-closed buyer branch; keep other branches.
DROP POLICY IF EXISTS ops_dispute_tenant_platform_isolation ON public.ops_dispute;
CREATE POLICY ops_dispute_tenant_platform_isolation ON public.ops_dispute
  USING (
    (tenant_id IS NOT NULL AND tenant_id = public.gcos_tenant_id())
    OR
    (public.gcos_trusted_platform_actor_id() IS NOT NULL)
  )
  WITH CHECK (
    (tenant_id IS NOT NULL AND tenant_id = public.gcos_tenant_id())
    OR
    (public.gcos_trusted_platform_actor_id() IS NOT NULL)
  );

DROP POLICY IF EXISTS ops_dispute_evidence_parent_isolation ON public.ops_dispute_evidence;
CREATE POLICY ops_dispute_evidence_parent_isolation ON public.ops_dispute_evidence
  USING (
    EXISTS (
      SELECT 1 FROM public.ops_dispute d
       WHERE d.id = dispute_id
         AND (
           (d.tenant_id IS NOT NULL AND d.tenant_id = public.gcos_tenant_id())
           OR
           (public.gcos_trusted_platform_actor_id() IS NOT NULL)
         )
    )
  )
  WITH CHECK (
    (
      author_scope IN ('BUYER', 'MERCHANT')
      AND EXISTS (
        SELECT 1 FROM public.ops_dispute d
         WHERE d.id = dispute_id
           AND d.tenant_id IS NOT NULL
           AND d.tenant_id = public.gcos_tenant_id()
      )
    )
    OR
    (
      author_scope IN ('PLATFORM', 'SYSTEM')
      AND public.gcos_trusted_platform_actor_id() IS NOT NULL
    )
  );

-- Restore 0076 tenant helper (user-bound only; SEC-014 remains closed).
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
    IF public.gcos_tenant_assert_valid(v_assertion, v_tenant::CHAR(26), v_user)
       AND v_user IS NOT NULL
       AND public.gcos_r1_3_3_membership_ok(v_tenant::CHAR(26), v_user) THEN
      RETURN v_tenant::CHAR(26);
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

-- Drop buyer identity objects only after no policy references remain.
DROP FUNCTION IF EXISTS public.gcos_trusted_buyer_id();
DROP FUNCTION IF EXISTS public.gcos_buyer_assert_valid(TEXT, TEXT, TEXT);
DROP TABLE IF EXISTS public.gcos_buyer_assert_secret;

COMMIT;
