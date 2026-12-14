# SEC-02 Provider Retrieve / Query and UNKNOWN Recovery Design

任务：`GCOS-COMMERCIAL-V1-POST-E-P0-REMEDIATION-DESIGN-001` 阶段 C  
性质：DESIGN_ONLY  
结论：**SEC-02 DESIGN: PASS_WITH_LIMITATIONS**  
限制：Provider Retrieve API endpoint、字段、状态枚举、认证方式、错误码和 SLA 均 `BLOCKED_BY_PROVIDER_CONTRACT`。

---

## 1. 设计目标

为 UNKNOWN 支付/退款事件建立权威查询与恢复链路，使平台能严格区分：

1. **本地观察数据**：平台数据库、事件摘要、audit、outbox、本地快照。
2. **Provider 权威交易状态**：通过正式 Provider Retrieve/Query 获得并验证的状态。
3. **平台内部金融状态**：PAY-SM、Refund、Ledger、Entitlement 等内部状态。

核心原则：

```text
LOCAL OBSERVATION != PROVIDER AUTHORITATIVE STATUS
PROVIDER AUTHORITATIVE STATUS != PLATFORM FINANCIAL POSTING
UNKNOWN != SUCCESS
UNKNOWN != FAILURE
```

任何无法确认的情况保持 `UNKNOWN` 或 `NEEDS_REVIEW`，不得推定支付成功、资金可结算或退款成功。

---

## 2. 当前源码基线

### 2.1 PAY-EI 现有 UNKNOWN 处理

文件：`apps/api/src/payment-intake/payment-intake.service.ts`

UNKNOWN 摄入时：

```ts
if (commit.transactionResult === 'UNKNOWN') {
  await this.options.store.createTask({
    task_id: `${operation.operation_id}-recover`,
    type: 'RECOVER_UNKNOWN',
    ...
  });
  return {
    kind: 'INTAKE_UNKNOWN',
    transactionResult: 'UNKNOWN',
    fulfillmentSignal: 'NONE',
    settlement: 'NOT_ATTEMPTED',
    reason: 'COMMIT_RESULT_UNKNOWN_RECOVERY_PENDING',
  };
}
```

当前设计优点：

- UNKNOWN 不结算。
- 不产生履约信号。
- 创建 `RECOVER_UNKNOWN` 任务。

### 2.2 当前恢复路径缺口

文件：`apps/api/src/payment-intake/payment-intake.service.ts:253-274`

```ts
async recoverUnknownOperations(): Promise<number> {
  for (const operation of await this.options.store.listUnknownOperations()) {
    const event = await this.options.store.getProviderEvent(...);       // 本地 inbox
    const audit = await this.options.store.findAuditByExternalEvent(...); // 本地 audit
    if (!event || !audit) continue;
    await this.applySettlementFromAudit(operation, audit, event.first_summary);
    operation.status = 'CONFIRMED_COMMITTED';
  }
}
```

问题：

- 没有 Provider Retrieve/Query。
- 只读本地 `provider_event_inbox` 和 audit。
- `applySettlementFromAudit()` 只检查本地 `audit.to_state='succeeded'` 与 `fulfillment_signal='CANDIDATE'`。
- 恢复时未重新调用 `OrderExpectedEvidenceProvider` 复核金额/币种/订单。
- `first_summary` 来自事件规范化输出，不是 Provider 权威查询响应。

### 2.3 当前 expected evidence 来源

文件：`apps/api/src/payment-intake/integration/order-expected-evidence.provider.ts`

从 `checkout_attempt + customer_order + quote` 读取本地快照，并返回：

```ts
is_authoritative: true
```

该字段只能表示“平台本地 trusted source”，不能表示 Provider 权威。

---

## 3. Provider Retrieve Adapter 抽象

### 3.1 接口设计（设计态）

