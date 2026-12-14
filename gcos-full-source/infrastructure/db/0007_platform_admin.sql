-- GCOS MVP-04.1 — platform admin foundation.
--
-- Scope: a platform identity system STRICTLY SEPARATE from merchant tenants,
-- least-privilege RBAC, append-only audit log, and cross-tenant READ queries.
--
-- Security invariants (must NOT be weakened):
--   * Platform identity is NOT a merchant membership. A MERCHANT_OWNER does
--     NOT automatically get any platform role, and no client-supplied role or
--     tenant_id can elevate privileges.
--   * platform_role / platform_session / platform_audit_log are NOT granted to
--     gcos_app at all. ALL access goes through SECURITY DEFINER functions that
--     re-validate the caller from the token_hash on EVERY invocation.
--   * gcos_app remains NOSUPERUSER NOBYPASSRLS (0001). Cross-tenant reads are
--     performed only by SECURITY DEFINER functions owned by the migration role.
--   * The audit log is append-only from the app's perspective: no UPDATE/DELETE
--     grant, and writes only happen through gcos_platform_set_tenant_status().
--   * Platform reads are SELF-EXPLAINED as Mock Payment; no real revenue claim.
--   * Rollback (0007 down) removes platform capability only; merchant data,
--     orders and delivery entitlements are untouched.
--
-- NOT in scope: real payment / Airwallex / refund / ledger / SMTP / billing.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Platform role enum — independent of membership_role (0001).
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE platform_role_name AS ENUM
    ('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_SUPPORT', 'PLATFORM_VIEWER');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------------------------------------------------------------------------
-- 2. platform_role — global identity table (no tenant_id, no RLS).
--    NO GRANT to gcos_app. Access only via SECURITY DEFINER functions.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS platform_role (
  user_id      CHAR(26)          PRIMARY KEY REFERENCES app_user(id),
  role         platform_role_name NOT NULL,
  display_name TEXT,
  created_at   TIMESTAMPTZ       NOT NULL DEFAULT now(),
  created_by   CHAR(26),
  revoked_at   TIMESTAMPTZ
);
COMMENT ON TABLE platform_role IS
  'Platform staff identity. Independent from merchant membership. No client input.';

