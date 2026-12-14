# P0-A Implementation Report

任务编号：`GCOS-POST-E-P0-A-RESOLVE-UNKNOWN-SAFETY-CONTAINMENT-001`  
授权状态：FOUNDER AUTHORIZED / SOURCE_CODE_ONLY  
报告生成时间：2026-12-05T08:39:55Z  
工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`

---

## 1. 结论

```text
IMPLEMENTATION_STATUS: PASS
SCOPE_STATUS: SOURCE_CODE_ONLY
MIGRATION_EXECUTED: NO
DATABASE_MODIFIED: NO
PROVIDER_CONNECTED: NO
REAL_FUNDS_TOUCHED: NO
F_G_H_AUTHORIZED: NO
COMMERCIAL RELEASE STATUS: NOT READY
```

P0-A 已在应用服务层完成 `resolveUnknown()` 安全隔离。当前生产实现不再接受“退款记录存在 + 状态 UNKNOWN + generation 匹配 + 任意 64-hex digest”作为成功恢复依据。所有 UNKNOWN 恢复必须先通过 Binding、Context、金额币种、Binding digest 重算和权威恢复证据端口校验；当前生产证据端口为 fail-closed，任何恢复尝试均被拒绝。

---

## 2. 前置条件

POLICY-004 要求的源码变更前正式完整备份已完成并通过验证：

```text
backup_id: GCOS_BACKUP_20261205_160933
mode: FULL_BACKUP_NO_PRUNE
verification: PASS
crc: PASS
restore_sample: 12/12 PASS
deleted: []
CURRENT: GCOS_BACKUP_20261205_160933
```

详见 `P0_A_BACKUP_VERIFICATION_REPORT.md`。

---

## 3. 实际源码变更

### 3.1 新增权威恢复证据端口与数据类型

新增文件：

```text
apps/api/src/refund/refund-unknown-evidence.ts
```

定义：

- `AuthoritativeUnknownRecoveryEvidence`
- `AuthoritativeRecoveryStatus`
- `UnknownRecoveryEvidenceResult`
- `UnknownRecoveryBindingSnapshot`

设计约束：

- 不描述任何 Provider API 字段、endpoint、capability 或真实资金事实。
- 生产适配器未获得 Provider 合同授权，不能返回 `AUTHORITATIVE`。
- 端口结果只用于 P0-A containment 门禁，不代表真实 Provider 交易状态。

### 3.2 新增两个生产适配器

```text
apps/api/src/refund/adapters/order-binding-unknown-recovery.adapter.ts
apps/api/src/refund/adapters/fail-closed-unknown-recovery-evidence.adapter.ts
```

- `OrderBindingUnknownRecoveryAdapter`：只读委托 `OrderBindingService.getAuthoritative()`；无 journal fallback。
- `FailClosedUnknownRecoveryEvidenceAdapter`：当前生产默认实现，始终返回：

```ts
{
  kind: 'UNAVAILABLE',
  reasonCode: 'PROVIDER_AUTHORITATIVE_EVIDENCE_MISSING',
}
```

因此当前生产路径中，任何 `resolveUnknown()` 成功恢复均在进入金融状态推进前被拒绝。

### 3.3 扩展端口与 DI 装配

修改：

```text
apps/api/src/refund/refund.ports.ts
apps/api/src/refund/refund.tokens.ts
apps/api/src/refund/refund.module.ts
```

`RefundService` 新增两个依赖：

```ts
UnknownRecoveryBindingPort
UnknownRecoveryEvidencePort
```

`RefundModule` 新增：

- `imports: [FinancialLedgerModule, OrderBindingModule, PlatformModule]`
- `REFUND_UNKNOWN_RECOVERY_BINDING`
- `REFUND_UNKNOWN_RECOVERY_EVIDENCE`

### 3.4 重写 `resolveUnknown()`

修改文件：

```text
apps/api/src/refund/refund.service.ts
```

核心行为：

1. 先读取退款记录；不存在则 `REFUND_NOT_FOUND`。
2. 使用 `withOrderItemLock()` 按 order item 串行化恢复。
3. 在锁内重新读取记录，重新检查：
   - 状态必须为 `UNKNOWN`。
   - `expectedGeneration` 必须匹配。
   - `assertRefundTransition()` 必须允许 `UNKNOWN -> 目标状态`。
4. 读取 trusted order context。
5. 读取权威 Binding；缺失即拒绝。
6. 校验 Binding：
   - `factMode === MOCK_ONLY`
   - `status === ACTIVE`
   - `journalId === null`
   - tenant / order / orderItem / orderNo 一致
   - refund context 与 binding 的 bindingId、digest、paymentEventRef、financialEventId 一致
   - quoteId / quoteHash 一致
   - currency 一致
   - 金额不超过 binding amount，且累计退款不超过 binding amount
   - Binding 结构满足 ULID / digest / policy version / currency 格式
   - 使用 `mockOrderBindingDigest()` 重算 Binding digest，必须与存储值一致
7. 调用权威恢复证据端口；当前生产适配器 fail-closed。
8. 若端口返回 `UNAVAILABLE` / `CONFLICT` / 非权威状态 / 摘要或上下文不一致 / 状态与请求 resolution 不一致，均拒绝。
9. 仅在全部校验通过后，才允许进入既有 transition 或 `finalizeSuccess()`。
10. `resolveUnknown()` 明确不再写入 `providerFundSource = 'GCOS_CASH_CLEARING'`。

失败时统一抛出：

```text
REFUND_AUTHORITATIVE_EVIDENCE_MISSING
message: REFUND_UNKNOWN_RECOVERY_DENIED:<reason>
httpStatus: 422
```

记录保持 `UNKNOWN`，generation 不变，不触发 Ledger posting、不触发 entitlement revocation。

---

## 4. 安全边界效果

### 4.1 已隔离的高风险路径

原路径：

```text
resolveUnknown(SUCCEEDED) + 任意 64-hex digest
  -> providerFundSource = GCOS_CASH_CLEARING
  -> finalizeSuccess()
  -> postRefundSucceeded()
  -> transition(SUCCEEDED)
  -> revokeAllForFullRefund()