```ts
interface ProviderRetrieveRequest {
  providerId: string;
  environment: 'MOCK' | 'SANDBOX' | 'LIVE';
  merchantAccountRef: string;
  providerTransactionRef: string;
  tenantId: string;
  expected: {
    amountMinor: number;
    currency: string;
    transactionCurrency?: string;
    orderReference?: string;
    bindingEvidenceSha256?: string;
  };
  requestId: string;        // 平台侧幂等请求 ID
  requestedBy: string;      // actor / worker / system
  reason: 'INITIAL_UNKNOWN' | 'RECOVERY' | 'RECONCILIATION' | 'MANUAL_REVIEW';
}

interface ProviderRetrieveResult {
  providerId: string;
  environment: string;
  merchantAccountRef: string;
  providerTransactionRef: string;
  authoritativeStatus: string;       // 具体枚举 BLOCKED_BY_PROVIDER_CONTRACT
  statusCategory: 'SUCCESS' | 'FAILED' | 'PENDING' | 'UNKNOWN' | 'CONFLICT';
  amountMinor?: number;
  currency?: string;
  transactionCurrency?: string;
  providerEventId?: string;
  providerObservedAt?: string;
  rawEvidenceSha256: string;
  evidenceRef: string;
  retrievedAt: string;
  requestId: string;
}
```

### 3.2 必须验证的匹配项

每次查询返回后必须验证：

1. `providerId` 与 Registry 一致。
2. environment 与能力和事件一致。
3. `merchantAccountRef` 与租户/商户绑定一致。
4. `providerTransactionRef` 与事件/订单/Binding 一致。
5. amountMinor 完全匹配。
6. currency 完全匹配。
7. transactionCurrency 匹配（如 Provider 支持）。
8. orderReference 或 Binding 关联匹配。
9. 返回状态属于已批准映射集合。
10. 返回时间不早于合同允许的有效范围。
11. raw evidence 可追溯且摘要稳定。
12. 查询请求 ID 与响应证据绑定。

任一失败进入 `NEEDS_REVIEW`，不得推进平台金融状态。

### 3.3 Provider 状态映射

状态枚举与映射规则 `BLOCKED_BY_PROVIDER_CONTRACT`。

设计层只允许五类归一化结果：

| 归一化类别 | 平台含义 | 允许动作 |
|---|---|---|
| `SUCCESS` | Provider 权威确认交易成功 | 可进入后续订单/退款状态机，但仍需本地一致性校验 |
| `FAILED` | Provider 权威确认失败 | 可推进失败路径，不得结算 |
| `PENDING` | Provider 权威仍在处理 | 保持 UNKNOWN/PROCESSING，延后重试 |
| `UNKNOWN` | Provider 无法确认或返回未知 | 保持 UNKNOWN/NEEDS_REVIEW |
| `CONFLICT` | 返回内容与期望不一致 | 隔离、告警、人工调查 |

禁止把 Provider 原始状态直接写入平台金融状态。

---

## 4. UNKNOWN 生命周期

### 4.1 状态集合（设计态）

```text
UNKNOWN
  ├─ RETRY_PENDING
  ├─ NEEDS_REVIEW
  ├─ CONFIRMED_SUCCESS
  ├─ CONFIRMED_FAILED
  └─ TERMINATED_MANUAL
```

说明：

- `RETRY_PENDING`：可重试查询，未改变金融状态。
- `NEEDS_REVIEW`：人工调查。
- `CONFIRMED_SUCCESS`：Provider 权威确认成功且本地一致性通过。
- `CONFIRMED_FAILED`：Provider 权威确认失败。
- `TERMINATED_MANUAL`：人工终止，保留证据，不自动恢复。

### 4.2 进入条件

UNKNOWN 可由以下场景进入：

- DB COMMIT 结果不可知。
- Webhook 事件有效但 Provider retrieve 不可用。
- Provider retrieve 返回 UNKNOWN。
- Provider retrieve 返回冲突。
- 本地状态与 Provider 权威状态冲突。
- capability 未授权但事件已到达。
- UNKNOWN recovery 并发冲突。

