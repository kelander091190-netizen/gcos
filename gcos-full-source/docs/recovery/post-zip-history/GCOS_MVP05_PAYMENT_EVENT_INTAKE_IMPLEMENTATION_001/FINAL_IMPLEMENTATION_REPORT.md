# GCOS-MVP05-PAYMENT-EVENT-INTAKE-IMPLEMENTATION-001 — 最终实施报告

**日期：** 2026-12-02  
**任务目标：** 将 Buyer Checkout 与支付状态机连接，形成可测试、可恢复的支付事件处理闭环。  
**验收范围：** 源码完成、Mock/Sandbox 测试通过；真实 Provider 与真实资金未接入。  
**最终结论：** `PAY-EI IMPLEMENTATION ACCEPTANCE (MOCK/SANDBOX SCOPE): PASS`

---

## 1. 执行边界

### 1.1 已遵守的授权边界

- 未修改 PAY-SM 冻结 reducer 及 `payment.ts`、`webhook.ts`、`amount.ts`。
- 未修改 `order.service.ts` 中既有 `mockPay/ensureEntitlement` 入口。
- 未新增 Migration、未执行 SQL、未连接数据库、未启动 Docker、未连接 Provider。
- 未使用真实支付密钥、未调用 Live API、未移动真实资金、未创建钱包、未执行真实退款。
- 未把事件接收成功等价为真实资金到账。
- 未绕过状态机直接把订单标记为已支付。
- 持久化所需新 Migration 已停止并提交 `DECISION_REQUEST_PAYMENT_EVENT_PERSISTENCE.md`。

### 1.2 本轮新增代码位置

```text
apps/api/src/payment-intake/
├── types.ts
├── payment-event-normalizer.ts
├── payment-intake.store.ts
├── in-memory-payment-intake.store.ts
├── payment-intake.service.ts
├── alert-outbox.relay.ts
├── payment-worker.ts
├── index.ts
├── payment-intake.service.test.ts
└── alert-outbox-worker.test.ts
```

共 10 个文件、1,673 行（含测试）。

---

## 2. 已实现能力

### 2.1 事件接收与规范化

- `normalizePaymentEvent(raw)` 将 Provider/Webhook 原始事件转换为 PAY-SM `PaymentEvent`。
- 事件类型映射覆盖：
  - `payment_intent.created` / `processing` → `INTENT_CREATED`
  - `payment_intent.succeeded` → `PROVIDER_SUCCEEDED`
  - `payment_intent.payment_failed` → `PROVIDER_FAILED`
  - `payment_intent.canceled` → `CANCELLED`
  - `payment.timeout` → `TIMEOUT`
  - `payment.retrieve` → `RETRIEVE_RESULT`
  - `requires_action` / `buyer_action_completed` 仍映射为枚举，但 reducer 拒绝，不实现完整流程。
- 不信任调用方传入的 `from`；`event.from` 固定为 `requires_payment`，仅作审计参考。
- L1 身份为 `(provider, external_event_id)`；L2 digest 使用冻结 `canonicalEventKey` 派生 SHA-256。
- 首次摘要与 first summary 不可变；同 ID 异内容进入 `EVENT_ID_CONFLICT`。

### 2.2 幂等、冲突与安全隔离

- 重复事件：同 digest 返回 `DUPLICATE_NOOP`，不重复写审计、不重复履约。
- 冲突事件：同 `external_event_id` 不同内容返回 `EVENT_ID_CONFLICT`，支付状态 `needs_review`，`fulfillment_signal=NONE`，生成告警，首次摘要保留。
- 跨租户事件在 `TenantGate` 入口即拒绝，不写任何状态。
- 非法状态转换由 PAY-SM reducer 拒绝，不写 `seenEventIds`，不触发 settlement。
- expected evidence 必须来自可信 `ExpectedEvidenceProvider`；已移除“事件自带证据自证”的回退路径。

### 2.3 状态机与订单履约衔接

唯一状态出口是冻结 reducer 的 `fact.to`。只有以下条件同时成立才调用 `SettlementPort.markPaidOnce`：

```text
result.kind === 'APPLIED'
result.fulfillment_signal === 'CANDIDATE'
result.fact.to === 'succeeded'
```

`CANDIDATE` 只是事实信号，不是履约授权； settlement port 必须由外层实现幂等。当前测试端口按 `(tenantId, paymentIntentId)` 去重，真实实现必须按 `(tenant, paymentIntent, externalEventId)` 或等价业务键去重。

