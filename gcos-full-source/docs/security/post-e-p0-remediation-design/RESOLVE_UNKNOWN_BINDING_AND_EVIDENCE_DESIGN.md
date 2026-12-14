# resolveUnknown Binding and Evidence Chain Design

任务：`GCOS-COMMERCIAL-V1-POST-E-P0-REMEDIATION-DESIGN-001` 阶段 E  
性质：DESIGN_ONLY  
结论：**RESOLVE_UNKNOWN DESIGN: PASS_WITH_LIMITATIONS**  
限制：Binding 本地关联校验可在现有 E 基线上设计；Provider 当前权威交易状态验证 `BLOCKED_BY_PROVIDER_CONTRACT`。

---

## 1. 设计目标

为 `resolveUnknown` 建立完整证据校验链，在任何金融状态推进之前必须证明：

1. 当前退款或恢复记录真实存在。
2. Binding 存在。
3. Binding 属于当前订单及正确租户。
4. Refund Context 与 Binding 的订单关系一致。
5. 金额和币种完全匹配。
6. Evidence Digest 与权威原始证据关联。
7. Provider 当前权威交易状态已确认。
8. 相关 Provider capability 已授权。
9. 幂等、并发和状态转换条件全部满足。

失败时必须：

- 保持 `UNKNOWN` 或进入 `NEEDS_REVIEW`。
- 不得写入 `GCOS_CASH_CLEARING`。
- 不得创建虚假金融事实。
- 不得自动产生退款成功或资金结算结果。
- 留下可追踪的失败原因和审计证据。

核心原则：

```text
SHA FORMAT OK != EVIDENCE REAL
LOCAL RECORD EXISTS != PROVIDER TRANSACTION CONFIRMED
BINDING MATCH != PROVIDER AUTHORITATIVE STATUS
```

---

## 2. 当前源码缺陷基线

### 2.1 当前 `resolveUnknown`

文件：`apps/api/src/refund/refund.service.ts:389-418`

```ts
async resolveUnknown(input: UnknownResolutionInput): Promise<RefundRecord> {
  const record = await this.mustGet(input.refundId);
  if (record.status !== 'UNKNOWN') {
    throw new RefundDomainError('REFUND_STATE_CONFLICT', 'Refund is not UNKNOWN');
  }
  this.assertGeneration(record, input.expectedGeneration);
  const digest = assertEvidenceDigestSafe(input.evidenceSha256);
  const withEvidence: RefundRecord = {
    ...record,
    evidenceDigest: digest,
    providerStatus:
      input.resolution === 'SUCCEEDED' ? 'SUCCEEDED'
      : input.resolution === 'FAILED' ? 'FAILED'
      : 'PENDING',
    providerFundSource: input.resolution === 'SUCCEEDED' ? 'GCOS_CASH_CLEARING' : record.providerFundSource,
  };
  if (input.resolution === 'SUCCEEDED') {
    return this.finalizeSuccess(withEvidence, input.actorId, input.reasonCode, digest);
  }
  return this.transition(withEvidence, input.resolution, 'PLATFORM', input.actorId, input.reasonCode, digest);
}
```

当前实际校验只有：

- `record.status === 'UNKNOWN'`
- generation
- `assertEvidenceDigestSafe()`，仅 64-hex 格式

缺失：

- 无 Binding 读取。
- 无 tenant/order/amount/currency 校验。
- 无 Provider retrieve。
- 无 capability 授权。
- 无证据摘要权威比对。
- `resolution='SUCCEEDED'` 时无条件设置 `providerFundSource='GCOS_CASH_CLEARING'`。

### 2.2 当前副作用

文件：`apps/api/src/refund/refund.service.ts:509-577` `finalizeSuccess()`

- `ledger.postRefundSucceeded()`
- `transition(...,'SUCCEEDED',...)`
- `entitlement.revokeAllForFullRefund()`

所以当前 `resolveUnknown(SUCCEEDED)` 会造成实质业务副作用，不能仅视为字段修正。

### 2.3 当前调用链

| 层级 | 文件与符号 |
|---|---|
| Web | `apps/web/src/lib/platform-api.ts:237-248` `refundResolveUnknown()` |
| Controller | `apps/api/src/refund/platform-refund.controller.ts:151-174` |
| Guard | `PlatformGuard`、`CommercialPlatformGuard`，`@RequirePlatform('platform:refund:resolve')` |
| Step-up | `platform.service.ts:85-99` `verifyStepUp()` |
| DTO | `apps/api/src/refund/refund.dto.ts:79-99` |
| Service | `apps/api/src/refund/refund.service.ts:389` |
| Repository | `apps/api/src/refund/adapters/postgres-refund.repository.ts` |
| DB | `infrastructure/db/0025_refund_lifecycle.sql` |

