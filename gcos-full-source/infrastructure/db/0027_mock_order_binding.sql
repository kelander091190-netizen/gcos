-- GCOS Commercial V1 Phase 3.1 — E stage
-- 0027_mock_order_binding.sql
--
-- MOCK_ONLY_ORDER_BINDING + FinancialEvent + FinancialObservation.
-- Adds an append-only, tenant-isolated order binding and a refund context v2
-- that reads ONLY the order's own binding. No journal is written. No existing
-- 0001-0026 file, signature, intent whitelist or frozen semantic is changed.

\set ON_ERROR_STOP on

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. Dedicated owner role.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_order_binding_owner') THEN
    CREATE ROLE gcos_order_binding_owner NOLOGIN NOSUPERUSER NOCREATEDB
      NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO gcos_order_binding_owner;

-- Read-only REFERENCES for the DEFINER functions. No app role gets base-table
-- DML on the binding table.
GRANT SELECT ON public.customer_order, public.order_item, public.quote,
  public.checkout_attempt, public.guest_order_trust_anchor,
  public.order_fulfillment_bridge, public.delivery_entitlement,
  public.provider_event_inbox, public.financial_event TO gcos_order_binding_owner;
GRANT EXECUTE ON FUNCTION public.gcos_tenant_id() TO gcos_order_binding_owner;
GRANT EXECUTE ON FUNCTION public.gcos_refund_assert_tenant(TEXT) TO gcos_order_binding_owner;
GRANT EXECUTE ON FUNCTION public.gcos_refund_assert_ulid(TEXT, TEXT) TO gcos_order_binding_owner;
GRANT EXECUTE ON FUNCTION public.gcos_refund_occupancy(TEXT, TEXT) TO gcos_order_binding_owner;
GRANT EXECUTE ON FUNCTION public.gcos_refund_platform_visible() TO gcos_order_binding_owner;
-- financial_event RLS calls this helper; the binding DEFINER must be able to
-- evaluate the policy without receiving base-table DML or platform membership.
GRANT EXECUTE ON FUNCTION public.gcos_financial_platform_visible() TO gcos_order_binding_owner;

-- Nullable extension to the frozen refund_request table. Existing rows and
-- the 0025 functions are unchanged; v2 inserts record the binding id here and
-- leave original_journal_id NULL.
ALTER TABLE public.refund_request
  ADD COLUMN IF NOT EXISTS authoritative_binding_id CHAR(26);
-- 0025 required a journal-era refund to cite its original journal. E-stage
-- MOCK_ONLY_ORDER_BINDING must leave original_journal_id NULL; make the column
-- nullable only for this successor migration.
ALTER TABLE public.refund_request ALTER COLUMN original_journal_id DROP NOT NULL;
GRANT SELECT, INSERT ON public.refund_request,
  public.refund_status_transition, public.refund_audit_log TO gcos_order_binding_owner;

-- ---------------------------------------------------------------------------
-- 1. Binding table.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.order_settlement_evidence_binding (
  binding_id            CHAR(26)    NOT NULL,
  tenant_id             CHAR(26)    NOT NULL,
  order_id              CHAR(26)    NOT NULL,
  order_item_id         CHAR(26)    NOT NULL,
  order_no              TEXT        NOT NULL,
  quote_id              CHAR(26)    NOT NULL,
  quote_hash            CHAR(64)    NOT NULL,
  checkout_attempt_id   CHAR(26)    NOT NULL,
  payment_event_id      CHAR(26)    NOT NULL,
  payment_event_ref     TEXT        NOT NULL,
  payment_event_digest  CHAR(64)    NOT NULL,
  financial_event_id    CHAR(26)    NOT NULL,
  financial_event_digest CHAR(64)   NOT NULL,
  journal_id            CHAR(26)    NULL,
  fact_mode             TEXT        NOT NULL,
  evidence_sha256       CHAR(64)    NOT NULL,
  policy_version        INTEGER     NOT NULL,
  amount_minor          BIGINT      NOT NULL,
  currency              CHAR(3)     NOT NULL,
  status                TEXT        NOT NULL,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT order_settlement_evidence_binding_pkey PRIMARY KEY (binding_id),
  CONSTRAINT order_binding_tenant_order_uq UNIQUE (tenant_id, order_id),
  CONSTRAINT order_binding_fact_mode_chk CHECK (fact_mode = 'MOCK_ONLY'),
  CONSTRAINT order_binding_status_chk CHECK (status = 'ACTIVE'),
  CONSTRAINT order_binding_v1_no_journal_chk CHECK (journal_id IS NULL),
  CONSTRAINT order_binding_digest_chk CHECK (
    evidence_sha256 ~ '^[0-9a-f]{64}$'
    AND payment_event_digest ~ '^[0-9a-f]{64}$'
    AND financial_event_digest ~ '^[0-9a-f]{64}$'
    AND quote_hash ~ '^[0-9a-f]{64}$'
  ),
  CONSTRAINT order_binding_ulid_chk CHECK (
    binding_id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'
    AND tenant_id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'
    AND order_id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'
    AND order_item_id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'
    AND quote_id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'
    AND checkout_attempt_id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'
    AND payment_event_id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'
    AND financial_event_id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'
  ),
  CONSTRAINT order_binding_amount_chk CHECK (amount_minor > 0),
  CONSTRAINT order_binding_currency_chk CHECK (currency ~ '^[A-Z]{3}$'),
  CONSTRAINT order_binding_policy_chk CHECK (policy_version = 1),
  CONSTRAINT order_binding_order_fk FOREIGN KEY (order_id, tenant_id)
    REFERENCES public.customer_order(id, tenant_id),
  CONSTRAINT order_binding_item_fk FOREIGN KEY (order_item_id, tenant_id)
    REFERENCES public.order_item(id, tenant_id),
  CONSTRAINT order_binding_quote_fk FOREIGN KEY (quote_id, tenant_id)
    REFERENCES public.quote(id, tenant_id),
  CONSTRAINT order_binding_checkout_fk FOREIGN KEY (checkout_attempt_id, tenant_id)
    REFERENCES public.checkout_attempt(id, tenant_id),
  CONSTRAINT order_binding_event_fk FOREIGN KEY (financial_event_id)
    REFERENCES public.financial_event(event_id)
);

