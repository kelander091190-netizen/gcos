-- TASK-001 退款真实库夹具（仅隔离验证库 gcos_full_mig_verify_008）
-- 目的：为 gcos_refund_insert_request_v2 / gcos_refund_transition 提供最小可退款订单链
-- 链条：app_user → tenant → store → product → customer_order(paid) → order_item
--       → guest_order_trust_anchor(ACTIVE) → quote → checkout_attempt → financial_event
--       → order_settlement_evidence_binding(MOCK_ONLY/ACTIVE)
\set ON_ERROR_STOP on

BEGIN;

INSERT INTO public.app_user (id, email, password_hash)
VALUES ('01TASK001USR00000000000001', 'task001-owner@example.test', 'task001-fixture-only')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.tenant (id, owner_user_id, name)
VALUES ('01TASK001TEN00000000000001', '01TASK001USR00000000000001', 'TASK001 fixture tenant')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.store (id, tenant_id, name, slug)
VALUES ('01TASK001STO00000000000001', '01TASK001TEN00000000000001', 'TASK001 store', 'task001-store')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.product (id, tenant_id, store_id, name, amount_minor, pricing_currency)
VALUES ('01TASK001PRD00000000000001', '01TASK001TEN00000000000001', '01TASK001STO00000000000001',
        'TASK001 product', 10000, 'USD')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.customer_order
  (id, tenant_id, order_no, store_id, product_id, buyer_email, amount_minor, pricing_currency, product_name_snapshot, status)
VALUES ('01TASK001RDR00000000000001', '01TASK001TEN00000000000001', 'GC-20261210-T001A001',
        '01TASK001STO00000000000001', '01TASK001PRD00000000000001',
        'task001-buyer@example.test', 10000, 'USD', 'TASK001 product', 'paid')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.order_item
  (id, tenant_id, order_id, product_id, product_name, amount_minor, pricing_currency)
VALUES ('01TASK001TEM00000000000001', '01TASK001TEN00000000000001', '01TASK001RDR00000000000001',
        '01TASK001PRD00000000000001', 'TASK001 product', 10000, 'USD')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.guest_order_trust_anchor
  (id, order_id, order_no, tenant_id, buyer_ref, email_digest, source_channel, quote_id, anchor_digest, anchor_state)
VALUES ('01TASK001ANC00000000000001', '01TASK001RDR00000000000001', 'GC-20261210-T001A001',
        '01TASK001TEN00000000000001', 'guest_01TASK001BYR00000000000001',
        repeat('a', 64), 'QUOTE_CHECKOUT', '01TASK001QTE00000000000001', repeat('b', 64), 'ACTIVE')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.quote
  (id, tenant_id, idempotency_key, request_hash, product_amount_minor, buyer_payable_total_minor,
   merchant_net_amount_minor, pricing_currency, display_currency, transaction_currency, settlement_currency,
   product_id, product_name_snapshot, product_amount_snapshot, product_currency_snapshot, expires_at)
VALUES ('01TASK001QTE00000000000001', '01TASK001TEN00000000000001', 'task001-quote-idem',
        repeat('c', 64), 10000, 10000, 10000, 'USD', 'USD', 'USD', 'USD',
        '01TASK001PRD00000000000001', 'TASK001 product', 10000, 'USD', now() + interval '30 minutes')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.checkout_attempt
  (id, tenant_id, buyer_ref, idempotency_key, fingerprint, quote_id, cart_id, cart_version)
VALUES ('01TASK001ATT00000000000001', '01TASK001TEN00000000000001', 'guest_01TASK001BYR00000000000001',
        'task001-attempt-idem', repeat('d', 64), '01TASK001QTE00000000000001',
        '01TASK001CRT00000000000001', 1)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.financial_event
  (event_id, tenant_id, owner_scope, event_type, source_domain, idempotency_scope, idempotency_key,
   request_hash, first_digest, amount_minor, currency, effective_at, policy_version,
   payload_sha256, recorded_state)
VALUES ('01TASK001FEV00000000000001', '01TASK001TEN00000000000001', 'TENANT', 'PAYMENT_SUCCEEDED', 'ORDER',
        'TENANT', 'task001-fevent-idem', repeat('e', 64), repeat('f', 64),
        10000, 'USD', now(), 1, repeat('0', 64), 'OBSERVED')
ON CONFLICT (event_id) DO NOTHING;

INSERT INTO public.order_settlement_evidence_binding
  (binding_id, tenant_id, order_id, order_item_id, order_no, quote_id, quote_hash,
   checkout_attempt_id, payment_event_id, payment_event_ref, payment_event_digest,
   financial_event_id, financial_event_digest, fact_mode, evidence_sha256, policy_version,
   amount_minor, currency, status)
VALUES ('01TASK001BND00000000000001', '01TASK001TEN00000000000001', '01TASK001RDR00000000000001',
        '01TASK001TEM00000000000001', 'GC-20261210-T001A001', '01TASK001QTE00000000000001', repeat('1', 64),
        '01TASK001ATT00000000000001', '01TASK001PEV00000000000001', 'task001-payment-ref', repeat('2', 64),
        '01TASK001FEV00000000000001', repeat('3', 64), 'MOCK_ONLY', repeat('4', 64), 1,
        10000, 'USD', 'ACTIVE')
ON CONFLICT (binding_id) DO NOTHING;

COMMIT;

\echo '--- 夹具计数 ---'
SELECT (SELECT count(*) FROM public.customer_order WHERE id = '01TASK001RDR00000000000001') AS orders,
       (SELECT count(*) FROM public.order_item WHERE id = '01TASK001TEM00000000000001') AS items,
       (SELECT count(*) FROM public.order_settlement_evidence_binding WHERE binding_id = '01TASK001BND00000000000001') AS bindings;

\echo '--- 订单上下文（gcos_app + 租户上下文）---'
SET LOCAL ROLE gcos_app;
SELECT set_config('app.tenant_id', '01TASK001TEN00000000000001', true);
SELECT public.gcos_refund_load_order_context_v2('01TASK001TEN00000000000001', '01TASK001RDR00000000000001') AS ctx;
