-- GCOS MVP-05 S1-B — DOWN / rollback for 0013_quote_access_write.patch.sql.
--
-- Task:      GCOS-MVP05-S1-B-SQL-PATCH-IMPLEMENTATION-001
-- Counterpart: 0013_quote_access_write.patch.sql (this file is its exact inverse)
--
-- SCOPE / AUTHORIZATION (READ FIRST)
--   * SQL FILE IMPLEMENTATION ONLY. NOT executed by this task.
--   * NO database connection, NO psql, NO Migration 0013 Up/Down, NO patch
--     Up/Down execution. All such operations need separate founder approval.
--
-- REVERSE RECOVERY ORDER (per task §5 Down)
--   1. Restore the THREE redefined functions to their EXACT original bodies
--      from frozen 0013_quote_fee.sql (§8.5 lines 458-507, §8.6 lines 512-597,
--      §8.8 lines 618-701) — WITHOUT any injected amount assertion.
--   2. Restore their original OWNER / SECURITY DEFINER / search_path / ACL:
--      - gcos_quote_order_bind / gcos_quote_consume: internal, owner
--        gcos_s1_owner, REVOKE ALL FROM PUBLIC, NOT granted to gcos_app.
--      - gcos_quote_order_finalize: owner gcos_s1_owner, REVOKE ALL FROM
--        PUBLIC, GRANT EXECUTE TO gcos_app.
--   3. DROP the two functions ADDED by the patch (create / revoke).
--   4. NO business data is deleted. NO 0013 table/role/constraint/other object
--      is dropped. The gcos_s1_owner role and all tables remain intact.
--
-- FORWARD-FIX PRINCIPLE (deployment policy, not executed here)
--   If the patch has already produced business data (quote_access rows, orders,
--   bindings), this Down only reverts FUNCTION/ACL definitions and MUST NOT
--   delete those rows. If an assertion proves defective, prefer a new
--   CREATE OR REPLACE forward-fix over dropping data or rolling back committed
--   transactions (LEDGER §3 check 11, founder decision D3). Direct deletion of
--   quote_access / customer_order / quote_order_binding rows is prohibited.
--
-- PREREQUISITE FOR FULL RESTORATION
--   0013 Up must still be applied (gcos_s1_owner + related tables present). If
--   0013 itself is rolled back, these three functions are removed by 0013 Down
--   and this patch Down is unnecessary for them.

BEGIN;

-- ===========================================================================
-- 1+2. RESTORE gcos_quote_order_bind — verbatim frozen 0013 §8.5 (NO assertion)
-- ===========================================================================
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
  INSERT INTO public.quote_order_binding(quote_id, tenant_id, order_id)
  VALUES (p_quote_id, p_tenant_id, p_order_id);
  PERFORM set_config('app.tenant_id', COALESCE(v_prev_tenant, ''), true);
END; $$;
REVOKE ALL ON FUNCTION public.gcos_quote_order_bind(CHAR(26),CHAR(26),CHAR(26)) FROM PUBLIC;
ALTER FUNCTION public.gcos_quote_order_bind(CHAR(26),CHAR(26),CHAR(26)) OWNER TO gcos_s1_owner;
-- Internal: frozen 0013 grants NO EXECUTE to gcos_app; ensure no drift remains.
REVOKE EXECUTE ON FUNCTION public.gcos_quote_order_bind(CHAR(26),CHAR(26),CHAR(26)) FROM gcos_app;

-- ===========================================================================
-- 1+2. RESTORE gcos_quote_consume — verbatim frozen 0013 §8.6 (NO assertion)
-- ===========================================================================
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
REVOKE ALL ON FUNCTION public.gcos_quote_consume(CHAR(26),CHAR(26),CHAR(26)) FROM PUBLIC;
ALTER FUNCTION public.gcos_quote_consume(CHAR(26),CHAR(26),CHAR(26)) OWNER TO gcos_s1_owner;
-- Internal: frozen 0013 grants NO EXECUTE to gcos_app; ensure no drift remains.
REVOKE EXECUTE ON FUNCTION public.gcos_quote_consume(CHAR(26),CHAR(26),CHAR(26)) FROM gcos_app;

-- ===========================================================================
-- 1+2. RESTORE gcos_quote_order_finalize — verbatim frozen 0013 §8.8 (NO assertion)
-- ===========================================================================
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
REVOKE ALL ON FUNCTION public.gcos_quote_order_finalize(CHAR(26),CHAR(26),CHAR(26),TEXT,TEXT,BIGINT,TEXT,TEXT,CHAR(64),CHAR(64)) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_quote_order_finalize(CHAR(26),CHAR(26),CHAR(26),TEXT,TEXT,BIGINT,TEXT,TEXT,CHAR(64),CHAR(64)) TO gcos_app;
ALTER FUNCTION public.gcos_quote_order_finalize(CHAR(26),CHAR(26),CHAR(26),TEXT,TEXT,BIGINT,TEXT,TEXT,CHAR(64),CHAR(64)) OWNER TO gcos_s1_owner;

-- ===========================================================================
-- 3. DROP the two functions ADDED by the patch (exact signatures).
--    Dropping a function removes its ACL automatically. No table/role/data is
--    touched. IF EXISTS keeps this Down idempotent.
-- ===========================================================================
DROP FUNCTION IF EXISTS public.gcos_quote_access_create(CHAR(64),CHAR(26),CHAR(26),TIMESTAMPTZ);
DROP FUNCTION IF EXISTS public.gcos_quote_access_revoke(CHAR(64),CHAR(26),CHAR(26));

-- NO business-data deletion. NO drop of 0013 tables/roles/constraints/other
-- objects. 0013 Down remains the sole owner of those reversals.

COMMIT;
