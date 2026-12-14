-- GCOS MVP-05 S5 · 0020 guest_order_trust_anchor — order-side Guest Principal trust anchor
--
-- SQL FILE CREATION + STATIC REVIEW ONLY.
-- NOT EXECUTED. NO DATABASE CONNECTION. NO DATA MIGRATION. NO BACKFILL.
--
-- Basis: ORDER_GUEST_TRUST_ANCHOR_FINAL_DESIGN_REVISION §4/§5/§7
--        (DESIGN REVISION COMPLETE), founder-approved 方案 A;
--        FOUNDER_DECISIONS_FINAL.md D-7/D-8/D-13;
--        GCOS-MVP05-BUYER-CHECKOUT-CONTINUOUS-IMPLEMENTATION-001 freeze §2.
--
-- Frozen boundaries preserved:
--   * 0006 / 0013 / 0014 / 0015 original files UNCHANGED. The customer_order
--     unique index below is a NEW object, not an edit to 0006.
--   * finalize 10-arg signature + CONSUME/HISTORY_READ whitelist UNCHANGED.
--   * This migration MUST run AFTER 0015 (new DEFINER functions would make
--     0015's 27-count fail if re-run afterwards — expected fail-closed).
--   * New baseline DEF-30 / EXEC-24 / TEST-0 is a SEPARATE acceptance script
--     (postgres_security_acceptance_def30.sql); this file does not weaken 0015.
--   * RLS DISABLED on the anchor table (precise-key trust domain, like
--     quote_access/order_access): access only via 3 controlled DEFINER funcs.
--     gcos_app gets NO direct table DML. No hard delete (D-13).
--   * Historical orders are NOT backfilled. No client buyer_ref is trusted.
--   * Immutable trigger is SECURITY INVOKER (prosecdef=false) so it does not
--     enter the DEFINER count (would otherwise be 31, not 30).
--
-- Idempotency: CREATE IF NOT EXISTS; catalog-guarded constraints/trigger;
-- functions CREATE OR REPLACE with explicit owner/ACL/search_path re-asserted.

BEGIN;

-- ---------------------------------------------------------------------------
-- 0a. Prerequisite: pgcrypto supplies digest(...,'sha256') used by the
--     create() function to derive anchor_digest (design §4.5). gen_random_bytes
--     is core since PG 13 and needs no extension. Creating an extension is a
--     DBA-level action: this statement is part of the SEPARATE execution
--     authorization for 0020 and must be reviewed before any Up is authorized.
-- ---------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- 0. New unique target for the composite FK (design §4.2). New object only;
--    does not modify 0006_orders_delivery.sql.
-- ---------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS customer_order_id_no_tenant_uq
  ON public.customer_order (id, order_no, tenant_id);

-- ---------------------------------------------------------------------------
-- 1. Anchor table (design §4.3). RLS is intentionally DISABLED: the table is a
--    precise-key trust domain reached only through SECURITY DEFINER functions.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.guest_order_trust_anchor (
  id                  CHAR(26)     NOT NULL,
  order_id            CHAR(26)     NOT NULL,
  order_no            TEXT         NOT NULL,
  tenant_id           CHAR(26)     NOT NULL,
  buyer_ref           TEXT         NOT NULL,
  created_app_user_id CHAR(26)     NULL,
  email_digest        CHAR(64)     NOT NULL,
  email_verified      BOOLEAN      NOT NULL DEFAULT FALSE,
  source_channel      TEXT         NOT NULL,
  quote_id            CHAR(26)     NULL,
  checkout_attempt_id CHAR(26)     NULL,
  anchor_digest       CHAR(64)     NOT NULL,
  anchor_state        TEXT         NOT NULL DEFAULT 'ACTIVE',
  revocation_reason   TEXT         NULL,
  created_at          TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ  NOT NULL DEFAULT now(),
  revoked_at          TIMESTAMPTZ  NULL,

  CONSTRAINT guest_order_trust_anchor_pkey PRIMARY KEY (id),
  CONSTRAINT guest_order_trust_anchor_ref_chk
    CHECK (buyer_ref ~ '^guest_[0-9A-HJKMNP-TV-Z]{26}$'),
  CONSTRAINT guest_order_trust_anchor_email_digest_chk
    CHECK (email_digest ~ '^[0-9a-f]{64}$'),
  CONSTRAINT guest_order_trust_anchor_digest_chk
    CHECK (anchor_digest ~ '^[0-9a-f]{64}$'),
  CONSTRAINT guest_order_trust_anchor_order_no_chk
    CHECK (order_no ~ '^GC-[0-9]{8}-[A-Z0-9]{8}$'),
  CONSTRAINT guest_order_trust_anchor_state_chk
    CHECK (anchor_state IN ('ACTIVE','REVOKED')),
  CONSTRAINT guest_order_trust_anchor_lifecycle_chk CHECK (
    (anchor_state = 'ACTIVE' AND revoked_at IS NULL AND revocation_reason IS NULL)
    OR
    (anchor_state = 'REVOKED' AND revoked_at IS NOT NULL AND revocation_reason IS NOT NULL)
  ),
  CONSTRAINT guest_order_trust_anchor_source_chk CHECK (
    (source_channel = 'QUOTE_CHECKOUT'     AND quote_id IS NOT NULL)
    OR
    (source_channel = 'PUBLIC_BUYER_ORDER' AND quote_id IS NULL)
  ),
  CONSTRAINT guest_order_trust_anchor_order_uq
    UNIQUE (order_id, order_no, tenant_id),
  CONSTRAINT guest_order_trust_anchor_order_no_uq UNIQUE (order_no),
  CONSTRAINT guest_order_trust_anchor_order_triple_fk
    FOREIGN KEY (order_id, order_no, tenant_id)
      REFERENCES public.customer_order(id, order_no, tenant_id)
      MATCH FULL ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT guest_order_trust_anchor_tenant_fk
    FOREIGN KEY (tenant_id) REFERENCES public.tenant(id),
  CONSTRAINT guest_order_trust_anchor_app_user_fk
    FOREIGN KEY (created_app_user_id) REFERENCES public.app_user(id)
);

CREATE INDEX IF NOT EXISTS guest_order_trust_anchor_buyer_idx
  ON public.guest_order_trust_anchor (buyer_ref, anchor_state, created_at DESC);
CREATE INDEX IF NOT EXISTS guest_order_trust_anchor_order_idx
  ON public.guest_order_trust_anchor (tenant_id, order_no);

-- RLS DISABLED (precise-key trust domain). Assert it is not accidentally on.
ALTER TABLE public.guest_order_trust_anchor DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.guest_order_trust_anchor NO FORCE ROW LEVEL SECURITY;

-- SECURITY DEFINER functions below are owned by gcos_s1_owner. The table must
-- share that owner regardless of which authorized migration role executed the
-- DDL; otherwise function-internal SELECT/INSERT fails with 42501 at runtime.
ALTER TABLE public.guest_order_trust_anchor OWNER TO gcos_s1_owner;

COMMENT ON TABLE public.guest_order_trust_anchor IS
  'MVP-05 S5 order-side immutable Guest Principal trust anchor. Precise-key domain; no direct gcos_app DML; no hard delete.';

-- ---------------------------------------------------------------------------
-- 2. Immutable guard trigger (design §7.2). SECURITY INVOKER by default:
--    no SECURITY DEFINER attribute -> not counted in DEF-30. UPDATE is allowed
--    ONLY for ACTIVE -> REVOKED touching revocation fields + updated_at;
--    DELETE always rejected.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_guest_order_trust_anchor_immutable_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $fn$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ANCHOR_IMMUTABLE_NO_DELETE' USING ERRCODE = '55000';
  END IF;
  -- UPDATE: only ACTIVE -> REVOKED lifecycle transition.
  IF TG_OP = 'UPDATE' THEN
    IF OLD.anchor_state = 'REVOKED' THEN
      -- Idempotent repeat REVOKE with identical row is allowed.
      IF NEW IS NOT DISTINCT FROM OLD THEN RETURN NEW; END IF;
      RAISE EXCEPTION 'ANCHOR_REVOKED_IMMUTABLE' USING ERRCODE = '55000';
    END IF;
    IF NOT (OLD.anchor_state = 'ACTIVE' AND NEW.anchor_state = 'REVOKED') THEN
      RAISE EXCEPTION 'ANCHOR_STATE_TRANSITION_INVALID' USING ERRCODE = '55000';
    END IF;
    -- All binding fields must be unchanged (NEW IS NOT DISTINCT FROM OLD).
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.order_id IS DISTINCT FROM OLD.order_id
       OR NEW.order_no IS DISTINCT FROM OLD.order_no
       OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
       OR NEW.buyer_ref IS DISTINCT FROM OLD.buyer_ref
       OR NEW.created_app_user_id IS DISTINCT FROM OLD.created_app_user_id
       OR NEW.email_digest IS DISTINCT FROM OLD.email_digest
       OR NEW.email_verified IS DISTINCT FROM OLD.email_verified
       OR NEW.source_channel IS DISTINCT FROM OLD.source_channel
       OR NEW.quote_id IS DISTINCT FROM OLD.quote_id
       OR NEW.checkout_attempt_id IS DISTINCT FROM OLD.checkout_attempt_id
       OR NEW.anchor_digest IS DISTINCT FROM OLD.anchor_digest
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'ANCHOR_BINDING_IMMUTABLE' USING ERRCODE = '55000';
    END IF;
    IF NEW.revoked_at IS NULL OR NEW.revocation_reason IS NULL THEN
      RAISE EXCEPTION 'ANCHOR_REVOCATION_AUDIT_REQUIRED' USING ERRCODE = '55000';
    END IF;
  END IF;
  RETURN NEW;
END
$fn$;

ALTER FUNCTION public.gcos_guest_order_trust_anchor_immutable_guard() OWNER TO gcos_s1_owner;
REVOKE ALL ON FUNCTION public.gcos_guest_order_trust_anchor_immutable_guard() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.gcos_guest_order_trust_anchor_immutable_guard() FROM gcos_test_app;
REVOKE ALL ON FUNCTION public.gcos_guest_order_trust_anchor_immutable_guard() FROM gcos_app;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'guest_order_trust_anchor_immutable'
      AND tgrelid = 'public.guest_order_trust_anchor'::regclass
  ) THEN
    CREATE TRIGGER guest_order_trust_anchor_immutable
      BEFORE UPDATE OR DELETE ON public.guest_order_trust_anchor
      FOR EACH ROW EXECUTE FUNCTION public.gcos_guest_order_trust_anchor_immutable_guard();
  END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- 3. DEFINER function 1/3: create (design §5.5 create).
