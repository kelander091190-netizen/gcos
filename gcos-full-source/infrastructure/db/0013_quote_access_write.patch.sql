-- GCOS MVP-05 S1-B — incremental SQL patch for 0013 Quote/Quote-Access.
--
-- Task:      GCOS-MVP05-S1-B-SQL-PATCH-IMPLEMENTATION-001
-- Basis:     GCOS_MVP05_S1_B_SQL_PATCH_DESIGN_REPORT.md (design PASS, SHA-256
--            1a4be82ee1145b6d6fe11d195857c901e25b2ecca058bfa7491640f7233d4bbb)
-- Founder:   Scheme A APPROVED — redefine three frozen functions via
--            CREATE OR REPLACE inside an INDEPENDENT patch file. The frozen
--            Migration 0013 files are NOT modified (byte-for-byte unchanged).
--
-- SCOPE / AUTHORIZATION (READ FIRST)
--   * SQL FILE IMPLEMENTATION ONLY. This file is NOT executed by this task.
--   * NO database connection, NO psql, NO Migration 0013 execution, NO patch
--     Up/Down execution, NO infrastructure start (all separately authorized).
--   * Only creates/redefines FUNCTIONS + governance (REVOKE/GRANT/OWNER).
--     NO table/column/constraint/role/RLS changes. NO business data writes.
--
-- HARD PRECONDITION
--   * Frozen 0013_quote_fee.sql (SHA-256 a7ef1228...cc0bb) MUST have been
--     applied successfully first. All objects referenced here (gcos_s1_owner,
--     quote, quote_access, customer_order, quote_order_binding, product,
--     gcos_tenant_id, the three redefined functions) are created by 0013 or
--     earlier migrations. If 0013 was not applied, this patch FAILS CLOSED.
--   * Migration 0013 status at patch-design time: NOT EXECUTED
--     (docs/MIGRATION_EXECUTION_LEDGER.md §2).
--
-- APPROVED BUSINESS SEMANTICS (DO NOT CHANGE)
--   * OPEN-2 / D3: customer_order.amount_minor = quote.product_amount_minor.
--     buyer_payable_total_minor / merchant_net_amount_minor are NOT written to
--     customer_order.amount_minor. Five-amount + FeeLine logic is untouched.
--   * OPEN-5 / U-1 / U-2 / D1 / D3 / D4: token_hash-only intake; same-hash +
--     same four binding fields => idempotent success replay (including a
--     revoked credential: success, NO reactivation); same-hash + any differing
--     binding field => QUOTE_IDEMPOTENCY_CONFLICT (22023, DETAIL fixed marker);
--     illegal tenant context rejected BEFORE comparison; revoke only sets
--     revoked_at and is idempotent on 0 rows; gcos_app gets NO direct DML on
--     quote_access.
--
-- UP OBJECT LIST
--   A. public.gcos_quote_access_create(CHAR(64),CHAR(26),CHAR(26),TIMESTAMPTZ) [NEW]
--   B. public.gcos_quote_access_revoke(CHAR(64),CHAR(26),CHAR(26))            [NEW]
--   C. public.gcos_quote_order_bind(CHAR(26),CHAR(26),CHAR(26))               [REDEFINE + assertion 1]
--   D. public.gcos_quote_consume(CHAR(26),CHAR(26),CHAR(26))                  [REDEFINE + assertion 2]
--   E. public.gcos_quote_order_finalize(...,BIGINT,...,CHAR(64),CHAR(64))     [REDEFINE + assertion 3]
--   F. Owner / REVOKE / GRANT governance for all five functions.
--
-- EXECUTION ROLE NOTE (deployment-window concern, NOT executed here)
--   CREATE OR REPLACE on an existing function requires being its owner
--   (gcos_s1_owner) or a superuser; ALTER ... OWNER TO gcos_s1_owner requires
--   membership in that role. The Migration execution role must be confirmed
--   and authorized in the deployment window (LEDGER §3 check 3). No new role,
--   no SUPERUSER/BYPASSRLS/INHERIT, no schema CREATE is introduced here.
--
-- DOWN: 0013_quote_access_write.patch.down.sql restores the three original
--   function bodies verbatim from frozen 0013 and drops the two new functions.
--   Forward-fix is preferred once business data exists (LEDGER §3 check 11).