```

当前路径：

```text
resolveUnknown(...)
  -> order item lock
  -> re-read UNKNOWN
  -> binding / context / amount / currency / digest verification
  -> production authoritative evidence adapter = UNAVAILABLE
  -> DENY
  -> no ledger posting / no revocation / no fund source write
```

### 4.2 未被本任务关闭的风险

- Provider Retrieve 合同、API、字段、状态枚举仍 `BLOCKED_BY_PROVIDER_CONTRACT`。
- Capability Registry 与全入口强制仍未实施。
- Webhook 签名、时间窗、防重放和密钥轮换仍未实施。
- M8 Go/No-Go 机器门禁仍未实施。
- P0-04 仅形成 closure candidate，不自行宣布最终关闭。

---

## 5. 明确未执行事项

```text
SOURCE_MODIFIED: YES — 仅限退款 containment 相关 API 源码与测试
MIGRATION_CREATED: NO
MIGRATION_EXECUTED: NO
DATABASE_CONNECTED: NO
SQL_EXECUTED: NO
RLS_ROLE_GRANT_DEFINER_CHANGED: NO
PROVIDER_CONTRACT_OR_CREDENTIAL_USED: NO
REAL_FUNDS_OR_REFUND_EXECUTED: NO
PAY_SM_PAY_EI_LEDGER_V1_REFUND_R2_FROZEN_SEMANTICS_CHANGED: NO
F_G_H_STARTED: NO
HISTORICAL_BACKUP_DELETED: NO
```

---

## 6. 实施结论

P0-A 的单一目标——阻止未经完整证据验证的 UNKNOWN 恢复推进金融状态——已在源码层实现并通过定向安全回归。生产路径当前为 fail-closed。Token 级平台权限、step-up 和任意 digest 均不能再触发成功过账或资金来源写入。

但该结论不代表 P0-04 最终关闭，不代表商业发布 READY。最终状态见 `P0_A_FINAL_ACCEPTANCE_REPORT.md`。
