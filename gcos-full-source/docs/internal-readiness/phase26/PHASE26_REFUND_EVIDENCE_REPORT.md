# 模块 D：退款权威证据链

## 调用链

`RefundBuyerController` → `RefundService.requestRefund()` → `getOrderContext()` → `assertRefundableEvidence()`：

```ts
bindingEvidence = evidenceMode === 'MOCK_ONLY_ORDER_BINDING'
  && quoteOk && isUlid(bindingId) && /^[0-9a-f]{64}$/.test(bindingEvidenceSha256);
legacyEvidence = evidenceMode !== 'MOCK_ONLY_ORDER_BINDING'
  && evidenceMode !== 'NO_AUTHORITATIVE_BINDING'
  && quoteOk && isUlid(originalJournalId);
if (!bindingEvidence && !legacyEvidence) throw 422 REFUND_AUTHORITATIVE_EVIDENCE_MISSING;
```

## 根因

Phase25 E2E 的订单通过 `POST /buyer/orders`（遗留直接下单）创建，没有经过冻结的 Quote→Checkout→`gcos_quote_order_finalize` 链；因此没有 `quote_order_binding` 的权威 binding 或财务 reversal journal。

**这不是前端订单号问题**，也不是 DTO 问题；`B-02` 的 `orderNo` 解析已正确。

## 本轮处理

- 未修改退款状态机、支付事实来源、资金冻结规则、幂等与证据校验逻辑。
- 未把 `MOCK_ONLY` 提升为真实支付事实。
- 未为虚构订单手工插入 binding/journal。
- 未放宽 422。

## 判定与解除条件

```text
REFUND_AUTHORITATIVE_EVIDENCE: BLOCKED_EXTERNAL / BLOCKED_AUTH（冻结语义 + 缺少合法 Quote 绑定）
REFUND_ENTITLEMENT_REVOCATION: PARTIAL（entitlement_revoke_task 表与函数存在，但无端到端退款成功样本）
```

解除条件：使用真实冻结 Quote 链创建订单并取得合法 binding/settlement 证据；涉及真实 Provider 的部分需单独商业/法律授权。
