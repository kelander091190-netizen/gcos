-- GCOS MVP-05 S3 · 0018 quote_line — multi-item Quote snapshot (D-6 APPROVED — A)
--
-- SQL FILE CREATION + STATIC REVIEW ONLY.
-- NOT EXECUTED. NO DATABASE CONNECTION. NO DATA MIGRATION. NO BACKFILL.
--
-- Basis: FOUNDER_DECISIONS_FINAL.md D-6 (APPROVED — A);
--        MULTI_ITEM_QUOTE_INTEGRITY_DESIGN §3/§4/§7 (frozen design doc);
--        GCOS-MVP05-BUYER-CHECKOUT-CONTINUOUS-IMPLEMENTATION-001 decision freeze §2.
--
-- Frozen boundaries preserved:
--   * 0013 quote table, gcos_quote_order_finalize 10-arg signature, and the
--     CONSUME / HISTORY_READ intent whitelist are UNCHANGED by this file.
--   * quote.request_hash (CHAR(64)) keeps carrying the request hash; v2 is a
--     NEW hash semantics for NEW quotes only. Historical v1 rows are NOT
--     backfilled or rewritten.
--   * No SECURITY DEFINER function is added: the immutability trigger below is
--     SECURITY INVOKER, so the frozen 0015 assertion of 27 DEFINER functions
--     remains valid. Target DEF-30/EXEC-24 is a SEPARATE S5 acceptance baseline.
--   * No client write interface: quote_line is written only by the server-side
--     Quote creation transaction under RLS FORCE and gcos_app DML.
--   * No order / payment / ledger / entitlement object is created here.
--
-- Idempotency: CREATE TABLE/INDEX/FUNCTION IF NOT EXISTS; constraint additions
-- guarded by catalog checks; RLS policy recreated deterministically.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. quote_line header. One immutable server-trusted row per Cart line.
--    line_amount_minor is a stored, DB-checked derivation of unit * quantity;
--    it is not a client input.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.quote_line (
  id                  CHAR(26)     PRIMARY KEY,
  tenant_id           CHAR(26)     NOT NULL REFERENCES public.tenant(id),
  quote_id            CHAR(26)     NOT NULL,
  line_no             INTEGER      NOT NULL,
  cart_item_id        CHAR(26)     NOT NULL,
  product_id          CHAR(26)     NOT NULL,
  product_version_id  CHAR(26)     NOT NULL,
  quantity            INTEGER      NOT NULL,
  option_snapshot_hash CHAR(64)    NOT NULL,
  unit_amount_minor   BIGINT       NOT NULL,
  line_amount_minor   BIGINT       NOT NULL,
  pricing_currency    VARCHAR(3)   NOT NULL,
  region_code         TEXT         NOT NULL,
  created_at          TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CONSTRAINT quote_line_id_tenant_uq UNIQUE (id, tenant_id),
  CONSTRAINT quote_line_quote_line_no_uq UNIQUE (tenant_id, quote_id, line_no),
  CONSTRAINT quote_line_quote_cart_item_uq UNIQUE (tenant_id, quote_id, cart_item_id),
  CONSTRAINT quote_line_quote_tenant_fk FOREIGN KEY (quote_id, tenant_id)
    REFERENCES public.quote(id, tenant_id),
  CONSTRAINT quote_line_product_tenant_fk FOREIGN KEY (product_id, tenant_id)
    REFERENCES public.product(id, tenant_id),
  CONSTRAINT quote_line_line_no_chk CHECK (line_no >= 1),
  CONSTRAINT quote_line_qty_chk CHECK (quantity >= 1 AND quantity <= 99),
  CONSTRAINT quote_line_amount_chk CHECK (
    unit_amount_minor >= 0 AND unit_amount_minor <= 9007199254740991 AND
    line_amount_minor >= 0 AND line_amount_minor <= 9007199254740991
  ),
  CONSTRAINT quote_line_amount_relation_chk CHECK (
    line_amount_minor = unit_amount_minor * quantity
  ),
  CONSTRAINT quote_line_option_hash_chk CHECK (option_snapshot_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT quote_line_currency_chk CHECK (pricing_currency ~ '^[A-Z]{3}$'),
  CONSTRAINT quote_line_region_chk CHECK (length(region_code) BETWEEN 1 AND 16)
);

CREATE INDEX IF NOT EXISTS quote_line_quote_idx
  ON public.quote_line (tenant_id, quote_id, line_no);

-- ---------------------------------------------------------------------------
-- 2. RLS: ENABLE + FORCE + strict tenant policy (same pattern as 0013/0014).
-- ---------------------------------------------------------------------------
ALTER TABLE public.quote_line ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quote_line FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS quote_line_isolation ON public.quote_line;
CREATE POLICY quote_line_isolation ON public.quote_line
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());

-- ---------------------------------------------------------------------------
-- 3. Immutability trigger. SECURITY INVOKER by default (NOT DEFINER) so it does
--    not change the frozen 27-function DEFINER count asserted by 0015.
--    Quote and its line snapshot are append-only: no UPDATE, no DELETE.
--    TRUNCATE is not granted to gcos_app (the row-level trigger cannot guard
--    TRUNCATE; table-level privilege revocation is the control). D-13 (no
--    transaction hard delete) is respected.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_quote_line_immutable()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $fn$
BEGIN
  RAISE EXCEPTION 'QUOTE_LINE_IMMUTABLE'
    USING ERRCODE = '55000',
          MESSAGE = 'quote_line is immutable; create a new Quote to reprice';
END
$fn$;

ALTER FUNCTION public.gcos_quote_line_immutable() OWNER TO gcos_s1_owner;

REVOKE ALL ON FUNCTION public.gcos_quote_line_immutable() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_quote_line_immutable() TO gcos_app;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'quote_line_no_update_no_delete'
      AND tgrelid = 'public.quote_line'::regclass
  ) THEN
    CREATE TRIGGER quote_line_no_update_no_delete
      BEFORE UPDATE OR DELETE ON public.quote_line
      FOR EACH ROW EXECUTE FUNCTION public.gcos_quote_line_immutable();
  END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- 4. Least-privilege: INSERT/SELECT only. UPDATE/DELETE are structurally
--    unnecessary (immutable trigger) and not granted.
-- ---------------------------------------------------------------------------
GRANT SELECT, INSERT ON public.quote_line TO gcos_app;

COMMENT ON TABLE public.quote_line IS
  'MVP-05 S3 D-6: immutable multi-item server-trusted Quote line snapshot. RLS FORCE; no client write.';
COMMENT ON CONSTRAINT quote_line_quote_tenant_fk ON public.quote_line IS
  'quote_line belongs to the same tenant as its Quote; composite FK prevents cross-tenant line attach.';
COMMENT ON CONSTRAINT quote_line_amount_relation_chk ON public.quote_line IS
  'line_amount_minor is a DB-checked derivation of unit_amount_minor * quantity, never a client input.';

COMMIT;