当前平台 RBAC 与 step-up 只能证明平台操作者身份和权限，不能证明 Provider 资金事实。

---

## 3. 推荐证据链架构

### 3.1 新增解析流程（设计态）

```text
resolveUnknown(input)
  │
  ├─ 1. LoadRefundRecord
  │     - mustGet(refundId)
  │     - status === UNKNOWN
  │     - generation / expectedGeneration
  │
  ├─ 2. LoadBoundTenantContext
  │     - 从不同客户端输入取 tenantId
  │     - 从 record.tenantId 作为权威租户
  │     - RLS/tenant context 必须匹配
  │
  ├─ 3. LoadBinding
  │     - gcos_order_binding_get_v1(tenantId, record.orderId)
  │     - 或 OrderBindingService.getAuthoritative()
  │     - factMode === MOCK_ONLY
  │     - status === ACTIVE
  │     - journalId === null
  │
  ├─ 4. VerifyRefundContextMatchesBinding
  │     - refund.bindingId === binding.bindingId
  │     - refund.bindingEvidenceSha256 === binding.evidenceSha256
  │     - orderId / orderNo / quoteId / checkoutAttemptId / paymentEventId
  │     - amountMinor / currency
  │
  ├─ 5. VerifyEvidenceDigest
  │     - input.evidenceSha256 格式正确
  │     - input.evidenceSha256 与绑定摘要或 Provider retrieve 证据摘要一致
  │     - 禁止仅接受任意 64-hex
  │
  ├─ 6. CapabilityEnforcer.require()
  │     - tenantId
  │     - providerId
  │     - merchantAccountRef
  │     - environment
  │     - capabilityKey = REFUND + UNKNOWN_RECOVERY + RETRIEVE
  │
  ├─ 7. ProviderRetrieve
  │     - providerRefundReference / providerTransactionRef
  │     - amount/currency/account/order/binding 匹配
  │     - statusCategory === SUCCESS/FAILED/PENDING/UNKNOWN/CONFLICT
  │
  ├─ 8. StateMachineAndConcurrency
  │     - assertRefundTransition(UNKNOWN -> target)
  │     - generation / optimistic lock
  │     - concurrent recovery guard
  │
  ├─ 9. Decision
  │     - ALL PASS -> 允许进入 SUCCESS/FAILED/PROCESSING 等合法路径
  │     - ANY FAIL -> UNKNOWN / NEEDS_REVIEW，不写 GCOS_CASH_CLEARING
  │
  └─ 10. Audit
        - 保存每步 decision、reason code、evidence ref、decisionId
```

---

## 4. 必须验证的 9 类条件

### 4.1 退款或恢复记录真实存在

必须：

- `record = mustGet(refundId)`。
- `record.status === 'UNKNOWN'`。
- `generation` 匹配。
- 记录必须属于当前 RLS tenant。

失败：`REFUND_NOT_FOUND` / `REFUND_STATE_CONFLICT` / `REFUND_GENERATION_CONFLICT` / `TENANT_MISMATCH`。

### 4.2 Binding 存在

必须读取当前订单的权威 Binding：

```text
binding = gcos_order_binding_get_v1(record.tenantId, record.orderId)
```

缺失时：

```text
NO_AUTHORITATIVE_BINDING
不得 fallback 到 Journal 或 tenant_latest_journal
```

### 4.3 Binding 属于当前订单及正确租户

必须校验：

- `binding.tenantId === record.tenantId`
- `binding.orderId === record.orderId`
- `binding.orderNo === record.orderNo` 或等价订单引用
- RLS 当前 tenant 与 binding tenant 一致
- `factMode === 'MOCK_ONLY'`
- `status === 'ACTIVE'`
- `journalId === null`

失败：`BINDING_TENANT_MISMATCH` / `BINDING_ORDER_MISMATCH` / `BINDING_INACTIVE` / `BINDING_FACT_MODE_INVALID`。

### 4.4 Refund Context 与 Binding 订单关系一致

必须校验：

- `record.bindingId === binding.bindingId`
- `record.bindingEvidenceSha256 === binding.evidenceSha256`
- `record.orderId === binding.orderId`
- `record.quoteId === binding.quoteId`（如退款记录保存 quote）
- `record.checkoutAttemptId === binding.checkoutAttemptId`（如可用）
- `record.paymentEventRef === binding.paymentEventRef`（如可用）
- `record.financialEventId === binding.financialEventId`（如可用）

注意：`postgres-refund.repository.ts:refundRecord()` 当前 `bindingEvidenceSha256` 取自 `r.evidence_digest`，而不是直接读取 binding 表。设计必须新增对 binding 表 digest 的直接核验，不得只信退款记录字段。