ALTER TABLE public.order_settlement_evidence_binding OWNER TO gcos_order_binding_owner;
ALTER TABLE public.order_settlement_evidence_binding ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_settlement_evidence_binding FORCE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename = 'order_settlement_evidence_binding'
       AND policyname = 'order_binding_owner_all'
  ) THEN
    CREATE POLICY order_binding_owner_all
      ON public.order_settlement_evidence_binding
      TO gcos_order_binding_owner
      USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename = 'order_settlement_evidence_binding'
       AND policyname = 'order_binding_tenant_isolation'
  ) THEN
    CREATE POLICY order_binding_tenant_isolation
      ON public.order_settlement_evidence_binding
      USING (tenant_id = public.gcos_tenant_id())
      WITH CHECK (tenant_id = public.gcos_tenant_id());
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS order_binding_tenant_created_idx
  ON public.order_settlement_evidence_binding (tenant_id, created_at DESC);

REVOKE ALL ON TABLE public.order_settlement_evidence_binding
  FROM PUBLIC, gcos_app, gcos_test_app, gcos_financial_platform_app, gcos_refund_platform_app;

-- ---------------------------------------------------------------------------
-- 2. Immutability guard.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_order_binding_reject_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $fn$
BEGIN
  RAISE EXCEPTION 'ORDER_BINDING_IMMUTABLE' USING ERRCODE = '22023';
END
$fn$;
ALTER FUNCTION public.gcos_order_binding_reject_mutation() OWNER TO gcos_order_binding_owner;
REVOKE ALL ON FUNCTION public.gcos_order_binding_reject_mutation() FROM PUBLIC;

DROP TRIGGER IF EXISTS order_binding_immutable_trg
  ON public.order_settlement_evidence_binding;
CREATE TRIGGER order_binding_immutable_trg
BEFORE UPDATE OR DELETE ON public.order_settlement_evidence_binding
FOR EACH ROW EXECUTE FUNCTION public.gcos_order_binding_reject_mutation();