-- ---------------------------------------------------------------------------
-- 3. platform_session — a SEPARATE session domain with its own cookie.
--    A merchant gcos_session cookie cannot authenticate here and vice versa.
--    NO GRANT to gcos_app. Stores token hash only, never the raw token.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS platform_session (
  id          CHAR(26)     PRIMARY KEY,
  user_id     CHAR(26)     NOT NULL REFERENCES app_user(id),
  token_hash  CHAR(64)     NOT NULL UNIQUE,
  expires_at  TIMESTAMPTZ  NOT NULL,
  revoked_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS platform_session_user_idx ON platform_session(user_id);
COMMENT ON TABLE platform_session IS
  'Independent platform session domain. Token hash only (PRD AUTH-003 pattern).';

-- ---------------------------------------------------------------------------
-- 4. platform_audit_log — append-only. NO UPDATE/DELETE grant to gcos_app.
--    NO direct INSERT either: written only inside gcos_platform_set_tenant_status.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS platform_audit_log (
  id             CHAR(26)           PRIMARY KEY,
  actor_user_id  CHAR(26)           NOT NULL,
  actor_role     platform_role_name NOT NULL,
  action_type    TEXT               NOT NULL,
  target_type    TEXT               NOT NULL,
  target_id      TEXT,
  reason         TEXT,
  result         TEXT               NOT NULL,
  created_at     TIMESTAMPTZ        NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS platform_audit_created_idx
  ON platform_audit_log (created_at DESC);
COMMENT ON TABLE platform_audit_log IS
  'Append-only platform audit trail. No secrets, tokens or credentials stored.';

-- ---------------------------------------------------------------------------
-- 5. RBAC permission matrix (least privilege). OWNER > ADMIN > SUPPORT > VIEWER.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gcos_platform_role_permissions(p_role platform_role_name)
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

-- Resolve a platform session by token_hash. SECURITY DEFINER so gcos_app cannot
-- read platform_session/platform_role directly. Returns no row on invalid input.
CREATE OR REPLACE FUNCTION gcos_platform_resolve_session(p_token_hash TEXT)
RETURNS TABLE(user_id CHAR(26), role TEXT, email TEXT, display_name TEXT, permissions TEXT[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v RECORD;
BEGIN
  IF p_token_hash IS NULL OR length(p_token_hash) <> 64 THEN
    RETURN;
  END IF;
  SELECT s.user_id, pr.role, u.email, pr.display_name INTO v
    FROM platform_session s
    JOIN platform_role pr ON pr.user_id = s.user_id AND pr.revoked_at IS NULL
    JOIN app_user u ON u.id = s.user_id AND u.deleted_at IS NULL
   WHERE s.token_hash = p_token_hash
     AND s.revoked_at IS NULL
     AND s.expires_at > now()
   LIMIT 1;
  IF v IS NULL THEN
    RETURN;
  END IF;
  user_id := v.user_id;
  role := v.role::text;
  email := v.email;
  display_name := COALESCE(v.display_name, v.email);
  permissions := gcos_platform_role_permissions(v.role);
  RETURN NEXT;
END;
$$;

-- Central guard used by every data function. Returns actor user_id or RAISEs.
CREATE OR REPLACE FUNCTION gcos_platform_require(p_token_hash TEXT, p_permission TEXT)
RETURNS CHAR(26)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v RECORD;
BEGIN
  SELECT s.user_id, pr.role INTO v
    FROM platform_session s
    JOIN platform_role pr ON pr.user_id = s.user_id AND pr.revoked_at IS NULL
   WHERE s.token_hash = p_token_hash
     AND s.revoked_at IS NULL
     AND s.expires_at > now()
   LIMIT 1;
  IF v IS NULL THEN
    RAISE EXCEPTION 'PLATFORM_UNAUTHENTICATED' USING ERRCODE = '42501';
  END IF;
  IF NOT (p_permission = ANY(gcos_platform_role_permissions(v.role))) THEN
    RAISE EXCEPTION 'PLATFORM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  RETURN v.user_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- 6. Read functions — cross-tenant, SECURITY DEFINER, permission-gated.
--    All return jsonb with WHITELISTED columns only (no hashes/passwords/keys).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gcos_platform_dashboard(p_token_hash TEXT)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v jsonb;
BEGIN
  PERFORM gcos_platform_require(p_token_hash, 'platform:dashboard:read');
  SELECT jsonb_build_object(
    'merchant_total',     (SELECT count(*) FROM tenant WHERE deleted_at IS NULL),
    'merchant_active',    (SELECT count(*) FROM tenant WHERE deleted_at IS NULL AND status = 'active'),
    'merchant_suspended', (SELECT count(*) FROM tenant WHERE deleted_at IS NULL AND status = 'suspended'),
    'store_total',        (SELECT count(*) FROM store WHERE deleted_at IS NULL),
    'product_published',  (SELECT count(*) FROM product WHERE status = 'active'),
    'order_total',        (SELECT count(*) FROM customer_order),
    'order_mock_paid',    (SELECT count(*) FROM customer_order WHERE status = 'paid' AND is_mock_payment),
    'payment_mode',       'MOCK_PAYMENT',
    'payment_notice',     'All transactions are simulated Mock Payments. This is NOT real platform revenue.',
    'recent_merchants', (
      SELECT COALESCE(jsonb_agg(x ORDER BY x.created_at DESC), '[]'::jsonb) FROM (
        SELECT t.id, t.name, t.status, t.created_at
          FROM tenant t WHERE t.deleted_at IS NULL ORDER BY t.created_at DESC LIMIT 5
      ) x),
    'recent_orders', (
      SELECT COALESCE(jsonb_agg(x ORDER BY x.created_at DESC), '[]'::jsonb) FROM (
        SELECT o.order_no, o.status, o.product_name_snapshot, o.amount_minor,
               o.pricing_currency, o.created_at
          FROM customer_order o ORDER BY o.created_at DESC LIMIT 5
      ) x)
  ) INTO v;
  RETURN v;
END;
$$;

CREATE OR REPLACE FUNCTION gcos_platform_merchants(p_token_hash TEXT, p_search TEXT DEFAULT '')
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v jsonb;
  q TEXT := COALESCE(p_search, '');
BEGIN
  PERFORM gcos_platform_require(p_token_hash, 'platform:merchant:read');
  SELECT COALESCE(jsonb_agg(x ORDER BY x.created_at DESC), '[]'::jsonb) INTO v FROM (
    SELECT t.id, t.name, t.status, t.created_at,
           mp.display_name, mp.contact_email,
           (SELECT count(*) FROM membership m WHERE m.tenant_id = t.id) AS user_count,
           (SELECT count(*) FROM store s WHERE s.tenant_id = t.id AND s.deleted_at IS NULL) AS store_count,
           (SELECT count(*) FROM product p WHERE p.tenant_id = t.id) AS product_count,
           (SELECT count(*) FROM customer_order o WHERE o.tenant_id = t.id) AS order_count
      FROM tenant t
      LEFT JOIN merchant_profile mp ON mp.tenant_id = t.id
     WHERE t.deleted_at IS NULL
       AND (q = '' OR t.name ILIKE '%' || q || '%'
                  OR COALESCE(mp.contact_email,'') ILIKE '%' || q || '%'
                  OR t.id::text ILIKE '%' || q || '%')
     LIMIT 200
  ) x;
  RETURN v;
END;
$$;

CREATE OR REPLACE FUNCTION gcos_platform_merchant_detail(p_token_hash TEXT, p_tenant_id CHAR(26))
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v jsonb;
BEGIN
  PERFORM gcos_platform_require(p_token_hash, 'platform:merchant:read');
  SELECT jsonb_build_object(
    'merchant', (
      SELECT jsonb_build_object('id', t.id, 'name', t.name, 'status', t.status,
                                'created_at', t.created_at,
                                'display_name', mp.display_name,
                                'contact_email', mp.contact_email)
        FROM tenant t LEFT JOIN merchant_profile mp ON mp.tenant_id = t.id
       WHERE t.id = p_tenant_id AND t.deleted_at IS NULL),
    'users', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('user_id', m.user_id, 'role', m.role::text,
                                                   'email', u.email)), '[]'::jsonb)
        FROM membership m JOIN app_user u ON u.id = m.user_id
       WHERE m.tenant_id = p_tenant_id),
    'stores', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'slug', s.slug,
                                                   'is_public', s.is_public, 'status',
                                                   CASE WHEN s.deleted_at IS NULL THEN 'active' ELSE 'deleted' END)), '[]'::jsonb)
        FROM store s WHERE s.tenant_id = p_tenant_id),
    'products', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'status', p.status,
                                                   'amount_minor', p.amount_minor,
                                                   'pricing_currency', p.pricing_currency)), '[]'::jsonb)
        FROM product p WHERE p.tenant_id = p_tenant_id),
    'orders', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('order_no', o.order_no, 'status', o.status,
                                                   'buyer_email', o.buyer_email,
                                                   'amount_minor', o.amount_minor,
                                                   'pricing_currency', o.pricing_currency,
                                                   'is_mock_payment', o.is_mock_payment,
                                                   'created_at', o.created_at)), '[]'::jsonb)
        FROM customer_order o WHERE o.tenant_id = p_tenant_id)
  ) INTO v;
  RETURN v;
