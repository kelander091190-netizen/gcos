-- TASK-001 退款真实库写入/读取/幂等/冲突验证（gcos_app + 租户上下文，真实 DEFINER 函数）
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ROLE gcos_app;
SELECT set_config('app.tenant_id', '01TASK001TEN00000000000001', true);

\echo '=== 1. 订单上下文（真实表读取）==='
SELECT (public.gcos_refund_load_order_context_v2('01TASK001TEN00000000000001','01TASK001RDR00000000000001'))->>'evidenceMode' AS evidence_mode,
       (public.gcos_refund_load_order_context_v2('01TASK001TEN00000000000001','01TASK001RDR00000000000001'))->>'orderStatus' AS order_status,
       (public.gcos_refund_load_order_context_v2('01TASK001TEN00000000000001','01TASK001RDR00000000000001'))->>'buyerRef' AS buyer_ref;

\echo '=== 2. 写入退款请求（REQUESTED + transition + audit）==='
SELECT public.gcos_refund_insert_request_v2(jsonb_build_object(
  'tenantId', '01TASK001TEN00000000000001',
  'refundId', '01TASK001RFD00000000000001',
  'orderId', '01TASK001RDR00000000000001',
  'orderItemId', '01TASK001TEM00000000000001',
  'productId', '01TASK001PRD00000000000001',
  'buyerRef', 'guest_01TASK001BYR00000000000001',
  'amountMinor', '4000',
  'principalMinor', '10000',
  'currency', 'USD',
  'reason', 'TASK001 real-db write verification',
  'idempotencyKey', 'task001-refund-idem-1',
  'isFullRefund', false,
  'quoteSnapshot', jsonb_build_object('productAmountMinor', 10000, 'pricingCurrency', 'USD'),
  'arOutstandingMinor', '10000',
  'transitionId', '01TASK001TRN00000000000001',
  'auditId', '01TASK001AUD00000000000001',
  'actorId', 'guest_01TASK001BYR00000000000001',
  'reasonCode', 'BUYER_REFUND_REQUESTED',
  'requestId', '01TASK001REQ00000000000001',
  'bindingId', '01TASK001BND00000000000001',
  'bindingEvidenceSha256', repeat('4', 64)
)) AS refund_id;

\echo '=== 3. 读取退款记录 ==='
SELECT (public.gcos_refund_get('01TASK001TEN00000000000001','01TASK001RFD00000000000001'))->>'status' AS status,
       (public.gcos_refund_get('01TASK001TEN00000000000001','01TASK001RFD00000000000001'))->>'generation' AS generation,
       (public.gcos_refund_get('01TASK001TEN00000000000001','01TASK001RFD00000000000001'))->>'amountMinor' AS amount_minor,
       (public.gcos_refund_get('01TASK001TEN00000000000001','01TASK001RFD00000000000001'))->>'buyerRef' AS buyer_ref;

\echo '=== 4. 审计读取 ==='
SELECT jsonb_array_length(public.gcos_refund_get_audits('01TASK001TEN00000000000001','01TASK001RFD00000000000001')) AS audit_count;

\echo '=== 5. 幂等重放（同 key 同载荷 → 返回同一 refundId，不新增行）==='
SELECT public.gcos_refund_insert_request_v2(jsonb_build_object(
  'tenantId', '01TASK001TEN00000000000001',
  'refundId', '01TASK001RFD00000000000002',
  'orderId', '01TASK001RDR00000000000001',
  'orderItemId', '01TASK001TEM00000000000001',
  'productId', '01TASK001PRD00000000000001',
  'buyerRef', 'guest_01TASK001BYR00000000000001',
  'amountMinor', '4000',
  'principalMinor', '10000',
  'currency', 'USD',
  'reason', 'TASK001 real-db write verification',
  'idempotencyKey', 'task001-refund-idem-1',
  'isFullRefund', false,
  'quoteSnapshot', jsonb_build_object('productAmountMinor', 10000, 'pricingCurrency', 'USD'),
  'arOutstandingMinor', '10000',
  'transitionId', '01TASK001TRN00000000000003',
  'auditId', '01TASK001AUD00000000000003',
  'actorId', 'guest_01TASK001BYR00000000000001',
  'reasonCode', 'BUYER_REFUND_REQUESTED',
  'requestId', '01TASK001REQ00000000000003',
  'bindingId', '01TASK001BND00000000000001',
  'bindingEvidenceSha256', repeat('4', 64)
)) AS replay_refund_id;

\echo '=== 6. 状态迁移 REQUESTED → UNDER_REVIEW（CAS generation=1）==='
SELECT public.gcos_refund_transition(jsonb_build_object(
  'tenantId', '01TASK001TEN00000000000001',
  'refundId', '01TASK001RFD00000000000001',
  'toStatus', 'UNDER_REVIEW',
  'generation', 1,
  'actorType', 'PLATFORM',
  'actorId', '01TASK001USR00000000000001',
  'reasonCode', 'MERCHANT_REVIEW_STARTED',
  'evidenceSha256', repeat('5', 64),
  'idempotencyKey', 'task001-refund-idem-1',
  'transitionId', '01TASK001TRN00000000000002',
  'auditId', '01TASK001AUD00000000000002',
  'action', 'REVIEW',
  'requestId', '01TASK001REQ00000000000002'
)) AS transitioned;

\echo '=== 7. 迁移后读取 + 审计 ==='
SELECT (public.gcos_refund_get('01TASK001TEN00000000000001','01TASK001RFD00000000000001'))->>'status' AS status_after,
       (public.gcos_refund_get('01TASK001TEN00000000000001','01TASK001RFD00000000000001'))->>'generation' AS generation_after;
SELECT jsonb_array_length(public.gcos_refund_get_audits('01TASK001TEN00000000000001','01TASK001RFD00000000000001')) AS audit_count_after;

\echo '=== 8. 租户内列表 ==='
SELECT jsonb_array_length(public.gcos_refund_list_by_tenant('01TASK001TEN00000000000001')) AS tenant_refund_count;

COMMIT;