失败：`REFUND_CONTEXT_BINDING_MISMATCH`。

### 4.5 金额和币种完全匹配

必须校验：

- `record.amountMinor === binding.amountMinor` 或满足已批准的累计退款边界。
- `record.currency === binding.currency`。
- provider retrieve 返回金额/币种与 record/binding 一致。
- 累计退款不得超过 binding 原始金额。

失败：`AMOUNT_MISMATCH` / `CURRENCY_MISMATCH` / `REFUND_EXCEEDS_BINDING_AMOUNT`。

### 4.6 Evidence Digest 与权威原始证据关联

必须区分：

| 摘要 | 当前状态 | 设计要求 |
|---|---|---|
| `input.evidenceSha256` | 仅 64-hex 格式校验 | 必须与 binding digest 或已验证 Provider retrieve evidence digest 关联 |
| `binding.evidenceSha256` | E Binding canonical digest | 必须由 binding 表权威读取 |
| `provider retrieve rawEvidenceSha256` | 尚未实现 | Provider 合同确认后作为权威响应摘要 |
| `refund.evidenceDigest` | 当前可写入 | 不得被任意输入覆盖为未验证值 |

禁止：

```text
'c'.repeat(64) 通过格式校验即视为有效证据
```

失败：`EVIDENCE_NOT_AUTHORITATIVE` / `EVIDENCE_DIGEST_MISMATCH`。

### 4.7 Provider 当前权威交易状态已确认

本地 Binding 只能证明 Mock 订单证据链，不能证明 Provider 当前交易状态。

设计必须要求：

- 调用 Provider Retrieve/Query Adapter。
- 获得归一化为 `SUCCESS` / `FAILED` / `PENDING` / `UNKNOWN` / `CONFLICT` 的状态。
- 验证金额、币种、账户、订单/Binding、environment。
- `PENDING`、`UNKNOWN`、`CONFLICT` 均不得推进成功。
- 具体 API、字段、枚举 `BLOCKED_BY_PROVIDER_CONTRACT`。

失败：`PROVIDER_RETRIEVE_UNAVAILABLE` / `PROVIDER_STATUS_UNKNOWN` / `PROVIDER_STATUS_CONFLICT`。

### 4.8 Provider capability 已授权

必须调用 `CapabilityEnforcer.require()` 至少覆盖：

- `REFUND`
- `UNKNOWN_RECOVERY`
- `RETRIEVE`
- 如涉及对账/结算，还需对应 capability

未授权、过期、撤销、未知环境、账户不匹配均 deny。

失败：`CAPABILITY_DENIED`。

### 4.9 幂等、并发和状态转换

必须：

- 状态机允许 `UNKNOWN -> PROCESSING/SUCCEEDED/FAILED`。
- generation 与 `expectedGeneration` 匹配。
- 同一 refund 只能有一个 active resolution。
- 重复请求返回 `DUPLICATE_NOOP`。
- 并发状态变化进入冲突/人工调查。
- 所有变更写入 audit 且 generation 递增。

失败：`CONCURRENT_RESOLUTION_CONFLICT` / `DUPLICATE_NOOP` / `REFUND_STATE_CONFLICT`。

---

## 5. 失败关闭矩阵

| 失败 | 平台状态 | providerFundSource | 金融推进 | 审计/告警 |
|---|---|---|---:|---|
| Binding 缺失 | `NEEDS_REVIEW` | 保持原值 | 否 | 是 |
| 跨租户 Binding | `NEEDS_REVIEW` | 保持原值 | 否 | 是 |
| 订单不匹配 | `NEEDS_REVIEW` | 保持原值 | 否 | 是 |
| 金额不匹配 | `NEEDS_REVIEW` | 保持原值 | 否 | 是 |
| 币种不匹配 | `NEEDS_REVIEW` | 保持原值 | 否 | 是 |
| Digest 不匹配 | `NEEDS_REVIEW` | 保持原值 | 否 | 是 |
| Capability deny | `UNKNOWN` / `NEEDS_REVIEW` | 保持原值 | 否 | 是 |
| Provider 超时 | `UNKNOWN` / `RETRY_PENDING` | 保持原值 | 否 | 是 |
| Provider 未知状态 | `UNKNOWN` / `NEEDS_REVIEW` | 保持原值 | 否 | 是 |
| Provider 成功 + 本地不一致 | `NEEDS_REVIEW` | 保持原值 | 否 | 是 |
| Provider 成功 + 本地一致 + capability PASS | 可进入合法成功路径 | 不得自动写 `GCOS_CASH_CLEARING`，除非另有授权证据 | 按状态机 | 是 |
| 并发冲突 | `NEEDS_REVIEW` | 保持原值 | 否 | 是 |

