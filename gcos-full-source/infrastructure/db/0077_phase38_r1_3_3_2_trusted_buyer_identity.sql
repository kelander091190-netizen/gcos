-- GCOS Phase38 R1.3.3.2 - trusted buyer identity + service tenant read (Up).
--
-- Fixes the R1.3.3.1 BLOCKER: buyer-owned rows (tenant_id IS NULL) still used
-- the raw caller-writable GUC `app.user_id` as buyer identity. An ordinary
-- gcos_app could set that GUC to another buyer and read ops_dispute rows.
--
-- This migration does NOT modify frozen 0072-0076 files. It replaces function
-- bodies and RLS policy expressions only, using dedicated NOLOGIN owners.
--
-- Buyer token:  v1|<buyer_ref>|<purpose>|<expiry_ms>|<nonce>.<hex_hmac_sha256>
-- HMAC key:     32-byte secret installed from psql variable
--               :'buyer_assertion_secret' (hex). The same value is supplied to
--               the trusted application tier via GCOS_BUYER_ASSERTION_SECRET.
-- Transport:    app.buyer_ref + app.buyer_assertion (both USERSET, untrusted
--               until the SECURITY DEFINER verifier accepts the HMAC).
--
-- Service tenant read: a valid tenant assertion with an EMPTY user is accepted
-- by gcos_trusted_tenant_id() as a server-issued, tenant-scoped service read.
-- It is NOT a merchant identity: gcos_trusted_user_id() still returns NULL, so
-- user-scoped operations stay fail-closed. A user-bound assertion for a user who
-- is not a member of the tenant is still rejected (SEC-014 remains closed).
--
-- Scope: ISOLATED PG16 scratch databases only. NOT a production migration,
-- NOT registered in the authoritative frozen ledger. Paired with a Down file.

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. Preconditions - fail closed.
-- ---------------------------------------------------------------------------
DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_app') THEN
    RAISE EXCEPTION 'R1_3_3_2_0077_PRECONDITION_FAILED: gcos_app missing' USING ERRCODE = '55000';
  END IF;
  IF to_regprocedure('public.gcos_tenant_assert_valid(TEXT,CHARACTER,TEXT)') IS NULL THEN
    RAISE EXCEPTION 'R1_3_3_2_0077_PRECONDITION_FAILED: apply 0075 first' USING ERRCODE = '55000';
  END IF;
  IF to_regprocedure('public.gcos_trusted_tenant_id()') IS NULL THEN
    RAISE EXCEPTION 'R1_3_3_2_0077_PRECONDITION_FAILED: apply 0076 first' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pgcrypto') THEN
    RAISE EXCEPTION 'R1_3_3_2_0077_PRECONDITION_FAILED: pgcrypto unavailable' USING ERRCODE = '55000';
  END IF;
END
$pre$;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Dedicated non-privileged owner.
-- ---------------------------------------------------------------------------
DO $role$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_buyer_assert_owner') THEN
    CREATE ROLE gcos_buyer_assert_owner NOLOGIN NOSUPERUSER NOBYPASSRLS
      NOCREATEDB NOCREATEROLE NOREPLICATION;
  ELSE
    ALTER ROLE gcos_buyer_assert_owner NOLOGIN NOSUPERUSER NOBYPASSRLS
      NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
END
$role$;
GRANT USAGE ON SCHEMA public TO gcos_buyer_assert_owner;

