# SEC-03 Provider Capability Registry Design

任务：`GCOS-COMMERCIAL-V1-POST-E-P0-REMEDIATION-DESIGN-001` 阶段 D  
性质：DESIGN_ONLY  
结论：**SEC-03 DESIGN: PASS_WITH_LIMITATIONS**  
限制：Provider 身份、合同能力、官方能力名称、商户账户证据与 Live 审批材料缺失；具体能力值 `BLOCKED_BY_PROVIDER_CONTRACT`。

---

## 1. 设计目标

建立统一 Provider Capability Registry，并在所有真实资金相关入口强制执行：

```text
DEFAULT DENY
NO CAPABILITY RECORD -> DENY
UNKNOWN CAPABILITY -> DENY
EXPIRED CAPABILITY -> DENY
REVOKED CAPABILITY -> DENY
ENVIRONMENT MISMATCH -> DENY
TENANT / MERCHANT ACCOUNT MISMATCH -> DENY
COUNTRY / CORRIDOR MISMATCH -> DENY
```

Registry 不是一张配置表而已；必须提供统一 enforcement 接口，并覆盖 HTTP API、管理后台、内部服务、Webhook、Worker、Scheduler、恢复任务、批处理和运维脚本。

---

## 2. 当前源码基线

### 2.1 Registry 不存在

核查结论：

- 无 `provider_capability`、`capability_registry`、`provider_config`、`provider_account` 表。
- 无 `getCapabilities` 调用。
- 无 Provider capability guard 或 service。
- `PROVIDER_MODE=mock`、`B_PATH_ENABLED=false` 仅存在于 `.env.example:39-41`，源码无消费点。
- `merchant.service.ts:119-135` 的 `modules()` 是 UI navigation capability flags，与 Provider capability 无关。
- `identity.service.ts:66-68` 明示不调用 Provider、不授予 payment/settlement/payout capability。
- `payment-intake/types.ts:9` 明示 Mock/Sandbox only，无 Provider Live API、无真实资金、无钱包。

### 2.2 当前常见入口门禁

| 入口 | 当前门禁 |
|---|---|
| `public/orders`、`public/orders/:orderNo/pay` | `mockPaymentAllowed()` + RateLimit |
| `buyer/orders`、`buyer/checkout` | session/CSRF，部分 Mock gate |
| `merchant/refunds` | SessionGuard |
| `platform/refunds/:id/submit`、`resolve-unknown` | 平台 RBAC + step-up |
| `internal/payment-events*` | `PAYMENT_EVENT_INTAKE_TOKEN` |
| Worker | 手动 HTTP 或队列消费；无 Provider capability |
| Scheduler | 当前不存在 |
| 脚本 | 当前无 Provider 调用 |

结论：平台 RBAC、tenant RLS、内部 token、Mock gate 都不是 Provider capability，不能互相替代。

---

## 3. Registry 数据模型（设计态）

### 3.1 核心记录

| 字段 | 含义 |
|---|---|
| `capability_id` | 平台内部唯一 ID，ULID |
| `provider_id` | 已批准 Provider 标识 |
| `merchant_account_ref` | Provider 商户/Connected Account 引用；具体字段 `BLOCKED_BY_PROVIDER_CONTRACT` |
| `tenant_id` | 使用能力的 GCOS 租户 |
| `environment` | `MOCK` / `SANDBOX` / `LIVE` |
| `country_code` / `corridor` | 适用地区或走廊；具体映射 `BLOCKED_BY_PROVIDER_CONTRACT` |
| `capability_key` | `PAYMENT` / `REFUND` / `WEBHOOK` / `RECONCILIATION` / `SETTLEMENT` / `PAYOUT` 等；Provider 精确名称待合同确认 |
| `status` | `ACTIVE` / `SUSPENDED` / `REVOKED` / `EXPIRED` |
| `contract_ref` | 合同/官方文档证据引用 |
| `approval_ref` | 平台审批记录引用 |
| `approved_by` | 审批人 |
| `effective_from` | 生效时间 |
| `effective_until` | 失效时间 |
| `evidence_sha256` | 审批证据摘要 |
| `created_at` / `updated_at` | 时间戳 |
| `revoked_at` / `revoked_reason` | 撤销信息 |

### 3.2 必须满足的约束