--    Signature matches the application call (10 args) in
--    guest-order-trust-anchor.service.ts createInTransaction().
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_guest_order_trust_anchor_create(
  p_order_id            CHAR(26),
  p_order_no            TEXT,
  p_tenant_id           CHAR(26),
  p_buyer_ref           TEXT,
  p_created_app_user_id CHAR(26),
  p_email_digest        CHAR(64),
  p_email_verified      BOOLEAN,
  p_source_channel      TEXT,
  p_quote_id            CHAR(26),
  p_checkout_attempt_id CHAR(26)
)
RETURNS CHAR(26)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_anchor_id CHAR(26);
  v_digest    CHAR(64);
  v_existing  public.guest_order_trust_anchor%ROWTYPE;
BEGIN
  IF p_buyer_ref !~ '^guest_[0-9A-HJKMNP-TV-Z]{26}$' THEN
    RAISE EXCEPTION 'ANCHOR_BUYER_REF_INVALID' USING ERRCODE = '22023';
  END IF;
  IF p_order_no !~ '^GC-[0-9]{8}-[A-Z0-9]{8}$' THEN
    RAISE EXCEPTION 'ANCHOR_ORDER_NO_INVALID' USING ERRCODE = '22023';
  END IF;
  IF p_email_digest !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'ANCHOR_EMAIL_DIGEST_INVALID' USING ERRCODE = '22023';
  END IF;
  IF current_setting('app.tenant_id', true) IS DISTINCT FROM p_tenant_id THEN
    RAISE EXCEPTION 'ANCHOR_TENANT_CONTEXT_MISMATCH' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.customer_order o
     WHERE o.id = p_order_id AND o.order_no = p_order_no AND o.tenant_id = p_tenant_id
  ) THEN
    RAISE EXCEPTION 'ANCHOR_ORDER_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  IF p_created_app_user_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.app_user u WHERE u.id = p_created_app_user_id) THEN
    RAISE EXCEPTION 'ANCHOR_APP_USER_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  IF NOT (
    (p_source_channel = 'QUOTE_CHECKOUT'     AND p_quote_id IS NOT NULL)
    OR
    (p_source_channel = 'PUBLIC_BUYER_ORDER' AND p_quote_id IS NULL)
  ) THEN
    RAISE EXCEPTION 'ANCHOR_SOURCE_INVALID' USING ERRCODE = '22023';
  END IF;

  -- anchor_digest: fixed field order, explicit NULL, canonical JSON text.
  v_digest := encode(digest(
    json_build_array(
      p_order_id, p_order_no, p_tenant_id, p_buyer_ref, p_created_app_user_id,
      p_email_digest, p_email_verified, p_source_channel, p_quote_id,
      p_checkout_attempt_id
    )::text, 'sha256'), 'hex');

  SELECT * INTO v_existing
    FROM public.guest_order_trust_anchor a
   WHERE a.order_id = p_order_id AND a.order_no = p_order_no AND a.tenant_id = p_tenant_id;
  IF FOUND THEN
    IF v_existing.anchor_digest <> v_digest THEN
      RAISE EXCEPTION 'ANCHOR_DIGEST_CONFLICT' USING ERRCODE = '23505';
    END IF;
    RETURN v_existing.id; -- idempotent replay of identical binding
  END IF;

  v_anchor_id := upper(encode(gen_random_bytes(13), 'hex'))::CHAR(26);
  BEGIN
    INSERT INTO public.guest_order_trust_anchor (
      id, order_id, order_no, tenant_id, buyer_ref, created_app_user_id,
      email_digest, email_verified, source_channel, quote_id,
      checkout_attempt_id, anchor_digest, anchor_state)
    VALUES (
      v_anchor_id, p_order_id, p_order_no, p_tenant_id, p_buyer_ref,
      p_created_app_user_id, p_email_digest, p_email_verified, p_source_channel,
      p_quote_id, p_checkout_attempt_id, v_digest, 'ACTIVE');
  EXCEPTION WHEN unique_violation THEN
    -- Concurrent create: re-read and compare digest; never overwrite.
    SELECT * INTO v_existing
      FROM public.guest_order_trust_anchor a
     WHERE a.order_id = p_order_id AND a.order_no = p_order_no AND a.tenant_id = p_tenant_id;
    IF FOUND AND v_existing.anchor_digest = v_digest THEN
      RETURN v_existing.id;
    END IF;
    RAISE EXCEPTION 'ANCHOR_DIGEST_CONFLICT' USING ERRCODE = '23505';
  END;
  RETURN v_anchor_id;