-- ---------------------------------------------------------------------------
-- 2. Server-side HMAC secret. No application role can read it.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.gcos_buyer_assert_secret (
  singleton BOOLEAN PRIMARY KEY DEFAULT true CHECK (singleton),
  secret    BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
REVOKE ALL ON TABLE public.gcos_buyer_assert_secret
  FROM PUBLIC, gcos_app, gcos_platform_app, gcos_test_app;
ALTER TABLE public.gcos_buyer_assert_secret OWNER TO gcos_buyer_assert_owner;

INSERT INTO public.gcos_buyer_assert_secret(singleton, secret)
SELECT true, decode(:'buyer_assertion_secret', 'hex')
WHERE NOT EXISTS (SELECT 1 FROM public.gcos_buyer_assert_secret);

-- ---------------------------------------------------------------------------
-- 3. SECURITY DEFINER verifier.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_buyer_assert_valid(
  p_assertion TEXT,
  p_buyer_ref TEXT,
  p_purpose   TEXT DEFAULT 'ops'
) RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
DECLARE
  v_dot      INTEGER;
  v_payload  TEXT;
  v_sig      TEXT;
  v_expected TEXT;
  v_parts    TEXT[];
  v_version  TEXT;
  v_buyer    TEXT;
  v_purpose  TEXT;
  v_expiry   TEXT;
  v_nonce    TEXT;
  v_secret   BYTEA;
  v_diff     INTEGER := 0;
  v_i        INTEGER;
  v_len_a    INTEGER;
  v_len_b    INTEGER;
BEGIN
  IF p_assertion IS NULL OR length(p_assertion) < 40 OR length(p_assertion) > 4096 THEN
    RETURN false;
  END IF;
  v_dot := strpos(p_assertion, '.');
  IF v_dot < 10 OR v_dot >= length(p_assertion) THEN
    RETURN false;
  END IF;
  v_payload := substr(p_assertion, 1, v_dot - 1);
  v_sig     := substr(p_assertion, v_dot + 1);

  v_parts := string_to_array(v_payload, '|');
  IF array_length(v_parts, 1) IS DISTINCT FROM 5 THEN
    RETURN false;
  END IF;
  v_version := v_parts[1];
  v_buyer   := v_parts[2];
  v_purpose := v_parts[3];
  v_expiry  := v_parts[4];
  v_nonce   := v_parts[5];

  IF v_version <> 'v1' THEN RETURN false; END IF;
  IF v_buyer IS NULL OR v_buyer !~* '^guest_[0-9A-HJKMNP-TV-Z]{26}$' THEN
    RETURN false;
  END IF;
  IF p_buyer_ref IS NULL OR v_buyer IS DISTINCT FROM p_buyer_ref THEN
    RETURN false;
  END IF;
  IF p_purpose IS NULL OR v_purpose IS DISTINCT FROM p_purpose THEN
    RETURN false;
  END IF;
  IF v_expiry IS NULL OR v_expiry !~ '^[0-9]{13}$' THEN RETURN false; END IF;
  IF v_nonce IS NULL OR length(v_nonce) < 8 THEN RETURN false; END IF;
  IF v_expiry::BIGINT <= (extract(epoch FROM now())::BIGINT * 1000) THEN
    RETURN false;
  END IF;

  SELECT s.secret INTO v_secret FROM public.gcos_buyer_assert_secret s WHERE s.singleton;
  IF v_secret IS NULL OR octet_length(v_secret) <> 32 THEN RETURN false; END IF;
  v_expected := encode(hmac(v_payload::bytea, v_secret, 'sha256'), 'hex');

  v_len_a := length(v_expected);
  v_len_b := length(v_sig);
  v_diff := v_len_a # v_len_b;
  FOR v_i IN 1..greatest(v_len_a, v_len_b) LOOP
    v_diff := v_diff # (ascii(substr(v_expected, v_i, 1)) # ascii(substr(v_sig, v_i, 1)));
  END LOOP;
  IF v_diff <> 0 THEN RETURN false; END IF;
  RETURN true;
END
$fn$;
ALTER FUNCTION public.gcos_buyer_assert_valid(TEXT, TEXT, TEXT)
  OWNER TO gcos_buyer_assert_owner;
REVOKE ALL ON FUNCTION public.gcos_buyer_assert_valid(TEXT, TEXT, TEXT)
  FROM PUBLIC, gcos_app, gcos_platform_app, gcos_test_app;
GRANT EXECUTE ON FUNCTION public.gcos_buyer_assert_valid(TEXT, TEXT, TEXT)
  TO gcos_buyer_assert_owner;

-- ---------------------------------------------------------------------------
-- 4. Trusted buyer id. gcos_app requires a valid signed assertion; privileged
--    non-impersonatable roles keep the raw transport for platform/worker paths.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_trusted_buyer_id()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
DECLARE
  v_buyer TEXT := NULLIF(current_setting('app.buyer_ref', true), '');
  v_assertion TEXT := NULLIF(current_setting('app.buyer_assertion', true), '');
BEGIN
  IF v_buyer IS NULL OR v_buyer !~* '^guest_[0-9A-HJKMNP-TV-Z]{26}$' THEN
    RETURN NULL;
  END IF;
  IF session_user = 'gcos_app'::name THEN
    IF public.gcos_buyer_assert_valid(v_assertion, v_buyer, 'ops') THEN
      RETURN v_buyer;
    END IF;
    RETURN NULL;
  ELSIF session_user IN (
    'gcos_platform_app'::name, 'migadmin'::name,
    'gcos_buyer_assert_owner'::name, 'gcos_tenant_assert_owner'::name,
    'gcos_tenant_ctx_owner'::name, 'gcos_quota_definer_owner'::name
  ) THEN
    RETURN v_buyer;
  END IF;
  RETURN NULL;
END
$fn$;
ALTER FUNCTION public.gcos_trusted_buyer_id() OWNER TO gcos_buyer_assert_owner;
REVOKE ALL ON FUNCTION public.gcos_trusted_buyer_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_trusted_buyer_id()
  TO gcos_app, gcos_platform_app, gcos_buyer_assert_owner, gcos_tenant_assert_owner;

-- ---------------------------------------------------------------------------
-- 4b. Trusted platform actor. Raw platform GUCs are transports only: an
--     ordinary gcos_app can set them, so it must never gain the platform
--     branch. Privileged roles are not impersonatable by a merchant.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_trusted_platform_actor_id()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
DECLARE
  v_scope TEXT := NULLIF(current_setting('app.platform_ops_scope', true), '');
  v_actor TEXT := NULLIF(current_setting('app.platform_actor_id', true), '');
BEGIN
  IF v_scope IS DISTINCT FROM '1' OR v_actor IS NULL THEN RETURN NULL; END IF;
  IF session_user IN (
    'gcos_platform_app'::name, 'migadmin'::name,
    'gcos_platform_definer_rls'::name, 'gcos_quota_definer_owner'::name,
    'gcos_tenant_assert_owner'::name, 'gcos_tenant_ctx_owner'::name,
    'gcos_buyer_assert_owner'::name
  ) THEN
    RETURN v_actor;
  END IF;
  RETURN NULL;
END
$fn$;
ALTER FUNCTION public.gcos_trusted_platform_actor_id() OWNER TO gcos_tenant_assert_owner;
REVOKE ALL ON FUNCTION public.gcos_trusted_platform_actor_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_trusted_platform_actor_id()
  TO gcos_app, gcos_platform_app, gcos_tenant_assert_owner, gcos_buyer_assert_owner;

-- ---------------------------------------------------------------------------
-- 5. Service-scoped tenant read. Keeps SEC-014 closed for user-bound tokens.
-- ---------------------------------------------------------------------------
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
      -- Server-issued tenant-only assertion: tenant-scoped SERVICE read, not a
      -- merchant identity. gcos_trusted_user_id() stays NULL for this path.
      IF v_user IS NULL THEN
        RETURN v_tenant::CHAR(26);
      END IF;
      IF public.gcos_r1_3_3_membership_ok(v_tenant::CHAR(26), v_user) THEN
        RETURN v_tenant::CHAR(26);
      END IF;
    END IF;
    RETURN NULL;
  ELSIF session_user IN (
    'gcos_platform_app'::name, 'migadmin'::name,
    'gcos_quota_definer_owner'::name, 'gcos_tenant_assert_owner'::name,
    'gcos_tenant_ctx_owner'::name, 'gcos_buyer_assert_owner'::name
  ) THEN
    RETURN v_tenant::CHAR(26);
  END IF;
  RETURN NULL;
END
$fn$;
ALTER FUNCTION public.gcos_trusted_tenant_id() OWNER TO gcos_tenant_assert_owner;
REVOKE ALL ON FUNCTION public.gcos_trusted_tenant_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_trusted_tenant_id()
  TO gcos_app, gcos_platform_app, gcos_tenant_assert_owner, gcos_quota_definer_owner,
     gcos_buyer_assert_owner;

-- ---------------------------------------------------------------------------
-- 6. Buyer RLS policies: replace raw app.user_id with trusted buyer identity.
--    Merchant and platform branches are preserved verbatim.
-- ---------------------------------------------------------------------------
ALTER TABLE public.ops_dispute ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ops_dispute FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ops_dispute_tenant_platform_isolation ON public.ops_dispute;
CREATE POLICY ops_dispute_tenant_platform_isolation ON public.ops_dispute
  USING (
    (tenant_id IS NOT NULL AND tenant_id = public.gcos_tenant_id())
    OR
    (tenant_id IS NULL
     AND NULLIF(current_setting('app.tenant_id', true), '') IS NULL
     AND public.gcos_trusted_buyer_id() IS NOT NULL
     AND buyer_ref = public.gcos_trusted_buyer_id())
    OR
    (public.gcos_trusted_platform_actor_id() IS NOT NULL)
  )
  WITH CHECK (
    (tenant_id IS NOT NULL AND tenant_id = public.gcos_tenant_id())
    OR
    (tenant_id IS NULL
     AND NULLIF(current_setting('app.tenant_id', true), '') IS NULL
     AND public.gcos_trusted_buyer_id() IS NOT NULL
     AND buyer_ref = public.gcos_trusted_buyer_id())
    OR
    (public.gcos_trusted_platform_actor_id() IS NOT NULL)
  );

ALTER TABLE public.ops_dispute_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ops_dispute_evidence FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ops_dispute_evidence_parent_isolation ON public.ops_dispute_evidence;
CREATE POLICY ops_dispute_evidence_parent_isolation ON public.ops_dispute_evidence
  USING (
    EXISTS (
      SELECT 1 FROM public.ops_dispute d
       WHERE d.id = dispute_id
         AND (
           (d.tenant_id IS NOT NULL AND d.tenant_id = public.gcos_tenant_id())
           OR
           (d.tenant_id IS NULL
            AND NULLIF(current_setting('app.tenant_id', true), '') IS NULL
            AND public.gcos_trusted_buyer_id() IS NOT NULL
            AND d.buyer_ref = public.gcos_trusted_buyer_id())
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
           AND (
             (d.tenant_id IS NOT NULL AND d.tenant_id = public.gcos_tenant_id())
             OR
             (d.tenant_id IS NULL
              AND NULLIF(current_setting('app.tenant_id', true), '') IS NULL
              AND public.gcos_trusted_buyer_id() IS NOT NULL
              AND d.buyer_ref = public.gcos_trusted_buyer_id())
           )
      )
    )
    OR
    (
      author_scope IN ('PLATFORM', 'SYSTEM')
      AND public.gcos_trusted_platform_actor_id() IS NOT NULL
    )
  );

COMMENT ON FUNCTION public.gcos_trusted_buyer_id() IS
  'R1.3.3.2 trusted buyer identity: signed buyer assertion required for gcos_app; raw GUCs are transport only.';
COMMENT ON FUNCTION public.gcos_trusted_tenant_id() IS
  'R1.3.3.2 trusted tenant identity: user-bound tokens require membership; user-empty tokens are service-scoped tenant reads.';

COMMIT;