1. 同一 `provider_id + merchant_account_ref + tenant_id + environment + capability_key + country/corridor` 只能有一条有效记录。
2. `LIVE` 能力必须有合同引用、平台审批引用、证据摘要。
3. `REVOKED` 不可重新激活，只能新增新记录。
4. `EXPIRED` 必须自动视为 Deny。
5. `MOCK` 不得被解释为 Sandbox 或 Live 能力。
6. `SANDBOX` 不得产生真实资金效果。
7. `PAYOUT`、`SETTLEMENT` 默认禁用，除非有明确授权证据。
8. 所有查询必须经过租户上下文和 RLS。

---

## 4. 统一 Enforcement 接口（设计态）

```ts
interface CapabilityDecision {
  allowed: boolean;
  decisionId: string;
  reasonCode:
    | 'CAPABILITY_OK'
    | 'NO_CAPABILITY_RECORD'
    | 'UNKNOWN_CAPABILITY'
    | 'EXPIRED_CAPABILITY'
    | 'REVOKED_CAPABILITY'
    | 'SUSPENDED_CAPABILITY'
    | 'ENVIRONMENT_MISMATCH'
    | 'TENANT_MISMATCH'
    | 'MERCHANT_ACCOUNT_MISMATCH'
    | 'COUNTRY_MISMATCH'
    | 'EVIDENCE_MISSING'
    | 'REGISTRY_UNAVAILABLE';
  capabilityId?: string;
  environment?: string;
  checkedAt: string;
}

interface CapabilityEnforcer {
  require(input: {
    tenantId: string;
    providerId: string;
    merchantAccountRef?: string;
    environment: 'MOCK' | 'SANDBOX' | 'LIVE';
    capabilityKey: string;
    countryCode?: string;
    corridor?: string;
    actorId: string;
    operationRef: string;
  }): Promise<CapabilityDecision>;
}
```

强制规则：

- `require()` 返回 `allowed=false` 时，调用方必须立即拒绝或 fail closed。
- 不允许调用方吞掉 deny 结果后继续执行。
- `REGISTRY_UNAVAILABLE` 必须按 deny 处理。
- 每个 decision 必须有 `decisionId` 并写入 audit。

---

## 5. 全入口覆盖清单

### 5.1 HTTP API / Web 后台

| 操作 | capabilityKey | 当前入口 |
|---|---|---|
| 创建订单/模拟支付 | `PAYMENT` | `public-order.controller.ts`、`OrderService.createOrder()`、`mockPay()` |
| Buyer checkout | `PAYMENT` | `buyer.controller.ts`、`BuyerCheckoutService` |
| 提交退款 | `REFUND` | `platform-refund.controller.ts:120` |
| 解析 UNKNOWN 退款 | `REFUND` + `UNKNOWN_RECOVERY` | `platform-refund.controller.ts:151` |
| 对账查看/导入 | `RECONCILIATION` | 平台只读展示/未来导入 |
| Payout 操作 | `PAYOUT` | 当前无实现，未来必须默认 deny |

### 5.2 Webhook

| 操作 | capabilityKey | 当前入口 |
|---|---|---|
| Provider Webhook 接收 | `WEBHOOK` | 当前无运行时实现；文档声明在 `docs/07_OPENAPI_P0.yaml` |
| Webhook 后查询权威状态 | `PAYMENT` / `REFUND` + retrieve 能力 | 未来 Provider Retrieve |

### 5.3 内部服务与 Worker

| 操作 | capabilityKey | 当前入口 |
|---|---|---|
| UNKNOWN 恢复 | `UNKNOWN_RECOVERY` + `RETRIEVE` | `PaymentRecoveryWorker.tick()` → `recoverUnknownOperations()` |
| Fulfillment task | `PAYMENT` | `PaymentRecoveryWorker` |
| Ledger recovery | `RECONCILIATION` 或专用只读能力 | `LedgerRecoveryWorker.evaluate()` |
| Alert outbox | `NOTIFICATION` | `AlertOutboxRelay.relayOnce()` |
| File scan worker | 不涉及 Provider | `apps/worker/src/worker.ts` |

### 5.4 Scheduler / 批处理 / 脚本

- 当前无 Scheduler。
- 未来任何定时 retrieve、对账导入、payout 批处理都必须先调用 `require()`。
- 运维脚本不得绕过 Registry；如果脚本需要查询 Provider，必须记录 `actorId`、`operationRef`、`decisionId`。

---

## 6. 与平台 RBAC 的关系

平台 RBAC 回答：

```text
这个平台用户是否有权执行 platform:refund:resolve？
```

Provider Capability Registry 回答：