### 2.4 UNKNOWN 与提交结果处理

- 提交结果五态中的 `NOT_STARTED` 由调用前状态表达；运行时处理 `COMMITTED / ROLLED_BACK / UNKNOWN`。
- `COMMITTED`：按状态机结果继续；
- `ROLLED_BACK`：不履约、不发送依赖结果的通知；
- `UNKNOWN`：不视为成功也不视为失败，不履约，创建 `RECOVER_UNKNOWN` 任务，由新事务/新权威读恢复；
- 恢复时查不到权威记录会继续保持 UNKNOWN，不解释为回滚；
- 恢复成功后仍以 audit 中的 `fact.to` 与 `fulfillment_signal` 决定 settlement。

### 2.5 alert_outbox 与 Worker

- `AlertOutboxRelay` 将外部通知放在业务事务/锁之外；失败只更新 outbox，不回滚支付事实。
- 支持 dedupe key 去重、lease、generation fencing、重试退避与 dead-letter。
- 不宣称 exactly-once，明确外部通知可能重复。
- `PaymentRecoveryWorker` 领取任务后执行 handler，仅当 generation 仍匹配才 `completeTask`。
- `tReap()` 回收过期 lease 并提升 generation；旧 worker 的 stale completion 被拒绝。

---

## 3. 测试结论

### 3.1 定向 PAY-EI 测试

```text
Test Files  2 passed (2)
Tests       15 passed (15)
```

覆盖：

1. 正常事件并仅触发一次 settlement；
2. 重复投递安全 no-op；
3. 乱序 TIMEOUT + retrieve 恢复；
4. EVENT_ID_CONFLICT 保留首次摘要、阻断履约、触发告警；
5. UNKNOWN 提交不当成功/失败，恢复后一次性 settlement；
6. 并发重复消费仅一次 settlement；
7. 跨租户拒绝；
8. 事件自带权威证据不得自证；
9. 非法状态转换拒绝；
10. cancelled 后迟到成功隔离不履约；
11. 告警投递失败后重试且不回滚业务状态；
12. dedupe key 去重；
13. 超过最大尝试次数 dead-letter；
14. T-reap 回收过期 lease 并拒绝旧 generation；
15. Worker 通过新权威读恢复 UNKNOWN。

### 3.2 全量回归

```text
@gcos/contracts: 6 files / 76 tests passed
@gcos/api:       35 files passed, 12 skipped
                 365 tests passed, 159 skipped
API typecheck:   PASS
build:packages:  PASS
```

完整日志见 `02_PAY_EI_TESTS.log`、`03_CONTRACTS_TESTS.log`、`04_API_FULL_TESTS.log`。

---

## 4. 冻结边界核验

| 文件 | SHA-256 | 结果 |
|---|---|---|
| `packages/contracts/src/payment-state-machine.ts` | `10e832358481bfcc587cc62d8e695a04e817bdcf494f721bb15b8f8352a0f869` | UNCHANGED |
| `packages/contracts/src/payment.ts` | `fda2df1748438add559a8d6991119ad7a5d528c18f7a60c32adced86582e8d09` | UNCHANGED |
| `packages/contracts/src/webhook.ts` | `0e4a98e207a31ca223c92f9b5fbe57e7958cac36a2d86069eecddf8af03ee722` | UNCHANGED |
| `packages/contracts/src/amount.ts` | `608a46c926c73fe00452b82434a3b87ef2843a6ef5d215117012acd1b816eb07` | UNCHANGED |
| `apps/api/src/order/order.service.ts` | `9436e9f3ce0a0fd2d25e046540fae2e827ac46847413e8c343a2fac52fa881a2` | UNCHANGED |

未发现新增 SQL/Migration 文件；未连接真实数据库。

---

## 5. 修改文件 SHA-256