END;
$$;

CREATE OR REPLACE FUNCTION gcos_platform_stores(p_token_hash TEXT)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v jsonb;
BEGIN
  PERFORM gcos_platform_require(p_token_hash, 'platform:store:read');
  SELECT COALESCE(jsonb_agg(x ORDER BY x.created_at DESC), '[]'::jsonb) INTO v FROM (
    SELECT s.id, s.tenant_id, t.name AS merchant_name, s.name, s.slug, s.is_public,
           CASE WHEN s.deleted_at IS NULL THEN 'active' ELSE 'deleted' END AS status,
           s.created_at,
           (SELECT count(*) FROM product p WHERE p.store_id = s.id) AS product_count
      FROM store s JOIN tenant t ON t.id = s.tenant_id
     LIMIT 300
  ) x;
  RETURN v;
END;
$$;

CREATE OR REPLACE FUNCTION gcos_platform_products(p_token_hash TEXT)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v jsonb;
BEGIN
  PERFORM gcos_platform_require(p_token_hash, 'platform:product:read');
  SELECT COALESCE(jsonb_agg(x ORDER BY x.created_at DESC), '[]'::jsonb) INTO v FROM (
    SELECT p.id, p.tenant_id, t.name AS merchant_name, p.store_id, s.name AS store_name,
           p.name, p.category, p.status, p.amount_minor, p.pricing_currency,
           (p.digital_file_id IS NOT NULL) AS has_digital, p.created_at
      FROM product p
      JOIN tenant t ON t.id = p.tenant_id
      LEFT JOIN store s ON s.id = p.store_id AND s.tenant_id = p.tenant_id
     LIMIT 400
  ) x;
  RETURN v;
