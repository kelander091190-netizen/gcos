\set ON_ERROR_STOP on

-- GCOS Commercial V1 Phase 3.1 E — isolated PG16 runtime acceptance for 0027.
-- Target: gcos_phase3_1_e_mock_binding_pg16_rt_001
-- No production database, Provider, funds, wallet, payout or KYB document data.

BEGIN;

-- ---------------------------------------------------------------------------
-- E-0 identity and migration state
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF current_database()::text <> 'gcos_phase3_1_e_mock_binding_pg16_rt_001' THEN
    RAISE EXCEPTION 'E0027_TARGET_DB_MISMATCH: %', current_database();
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.gcos_migration_current_v2
     WHERE migration_id = '0027_mock_order_binding'
       AND direction = 'UP'
       AND generation = 1
       AND file_sha256 = '67eb053b567d025cf3c39c2b2c64ed09379a45e0b4f4d49bdb663bf2c30820cb'
  ) THEN
    RAISE EXCEPTION 'E0027_MIGRATION_CURRENT_MISMATCH';
  END IF;
  RAISE NOTICE 'E0027-00 PASS identity and migration state';
END
$$;

-- ---------------------------------------------------------------------------
-- E-1 structure, RLS, owner and least-privilege ACL
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_rel OID := 'public.order_settlement_evidence_binding'::regclass;
  v_owner TEXT;
  v_definer INT;