| 文件 | SHA-256 |
|---|---|
| `apps/api/src/payment-intake/types.ts` | `870b3a825113e70acbefb099338ecfbdadf48f1ce42c96ce883cfa925682219a` |
| `apps/api/src/payment-intake/payment-event-normalizer.ts` | `3e4bb4569048a200707145f01c3fa1e1a1bb5d632def1b3482148816accb2a16` |
| `apps/api/src/payment-intake/payment-intake.store.ts` | `ffdd99c925e1baf88b38050e2fa2678aa7fc175393715852de850c69f95f1c03` |
| `apps/api/src/payment-intake/in-memory-payment-intake.store.ts` | `c5e7fbca1db15da194f6bd8b44744bde152a2bfd6494896bbb3dfa2881e1ab77` |
| `apps/api/src/payment-intake/payment-intake.service.ts` | `3534568ddab30219706d144f016dc342483c27cfe3f5d930395a1d4314112c31` |
| `apps/api/src/payment-intake/alert-outbox.relay.ts` | `cd669156897e576e03b800d25fd8cdf48b3f8fee64b0f40e430d6554378714df` |
| `apps/api/src/payment-intake/payment-worker.ts` | `9e5fbef625dff114b39deadc11409f0da80129aeb588456bd34f48c76ff12ffe` |
| `apps/api/src/payment-intake/index.ts` | `67c071ea618ea00e902c9ed392d8c23d6010f2aa0b6da3d5b83c57a54c0ef81a` |
| `apps/api/src/payment-intake/payment-intake.service.test.ts` | `997934291d0faf2b24a77785a7f60fd75b15b16dc458abdb62423b4cc17aadd6` |
| `apps/api/src/payment-intake/alert-outbox-worker.test.ts` | `a6345cd712aba742cc87c9985feef2762e6c2ad0f15c9a16e408bf4311286356` |

---

## 6. 非阻断发现

1. 当前存储为 in-memory，不具持久性；真实 `PostgresPaymentIntakeStore` 需批准新 Migration。
2. `operation_id` 使用服务内递增序列，真实部署需改为数据库唯一身份或 ULID。
3. 测试 settlement port 的业务键为 `(tenantId, paymentIntentId)`；真实端口需加入 `externalEventId` 并保证幂等。
4. alert outbox 的“SENDING 且 attempts 已达上限后崩溃”未单独模拟 dead-letter 转换；当前覆盖的是“发送失败后达上限 dead-letter”。
5. 未执行真实 PG16 行锁、23505 约束名分类、RLS 与 SECURITY DEFINER 权限测试。
6. 未验证真实 Provider 事件 ID 作用域、签名、乱序、重试与 retrieve 语义。

详见 `NON_BLOCKING_FINDINGS.md`。

---

## 7. 最终状态矩阵

| 项目 | 状态 |
|---|---|
| PAY-EI 源码 | `COMPLETE` |
| PAY-EI 单元测试 / 故障注入测试 | `PASS — 15/15` |
| 契约包回归 | `PASS — 76/76` |
| API 全量回归 | `PASS — 365 passed / 159 skipped` |
| TypeScript 类型检查 | `PASS` |
| 冻结文件边界 | `UNCHANGED` |
| P0 非破坏性备份 | `PASS — GCOS_BACKUP_20261202_185442`，10,980 文件 / 1,100,581,265 字节 / 22 ZIP，CRC PASS，restore 12/12，PRUNE_SKIPPED |
| 持久化 DB adapter | `BLOCKED — PENDING FOUNDER DECISION` |
| 真实 Provider Live API | `NOT AUTHORIZED / NOT CONNECTED` |
| 真实资金 / 退款 / 钱包 | `NOT AUTHORIZED / NOT IMPLEMENTED` |
| 商业发布 | `NOT READY` |

---

## 8. P0 备份收尾

- 备份 ID：`GCOS_BACKUP_20261202_185442`
- 路径：`<BACKUP_ROOT>/GCOS_BACKUP_20261202_185442`
- 模式：`NON_DESTRUCTIVE`，只新增、不删除、不 prune
- 文件数：10,980
- 总字节：1,100,581,265
- ZIP 数：22，CRC `PASS`
- 恢复抽样：12/12 `PASS`
- `missing_files`：0
- prune：`PRUNE_SKIPPED`，managed_count 163，deleted 0
- 日志：`06_BACKUP.log`

---

## 9. 结论

```text
PAY-EI IMPLEMENTATION ACCEPTANCE (MOCK/SANDBOX SCOPE): PASS
PAY-EI PERSISTENT POSTGRES IMPLEMENTATION: NOT ACCEPTED — SEPARATE DECISION REQUIRED
PAY-EI LIVE PROVIDER INTEGRATION: NOT ACCEPTED — NOT AUTHORIZED
COMMERCIAL RELEASE: NOT READY
```

本轮交付的是**可测试、可恢复的 Mock/Sandbox 支付事件处理闭环**，不是真实资金闭环。下一步必须先关闭 `DECISION_REQUEST_PAYMENT_EVENT_PERSISTENCE.md` 中的持久化决策，才可执行真实数据库适配与 PG16 验证。