```text
这个租户、这个 Provider 商户账户、这个环境、这个能力和这个国家/走廊是否允许执行该 Provider 操作？
```

两者必须同时满足，不能互相替代。

当前 `PlatformGuard` / `CommercialPlatformGuard` 继续用于平台后台权限；Registry 作为独立层新增。

---

## 7. 失败关闭规则

| 场景 | 处理 |
|---|---|
| capability 不存在 | 拒绝，记录 audit，告警 |
| capability SUSPENDED | 拒绝 |
| capability REVOKED | 拒绝并告警 |
| capability EXPIRED | 拒绝 |
| environment 不匹配 | 拒绝 |
| tenant 不匹配 | 拒绝 |
| merchant account 不匹配 | 拒绝 |
| 国家/走廊不匹配 | 拒绝 |
| 审批证据摘要缺失 | 拒绝 |
| registry 查询异常 | 拒绝 |
| 调用方未传 decisionId | 业务入口拒绝继续 |

禁止：

- 用 `PROVIDER_MODE` 或 `B_PATH_ENABLED` 代替 capability。
- 在配置里硬编码 Live 能力。
- 在测试通过后默认允许 Live。
- 让 Mock capability 继承到 Sandbox/Live。
- 让历史 capability 自动续期。

---

## 8. 审计记录

每次 enforcement 必须记录：

```text
decision_id
tenant_id
provider_id
merchant_account_ref
environment
capability_key
country_code / corridor
actor_id
operation_ref
request_context_ref
allowed
reason_code
capability_id
evidence_sha256
checked_at
```

审计记录本身不可被业务调用方修改。

---

## 9. 测试设计

### 9.1 单元测试

- 无记录 deny。
- Unknown capability deny。
- Expired deny。
- Revoked deny。
- Suspended deny。
- Env mismatch deny。
- Tenant mismatch deny。
- Merchant account mismatch deny。
- Country/corridor mismatch deny。
- Registry unavailable deny。

### 9.2 集成测试

- 平台退款提交成功路径：RBAC PASS + capability PASS。
- 平台退款提交失败路径：RBAC PASS + capability DENY。
- Webhook 入口：capability WEBHOOK DENY。
- Worker UNKNOWN 恢复：capability UNKNOWN_RECOVERY DENY。
- Scheduler/批处理未来入口：无 decisionId 拒绝。
- Mock capability 不允许 Sandbox/Live。
- Sandbox capability 不允许 Live。

### 9.3 负向断言

```text
no Provider call attempted
no state transition
no settlement
no ledger posting
no refund success
audit record exists
alert exists where required
```

---

## 10. 实施顺序建议（仅设计）

1. 先定义 Registry 数据模型与默认拒绝语义。
2. 再建立 enforcement 接口与 audit。
3. 从只读决策点开始接入：`resolveUnknown`、退款提交、Webhook 接收、UNKNOWN worker。
4. 接入前不启用任何 Live 能力。
5. 每个入口的负向测试通过后，才能将该入口标记为 covered。
6. 最后才考虑 Provider 合同与能力证据录入。

---

## 11. Provider 合同阻断清单

| 项目 | 状态 |
|---|---|
| Provider 官方身份 ID | `BLOCKED_BY_PROVIDER_CONTRACT` |
| 商户账户字段 | `BLOCKED_BY_PROVIDER_CONTRACT` |
| 能力精确枚举 | `BLOCKED_BY_PROVIDER_CONTRACT` |
| 国家/走廊覆盖 | `BLOCKED_BY_PROVIDER_CONTRACT` |
| Sandbox/Live 环境定义 | `BLOCKED_BY_PROVIDER_CONTRACT` |
| 合同与审批证据格式 | `BLOCKED_BY_PROVIDER_CONTRACT` |
| Payout/Settlement 能力范围 | `BLOCKED_BY_PROVIDER_CONTRACT` |

---

## 12. 设计结论

```text
SEC03_DESIGN_STATUS: PASS_WITH_LIMITATIONS
REGISTRY_IMPLEMENTED: NO
DEFAULT_DENY_DESIGNED: YES
ALL_CALLSITES_INVENTORIED: YES
PROVIDER_CONTRACT_BLOCKERS: YES
SOURCE_MODIFIED: NO
REAL_PROVIDER_CONNECTED: NO
P0-03_REMAINING_OPEN: YES
```

本设计定义统一 Registry 与 enforcement，不表示 Registry 已实施，不表示任何能力已启用。