BEGIN;

-- ===========================================================================
-- HARD PRECONDITION GUARD — fail closed if 0013 objects are absent.
-- ===========================================================================
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'gcos_s1_owner') THEN
    RAISE EXCEPTION 'PATCH_PRECONDITION_FAILED: gcos_s1_owner role missing (apply frozen 0013 first)'
      USING ERRCODE = '55000';
  END IF;
  IF pg_catalog.to_regclass('public.quote_access') IS NULL
     OR pg_catalog.to_regclass('public.quote') IS NULL
     OR pg_catalog.to_regclass('public.quote_order_binding') IS NULL
     OR pg_catalog.to_regclass('public.customer_order') IS NULL
     OR pg_catalog.to_regclass('public.product') IS NULL THEN
    RAISE EXCEPTION 'PATCH_PRECONDITION_FAILED: 0013 tables missing (apply frozen 0013 first)'
      USING ERRCODE = '55000';
  END IF;
END
$$;

-- ===========================================================================
-- A. NEW — gcos_quote_access_create  (OPEN-5 dual-facade create; U-1/U-2)
-- ===========================================================================
-- Security: SECURITY DEFINER, owner gcos_s1_owner, fixed search_path, PUBLIC
-- revoked, gcos_app EXECUTE only. The database receives token_hash ONLY; the
-- plaintext token is generated/hashed in the application and never persisted.
--
-- READ COMMITTED / ON CONFLICT concurrency (why the explicit compare is safe):
--   token_hash is the PRIMARY KEY, so INSERT ... ON CONFLICT (token_hash) DO
--   NOTHING is serialized by the unique index — there is no TOCTOU window:
--     - Same hash + same content, T1 COMMITs: T2's INSERT blocks on T1, then
--       DO NOTHING returns 0 rows; the follow-up SELECT is a NEW statement and
--       sees T1's committed row under READ COMMITTED => four fields equal =>
--       success replay (no UPDATE, no reactivation: U-2).
--     - Same hash + same content, T1 ROLLBACKs: T2's INSERT proceeds and
--       creates the row (no "reserved-then-lost" window).
--     - Same hash + different content: SELECT sees diverging binding fields =>
--       RAISE QUOTE_IDEMPOTENCY_CONFLICT (22023 + fixed DETAIL) => T2 rolls back.
--     - A revoked row's replay still hits the equal-fields branch and returns
--       success WITHOUT clearing revoked_at / history_readable_until /
--       rotated_to_hash (U-2 success_no_reactivate).
--   The four binding fields are immutable after insert (revoke touches only
--   revoked_at; finalize touches only history_readable_until), so no ABA.
CREATE OR REPLACE FUNCTION public.gcos_quote_access_create(
  p_token_hash            CHAR(64),
  p_quote_id              CHAR(26),
  p_tenant_id             CHAR(26),
  p_credential_expires_at TIMESTAMPTZ
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_existing public.quote_access%ROWTYPE;
BEGIN
  -- (1) fail-closed parameter validation; messages never carry plaintext/
  --     foreign-tenant data. token_hash must be lowercase 64-hex; quote_id and
  --     tenant_id must be 26-char Crockford ULIDs (same regex as shared lib).
  IF p_token_hash IS NULL OR length(p_token_hash) <> 64
     OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'QUOTE_ACCESS_INVALID' USING ERRCODE = '22023';
  END IF;
  IF p_quote_id IS NULL OR length(btrim(p_quote_id::text)) <> 26
     OR btrim(p_quote_id::text) !~ '^[0-9A-HJKMNP-TV-Z]{26}$' THEN
    RAISE EXCEPTION 'QUOTE_ACCESS_INVALID' USING ERRCODE = '22023';
  END IF;
  IF p_tenant_id IS NULL OR length(btrim(p_tenant_id::text)) <> 26
     OR btrim(p_tenant_id::text) !~ '^[0-9A-HJKMNP-TV-Z]{26}$' THEN
    RAISE EXCEPTION 'QUOTE_ACCESS_INVALID' USING ERRCODE = '22023';
  END IF;
  IF p_credential_expires_at IS NULL THEN
    RAISE EXCEPTION 'QUOTE_ACCESS_INVALID' USING ERRCODE = '22023';
  END IF;

  -- (2) U-1: illegal tenant context is rejected BEFORE any idempotency
  --     comparison / cross-tenant record read. 42501 pattern from 0013 §7.6.
  IF public.gcos_tenant_id() IS DISTINCT FROM p_tenant_id THEN
    RAISE EXCEPTION 'TENANT_CONTEXT_MISMATCH' USING ERRCODE = '42501';
  END IF;

  -- (3) quote must belong to the current tenant (pre-check avoids leaking a
  --     23503 FK violation; uniform P0002 anti-enumeration).
  IF NOT EXISTS (SELECT 1 FROM public.quote q
                  WHERE q.id = p_quote_id AND q.tenant_id = p_tenant_id) THEN
    RAISE EXCEPTION 'QUOTE_ACCESS_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  -- (4) atomic insert; normal path never raises 23505.
  INSERT INTO public.quote_access
    (token_hash, quote_id, tenant_id, credential_expires_at)
  VALUES
    (p_token_hash, p_quote_id, p_tenant_id, p_credential_expires_at)
  ON CONFLICT (token_hash) DO NOTHING;

  -- (5) explicit four-binding-field comparison after a conflict. READ
  --     COMMITTED: this SELECT is a new statement and sees the committed
  --     conflict row (see header for the concurrent-commit/rollback cases).
  IF NOT FOUND THEN
    SELECT a.* INTO v_existing
      FROM public.quote_access a WHERE a.token_hash = p_token_hash;
    IF NOT FOUND THEN
      -- Theoretically unreachable (ON CONFLICT did not insert yet no row
      -- exists, e.g. concurrent-rollback window). Fail closed.
      RAISE EXCEPTION 'QUOTE_ACCESS_INVALID' USING ERRCODE = '22023';
    END IF;
    -- All FOUR binding fields equal (token_hash is the PK and equality is
    -- implied by the SELECT, stated explicitly here for completeness).
    IF v_existing.token_hash          = p_token_hash
       AND v_existing.quote_id          = p_quote_id
       AND v_existing.tenant_id         = p_tenant_id
       AND v_existing.credential_expires_at = p_credential_expires_at THEN
      -- U-2: even if revoked_at is set, this is a zero-side-effect replay.
      -- No UPDATE; revoked_at / history_readable_until / rotated_to_hash are
      -- untouched; the credential is NOT reactivated.
      RETURN;
    END IF;
    -- Any binding field differs: U-1 cross-tenant same-hash or content drift
    -- => one uniform conflict. Fixed DETAIL; no other tenant's quote_id,
    -- tenant_id, status or record content is disclosed.
    RAISE EXCEPTION 'QUOTE_IDEMPOTENCY_CONFLICT' USING
      ERRCODE = '22023',
      DETAIL  = 'gcos:quote_access:same_hash_different_content';
  END IF;
END; $$;
REVOKE ALL ON FUNCTION public.gcos_quote_access_create(CHAR(64),CHAR(26),CHAR(26),TIMESTAMPTZ) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_quote_access_create(CHAR(64),CHAR(26),CHAR(26),TIMESTAMPTZ) TO gcos_app;
ALTER FUNCTION public.gcos_quote_access_create(CHAR(64),CHAR(26),CHAR(26),TIMESTAMPTZ) OWNER TO gcos_s1_owner;

-- ===========================================================================
-- B. NEW — gcos_quote_access_revoke  (OPEN-5 revoke: revoke blocks history read)
-- ===========================================================================
-- Only revoked_at is modified. Update matches token_hash + quote_id +
-- tenant_id + (revoked_at IS NULL). Zero rows = idempotent success, no
-- distinction between absent / already-revoked / foreign-tenant credential.
-- Existing gcos_quote_access_lookup (0013 §8.3, revoked_at IS NULL filters)
-- continues to block HISTORY_READ; the lookup function is NOT rewritten.
CREATE OR REPLACE FUNCTION public.gcos_quote_access_revoke(
  p_token_hash CHAR(64),
  p_quote_id   CHAR(26),
  p_tenant_id  CHAR(26)
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  -- (1) fail-closed parameter validation (token-free messages).
  IF p_token_hash IS NULL OR length(p_token_hash) <> 64
     OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'QUOTE_ACCESS_INVALID' USING ERRCODE = '22023';
  END IF;
  IF p_quote_id IS NULL OR length(btrim(p_quote_id::text)) <> 26
     OR btrim(p_quote_id::text) !~ '^[0-9A-HJKMNP-TV-Z]{26}$' THEN
    RAISE EXCEPTION 'QUOTE_ACCESS_INVALID' USING ERRCODE = '22023';
  END IF;
  IF p_tenant_id IS NULL OR length(btrim(p_tenant_id::text)) <> 26
     OR btrim(p_tenant_id::text) !~ '^[0-9A-HJKMNP-TV-Z]{26}$' THEN
    RAISE EXCEPTION 'QUOTE_ACCESS_INVALID' USING ERRCODE = '22023';
  END IF;

  -- (2) only the current tenant may revoke its own credential.
  IF public.gcos_tenant_id() IS DISTINCT FROM p_tenant_id THEN
    RAISE EXCEPTION 'TENANT_CONTEXT_MISMATCH' USING ERRCODE = '42501';
  END IF;

  -- (3) set revoked_at only; three-field binding + not-yet-revoked condition.
  --     ROW_COUNT is intentionally ignored: 0 rows (absent / already revoked /
  --     foreign tenant) is idempotent success with no existence disclosure.
  --     rotated_to_hash / history_readable_until / binding fields are NOT
  --     modified (OPEN-5 §10.2.C).
  UPDATE public.quote_access a
     SET revoked_at = clock_timestamp()
   WHERE a.token_hash = p_token_hash
     AND a.quote_id   = p_quote_id
     AND a.tenant_id  = p_tenant_id
     AND a.revoked_at IS NULL;
END; $$;
REVOKE ALL ON FUNCTION public.gcos_quote_access_revoke(CHAR(64),CHAR(26),CHAR(26)) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_quote_access_revoke(CHAR(64),CHAR(26),CHAR(26)) TO gcos_app;
ALTER FUNCTION public.gcos_quote_access_revoke(CHAR(64),CHAR(26),CHAR(26)) OWNER TO gcos_s1_owner;

-- ===========================================================================
-- C. REDEFINE — gcos_quote_order_bind  (frozen 0013 §8.5, lines 458-507)
-- ===========================================================================
-- Verbatim copy of the frozen definition + assertion 1 only. Signature,
-- parameter order/types, return type, SECURITY DEFINER, search_path, lock
-- order (FOR UPDATE on quote), all validations and set_config restore are
-- preserved. Assertion inserted AFTER the store check and BEFORE the
-- quote_order_binding INSERT (frozen line :504).
CREATE OR REPLACE FUNCTION public.gcos_quote_order_bind(
  p_quote_id CHAR(26), p_tenant_id CHAR(26), p_order_id CHAR(26))
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_q             public.quote%ROWTYPE;
  v_o             public.customer_order%ROWTYPE;
  v_product_store CHAR(26);
  v_now           TIMESTAMPTZ;
  v_prev_tenant   TEXT := current_setting('app.tenant_id', true);
BEGIN
  IF public.gcos_tenant_id() IS DISTINCT FROM p_tenant_id THEN
    RAISE EXCEPTION 'TENANT_CONTEXT_MISMATCH' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_q FROM public.quote
   WHERE id = p_quote_id AND tenant_id = p_tenant_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'QUOTE_ACCESS_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  v_now := clock_timestamp();
  IF v_q.status <> 'active' THEN
    RAISE EXCEPTION 'QUOTE_BIND_STATE_DENIED' USING ERRCODE = '22023';
  END IF;
  IF v_q.expires_at <= v_now THEN
    RAISE EXCEPTION 'QUOTE_EXPIRED' USING ERRCODE = 'P0002';
  END IF;
  IF EXISTS (SELECT 1 FROM public.quote_order_binding
              WHERE quote_id=p_quote_id AND tenant_id=p_tenant_id AND order_id=p_order_id) THEN
    PERFORM set_config('app.tenant_id', COALESCE(v_prev_tenant, ''), true);
    RETURN;
  END IF;
  SELECT * INTO v_o FROM public.customer_order
   WHERE id = p_order_id AND tenant_id = p_tenant_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'QUOTE_ORDER_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  IF v_o.product_id IS DISTINCT FROM v_q.product_id THEN
    RAISE EXCEPTION 'QUOTE_ORDER_PRODUCT_MISMATCH' USING ERRCODE = '22023';
  END IF;
  IF btrim(v_o.pricing_currency::text) IS DISTINCT FROM btrim(v_q.pricing_currency::text) THEN
    RAISE EXCEPTION 'QUOTE_ORDER_CURRENCY_MISMATCH' USING ERRCODE = '22023';
  END IF;
  SELECT store_id INTO v_product_store FROM public.product
   WHERE id = v_q.product_id AND tenant_id = p_tenant_id;
  IF NOT FOUND OR v_product_store IS DISTINCT FROM v_o.store_id THEN
    RAISE EXCEPTION 'QUOTE_ORDER_STORE_MISMATCH' USING ERRCODE = '22023';
  END IF;
  -- >>> S1-B INCREMENT PATCH / OPEN-2 / D3 — ASSERTION 1 (bind) <<<
  -- customer_order.amount_minor must equal quote.product_amount_minor.
  -- Distinct 22023 + QUOTE_AMOUNT_MISMATCH => app maps to HTTP 422, never 409.
  IF v_o.amount_minor IS DISTINCT FROM v_q.product_amount_minor THEN
    RAISE EXCEPTION 'QUOTE_AMOUNT_MISMATCH' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.quote_order_binding(quote_id, tenant_id, order_id)
  VALUES (p_quote_id, p_tenant_id, p_order_id);
  PERFORM set_config('app.tenant_id', COALESCE(v_prev_tenant, ''), true);
END; $$;
-- Frozen 0013 governance: SECURITY DEFINER, internal function (NOT granted to
-- gcos_app; called only by gcos_quote_order_finalize), owner gcos_s1_owner.
REVOKE ALL ON FUNCTION public.gcos_quote_order_bind(CHAR(26),CHAR(26),CHAR(26)) FROM PUBLIC;
ALTER FUNCTION public.gcos_quote_order_bind(CHAR(26),CHAR(26),CHAR(26)) OWNER TO gcos_s1_owner;

-- ===========================================================================
-- D. REDEFINE — gcos_quote_consume  (frozen 0013 §8.6, lines 512-597)
-- ===========================================================================
-- Verbatim copy + assertion 2 only. Assertion inserted AFTER the store check
-- and BEFORE the Quote status UPDATE (design target frozen lines :575 -> :583):
-- defense in depth against an order amount changed by the legacy write path
-- after bind (MED-3). All original validations/locks/state logic preserved.
CREATE OR REPLACE FUNCTION public.gcos_quote_consume(
  p_quote_id CHAR(26), p_tenant_id CHAR(26),
  p_order_id CHAR(26))
RETURNS TABLE(new_status TEXT, consumed_order_id_out CHAR(26), request_hash_out CHAR(64),
              consumed_at_out TIMESTAMPTZ)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_now            TIMESTAMPTZ;
  v_row            public.quote%ROWTYPE;
  v_bound_order_id CHAR(26);
  v_order_rec      public.customer_order%ROWTYPE;
  v_product_store  CHAR(26);
  v_prev_tenant    TEXT := current_setting('app.tenant_id', true);
BEGIN
  IF public.gcos_tenant_id() IS DISTINCT FROM p_tenant_id THEN
    RAISE EXCEPTION 'TENANT_CONTEXT_MISMATCH' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_row FROM public.quote
   WHERE id = p_quote_id AND tenant_id = p_tenant_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'QUOTE_ACCESS_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  v_now := clock_timestamp();

  IF v_row.status = 'consumed' THEN
    SELECT order_id INTO v_bound_order_id
      FROM public.quote_order_binding
     WHERE quote_id = p_quote_id AND tenant_id = p_tenant_id;
    IF FOUND AND v_bound_order_id IS DISTINCT FROM v_row.consumed_order_id THEN
      RAISE EXCEPTION 'QUOTE_ORDER_BINDING_MISMATCH' USING ERRCODE = '22023';
    END IF;
    new_status := 'consumed';
    consumed_order_id_out := v_row.consumed_order_id;
    request_hash_out := v_row.request_hash;
    consumed_at_out := v_row.consumed_at;
    PERFORM set_config('app.tenant_id', COALESCE(v_prev_tenant, ''), true);
    RETURN NEXT; RETURN;
  END IF;
  IF v_row.status IN ('expired','cancelled') THEN
    RAISE EXCEPTION 'QUOTE_TERMINAL' USING ERRCODE = 'P0002';
  END IF;

  SELECT order_id INTO v_bound_order_id
    FROM public.quote_order_binding
   WHERE quote_id = p_quote_id AND tenant_id = p_tenant_id;
  IF NOT FOUND OR v_bound_order_id IS DISTINCT FROM p_order_id THEN
    RAISE EXCEPTION 'QUOTE_ORDER_BINDING_MISMATCH' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_order_rec FROM public.customer_order
   WHERE id = p_order_id AND tenant_id = p_tenant_id;
  IF NOT FOUND OR v_order_rec.tenant_id IS DISTINCT FROM p_tenant_id THEN
    RAISE EXCEPTION 'QUOTE_ORDER_TENANT_MISMATCH' USING ERRCODE = '22023';
  END IF;
  IF v_order_rec.product_id IS DISTINCT FROM v_row.product_id THEN
    RAISE EXCEPTION 'QUOTE_ORDER_PRODUCT_MISMATCH' USING ERRCODE = '22023';
  END IF;
  IF btrim(v_order_rec.pricing_currency::text) IS DISTINCT FROM btrim(v_row.pricing_currency::text) THEN
    RAISE EXCEPTION 'QUOTE_ORDER_CURRENCY_MISMATCH' USING ERRCODE = '22023';
  END IF;
  SELECT store_id INTO v_product_store FROM public.product
   WHERE id = v_row.product_id AND tenant_id = p_tenant_id;
  IF NOT FOUND OR v_product_store IS DISTINCT FROM v_order_rec.store_id THEN
    RAISE EXCEPTION 'QUOTE_ORDER_STORE_MISMATCH' USING ERRCODE = '22023';
  END IF;
  -- >>> S1-B INCREMENT PATCH / OPEN-2 / D3 — ASSERTION 2 (consume) <<<
  -- Detect an order amount altered after bind (legacy 0006 direct write, MED-3)
  -- before the Quote status transition. 22023 + QUOTE_AMOUNT_MISMATCH -> 422.
  IF v_order_rec.amount_minor IS DISTINCT FROM v_row.product_amount_minor THEN
    RAISE EXCEPTION 'QUOTE_AMOUNT_MISMATCH' USING ERRCODE = '22023';
  END IF;

  IF v_now >= v_row.expires_at THEN
    UPDATE public.quote SET status='expired', updated_at=v_now
     WHERE id=p_quote_id AND tenant_id=p_tenant_id AND status='active';
    RAISE EXCEPTION 'QUOTE_EXPIRED' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.quote
     SET status='consumed', consumed_at=v_now,
         consumed_order_id=v_bound_order_id, updated_at=v_now
   WHERE id=p_quote_id AND tenant_id=p_tenant_id AND status='active'
     AND v_now < expires_at
   RETURNING status, consumed_order_id, request_hash, consumed_at
    INTO new_status, consumed_order_id_out, request_hash_out, consumed_at_out;
  IF NOT FOUND THEN
    SELECT status, consumed_order_id, request_hash, consumed_at
      INTO new_status, consumed_order_id_out, request_hash_out, consumed_at_out
      FROM public.quote WHERE id=p_quote_id AND tenant_id=p_tenant_id;
  END IF;
  PERFORM set_config('app.tenant_id', COALESCE(v_prev_tenant, ''), true);
  RETURN NEXT;
END; $$;
-- Frozen 0013 governance: SECURITY DEFINER, internal function (NOT granted to
-- gcos_app), owner gcos_s1_owner.
REVOKE ALL ON FUNCTION public.gcos_quote_consume(CHAR(26),CHAR(26),CHAR(26)) FROM PUBLIC;
ALTER FUNCTION public.gcos_quote_consume(CHAR(26),CHAR(26),CHAR(26)) OWNER TO gcos_s1_owner;

-- ===========================================================================
-- E. REDEFINE — gcos_quote_order_finalize  (frozen 0013 §8.8, lines 618-703)
-- ===========================================================================
-- Verbatim copy + assertion 3 only. Assertion inserted AFTER the product/
-- quote data read (incl. store lookup) and BEFORE the customer_order INSERT
-- (frozen line :681): fail-fast so application-supplied p_amount_minor can
-- never override the Quote product principal. Whole transaction aborts before
-- any write. All original idempotency/tenant/state logic preserved.
CREATE OR REPLACE FUNCTION public.gcos_quote_order_finalize(
  p_quote_id CHAR(26), p_tenant_id CHAR(26),
  p_order_id CHAR(26), p_order_no TEXT, p_buyer_email TEXT,
  p_amount_minor BIGINT, p_product_name_snapshot TEXT, p_product_desc_snapshot TEXT,
  p_token_hash CHAR(64), p_request_hash CHAR(64))
RETURNS TABLE(new_status TEXT, consumed_order_id_out CHAR(26), request_hash_out CHAR(64))
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_q             public.quote%ROWTYPE;
  v_store_id      CHAR(26);
  v_auth_tenant   CHAR(26);
  v_prev_tenant   TEXT := current_setting('app.tenant_id', true);
  v_now           TIMESTAMPTZ;
  v_consumed_at   TIMESTAMPTZ;
  v_facade        RECORD;
BEGIN
  SELECT l.tenant_id INTO v_facade
    FROM public.gcos_quote_access_lookup(p_token_hash, p_quote_id, 'CONSUME') AS l;
  v_auth_tenant := v_facade.tenant_id;
  IF p_tenant_id IS DISTINCT FROM v_auth_tenant THEN
    RAISE EXCEPTION 'TENANT_CONTEXT_MISMATCH' USING ERRCODE = '42501';
  END IF;
  IF v_prev_tenant IS NOT NULL AND v_prev_tenant <> ''
     AND btrim(v_prev_tenant) IS DISTINCT FROM btrim(v_auth_tenant::text) THEN
    RAISE EXCEPTION 'TENANT_CONTEXT_MISMATCH' USING ERRCODE = '42501';
  END IF;
  PERFORM set_config('app.tenant_id', v_auth_tenant, true);

  SELECT * INTO v_q FROM public.quote
   WHERE id = p_quote_id AND tenant_id = v_auth_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'QUOTE_ACCESS_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  v_now := clock_timestamp();

  IF v_q.status = 'consumed' THEN
    IF v_q.request_hash IS DISTINCT FROM p_request_hash THEN
      RAISE EXCEPTION 'QUOTE_IDEMPOTENCY_CONFLICT' USING ERRCODE = '22023';
    END IF;
    UPDATE public.quote_access
       SET history_readable_until = COALESCE(history_readable_until,
                                             v_q.consumed_at + interval '90 days')
     WHERE token_hash = p_token_hash AND quote_id = p_quote_id
       AND tenant_id = v_auth_tenant AND revoked_at IS NULL;
    new_status := 'consumed';
    consumed_order_id_out := v_q.consumed_order_id;
    request_hash_out := v_q.request_hash;
    PERFORM set_config('app.tenant_id', COALESCE(v_prev_tenant, ''), true);
    RETURN NEXT; RETURN;
  END IF;
  IF v_q.status IN ('expired','cancelled') THEN
    RAISE EXCEPTION 'QUOTE_TERMINAL' USING ERRCODE = 'P0002';
  END IF;
  IF v_now >= v_q.expires_at THEN
    RAISE EXCEPTION 'QUOTE_EXPIRED' USING ERRCODE = 'P0002';
  END IF;

  SELECT store_id INTO v_store_id FROM public.product
   WHERE id = v_q.product_id AND tenant_id = v_auth_tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'QUOTE_PRODUCT_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  -- >>> S1-B INCREMENT PATCH / OPEN-2 / D3 — ASSERTION 3 (finalize) <<<
  -- Application-supplied amount must equal the Quote product principal.
  -- Fail-fast BEFORE customer_order INSERT; 22023 + QUOTE_AMOUNT_MISMATCH -> 422.
  IF p_amount_minor IS DISTINCT FROM v_q.product_amount_minor THEN
    RAISE EXCEPTION 'QUOTE_AMOUNT_MISMATCH' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.customer_order(
    id, tenant_id, order_no, store_id, product_id, status, buyer_email,
    amount_minor, pricing_currency, product_name_snapshot, product_desc_snapshot)
  VALUES (p_order_id, v_auth_tenant, p_order_no, v_store_id, v_q.product_id,
          'pending_payment', p_buyer_email, p_amount_minor, v_q.pricing_currency,
          p_product_name_snapshot, p_product_desc_snapshot);

  PERFORM public.gcos_quote_order_bind(p_quote_id, v_auth_tenant, p_order_id);

  SELECT c.new_status, c.consumed_order_id_out, c.request_hash_out, c.consumed_at_out
    INTO new_status, consumed_order_id_out, request_hash_out, v_consumed_at
    FROM public.gcos_quote_consume(p_quote_id, v_auth_tenant, p_order_id) AS c;

  UPDATE public.quote_access
     SET history_readable_until = v_consumed_at + interval '90 days'
   WHERE token_hash = p_token_hash AND quote_id = p_quote_id
     AND tenant_id = v_auth_tenant AND revoked_at IS NULL;

  PERFORM set_config('app.tenant_id', COALESCE(v_prev_tenant, ''), true);
  RETURN NEXT;
END; $$;
-- Frozen 0013 governance: SECURITY DEFINER, sole outward write facade,
-- REVOKE PUBLIC + GRANT EXECUTE to gcos_app, owner gcos_s1_owner.
REVOKE ALL ON FUNCTION public.gcos_quote_order_finalize(CHAR(26),CHAR(26),CHAR(26),TEXT,TEXT,BIGINT,TEXT,TEXT,CHAR(64),CHAR(64)) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_quote_order_finalize(CHAR(26),CHAR(26),CHAR(26),TEXT,TEXT,BIGINT,TEXT,TEXT,CHAR(64),CHAR(64)) TO gcos_app;
ALTER FUNCTION public.gcos_quote_order_finalize(CHAR(26),CHAR(26),CHAR(26),TEXT,TEXT,BIGINT,TEXT,TEXT,CHAR(64),CHAR(64)) OWNER TO gcos_s1_owner;

COMMIT;