END;
$$;

CREATE OR REPLACE FUNCTION gcos_platform_orders(p_token_hash TEXT, p_status TEXT DEFAULT '')
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v jsonb;
  q TEXT := COALESCE(p_status, '');
BEGIN
  PERFORM gcos_platform_require(p_token_hash, 'platform:order:read');
  SELECT COALESCE(jsonb_agg(x ORDER BY x.created_at DESC), '[]'::jsonb) INTO v FROM (
    SELECT o.order_no, o.tenant_id, t.name AS merchant_name, o.store_id, o.product_id,
           o.product_name_snapshot AS product_name, o.buyer_email, o.status,
           o.is_mock_payment, o.amount_minor, o.pricing_currency,
           (SELECT count(*) FROM delivery_entitlement e
             WHERE e.order_id = o.id AND e.tenant_id = o.tenant_id AND e.status = 'active') AS entitlement_active,
           o.created_at
      FROM customer_order o JOIN tenant t ON t.id = o.tenant_id
     WHERE q = '' OR o.status = q
     LIMIT 400
  ) x;
  RETURN v;
END;
$$;

-- ---------------------------------------------------------------------------
-- 7. Merchant status change — the ONLY platform write, always audited.
--    Pausing semantics are enforced in the app layer (login/goods/orders/store
--    access blocked; paid-buyer download stays valid). This function only
--    flips tenant.status and records who/why/result.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gcos_platform_set_tenant_status(
  p_token_hash TEXT, p_tenant_id CHAR(26), p_new_status TEXT, p_reason TEXT)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_actor   CHAR(26);
  v_role    platform_role_name;
  v_old     tenant_status;
  v_audit_id CHAR(26);
BEGIN
  v_actor := gcos_platform_require(p_token_hash, 'platform:merchant:suspend');
  IF p_new_status NOT IN ('active', 'suspended') THEN
    RAISE EXCEPTION 'PLATFORM_INVALID_STATUS' USING ERRCODE = '22023';
  END IF;
  IF p_reason IS NULL OR length(trim(p_reason)) < 3 THEN
    RAISE EXCEPTION 'PLATFORM_REASON_REQUIRED' USING ERRCODE = '22023';
  END IF;

  SELECT status INTO v_old FROM tenant WHERE id = p_tenant_id AND deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PLATFORM_TENANT_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  SELECT role INTO v_role FROM platform_role WHERE user_id = v_actor;

  UPDATE tenant SET status = p_new_status::tenant_status WHERE id = p_tenant_id;

  v_audit_id := substr(md5(random()::text || clock_timestamp()::text), 1, 26);
  INSERT INTO platform_audit_log
    (id, actor_user_id, actor_role, action_type, target_type, target_id, reason, result, created_at)
  VALUES
    (v_audit_id, v_actor, v_role, 'MERCHANT_STATUS_CHANGE', 'tenant', p_tenant_id,
     p_reason,
     jsonb_build_object('from', v_old::text, 'to', p_new_status)::text,
     now());

  RETURN jsonb_build_object(
    'tenant_id', p_tenant_id, 'from', v_old::text, 'to', p_new_status,
    'audit_id', v_audit_id);
END;
$$;

-- ---------------------------------------------------------------------------
-- 8. Audit read — permission gated (OWNER / ADMIN only). Append-only source.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gcos_platform_audit_list(p_token_hash TEXT, p_limit INT DEFAULT 100)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v jsonb;
  n INT := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
BEGIN
  PERFORM gcos_platform_require(p_token_hash, 'platform:audit:read');
  SELECT COALESCE(jsonb_agg(x ORDER BY x.created_at DESC), '[]'::jsonb) INTO v FROM (
    SELECT a.id, a.actor_user_id, a.actor_role::text AS actor_role, a.action_type,
           a.target_type, a.target_id, a.reason, a.result, a.created_at
      FROM platform_audit_log a ORDER BY a.created_at DESC LIMIT n
  ) x;
  RETURN v;
END;
$$;