-- ---------------------------------------------------------------------------
-- 3. Controlled DEFINER writer.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_order_binding_insert_v1(p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_tenant          TEXT := p_payload->>'tenantId';
  v_order_id        TEXT := p_payload->>'orderId';
  v_item_id         TEXT := p_payload->>'orderItemId';
  v_quote_id        TEXT := p_payload->>'quoteId';
  v_attempt_id      TEXT := p_payload->>'checkoutAttemptId';
  v_payment_event_id TEXT := p_payload->>'paymentEventId';
  v_external_ref    TEXT := p_payload->>'paymentEventRef';
  v_fin_event_id    TEXT := p_payload->>'financialEventId';
  v_canonical       JSON;
  v_expected_sha    TEXT;
  v_payment_digest  TEXT;
  v_fin_record      RECORD;
  v_existing        RECORD;
  v_binding_id      TEXT := p_payload->>'bindingId';
BEGIN
  PERFORM public.gcos_refund_assert_tenant(v_tenant);
  PERFORM public.gcos_refund_assert_ulid(v_order_id, 'orderId');
  PERFORM public.gcos_refund_assert_ulid(v_item_id, 'orderItemId');
  PERFORM public.gcos_refund_assert_ulid(v_quote_id, 'quoteId');
  PERFORM public.gcos_refund_assert_ulid(v_attempt_id, 'checkoutAttemptId');
  PERFORM public.gcos_refund_assert_ulid(v_payment_event_id, 'paymentEventId');
  PERFORM public.gcos_refund_assert_ulid(v_fin_event_id, 'financialEventId');
  PERFORM public.gcos_refund_assert_ulid(v_binding_id, 'bindingId');

  IF p_payload->>'factMode' IS DISTINCT FROM 'MOCK_ONLY'
     OR p_payload->>'journalId' IS NOT NULL THEN
    RAISE EXCEPTION 'ORDER_BINDING_FACT_MODE_INVALID' USING ERRCODE = '22023';
  END IF;
  IF p_payload->>'amountMinor' IS NULL OR (p_payload->>'amountMinor')::BIGINT <= 0 THEN
    RAISE EXCEPTION 'ORDER_BINDING_AMOUNT_INVALID' USING ERRCODE = '22023';
  END IF;
  IF p_payload->>'currency' !~ '^[A-Z]{3}$' THEN
    RAISE EXCEPTION 'ORDER_BINDING_CURRENCY_INVALID' USING ERRCODE = '22023';
  END IF;

  -- Order, item and quote must be the same tenant/order and quote must be consumed.
  IF NOT EXISTS (
    SELECT 1 FROM public.customer_order o
     WHERE o.id = v_order_id::CHARACTER(26)
       AND o.tenant_id = v_tenant::CHARACTER(26)
       AND o.order_no = p_payload->>'orderNo'
       AND o.status = 'paid'
  ) THEN
    RAISE EXCEPTION 'ORDER_BINDING_ORDER_MISMATCH' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.order_item i
     WHERE i.id = v_item_id::CHARACTER(26)
       AND i.tenant_id = v_tenant::CHARACTER(26)
       AND i.order_id = v_order_id::CHARACTER(26)
  ) THEN
    RAISE EXCEPTION 'ORDER_BINDING_ITEM_MISMATCH' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.quote q
     WHERE q.id = v_quote_id::CHARACTER(26)
       AND q.tenant_id = v_tenant::CHARACTER(26)
       AND q.status = 'consumed'
       AND q.consumed_order_id = v_order_id::CHARACTER(26)
       AND q.request_hash = p_payload->>'quoteHash'
       AND q.buyer_payable_total_minor::TEXT = p_payload->>'amountMinor'
       AND q.transaction_currency = p_payload->>'currency'
  ) THEN
    RAISE EXCEPTION 'ORDER_BINDING_QUOTE_MISMATCH' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.checkout_attempt a
     WHERE a.id = v_attempt_id::CHARACTER(26)
       AND a.tenant_id = v_tenant::CHARACTER(26)
       AND a.status = 'succeeded'
       AND a.order_id = v_order_id::CHARACTER(26)
       AND a.order_no = p_payload->>'orderNo'
       AND a.quote_id = v_quote_id::CHARACTER(26)
  ) THEN
    RAISE EXCEPTION 'ORDER_BINDING_CHECKOUT_MISMATCH' USING ERRCODE = '22023';
  END IF;

  -- Payment event must be the first immutable inbox record for this attempt.
  SELECT i.first_digest INTO v_payment_digest
    FROM public.provider_event_inbox i
   WHERE i.tenant_id = v_tenant::CHARACTER(26)
     AND i.payment_intent_id = v_attempt_id::CHARACTER(26)
     AND i.external_event_id = v_external_ref;
  IF v_payment_digest IS NULL OR v_payment_digest <> p_payload->>'paymentEventDigest' THEN
    RAISE EXCEPTION 'ORDER_BINDING_PAYMENT_EVENT_MISMATCH' USING ERRCODE = '22023';
  END IF;

  -- FinancialEvent must exist, be observed, and agree with amount/currency/digest.
  SELECT e.first_digest, e.amount_minor, e.currency, e.recorded_state
    INTO v_fin_record
    FROM public.financial_event e
   WHERE e.event_id = v_fin_event_id::CHARACTER(26)
     AND e.tenant_id = v_tenant::CHARACTER(26);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_BINDING_FINANCIAL_EVENT_MISSING' USING ERRCODE = '22023';
  END IF;
  IF v_fin_record.first_digest <> p_payload->>'financialEventDigest'
     OR v_fin_record.amount_minor::TEXT <> p_payload->>'amountMinor'
     OR v_fin_record.currency <> p_payload->>'currency'
     OR v_fin_record.recorded_state <> 'OBSERVED' THEN
    RAISE EXCEPTION 'ORDER_BINDING_FINANCIAL_EVENT_MISMATCH' USING ERRCODE = '22023';
  END IF;

  -- Canonical digest. Keys and value types must match the TypeScript builder.
  -- json_build_object preserves argument order; the TypeScript builder uses
  -- the identical key order. Do not replace with jsonb_build_object.
  v_canonical := json_build_object(
    'factMode', p_payload->>'factMode',
    'tenantId', p_payload->>'tenantId',
    'orderId', p_payload->>'orderId',
    'orderItemId', p_payload->>'orderItemId',
    'quoteId', p_payload->>'quoteId',
    'quoteHash', p_payload->>'quoteHash',
    'checkoutAttemptId', p_payload->>'checkoutAttemptId',
    'paymentEventId', p_payload->>'paymentEventId',
    'paymentEventRef', p_payload->>'paymentEventRef',
    'financialEventId', p_payload->>'financialEventId',
    'journalId', p_payload->'journalId',
    'amountMinor', p_payload->>'amountMinor',
    'currency', p_payload->>'currency',
    'policyVersion', p_payload->>'policyVersion'
  );
  v_expected_sha := encode(digest(convert_to(v_canonical::text, 'UTF8'), 'sha256'), 'hex');
  IF v_expected_sha <> p_payload->>'evidenceSha256' THEN
    RAISE EXCEPTION 'ORDER_BINDING_DIGEST_MISMATCH' USING ERRCODE = '22023';
  END IF;

  SELECT b.binding_id, b.evidence_sha256 INTO v_existing
    FROM public.order_settlement_evidence_binding b
   WHERE b.tenant_id = v_tenant::CHARACTER(26)
     AND b.order_id = v_order_id::CHARACTER(26);
  IF FOUND THEN
    IF v_existing.evidence_sha256 <> v_expected_sha THEN
      RAISE EXCEPTION 'ORDER_BINDING_DIGEST_CONFLICT' USING ERRCODE = '22023';
    END IF;
    RETURN jsonb_build_object(
      'bindingId', v_existing.binding_id,
      'evidenceSha256', v_existing.evidence_sha256,
      'duplicate', TRUE
    );
  END IF;

  INSERT INTO public.order_settlement_evidence_binding (
    binding_id, tenant_id, order_id, order_item_id, order_no, quote_id, quote_hash,
    checkout_attempt_id, payment_event_id, payment_event_ref, payment_event_digest,
    financial_event_id, financial_event_digest, journal_id, fact_mode,
    evidence_sha256, policy_version, amount_minor, currency, status, created_at
  ) VALUES (
    v_binding_id::CHARACTER(26), v_tenant::CHARACTER(26), v_order_id::CHARACTER(26),
    v_item_id::CHARACTER(26), p_payload->>'orderNo', v_quote_id::CHARACTER(26),
    p_payload->>'quoteHash', v_attempt_id::CHARACTER(26), v_payment_event_id::CHARACTER(26),
    v_external_ref, p_payload->>'paymentEventDigest', v_fin_event_id::CHARACTER(26),
    p_payload->>'financialEventDigest', NULL, 'MOCK_ONLY', v_expected_sha,
    1, (p_payload->>'amountMinor')::BIGINT, p_payload->>'currency', 'ACTIVE', now()
  );

  RETURN jsonb_build_object(
    'bindingId', v_binding_id,
    'evidenceSha256', v_expected_sha,
    'duplicate', FALSE
  );
