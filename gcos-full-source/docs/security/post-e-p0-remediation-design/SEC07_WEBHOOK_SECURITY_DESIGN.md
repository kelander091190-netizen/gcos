# SEC-07 Provider Webhook Security Design

任务：`GCOS-COMMERCIAL-V1-POST-E-P0-REMEDIATION-DESIGN-001` 阶段 B  
性质：DESIGN_ONLY  
结论：**SEC-07 DESIGN: PASS_WITH_LIMITATIONS**  
限制：所有 Provider 具体签名算法、Header、密钥格式、轮换协议、状态枚举与 endpoint 均标记 `BLOCKED_BY_PROVIDER_CONTRACT`。

---

## 1. 设计目标

建立一条完整 Webhook 安全处理链，使平台能够在未来合法接入 Provider 时做到：

1. 读取原始请求体，不依赖反序列化后重拼字节。
2. 验证 Provider 签名。
3. 验证事件时间窗口。
4. 防重放。
5. 保留事件 ID 幂等与冲突处理。
6. 校验 Provider、商户账户、环境、订单关联。
7. 验签失败、时间窗失败、重放、冲突时 fail closed。
8. 支持密钥版本、轮换、过渡期和撤销。
9. 保留完整审计、告警与人工调查路径。
10. 严格区分“签名有效”“事件新鲜”“Provider 权威状态”“订单归属与金额匹配”。

本设计不允许把 Webhook 签名成功直接当作支付成功、退款成功、资金到账、结算完成或可履约依据。

---

## 2. 当前源码基线

### 2.1 真实入口

当前唯一运行时内部支付事件入口：

```text
POST /api/v1/internal/payment-events
```

文件：`apps/api/src/payment-intake/payment-internal.controller.ts`

当前注释明确：

```ts
There is no Provider signature verification here and no production secret is
accepted; real Provider webhooks remain outside the current authorization.
```

当前鉴权：

```ts
const left = createHash('sha256').update(value).digest();
const right = createHash('sha256').update(configured).digest();
if (!timingSafeEqual(left, right)) {
  throw new ForbiddenException('PAYMENT_EVENT_INTAKE_FORBIDDEN');
}
```

判断：这是内部 token 比较，不是 Provider Webhook 验签。

### 2.2 已有可用能力

可复用：

- `packages/contracts/src/webhook.ts` 中的 DTO 与状态枚举，但仅作为 contract types。
- `packages/contracts/src/payment-state-machine.ts` 中 `external_event_id` 幂等/冲突判定。
- `apps/api/src/payment-intake/postgres-payment-intake.store.ts` 中 `provider_event_inbox` 唯一约束与 SAVEPOINT 恢复。
- `apps/api/src/payment-intake/payment-intake.service.ts` 中 UNKNOWN、`DUPLICATE_NOOP`、`EVENT_ID_CONFLICT` 处理。
- `apps/api/src/payment-intake/alert-outbox.relay.ts` 告警 outbox 思路。

不可复用为验签证据：

- `RATE_LIMIT_KEY_SECRET` 的限流键 HMAC。
- `x-gcos-internal-token`。
- 本地 `provider_event_inbox.first_digest`。
- `order-expected-evidence.provider.ts` 的本地快照。

---

## 3. 概念分离

Webhook 处理必须把四类事实分开：

| 类别 | 能证明什么 | 不能证明什么 |
|---|---|---|
| 签名有效 | 请求来源符合已配置 Provider 验证规则 | 不能证明交易成功、资金到账、订单归属 |
| 事件新鲜 | 时间窗口与重放规则通过 | 不能证明事件未被 Provider 撤回或状态未变更 |
| Provider 权威状态 | 通过 Provider Retrieve/Query 确认的交易状态 | 不能替代平台内部订单/退款状态机 |
| 订单归属与金额匹配 | 本地订单、Binding、Quote、Checkout 证据一致 | 不能证明 Provider 资金事实，除非另有权威查询 |

强制规则：

```text
WEBHOOK_SIGNATURE_OK != PAYMENT_SUCCEEDED
WEBHOOK_FRESH_OK != FUNDS_SETTLED
LOCAL_EXPECTED_EVIDENCE_OK != PROVIDER_AUTHORITATIVE_STATUS
```

---

## 4. 推荐架构

### 4.1 新增概念组件（设计态）

| 组件 | 职责 |
|---|---|
| `WebhookRawBodyReader` | 读取未修改的原始请求字节和长度上限 |
| `ProviderWebhookVerifier` | 根据 Provider ID 与 keyVersion 选择验证策略，执行签名验证 |
| `WebhookTimestampValidator` | 校验事件时间与接收时间的允许窗口 |
| `WebhookReplayGuard` | 基于 Provider + eventId + keyVersion + 接收摘要做重放检查 |
| `ProviderWebhookNormalizer` | 将 Provider 事件归一化为平台内部事件 |
| `ProviderWebhookInboxWriter` | 持久化 inbox、first_digest、verification evidence |
| `ProviderWebhookAckPolicy` | 快速 ACK 与异步处理边界 |
| `WebhookInvestigationService` | 失败隔离、人工调查、告警 |
| `ProviderSignatureKeyRegistry` | 密钥版本、状态、生效/失效时间、轮换窗口 |