### 4.3 保持条件

以下情况必须保持 UNKNOWN / NEEDS_REVIEW：

- Provider 查询超时。
- Provider 限流。
- Provider 不可用。
- 返回状态不在已批准映射表。
- 返回金额/币种/账户/订单不匹配。
- 查询证据摘要不稳定。
- Registry capability 已撤销或过期。
- 没有足够证据证明资金事实。

### 4.4 恢复条件

只有全部条件满足才可恢复为 `CONFIRMED_SUCCESS`：

1. Provider Retrieve 返回成功。
2. 返回与期望字段全部匹配。
3. Provider capability 已授权且在有效期内。
4. 本地订单/Binding/退款证据一致。
5. 平台状态机允许该转换。
6. generation/幂等条件满足。
7. 审计记录写入成功。
8. 无并发恢复冲突。

### 4.5 终止条件

人工终止必须：

- 记录 reason code。
- 记录证据摘要。
- 记录审批人。
- 不改变为成功。
- 不触发结算、退款成功或履约。

---

## 5. 查询证据持久化

每次 retrieve 必须持久化：

```text
retrieve_request_id
operation_id / refund_id / intent_id
provider_id
environment
merchant_account_ref
provider_transaction_ref
request_payload_sha256
response_raw_sha256
authoritative_status_normalized
status_reason_code
retrieved_at
requested_at
requested_by
capability_decision_id
matching_result
evidence_ref
retry_count
next_retry_at
investigation_case_id（如有）
```

不得把 retrieve 证据标记为 `is_authoritative: true` 而忽略其来源类型。应增加：

```text
evidence_source_type = LOCAL_SNAPSHOT | PROVIDER_RETRIEVE | MANUAL_ATTESTATION
```

当前 `order-expected-evidence.provider.ts` 返回的 `is_authoritative: true` 必须限定为 LOCAL_SNAPSHOT trusted source。

---

## 6. 幂等与并发

### 6.1 查询幂等

- 每个 UNKNOWN operation 同一时刻只允许一个 active retrieve request。
- 重复请求返回既有 request 状态。
- 查询请求 ID 必须唯一。
- Provider 响应与 request ID 绑定。
- 超时后的重试必须生成新 request ID，但保留因果链。

### 6.2 恢复幂等

- 只有 `CONFIRMED_SUCCESS` 可触发一次结算/状态推进。
- 使用 generation / optimistic lock 防止重复恢复。
- 重复恢复请求返回 `DUPLICATE_NOOP`。
- 并发恢复中若发现状态已变化，进入 `CONFLICT` / `NEEDS_REVIEW`。

### 6.3 与 PAY-EI 现有机制衔接

复用：

- `provider_event_inbox.first_digest`
- `EVENT_ID_CONFLICT`
- `DUPLICATE_NOOP`
- `RECOVER_UNKNOWN` task
- alert outbox

不得复用错误语义：

- 不得把本地 audit `to_state='succeeded'` 当作 Provider 权威成功。
- 不得把 `first_summary.order_reference` 当作独立订单匹配证据。

---

## 7. 查询失败处理矩阵

| 失败 | 归一化 | 平台状态 | 是否重试 | 告警 |
|---|---|---|---:|---:|
| 网络超时 | `UNKNOWN` | 保持 UNKNOWN / RETRY_PENDING | 是，有限次数 | 达到阈值后是 |
| 限流 | `UNKNOWN` | 保持 UNKNOWN / RETRY_PENDING | 是，退避 | 达到阈值后是 |
| 认证失败 | `CONFLICT` | NEEDS_REVIEW | 否 | 是 |
| capability 未授权 | `CONFLICT` | NEEDS_REVIEW | 否 | 是 |
| Provider 返回未知状态 | `UNKNOWN` | NEEDS_REVIEW | 可配置 | 是 |
| 金额不匹配 | `CONFLICT` | NEEDS_REVIEW | 否 | 是 |
| 币种不匹配 | `CONFLICT` | NEEDS_REVIEW | 否 | 是 |
| 账户不匹配 | `CONFLICT` | NEEDS_REVIEW | 否 | 是 |
| 订单/Binding 不匹配 | `CONFLICT` | NEEDS_REVIEW | 否 | 是 |
| 证据摘要不稳定 | `CONFLICT` | NEEDS_REVIEW | 否 | 是 |