END
$fn$;

ALTER FUNCTION public.gcos_guest_order_trust_anchor_create(
  CHAR(26), TEXT, CHAR(26), TEXT, CHAR(26), CHAR(64), BOOLEAN, TEXT, CHAR(26), CHAR(26)
) OWNER TO gcos_s1_owner;
REVOKE ALL ON FUNCTION public.gcos_guest_order_trust_anchor_create(
  CHAR(26), TEXT, CHAR(26), TEXT, CHAR(26), CHAR(64), BOOLEAN, TEXT, CHAR(26), CHAR(26)
) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.gcos_guest_order_trust_anchor_create(
  CHAR(26), TEXT, CHAR(26), TEXT, CHAR(26), CHAR(64), BOOLEAN, TEXT, CHAR(26), CHAR(26)
) FROM gcos_test_app;
GRANT EXECUTE ON FUNCTION public.gcos_guest_order_trust_anchor_create(
  CHAR(26), TEXT, CHAR(26), TEXT, CHAR(26), CHAR(64), BOOLEAN, TEXT, CHAR(26), CHAR(26)
) TO gcos_app;

-- ---------------------------------------------------------------------------
-- 4. DEFINER function 2/3: lookup (design §5.5 lookup).
--    Returns the columns consumed by GuestOrderTrustAnchorService.assertClaimable:
--    anchor_id, order_id, tenant_id, email_digest, anchor_state. Plaintext email
--    is NEVER returned (server claim service uses only the digest).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_guest_order_trust_anchor_lookup(
  p_buyer_ref TEXT,
  p_order_no  TEXT
)
RETURNS TABLE (
  anchor_id    CHAR(26),
  order_id     CHAR(26),
  tenant_id    CHAR(26),
  email_digest CHAR(64),
  anchor_state TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
BEGIN
  IF p_buyer_ref !~ '^guest_[0-9A-HJKMNP-TV-Z]{26}$'
     OR p_order_no !~ '^GC-[0-9]{8}-[A-Z0-9]{8}$' THEN
    RETURN; -- uniform empty set; no enumeration signal
  END IF;
  RETURN QUERY
    SELECT a.id, a.order_id, a.tenant_id, a.email_digest, a.anchor_state
      FROM public.guest_order_trust_anchor a
     WHERE a.buyer_ref = p_buyer_ref
       AND a.order_no = p_order_no
       AND a.anchor_state = 'ACTIVE';
END
$fn$;

ALTER FUNCTION public.gcos_guest_order_trust_anchor_lookup(TEXT, TEXT) OWNER TO gcos_s1_owner;
REVOKE ALL ON FUNCTION public.gcos_guest_order_trust_anchor_lookup(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.gcos_guest_order_trust_anchor_lookup(TEXT, TEXT) FROM gcos_test_app;
GRANT EXECUTE ON FUNCTION public.gcos_guest_order_trust_anchor_lookup(TEXT, TEXT) TO gcos_app;

-- ---------------------------------------------------------------------------
-- 5. DEFINER function 3/3: revoke (design §5.5 revoke). ACTIVE -> REVOKED only.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_guest_order_trust_anchor_revoke(
  p_buyer_ref        TEXT,
  p_order_no         TEXT,
  p_revocation_reason TEXT
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_state TEXT;
BEGIN
  IF p_revocation_reason IS NULL OR length(p_revocation_reason) = 0 THEN
    RAISE EXCEPTION 'ANCHOR_REVOKE_REASON_REQUIRED' USING ERRCODE = '22023';
  END IF;
  SELECT a.anchor_state INTO v_state
    FROM public.guest_order_trust_anchor a
   WHERE a.buyer_ref = p_buyer_ref AND a.order_no = p_order_no;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ANCHOR_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  IF v_state = 'REVOKED' THEN RETURN 'REVOKED'; END IF; -- idempotent
  UPDATE public.guest_order_trust_anchor a
     SET anchor_state = 'REVOKED',
         revocation_reason = p_revocation_reason,
         revoked_at = now(),
         updated_at = now()
   WHERE a.buyer_ref = p_buyer_ref AND a.order_no = p_order_no AND a.anchor_state = 'ACTIVE';
  RETURN 'REVOKED';
END
$fn$;

ALTER FUNCTION public.gcos_guest_order_trust_anchor_revoke(TEXT, TEXT, TEXT) OWNER TO gcos_s1_owner;
REVOKE ALL ON FUNCTION public.gcos_guest_order_trust_anchor_revoke(TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.gcos_guest_order_trust_anchor_revoke(TEXT, TEXT, TEXT) FROM gcos_test_app;
GRANT EXECUTE ON FUNCTION public.gcos_guest_order_trust_anchor_revoke(TEXT, TEXT, TEXT) TO gcos_app;

-- No direct table DML to gcos_app / gcos_test_app / PUBLIC (design §7.1). Access
-- is exclusively through the three DEFINER functions above.
REVOKE ALL ON TABLE public.guest_order_trust_anchor FROM PUBLIC;
REVOKE ALL ON TABLE public.guest_order_trust_anchor FROM gcos_app;
REVOKE ALL ON TABLE public.guest_order_trust_anchor FROM gcos_test_app;

COMMIT;