关键约束：

```text
ANY FAILURE -> DO NOT WRITE GCOS_CASH_CLEARING
```

`GCOS_CASH_CLEARING` 只能在平台已有明确、可验证、受权的资金事实来源时写入；当前 Mock Binding 不足以证明该事实。

---

## 6. 与现有冻结边界的关系

不得修改：

- `PAY-SM` 冻结语义。
- `PAY-EI` 冻结语义。
- Financial Ledger v1 observation-only 策略。
- Refund R2 已冻结语义。
- `0027` Binding 不可变约束。
- `gcos_refund_load_order_context_v2()` Binding-only 语义。
- `gcos_order_binding_verify_v1()` 的 Future-F 注释边界，除非另行授权 F。

允许的设计方向：

- 在应用服务层新增验证步骤。
- 在退款 repository/service 中调用现有 Binding 查询函数。
- 新增 capability enforcement 接口。
- 新增 Provider retrieve adapter 抽象。
- 新增失败原因与 audit。

具体哪些变更需要 Migration、哪些可在应用层完成，必须在实施任务书中重新授权后决定。

---

## 7. 推荐实施拆分（仅设计）

### 阶段 1：本地 Binding 证据链

可先行设计与实施（需单独授权）：

- 读取 binding。
- 校验 tenant/order/amount/currency/digest。
- 失败保持 UNKNOWN/NEEDS_REVIEW。
- 禁止写 `GCOS_CASH_CLEARING`。
- 新增负向测试。

### 阶段 2：Capability Enforcement 接入

- `resolveUnknown` 调用 `CapabilityEnforcer.require()`。
- 未授权 deny。
- 写入 decisionId 与 audit。

### 阶段 3：Provider Retrieve 接入

必须等 Provider 合同与 API 文档。

- 查询 Provider 当前状态。
- 匹配账户、金额、币种、订单。
- 状态归一化。
- 证据摘要持久化。

### 阶段 4：成功路径恢复

只有在阶段 1–3 全部 PASS，且资金事实授权明确后，才允许设计/实施任何 `providerFundSource` 写入变化。当前不授权。

---

## 8. 测试设计

### 8.1 必测负向场景

- Binding 缺失。
- 跨租户 Binding。
- 订单不匹配。
- 金额不匹配。
- 币种不匹配。
- Digest 不匹配。
- Provider 查询超时。
- Provider 返回未知状态。
- Provider 返回冲突状态。
- Capability 未授权。
- Capability 已撤销。
- 并发恢复。
- 重复恢复请求。
- 本地状态与 Provider 权威状态冲突。
- 退款记录 `evidenceDigest` 与 binding digest 不一致。

### 8.2 正向场景

- Binding 完整。
- Tenant/order/amount/currency/digest 全部匹配。
- Capability PASS。
- Provider Retrieve `SUCCESS`。
- generation 匹配。
- 状态机允许转换。
- Audit 完整。

### 8.3 强制断言

```text
no GCOS_CASH_CLEARING on any failure
no ledger posting on any failure
no entitlement revocation on any failure
no refund success on any failure
no fulfillment signal
UNKNOWN / NEEDS_REVIEW retained
audit reason_code present
```

---

## 9. Provider 与治理阻断清单

| 项目 | 状态 |
|---|---|
| Provider Retrieve API | `BLOCKED_BY_PROVIDER_CONTRACT` |
| Provider 状态枚举 | `BLOCKED_BY_PROVIDER_CONTRACT` |
| Provider 账户字段 | `BLOCKED_BY_PROVIDER_CONTRACT` |
| `GCOS_CASH_CLEARING` 真实资金授权 | `NOT_AUTHORIZED` |
| Capability Registry 实施 | `NOT_AUTHORIZED` |
| 任何源码修改 | `NOT_AUTHORIZED` |
| Migration/DB 修改 | `NOT_AUTHORIZED` |

---

## 10. 设计结论

```text
RESOLVE_UNKNOWN_DESIGN_STATUS: PASS_WITH_LIMITATIONS
LOCAL_BINDING_CHAIN: DESIGNED
PROVIDER_AUTHORITATIVE_STATUS: BLOCKED_BY_PROVIDER_CONTRACT
GCOS_CASH_CLEARING_WRITE: NOT_AUTHORIZED
SOURCE_MODIFIED: NO
REAL_FUNDS_TOUCHED: NO
P0-04_REMAINING_OPEN: YES
```

本设计完成 Binding 与 Provider 权威证据链设计，不表示 `resolveUnknown` 已修复，不表示任何资金状态可推进。