---

## 8. 与 resolveUnknown 的关系

本设计中的 Provider Retrieve 是 `resolveUnknown` 的前置权威证据来源之一。后续 `RESOLVE_UNKNOWN_BINDING_AND_EVIDENCE_DESIGN.md` 必须要求：

- Binding 本地关联校验通过。
- Provider 权威状态查询通过。
- capability 授权通过。
- 两者都通过后，才允许任何状态推进。

当前源码 `resolveUnknown()` 直接根据调用方 `resolution` 写 `providerStatus` 和 `providerFundSource`，与本设计冲突，必须整改。

---

## 9. 测试设计

### 9.1 单元测试

- 状态映射成功/失败/未知/冲突。
- 金额不匹配。
- 币种不匹配。
- 账户不匹配。
- 订单/Binding 不匹配。
- 证据摘要不稳定。
- request ID 绑定失败。
- capability 未授权。

### 9.2 集成测试

- UNKNOWN → RETRY_PENDING → CONFIRMED_SUCCESS。
- UNKNOWN → NEEDS_REVIEW → TERMINATED_MANUAL。
- 超时后重试。
- 限流后重试。
- Provider 返回未知状态。
- 并发恢复。
- 重复恢复请求。

### 9.3 故障注入

- Provider 网络不可用。
- 查询响应延迟。
- 响应体损坏。
- 状态枚举未知。
- capability registry 不可用。
- 证据持久化失败。
- outbox 告警失败。

### 9.4 强制断言

所有负向测试必须断言：

```text
platform state remains UNKNOWN / NEEDS_REVIEW
no settlement
no fulfillment signal
no ledger posting
no refund success
evidence and audit persisted
```

---

## 10. Provider 合同阻断清单

| 项目 | 状态 |
|---|---|
| Retrieve endpoint | `BLOCKED_BY_PROVIDER_CONTRACT` |
| 认证方式 | `BLOCKED_BY_PROVIDER_CONTRACT` |
| 请求字段 | `BLOCKED_BY_PROVIDER_CONTRACT` |
| 响应字段 | `BLOCKED_BY_PROVIDER_CONTRACT` |
| 状态枚举 | `BLOCKED_BY_PROVIDER_CONTRACT` |
| 错误码 | `BLOCKED_BY_PROVIDER_CONTRACT` |
| 超时/SLA | `BLOCKED_BY_PROVIDER_CONTRACT` |
| 商户账户绑定证据 | `BLOCKED_BY_PROVIDER_CONTRACT` |
| 密钥与环境隔离规则 | `BLOCKED_BY_PROVIDER_CONTRACT` |

---

## 11. 设计结论

```text
SEC02_DESIGN_STATUS: PASS_WITH_LIMITATIONS
PROVIDER_RETRIEVE_IMPLEMENTATION: BLOCKED_BY_PROVIDER_CONTRACT
LOCAL_UNKNOWN_FAIL_CLOSED: ALREADY_PARTIAL
SOURCE_MODIFIED: NO
REAL_PROVIDER_CONNECTED: NO
REAL_FUNDS_TOUCHED: NO
P0-04_REMAINING_OPEN: YES
```

本设计完成权威查询抽象与 UNKNOWN 生命周期设计；不表示 Provider Retrieve 已实现，不表示资金状态可被自动确认。