组件名称仅为设计建议，实施时可按现有模块命名调整，但职责不得合并到内部 token `assertToken()` 中。

### 4.2 处理流程

```text
1. 接收请求
   - 限制 Content-Length 与 body 大小。
   - 读取 rawBody。

2. 识别 Provider 与 keyVersion
   - Provider 必须是已注册且 capability=WEBHOOK 启用。
   - keyVersion 必须存在且处于 ACTIVE 或 ROTATION_GRACE。
   - REVOKED 立即拒绝。

3. 签名验证
   - 具体算法/Header/编码：BLOCKED_BY_PROVIDER_CONTRACT。
   - 使用常量时间比较。
   - 不记录 secret、签名原文或可重放材料。

4. 时间戳窗口验证
   - 具体时间字段与容差：BLOCKED_BY_PROVIDER_CONTRACT。
   - 超出窗口进入 REJECTED_STALE / NEEDS_REVIEW。

5. 重放检查
   - 基于 Provider + external_event_id + keyVersion + event 摘要。
   - 与现有 first_digest 机制衔接。
   - 同一 ID 不同摘要进入 EVENT_ID_CONFLICT。

6. 持久化 inbox
   - 保存 normalized event、first_digest、signature_verification_result、
     timestamp_result、replay_result、received_at、provider、environment、
     merchantAccountRef、keyVersion、audit id。

7. 快速 ACK
   - 仅在签名、时间窗、重放和持久化都成功后 ACK。
   - 验证失败不得 ACK 为业务成功。

8. 异步业务处理
   - 调用 Provider Retrieve/Query Adapter 获取权威状态。
   - 与本地订单/Binding/金额/币种匹配。
   - 再进入 PAY-SM / Settlement / Refund 状态机。

9. 异常
   - 进入 NEEDS_REVIEW、告警、人工调查。
   - 不推进金融状态，不产生履约信号。
```

---

## 5. 失败关闭矩阵

| 失败类型 | 状态 | 是否 ACK | 是否推进金融状态 | 是否告警 |
|---|---|---:|---:|---:|
| Provider 未注册 | `REJECTED_UNKNOWN_PROVIDER` | 否 | 否 | 是 |
| Webhook capability 未授权 | `REJECTED_CAPABILITY_DENIED` | 否 | 否 | 是 |
| 未知 keyVersion | `REJECTED_KEY_UNKNOWN` | 否 | 否 | 是 |
| keyVersion 已撤销 | `REJECTED_KEY_REVOKED` | 否 | 否 | 是 |
| 签名无效 | `REJECTED_SIGNATURE_INVALID` | 否 | 否 | 是 |
| 时间戳缺失 | `REJECTED_TIMESTAMP_MISSING` | 否 | 否 | 是 |
| 时间戳过期 | `REJECTED_STALE` | 否 | 否 | 是 |
| 重放命中 | `REPLAY_DUPLICATE_NOOP` | 可按 Provider 协议 ACK | 否 | 视策略 |
| 同 ID 不同摘要 | `EVENT_ID_CONFLICT` | 不按成功 ACK | 否 | 是 |
| 商户账户不匹配 | `QUARANTINED_ACCOUNT_MISMATCH` | 否 | 否 | 是 |
| 环境不匹配 | `QUARANTINED_ENVIRONMENT_MISMATCH` | 否 | 否 | 是 |
| 订单关联不匹配 | `QUARANTINED_ORDER_MISMATCH` | 否 | 否 | 是 |
| 金额/币种不匹配 | `QUARANTINED_EVIDENCE_MISMATCH` | 否 | 否 | 是 |
| Provider retrieve 不可用 | `UNKNOWN_PROVIDER_UNAVAILABLE` | 视协议 | 否 | 是 |

原则：任何验证失败都不允许设置 `fulfillmentSignal=READY/GRANTED`，不得调用 `markPaidOnce()`，不得推进退款成功。

---

## 6. 密钥版本、轮换和撤销设计

### 6.1 密钥记录字段（设计态）

| 字段 | 含义 |
|---|---|
| `providerId` | 已注册 Provider |
| `keyVersion` | Provider 提供的版本号或平台内部版本标识 |
| `status` | `ACTIVE` / `ROTATION_GRACE` / `REVOKED` |
| `activeFrom` | 生效时间 |
| `activeUntil` | 失效时间 |
| `algorithmRef` | 算法标识；具体值 `BLOCKED_BY_PROVIDER_CONTRACT` |
| `secretRef` | 密钥引用，不保存明文，不入日志 |
| `createdBy` / `approvedBy` | 操作与审批人 |
| `evidenceRef` | Provider 控制台/合同/审批证据引用 |
| `lastVerifiedAt` | 最近验证时间 |

### 6.2 轮换规则