-- ---------------------------------------------------------------------------
-- 8b. Public-path helper: is a tenant active? SECURITY DEFINER so the buyer
--     storefront / order paths (which have no tenant context) can check the
--     authoritative tenant.status without relaxing RLS on the tenant table.
--     Used to enforce "suspended merchants cannot be visited / ordered from".
--     The paid-buyer DOWNLOAD path deliberately does NOT call this function.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gcos_tenant_is_active(p_tenant_id CHAR(26))
RETURNS BOOLEAN
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM tenant t
     WHERE t.id = p_tenant_id AND t.status = 'active' AND t.deleted_at IS NULL
  );
$$;

-- ---------------------------------------------------------------------------
-- 9. Login helper: resolve an active platform role by user_id (SECURITY
--    DEFINER). Used AFTER password verification on app_user (which gcos_app
--    can read directly). Returns NULL when the merchant has no platform role.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gcos_platform_role_for_user(p_user_id CHAR(26))
RETURNS TABLE(role TEXT, display_name TEXT, permissions TEXT[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v RECORD;
BEGIN
  SELECT pr.role, pr.display_name INTO v
    FROM platform_role pr
   WHERE pr.user_id = p_user_id AND pr.revoked_at IS NULL;
  IF v IS NULL THEN
    RETURN;
  END IF;
  role := v.role::text;
  display_name := COALESCE(v.display_name, '');
  permissions := gcos_platform_role_permissions(v.role);
  RETURN NEXT;
END;
$$;

-- Session lifecycle helpers (SECURITY DEFINER; no direct table grants).
CREATE OR REPLACE FUNCTION gcos_platform_create_session(
  p_session_id CHAR(26), p_user_id CHAR(26), p_token_hash CHAR(64), p_expires_at TIMESTAMPTZ)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO platform_session (id, user_id, token_hash, expires_at)
  VALUES (p_session_id, p_user_id, p_token_hash, p_expires_at);
END;
$$;

CREATE OR REPLACE FUNCTION gcos_platform_revoke_session(p_token_hash CHAR(64))
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE platform_session SET revoked_at = now()
   WHERE token_hash = p_token_hash AND revoked_at IS NULL;
END;
$$;

-- ---------------------------------------------------------------------------
-- 10. Privileges: EXECUTE only on the safe function surface, never base tables.
--     Revoke PUBLIC then grant the single runtime role (defense in depth).
-- ---------------------------------------------------------------------------
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND (p.proname LIKE 'gcos_platform_%' OR p.proname = 'gcos_tenant_is_active')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', r.sig);
  END LOOP;
END $$;

GRANT EXECUTE ON FUNCTION gcos_tenant_is_active(CHAR(26)) TO gcos_app;
GRANT EXECUTE ON FUNCTION gcos_platform_role_permissions(platform_role_name) TO gcos_app;
GRANT EXECUTE ON FUNCTION gcos_platform_role_for_user(CHAR(26)) TO gcos_app;
GRANT EXECUTE ON FUNCTION gcos_platform_resolve_session(TEXT) TO gcos_app;
GRANT EXECUTE ON FUNCTION gcos_platform_require(TEXT, TEXT) TO gcos_app;
GRANT EXECUTE ON FUNCTION gcos_platform_dashboard(TEXT) TO gcos_app;
GRANT EXECUTE ON FUNCTION gcos_platform_merchants(TEXT, TEXT) TO gcos_app;
GRANT EXECUTE ON FUNCTION gcos_platform_merchant_detail(TEXT, CHAR(26)) TO gcos_app;
GRANT EXECUTE ON FUNCTION gcos_platform_stores(TEXT) TO gcos_app;
GRANT EXECUTE ON FUNCTION gcos_platform_products(TEXT) TO gcos_app;
GRANT EXECUTE ON FUNCTION gcos_platform_orders(TEXT, TEXT) TO gcos_app;
GRANT EXECUTE ON FUNCTION gcos_platform_set_tenant_status(TEXT, CHAR(26), TEXT, TEXT) TO gcos_app;
GRANT EXECUTE ON FUNCTION gcos_platform_audit_list(TEXT, INT) TO gcos_app;
GRANT EXECUTE ON FUNCTION gcos_platform_create_session(CHAR(26), CHAR(26), CHAR(64), TIMESTAMPTZ) TO gcos_app;
GRANT EXECUTE ON FUNCTION gcos_platform_revoke_session(CHAR(64)) TO gcos_app;
GRANT USAGE ON TYPE platform_role_name TO gcos_app;

COMMIT;