BEGIN
  SELECT pg_get_userbyid(relowner) INTO v_owner FROM pg_class WHERE oid = v_rel;
  IF v_owner <> 'gcos_order_binding_owner' THEN
    RAISE EXCEPTION 'E0027_OWNER_MISMATCH: %', v_owner;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_class
     WHERE oid = v_rel AND relrowsecurity IS TRUE AND relforcerowsecurity IS TRUE
  ) THEN
    RAISE EXCEPTION 'E0027_RLS_NOT_FORCED';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = v_rel AND conname IN (
       'order_binding_tenant_order_uq',
       'order_binding_fact_mode_chk',
       'order_binding_status_chk',
       'order_binding_v1_no_journal_chk'
     )
    GROUP BY conname HAVING count(*) <> 1
  ) THEN
    RAISE EXCEPTION 'E0027_CONSTRAINT_MISSING';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
     WHERE p.oid = 'public.gcos_order_binding_insert_v1(jsonb)'::regprocedure
       AND p.prosecdef IS TRUE
       AND pg_get_userbyid(p.proowner) = 'gcos_order_binding_owner'
  ) THEN
    RAISE EXCEPTION 'E0027_DEFINER_OWNER_INVALID';
  END IF;
  IF has_table_privilege('gcos_app', 'public.order_settlement_evidence_binding', 'INSERT')
     OR has_table_privilege('gcos_app', 'public.order_settlement_evidence_binding', 'UPDATE')
     OR has_table_privilege('gcos_app', 'public.order_settlement_evidence_binding', 'DELETE') THEN
    RAISE EXCEPTION 'E0027_APP_BASE_DML_GRANTED';
  END IF;
  IF has_function_privilege('public', 'public.gcos_order_binding_insert_v1(jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'E0027_PUBLIC_EXECUTE_GRANTED';
  END IF;
  IF NOT has_function_privilege('gcos_app', 'public.gcos_order_binding_insert_v1(jsonb)', 'EXECUTE')
     OR NOT has_function_privilege('gcos_test_app', 'public.gcos_refund_load_order_context_v2(text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'E0027_APP_EXECUTE_MISSING';
  END IF;
  RAISE NOTICE 'E0027-01 PASS structure RLS owner and ACL';
END
$$;

-- ---------------------------------------------------------------------------
-- E-2 authoritative chain fixtures (existing tenant/order/product/financial event)
-- ---------------------------------------------------------------------------
INSERT INTO public.approved_currency (code, created_at, created_by, revoked_at)
VALUES ('USD', now(), '01J0000000000000000000000A', NULL)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.quote (
  id, tenant_id, idempotency_key, request_hash, status,
  product_amount_minor, buyer_platform_fee_minor, buyer_payable_total_minor,
  merchant_commission_minor, merchant_net_amount_minor,
  pricing_currency, display_currency, transaction_currency, settlement_currency,
  product_id, product_name_snapshot, product_desc_snapshot,
  product_amount_snapshot, product_currency_snapshot,
  expires_at, consumed_at, consumed_order_id, created_at, updated_at
) VALUES (
  '01M903C1GTAJGNGGHGWBVXJMBF', 'TJGWRCDMMR2TVNS1EQX21MG0WB',
  'e0027-quote-idem-001', repeat('a', 64), 'consumed',
  10000, 0, 10000, 0, 10000,
  'USD', 'USD', 'USD', 'USD',
  '2DGJQF3WGG8686YM1R0C7Y1DBZ', 'R2 Product', 'E0027 fixture',
  10000, 'USD',
  now() + interval '30 minutes', now(), 'E9CGVRME3RRE2W408FQEE49AG5', now(), now()
);

INSERT INTO public.checkout_attempt (
  id, tenant_id, buyer_ref, idempotency_key, fingerprint, quote_id, cart_id,
  cart_version, status, order_id, order_no, result_digest,
  created_at, updated_at
) VALUES (
  '01M903C1GTW3B9KMWHTG844MKS', 'TJGWRCDMMR2TVNS1EQX21MG0WB',
  '3K3HWR8XFYB5Z31JYMPFXKBVDP', 'e0027-checkout-idem-001',
  repeat('e', 64), '01M903C1GTAJGNGGHGWBVXJMBF',
  '01M903C1GTJV1BS659HW2GRM3W', 1, 'succeeded',
  'E9CGVRME3RRE2W408FQEE49AG5', 'GC-20260101-R2ORDER1', repeat('b', 64),
  now(), now()
);

INSERT INTO public.provider_event_inbox (
  l1_key, provider, external_event_id, tenant_id, payment_intent_id,
  first_digest, first_summary, event_type, created_at_ms, immutable
) VALUES (
  'mock:evt_e_pg16_001', 'mock', 'evt_e_pg16_001',
  'TJGWRCDMMR2TVNS1EQX21MG0WB', '01M903C1GTW3B9KMWHTG844MKS',
  repeat('b', 64), '{}', 'payment_intent.succeeded', 1796400000000, TRUE
);

DO $$
BEGIN
  RAISE NOTICE 'E0027-02 PASS authoritative chain fixtures';
END
$$;

-- ---------------------------------------------------------------------------
-- E-3 Binding insert succeeds only with the exact TypeScript canonical digest
-- ---------------------------------------------------------------------------
SET ROLE gcos_test_app;
SELECT set_config('app.tenant_id', 'TJGWRCDMMR2TVNS1EQX21MG0WB', FALSE);

SELECT public.gcos_order_binding_insert_v1(jsonb_build_object(
  'factMode', 'MOCK_ONLY',
  'tenantId', 'TJGWRCDMMR2TVNS1EQX21MG0WB',
  'orderId', 'E9CGVRME3RRE2W408FQEE49AG5',
  'orderItemId', 'SXW38AZ8SG61XXX28J1CW8KMRC',
  'quoteId', '01M903C1GTAJGNGGHGWBVXJMBF',
  'quoteHash', repeat('a', 64),
  'checkoutAttemptId', '01M903C1GTW3B9KMWHTG844MKS',
  'paymentEventId', '01M903C1GTWCZF21JVQFV762V7',
  'paymentEventRef', 'evt_e_pg16_001',
  'financialEventId', 'SZP96E1SN1WKXGN9S57MRY8CE8',
  'journalId', NULL,
  'amountMinor', '10000',
  'currency', 'USD',
  'policyVersion', '1',
  'bindingId', '01M903C1GTSMKM9BGV7XXYW0SB',
  'orderNo', 'GC-20260101-R2ORDER1',
  'paymentEventDigest', repeat('b', 64),
  'financialEventDigest', repeat('0', 64),
  'evidenceSha256', '5d3356eceef07731a7ec9bbcf41c0ad325a59fd7481f4deaa329a6ff1c6eb73b'
));
RESET ROLE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.order_settlement_evidence_binding
     WHERE binding_id = '01M903C1GTSMKM9BGV7XXYW0SB'
       AND tenant_id = 'TJGWRCDMMR2TVNS1EQX21MG0WB'
       AND order_id = 'E9CGVRME3RRE2W408FQEE49AG5'
       AND journal_id IS NULL
       AND fact_mode = 'MOCK_ONLY'
       AND status = 'ACTIVE'
       AND evidence_sha256 = '5d3356eceef07731a7ec9bbcf41c0ad325a59fd7481f4deaa329a6ff1c6eb73b'
  ) THEN
    RAISE EXCEPTION 'E0027_BINDING_NOT_PERSISTED';
  END IF;
  RAISE NOTICE 'E0027-03 PASS binding insert and no journal';
END
$$;

-- Duplicate insert with identical evidence is a no-op.
SET ROLE gcos_test_app;
SELECT public.gcos_order_binding_insert_v1(jsonb_build_object(
  'factMode', 'MOCK_ONLY',
  'tenantId', 'TJGWRCDMMR2TVNS1EQX21MG0WB',
  'orderId', 'E9CGVRME3RRE2W408FQEE49AG5',
  'orderItemId', 'SXW38AZ8SG61XXX28J1CW8KMRC',
  'quoteId', '01M903C1GTAJGNGGHGWBVXJMBF',
  'quoteHash', repeat('a', 64),
  'checkoutAttemptId', '01M903C1GTW3B9KMWHTG844MKS',
  'paymentEventId', '01M903C1GTWCZF21JVQFV762V7',
  'paymentEventRef', 'evt_e_pg16_001',
  'financialEventId', 'SZP96E1SN1WKXGN9S57MRY8CE8',
  'journalId', NULL,
  'amountMinor', '10000',
  'currency', 'USD',
  'policyVersion', '1',
  'bindingId', '01M903C1GTSMKM9BGV7XXYW0SB',
  'orderNo', 'GC-20260101-R2ORDER1',
  'paymentEventDigest', repeat('b', 64),
  'financialEventDigest', repeat('0', 64),
  'evidenceSha256', '5d3356eceef07731a7ec9bbcf41c0ad325a59fd7481f4deaa329a6ff1c6eb73b'
));
RESET ROLE;

DO $$
DECLARE
  v_count INT;
BEGIN
  SELECT count(*) INTO v_count FROM public.order_settlement_evidence_binding
   WHERE tenant_id = 'TJGWRCDMMR2TVNS1EQX21MG0WB';
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'E0027_DUPLICATE_INSERTED_ROW: %', v_count;
  END IF;
  RAISE NOTICE 'E0027-04 PASS duplicate binding no-op';
END
$$;

-- ---------------------------------------------------------------------------
-- E-4 fail-closed negative paths
-- ---------------------------------------------------------------------------
SET ROLE gcos_test_app;
DO $$
BEGIN
  BEGIN
    PERFORM public.gcos_order_binding_insert_v1(jsonb_build_object(
      'factMode', 'MOCK_ONLY',
      'tenantId', 'TJGWRCDMMR2TVNS1EQX21MG0WB',
      'orderId', 'E9CGVRME3RRE2W408FQEE49AG5',
      'orderItemId', 'SXW38AZ8SG61XXX28J1CW8KMRC',
      'quoteId', '01M903C1GTAJGNGGHGWBVXJMBF',
      'quoteHash', repeat('a', 64),
      'checkoutAttemptId', '01M903C1GTW3B9KMWHTG844MKS',
      'paymentEventId', '01M903C1GTWCZF21JVQFV762V7',
      'paymentEventRef', 'evt_e_pg16_001',
      'financialEventId', 'SZP96E1SN1WKXGN9S57MRY8CE8',
      'journalId', NULL,
      'amountMinor', '10000',
      'currency', 'USD',
      'policyVersion', '1',
      'bindingId', '01M903D3VDKYRH11YTERK364GV',
      'orderNo', 'GC-20260101-R2ORDER1',
      'paymentEventDigest', repeat('c', 64),
      'financialEventDigest', repeat('0', 64),
      'evidenceSha256', '5d3356eceef07731a7ec9bbcf41c0ad325a59fd7481f4deaa329a6ff1c6eb73b'
    ));
    RAISE EXCEPTION 'E0027_EXPECTED_PAYMENT_DIGEST_FAILURE';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    IF SQLERRM NOT LIKE 'ORDER_BINDING_PAYMENT_EVENT_MISMATCH%' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'E0027-05 PASS wrong payment digest fail-closed';
END
$$;

DO $$
BEGIN
  BEGIN
    PERFORM public.gcos_order_binding_insert_v1(jsonb_build_object(
      'factMode', 'MOCK_ONLY',
      'tenantId', 'GATCSDVZKWHPA99XZ3BX9VADMT',
      'orderId', 'E9CGVRME3RRE2W408FQEE49AG5',
      'orderItemId', 'SXW38AZ8SG61XXX28J1CW8KMRC',
      'quoteId', '01M903C1GTAJGNGGHGWBVXJMBF',
      'quoteHash', repeat('a', 64),
      'checkoutAttemptId', '01M903C1GTW3B9KMWHTG844MKS',
      'paymentEventId', '01M903C1GTWCZF21JVQFV762V7',
      'paymentEventRef', 'evt_e_pg16_001',
      'financialEventId', 'SZP96E1SN1WKXGN9S57MRY8CE8',
      'journalId', NULL,
      'amountMinor', '10000',
      'currency', 'USD',
      'policyVersion', '1',
      'bindingId', '01M903D3VE4614JZGJ99FAXFNY',
      'orderNo', 'GC-20260101-R2ORDER1',
      'paymentEventDigest', repeat('b', 64),
      'financialEventDigest', repeat('0', 64),
      'evidenceSha256', '5d3356eceef07731a7ec9bbcf41c0ad325a59fd7481f4deaa329a6ff1c6eb73b'
    ));
    RAISE EXCEPTION 'E0027_EXPECTED_TENANT_FAILURE';
  EXCEPTION WHEN SQLSTATE '42501' THEN
    IF SQLERRM NOT LIKE 'REFUND_TENANT_MISMATCH%' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'E0027-06 PASS cross-tenant fail-closed';
END
$$;

-- ---------------------------------------------------------------------------
-- E-5 refund context v2 reads only the order's own binding
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_ctx JSONB;
BEGIN
  SELECT public.gcos_refund_load_order_context_v2(
    'TJGWRCDMMR2TVNS1EQX21MG0WB', 'E9CGVRME3RRE2W408FQEE49AG5')
    INTO v_ctx;
  IF v_ctx->>'evidenceMode' IS DISTINCT FROM 'MOCK_ONLY_ORDER_BINDING'
     OR v_ctx->>'bindingId' IS DISTINCT FROM '01M903C1GTSMKM9BGV7XXYW0SB'
     OR v_ctx->>'bindingEvidenceSha256' IS DISTINCT FROM '5d3356eceef07731a7ec9bbcf41c0ad325a59fd7481f4deaa329a6ff1c6eb73b'
     OR v_ctx->>'paymentEventRef' IS DISTINCT FROM 'evt_e_pg16_001'
     OR v_ctx->>'financialEventId' IS DISTINCT FROM 'SZP96E1SN1WKXGN9S57MRY8CE8'
     OR v_ctx->>'originalJournalId' IS NOT NULL
     OR v_ctx->'quoteSnapshot'->>'quoteId' IS DISTINCT FROM '01M903C1GTAJGNGGHGWBVXJMBF' THEN
    RAISE EXCEPTION 'E0027_CONTEXT_V2_MISMATCH: %', v_ctx;
  END IF;
  RAISE NOTICE 'E0027-07 PASS refund context v2 binding-only';
END
$$;

SELECT set_config('app.tenant_id', 'GATCSDVZKWHPA99XZ3BX9VADMT', FALSE);
DO $$
DECLARE
  v_ctx JSONB;
BEGIN
  SELECT public.gcos_refund_load_order_context_v2(
    'GATCSDVZKWHPA99XZ3BX9VADMT', 'PTRYFMNFFMB1RCE0N856HGD3J4')
    INTO v_ctx;
  IF v_ctx->>'evidenceMode' IS DISTINCT FROM 'NO_AUTHORITATIVE_BINDING'
     OR v_ctx->>'bindingId' IS NOT NULL THEN
    RAISE EXCEPTION 'E0027_LEGACY_CONTEXT_MISMATCH: %', v_ctx;
  END IF;
  RAISE NOTICE 'E0027-08 PASS no-binding order remains non-authoritative';
END
$$;

SELECT set_config('app.tenant_id', 'TJGWRCDMMR2TVNS1EQX21MG0WB', FALSE);

-- ---------------------------------------------------------------------------
-- E-6 platform verifier and v2 refund insert
-- ---------------------------------------------------------------------------
RESET ROLE;
SET ROLE gcos_refund_platform_app;
DO $$
DECLARE
  v_ok JSONB;
  v_bad JSONB;
BEGIN
  SELECT public.gcos_order_binding_verify_v1(
    repeat('d', 64), 'TJGWRCDMMR2TVNS1EQX21MG0WB',
    'E9CGVRME3RRE2W408FQEE49AG5',
    '5d3356eceef07731a7ec9bbcf41c0ad325a59fd7481f4deaa329a6ff1c6eb73b')
    INTO v_ok;
  SELECT public.gcos_order_binding_verify_v1(
    repeat('d', 64), 'TJGWRCDMMR2TVNS1EQX21MG0WB',
    'E9CGVRME3RRE2W408FQEE49AG5', repeat('f', 64))
    INTO v_bad;
  IF v_ok->>'verified' IS DISTINCT FROM 'true'
     OR v_ok->>'journalId' IS NOT NULL
     OR v_bad->>'verified' IS DISTINCT FROM 'false' THEN
    RAISE EXCEPTION 'E0027_VERIFIER_MISMATCH: ok=%, bad=%', v_ok, v_bad;
  END IF;
  RAISE NOTICE 'E0027-09 PASS platform binding verifier';
END
$$;
RESET ROLE;

SET ROLE gcos_test_app;
SELECT public.gcos_refund_insert_request_v2(jsonb_build_object(
  'tenantId', 'TJGWRCDMMR2TVNS1EQX21MG0WB',
  'refundId', '01M903D3VEH3465DF92QB78SE8',
  'orderId', 'E9CGVRME3RRE2W408FQEE49AG5',
  'orderItemId', 'SXW38AZ8SG61XXX28J1CW8KMRC',
  'productId', '2DGJQF3WGG8686YM1R0C7Y1DBZ',
  'bindingId', '01M903C1GTSMKM9BGV7XXYW0SB',
  'bindingEvidenceSha256', '5d3356eceef07731a7ec9bbcf41c0ad325a59fd7481f4deaa329a6ff1c6eb73b',
  'buyerRef', '3K3HWR8XFYB5Z31JYMPFXKBVDP',
  'amountMinor', '1000',
  'principalMinor', '10000',
  'currency', 'USD',
  'reason', 'E0027 mock binding refund',
  'idempotencyKey', 'e0027-refund-idem-001',
  'isFullRefund', FALSE,
  'quoteSnapshot', jsonb_build_object('quoteId', '01M903C1GTAJGNGGHGWBVXJMBF'),
  'transitionId', '01M903D3VECMXZHXGWDVWSDAKX',
  'auditId', '01M903D3VDKYRH11YTERK364GV',
  'actorId', '3K3HWR8XFYB5Z31JYMPFXKBVDP',
  'reasonCode', 'BUYER_REFUND_REQUESTED',
  'requestId', 'req_e0027_001'
));
RESET ROLE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.refund_request
     WHERE tenant_id = 'TJGWRCDMMR2TVNS1EQX21MG0WB'
       AND refund_id = '01M903D3VEH3465DF92QB78SE8'
       AND authoritative_binding_id = '01M903C1GTSMKM9BGV7XXYW0SB'
       AND original_journal_id IS NULL
  ) THEN
    RAISE EXCEPTION 'E0027_REFUND_V2_NOT_PERSISTED';
  END IF;
  RAISE NOTICE 'E0027-10 PASS refund insert v2 binding persistence';
END
$$;

-- ---------------------------------------------------------------------------
-- E-7 append-only immutability
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  BEGIN
    UPDATE public.order_settlement_evidence_binding
       SET status = 'ACTIVE'
     WHERE binding_id = '01M903C1GTSMKM9BGV7XXYW0SB';
    RAISE EXCEPTION 'E0027_EXPECTED_IMMUTABILITY_FAILURE';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    IF SQLERRM NOT LIKE 'ORDER_BINDING_IMMUTABLE%' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'E0027-11 PASS binding append-only immutability';
END
$$;

COMMIT;