END
$fn$;
ALTER FUNCTION public.gcos_order_binding_insert_v1(JSONB) OWNER TO gcos_order_binding_owner;

-- ---------------------------------------------------------------------------
-- 4. Tenant reader.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_order_binding_get_v1(
  p_tenant_id TEXT, p_order_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_binding JSONB;
BEGIN
  PERFORM public.gcos_refund_assert_tenant(p_tenant_id);
  PERFORM public.gcos_refund_assert_ulid(p_order_id, 'orderId');

  SELECT to_jsonb(b) INTO v_binding
    FROM public.order_settlement_evidence_binding b
   WHERE b.tenant_id = p_tenant_id::CHARACTER(26)
     AND b.order_id = p_order_id::CHARACTER(26);
  RETURN v_binding;
END
$fn$;
ALTER FUNCTION public.gcos_order_binding_get_v1(TEXT, TEXT) OWNER TO gcos_order_binding_owner;

-- ---------------------------------------------------------------------------
-- 5. Refund context v2. Binding only; no tenant_latest_journal fallback.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_refund_load_order_context_v2(
  p_tenant_id TEXT, p_order_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_ctx JSONB;
  v_item JSONB;
  v_ent JSONB;
  v_binding JSONB;
  v_evidence_mode TEXT := 'NO_AUTHORITATIVE_BINDING';
  v_buyer_ref TEXT;
  v_quote_id CHAR(26);
  v_quote JSONB;
  v_ent_id CHAR(26);
  v_ent_status TEXT;
  v_signal TEXT := 'NONE';
  v_order_item_id CHAR(26);
  v_journal_id CHAR(26);
BEGIN
  PERFORM public.gcos_refund_assert_tenant(p_tenant_id);
  PERFORM public.gcos_refund_assert_ulid(p_order_id, 'orderId');

  SELECT jsonb_build_object(
    'orderId', o.id, 'tenantId', o.tenant_id, 'orderNo', o.order_no,
    'productId', o.product_id, 'orderStatus', o.status,
    'orderAmountMinor', o.amount_minor, 'currency', o.pricing_currency
  ) INTO v_ctx
  FROM public.customer_order o
  WHERE o.id = p_order_id::CHARACTER(26) AND o.tenant_id = p_tenant_id::CHARACTER(26);

  IF v_ctx IS NULL THEN
    RAISE EXCEPTION 'REFUND_ORDER_CONTEXT_NOT_FOUND' USING ERRCODE = '22023';
  END IF;
  IF v_ctx->>'orderStatus' <> 'paid' THEN
    RAISE EXCEPTION 'REFUND_ORDER_NOT_PAID' USING ERRCODE = '22023';
  END IF;

  SELECT jsonb_agg(jsonb_build_object(
    'orderItemId', i.id, 'productId', i.product_id,
    'amountMinor', i.amount_minor, 'currency', i.pricing_currency
  )), min(i.id)
  INTO v_item, v_order_item_id
  FROM public.order_item i
  WHERE i.order_id = p_order_id::CHARACTER(26) AND i.tenant_id = p_tenant_id::CHARACTER(26);

  SELECT jsonb_agg(jsonb_build_object('entitlementId', e.id, 'status', e.status))
  INTO v_ent
  FROM public.delivery_entitlement e
  WHERE e.order_id = p_order_id::CHARACTER(26) AND e.tenant_id = p_tenant_id::CHARACTER(26);

  SELECT e.id, e.status INTO v_ent_id, v_ent_status
  FROM public.delivery_entitlement e
  WHERE e.order_id = p_order_id::CHARACTER(26) AND e.tenant_id = p_tenant_id::CHARACTER(26)
  ORDER BY e.created_at LIMIT 1;

  SELECT a.buyer_ref INTO v_buyer_ref
  FROM public.guest_order_trust_anchor a
  WHERE a.order_id = p_order_id::CHARACTER(26) AND a.tenant_id = p_tenant_id::CHARACTER(26)
    AND a.anchor_state = 'ACTIVE'
  ORDER BY a.created_at DESC LIMIT 1;

  SELECT b.status INTO v_signal
  FROM public.order_fulfillment_bridge b
  WHERE b.order_id = p_order_id::CHARACTER(26) AND b.tenant_id = p_tenant_id::CHARACTER(26)
  ORDER BY b.created_at DESC LIMIT 1;
  IF v_signal IS DISTINCT FROM 'CANDIDATE' THEN v_signal := 'NONE'; END IF;

  -- The ONLY authoritative evidence source is this order's own binding.
  SELECT to_jsonb(b) INTO v_binding
  FROM public.order_settlement_evidence_binding b
  WHERE b.tenant_id = p_tenant_id::CHARACTER(26)
    AND b.order_id = p_order_id::CHARACTER(26)
    AND b.fact_mode = 'MOCK_ONLY'
    AND b.status = 'ACTIVE';

  IF v_binding IS NOT NULL THEN
    v_evidence_mode := 'MOCK_ONLY_ORDER_BINDING';
    v_quote_id := (v_binding->>'quote_id')::CHARACTER(26);
    v_journal_id := NULL;
  ELSE
    -- Legacy orders: quote may be shown for explanation only; never authoritative.
    SELECT b.quote_id INTO v_quote_id
      FROM public.order_fulfillment_bridge b
     WHERE b.order_id = p_order_id::CHARACTER(26) AND b.tenant_id = p_tenant_id::CHARACTER(26)
     ORDER BY b.created_at DESC LIMIT 1;
    v_journal_id := NULL;
  END IF;

  IF v_quote_id IS NOT NULL THEN
    SELECT jsonb_build_object(
      'quoteId', q.id, 'quoteHash', q.request_hash,
      'productAmountMinor', q.product_amount_minor::TEXT,
      'buyerPlatformFeeMinor', q.buyer_platform_fee_minor::TEXT,
      'merchantCommissionMinor', q.merchant_commission_minor::TEXT,
      'buyerPayableTotalMinor', q.buyer_payable_total_minor::TEXT,
      'merchantNetAmountMinor', q.merchant_net_amount_minor::TEXT,
      'pricingCurrency', q.pricing_currency,
      'transactionCurrency', q.transaction_currency,
      'feePolicyVersion', 1
    ) INTO v_quote
    FROM public.quote q
    WHERE q.id = v_quote_id AND q.tenant_id = p_tenant_id::CHARACTER(26);
  END IF;

  RETURN v_ctx || jsonb_build_object(
    'buyerRef', v_buyer_ref,
    'orderItemId', v_order_item_id,
    'items', COALESCE(v_item, '[]'::jsonb),
    'entitlements', COALESCE(v_ent, '[]'::jsonb),
    'entitlementId', v_ent_id,
    'entitlementStatus', v_ent_status,
    'quoteSnapshot', v_quote,
    'arOutstandingMinor', 0,
    'fulfillmentSignal', COALESCE(v_signal, 'NONE'),
    'originalJournalId', v_journal_id,
    'journalId', v_journal_id,
    'evidenceMode', v_evidence_mode,
    'binding', v_binding,
    'bindingId', v_binding->>'binding_id',
    'bindingEvidenceSha256', v_binding->>'evidence_sha256',
    'paymentEventRef', v_binding->>'payment_event_ref',
    'financialEventId', v_binding->>'financial_event_id'
  );
END
$fn$;
ALTER FUNCTION public.gcos_refund_load_order_context_v2(TEXT, TEXT) OWNER TO gcos_order_binding_owner;

-- ---------------------------------------------------------------------------
-- 6. Future-F verifier. No alias and no F implementation is granted here.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_order_binding_verify_v1(
  p_token_hash TEXT, p_tenant_id TEXT, p_order_id TEXT, p_evidence_sha256 TEXT
)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_binding JSONB;
BEGIN
  PERFORM public.gcos_refund_assert_tenant(p_tenant_id);
  PERFORM public.gcos_refund_assert_ulid(p_order_id, 'orderId');
  IF p_evidence_sha256 IS NULL OR p_evidence_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'ORDER_BINDING_VERIFY_DIGEST_INVALID' USING ERRCODE = '22023';
  END IF;

  SELECT to_jsonb(b) INTO v_binding
    FROM public.order_settlement_evidence_binding b
   WHERE b.tenant_id = p_tenant_id::CHARACTER(26)
     AND b.order_id = p_order_id::CHARACTER(26)
     AND b.evidence_sha256 = p_evidence_sha256
     AND b.fact_mode = 'MOCK_ONLY'
     AND b.status = 'ACTIVE';
  IF v_binding IS NULL THEN
    RETURN jsonb_build_object('verified', FALSE, 'reason', 'ORDER_BINDING_NOT_FOUND');
  END IF;
  RETURN jsonb_build_object(
    'verified', TRUE,
    'factMode', 'MOCK_ONLY',
    'journalId', NULL,
    'tokenHash', p_token_hash,
    'bindingId', v_binding->>'binding_id',
    'evidenceSha256', v_binding->>'evidence_sha256'
  );
END
$fn$;
ALTER FUNCTION public.gcos_order_binding_verify_v1(TEXT, TEXT, TEXT, TEXT) OWNER TO gcos_order_binding_owner;

-- ---------------------------------------------------------------------------
-- 7. Refund request insert v2. Same R2 invariants as 0025, but authoritative
--    evidence is the order binding; original_journal_id stays NULL.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_refund_insert_request_v2(p_payload JSONB)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_tenant    TEXT := p_payload->>'tenantId';
  v_refund_id TEXT := p_payload->>'refundId';
  v_item_id   TEXT := p_payload->>'orderItemId';
  v_idem      TEXT := p_payload->>'idempotencyKey';
  v_amount    BIGINT := (p_payload->>'amountMinor')::BIGINT;
  v_principal BIGINT := (p_payload->>'principalMinor')::BIGINT;
  v_occupied  BIGINT;
  v_item_amt  BIGINT;
  v_existing  TEXT;
  v_ctx       JSONB;
  v_binding   JSONB;
BEGIN
  PERFORM public.gcos_refund_assert_tenant(v_tenant);
  PERFORM public.gcos_refund_assert_ulid(v_refund_id, 'refundId');
  PERFORM public.gcos_refund_assert_ulid(p_payload->>'orderId', 'orderId');
  PERFORM public.gcos_refund_assert_ulid(v_item_id, 'orderItemId');
  PERFORM public.gcos_refund_assert_ulid(p_payload->>'productId', 'productId');
  PERFORM public.gcos_refund_assert_ulid(p_payload->>'bindingId', 'bindingId');
  IF p_payload->>'bindingEvidenceSha256' !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'REFUND_BINDING_DIGEST_INVALID' USING ERRCODE = '22023';
  END IF;
  IF p_payload->>'buyerRef' IS NULL
     OR (length(p_payload->>'buyerRef') <> 26
         AND NOT (length(p_payload->>'buyerRef') = 32
                  AND left(p_payload->>'buyerRef', 6) = 'guest_')) THEN
    RAISE EXCEPTION 'REFUND_BUYER_REF_INVALID' USING ERRCODE = '22023';
  END IF;

  SELECT refund_id INTO v_existing
    FROM public.refund_request
   WHERE tenant_id = v_tenant::CHARACTER(26)
     AND order_item_id = v_item_id::CHARACTER(26)
     AND idempotency_key = v_idem;
  IF FOUND THEN
    IF (SELECT amount_minor FROM public.refund_request
         WHERE refund_id = v_existing AND tenant_id = v_tenant::CHARACTER(26))
       IS DISTINCT FROM v_amount
       OR (SELECT currency FROM public.refund_request
            WHERE refund_id = v_existing AND tenant_id = v_tenant::CHARACTER(26))
          IS DISTINCT FROM (p_payload->>'currency')::CHARACTER(3)
       OR (SELECT reason FROM public.refund_request
            WHERE refund_id = v_existing AND tenant_id = v_tenant::CHARACTER(26))
          IS DISTINCT FROM (p_payload->>'reason') THEN
      RAISE EXCEPTION 'REFUND_STATE_CONFLICT: same idempotency key, different request'
        USING ERRCODE = '22023';
    END IF;
    RETURN v_existing;
  END IF;

  IF v_amount IS NULL OR v_amount <= 0 OR v_amount > 9007199254740991 THEN
    RAISE EXCEPTION 'REFUND_AMOUNT_INVALID' USING ERRCODE = '22023';
  END IF;
  IF v_principal IS NULL OR v_principal < v_amount OR v_principal > 9007199254740991 THEN
    RAISE EXCEPTION 'REFUND_PRINCIPAL_INVALID' USING ERRCODE = '22023';
  END IF;

  v_ctx := public.gcos_refund_load_order_context_v2(v_tenant, p_payload->>'orderId');
  IF v_ctx->>'evidenceMode' IS DISTINCT FROM 'MOCK_ONLY_ORDER_BINDING' THEN
    RAISE EXCEPTION 'REFUND_AUTHORITATIVE_EVIDENCE_MISSING' USING ERRCODE = '22023';
  END IF;
  SELECT to_jsonb(b) INTO v_binding FROM public.order_settlement_evidence_binding b
   WHERE b.tenant_id = v_tenant::CHARACTER(26)
     AND b.order_id = (p_payload->>'orderId')::CHARACTER(26)
     AND b.binding_id = (p_payload->>'bindingId')::CHARACTER(26)
     AND b.evidence_sha256 = p_payload->>'bindingEvidenceSha256'
     AND b.fact_mode = 'MOCK_ONLY'
     AND b.status = 'ACTIVE';
  IF v_binding IS NULL THEN
    RAISE EXCEPTION 'REFUND_BINDING_EVIDENCE_MISMATCH' USING ERRCODE = '22023';
  END IF;

  SELECT amount_minor INTO v_item_amt
    FROM public.order_item
   WHERE id = v_item_id::CHARACTER(26) AND tenant_id = v_tenant::CHARACTER(26);
  IF v_item_amt IS NULL THEN
    RAISE EXCEPTION 'REFUND_ORDER_ITEM_NOT_FOUND' USING ERRCODE = '22023';
  END IF;
  IF (p_payload->>'currency') IS NULL OR (p_payload->>'currency') <> v_ctx->>'currency' THEN
    RAISE EXCEPTION 'REFUND_CURRENCY_MISMATCH' USING ERRCODE = '22023';
  END IF;

  v_occupied := public.gcos_refund_occupancy(v_tenant, v_item_id);
  IF v_occupied + v_amount > v_item_amt THEN
    RAISE EXCEPTION 'REFUND_LIMIT_EXCEEDED_ITEM' USING ERRCODE = '23514';
  END IF;
  IF v_occupied + v_amount > v_principal THEN
    RAISE EXCEPTION 'REFUND_LIMIT_EXCEEDED_PRINCIPAL' USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.refund_request (
    refund_id, tenant_id, order_id, order_item_id, order_no, product_id, buyer_ref,
    amount_minor, principal_minor, currency, reason, status, generation, reserved_minor,
    provider_status, provider_fund_source, ledger_status, idempotency_key,
    is_mock_refund, is_full_refund, cumulative_refund_minor, refund_increment_minor,
    quote_snapshot_jsonb, original_journal_id, authoritative_binding_id,
    ar_outstanding_minor, entitlement_id
  ) VALUES (
    v_refund_id::CHARACTER(26), v_tenant::CHARACTER(26),
    (p_payload->>'orderId')::CHARACTER(26), v_item_id::CHARACTER(26),
    v_ctx->>'orderNo', (p_payload->>'productId')::CHARACTER(26),
    (p_payload->>'buyerRef')::CHARACTER(26),
    v_amount, v_principal, (p_payload->>'currency')::CHARACTER(3),
    p_payload->>'reason', 'REQUESTED', 1, 0,
    'NONE', 'UNKNOWN', 'NOT_ATTEMPTED', v_idem,
    TRUE, COALESCE((p_payload->>'isFullRefund')::BOOLEAN, FALSE),
    0, 0,
    COALESCE(p_payload->'quoteSnapshot', '{}'::jsonb), NULL,
    (p_payload->>'bindingId')::CHARACTER(26),
    COALESCE((p_payload->>'arOutstandingMinor')::BIGINT, 0),
    NULLIF(p_payload->>'entitlementId', '')::CHARACTER(26)
  );

  INSERT INTO public.refund_status_transition (
    transition_id, refund_id, tenant_id, from_status, to_status, actor_type,
    actor_id, reason_code, idempotency_key, from_generation, to_generation
  ) VALUES (
    p_payload->>'transitionId', v_refund_id::CHARACTER(26), v_tenant::CHARACTER(26),
    NULL, 'REQUESTED', 'BUYER', p_payload->>'actorId',
    p_payload->>'reasonCode', v_idem, 0, 1
  );

  INSERT INTO public.refund_audit_log (
    audit_id, refund_id, tenant_id, action, from_status, to_status, actor_type,
    actor_id, reason_code, idempotency_key, request_id
  ) VALUES (
    p_payload->>'auditId', v_refund_id::CHARACTER(26), v_tenant::CHARACTER(26),
    'REQUEST', NULL, 'REQUESTED', 'BUYER', p_payload->>'actorId',
    p_payload->>'reasonCode', v_idem, p_payload->>'requestId'
  );

  RETURN v_refund_id;
END
$fn$;
ALTER FUNCTION public.gcos_refund_insert_request_v2(JSONB) OWNER TO gcos_order_binding_owner;

-- ---------------------------------------------------------------------------
-- 8. Least-privilege ACL. No PUBLIC, no base-table DML for gcos_app.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.gcos_order_binding_insert_v1(jsonb)',
    'public.gcos_order_binding_get_v1(text,text)',
    'public.gcos_refund_load_order_context_v2(text,text)',
    'public.gcos_refund_insert_request_v2(jsonb)',
    'public.gcos_order_binding_verify_v1(text,text,text,text)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, gcos_app, gcos_test_app, gcos_financial_platform_app, gcos_refund_platform_app', f);
  END LOOP;
END
$$;

GRANT EXECUTE ON FUNCTION public.gcos_order_binding_insert_v1(JSONB) TO gcos_app, gcos_test_app;
GRANT EXECUTE ON FUNCTION public.gcos_order_binding_get_v1(TEXT, TEXT) TO gcos_app, gcos_test_app;
GRANT EXECUTE ON FUNCTION public.gcos_refund_load_order_context_v2(TEXT, TEXT) TO gcos_app, gcos_test_app;
GRANT EXECUTE ON FUNCTION public.gcos_refund_insert_request_v2(JSONB) TO gcos_app, gcos_test_app;
GRANT EXECUTE ON FUNCTION public.gcos_order_binding_verify_v1(TEXT, TEXT, TEXT, TEXT) TO gcos_refund_platform_app;

COMMIT;