1. 新 keyVersion 先以 `ROTATION_GRACE` 注册。
2. 过渡期内同时接受旧 `ACTIVE` 与新 `ROTATION_GRACE`。
3. 过渡期长度必须由 Provider 文档和平台安全审批确定，当前 `BLOCKED_BY_PROVIDER_CONTRACT`。
4. 过渡期结束后旧版本改为 `REVOKED`。
5. `REVOKED` 版本永远不得恢复使用，只能新增新版本。
6. 撤销事件必须产生审计与告警。
7. 密钥轮换不得改变历史事件的 first_digest 与首次摘要。

### 6.3 禁止事项

- 禁止把密钥写入源码、日志、聊天、测试快照。
- 禁止用 `PROVIDER_MODE` 或 `B_PATH_ENABLED` 代替 Webhook capability 判断。
- 禁止仅靠 Header 中的 Provider 名称选择密钥；必须先通过 Registry。
- 禁止签名验证失败后继续进入业务逻辑。

---

## 7. 审计与证据持久化

每个 Webhook 请求必须产生可审计记录：

```text
webhook_request_id
provider_id
key_version
received_at
raw_body_sha256
signature_result        // PASS / FAIL / NOT_APPLICABLE
timestamp_result        // PASS / STALE / MISSING
replay_result           // NEW / DUPLICATE / CONFLICT
normalization_result
event_external_id
event_first_digest
environment
merchant_account_ref
order_ref / binding_ref（如可关联）
decision                // ACCEPT / REJECT / QUARANTINE
reason_code
alert_id / investigation_case_id
```

不得记录：

- 原始 secret。
- 完整签名值（如可用于重放）。
- 真实密钥材料。
- Provider 敏感账户数据明文。

---

## 8. Provider 合同阻断清单

以下内容不得在当前设计中编造：

| 项目 | 状态 |
|---|---|
| Webhook 签名算法 | `BLOCKED_BY_PROVIDER_CONTRACT` |
| 签名 Header 名称 | `BLOCKED_BY_PROVIDER_CONTRACT` |
| 时间戳字段与格式 | `BLOCKED_BY_PROVIDER_CONTRACT` |
| 时间窗口容差 | `BLOCKED_BY_PROVIDER_CONTRACT` |
| 密钥格式 | `BLOCKED_BY_PROVIDER_CONTRACT` |
| 密钥轮换协议 | `BLOCKED_BY_PROVIDER_CONTRACT` |
| Provider 事件状态枚举 | `BLOCKED_BY_PROVIDER_CONTRACT` |
| Provider 商户账户字段 | `BLOCKED_BY_PROVIDER_CONTRACT` |
| 快速 ACK 响应协议 | `BLOCKED_BY_PROVIDER_CONTRACT` |

设计只定义通用接口和失败关闭语义，不定义具体 Provider 实现。

---

## 9. 测试设计

### 9.1 单元测试

- 签名验证成功/失败。
- 未知 Provider。
- 未知/撤销 keyVersion。
- 时间戳缺失/过期/边界值。
- rawBody 与 JSON 重序列化不一致。
- 重放摘要一致/冲突。
- Provider、账户、环境、订单匹配失败。

### 9.2 API 集成测试

- 无签名头。
- 错误签名头。
- 重放同一事件。
- 同 eventId 不同 payload。
- 不同 provider 伪装。
- 外部 Mock/Sandbox/Live 环境错配。
- 失败时返回非业务成功 ACK。

### 9.3 并发与幂等

- 并发提交同一事件。
- 并发提交同 ID 不同摘要。
- 轮换窗口内新旧 key 并发。
- inbox 唯一约束冲突后 SAVEPOINT 恢复。

### 9.4 故障注入

- registry 不可用。
- key registry 不可用。
- 签名验证组件异常。
- 时间源异常。
- inbox 写入失败。
- alert outbox 投递失败。

### 9.5 安全负向断言

所有负向场景必须断言：

```text
payment state unchanged
fulfillment_signal = NONE
settlement = NOT_ATTEMPTED
no ledger journal posted
no refund success
audit record exists
alert exists where required
```

---

## 10. 实施前置条件

进入实施前必须满足：

1. 正式 Provider Webhook 文档与合同能力确认。
2. Capability Registry 设计获批并先行实施或同批实施。
3. Provider Retrieve/Query Adapter 设计获批。
4. POLICY-004 正式完整备份完成并验证。
5. 明确密钥管理方案与审批人。
6. 冻结文件不改动。
7. 禁用真实资金与生产部署，除非另行授权。

---

## 11. 设计结论

```text
SEC07_DESIGN_STATUS: PASS_WITH_LIMITATIONS
PROVIDER_SPECIFIC_IMPLEMENTATION: BLOCKED_BY_PROVIDER_CONTRACT
SOURCE_MODIFIED: NO
REAL_PROVIDER_CONNECTED: NO
REAL_FUNDS_TOUCHED: NO
P0-02_REMAINING_OPEN: YES
```

本设计完成通用架构、失败关闭和测试设计；不表示 Webhook 安全已经实现，不表示 P0-02 已关闭。
