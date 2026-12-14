# GCOS-MVP05-PAYMENT-ORDER-END-TO-END-INTEGRATION-001 最终验收报告

任务状态：源码集成完成；隔离 PG16 运行态端到端验证被结构基线阻断。  
本报告不把离线通过写成运行态通过，不把本地 payment-intent 写成 Provider payment intent，不把履约副作用写成资金结算。

## 1. 执行边界

本轮严格遵守任务授权：

- 未新增或执行 Migration；
- 未修改 0001–0023 SQL、V2 Ledger 控制文件、baseline extension 或 registry SHA；
- 未扩大数据库角色、权限、RLS 或 `SECURITY DEFINER` 权限；
- 未连接生产数据库、真实 Provider、真实资金、退款或结算；
- 数据库操作仅限 `gcos_mvp05_rt_down_test` 的只读 SELECT；
- 未修改 PAY-SM 冻结 reducer、`payment.ts`、`webhook.ts`、`amount.ts`、`order.service.ts`。

## 2. 源码集成结果

### 2.1 Buyer Checkout → PAY-EI 关联

- `apps/api/src/order/checkout-attempt.ts`：`PersistedCheckoutAttempt` 与 `REPLAY_SUCCESS` 增加 `attemptId`。
- `apps/api/src/buyer/buyer-checkout.service.ts`：`BuyerCheckoutView` 增加 `paymentIntentId`；正常路径和 replay 路径均返回 checkout attempt id。
- 该 id 是本地交易关联身份，不是 Provider 的 payment intent 或 charge id。

### 2.2 PAY-EI 运行时接线

新增/修改：

- `apps/api/src/payment-intake/payment-intake.module.ts`
- `apps/api/src/payment-intake/payment-intake.tokens.ts`
- `apps/api/src/payment-intake/payment-internal.controller.ts`
- `apps/api/src/payment-intake/integration/runtime-dependencies.ts`
- `apps/api/src/payment-intake/integration/order-expected-evidence.provider.ts`
- `apps/api/src/payment-intake/integration/order-settlement.adapter.ts`
- `apps/api/src/payment-intake/index.ts`
- `apps/api/src/app.module.ts`

接线内容包括：

- `PostgresPaymentIntakeStore`；
- `PaymentTenantGate`：ULID tenant 门禁；
- `SystemClock`；
- `OrderExpectedEvidenceProvider`；
- `OrderSettlementAdapter`；
- `PaymentIntakeService`；
- `PaymentRecoveryWorker`；
- token-gated 内部事件接收、worker tick、worker treap 入口。

内部 HTTP 入口使用 `PAYMENT_EVENT_INTAKE_TOKEN` 与恒定时间比较；它不是 Provider webhook 验签入口，未接入真实 Provider 签名验证。

### 2.3 PAY-SM 唯一权威

`PaymentIntakeService.ingest()` 仍然：

1. 规范化事件；
2. 从可信本地源读取 expected evidence；
3. 调用冻结 `reducePayment()`；
4. 仅当 `result.kind === 'APPLIED'`、`fulfillment_signal === 'CANDIDATE'`、`fact.to === 'succeeded'` 时才调用 `SettlementPort.markPaidOnce()`。

重复、冲突、乱序、`UNKNOWN` 不直接进入履约；`EVENT_ID_CONFLICT` 保持 `needs_review`、`fulfillment_signal=NONE`、首次摘要不变并触发告警意图。

### 2.4 唯一可信履约副作用入口

`OrderSettlementAdapter.markPaidOnce()`：

- 绑定 `checkout_attempt.id` 到 `order_id/order_no`；
- 使用 `FOR UPDATE` 与 guarded CAS 将订单从 `pending_payment/payment_failed` 推进到 `paid`；
- 幂等创建 `delivery_entitlement`；
- 将 `order_fulfillment_bridge` 推进为 `fulfilled`；
- 已 paid 返回 `ALREADY_FULFILLED`；
- 取消或非法状态返回 `REJECTED`；
- 不调用 Provider、不移动资金、不写财务 ledger。

### 2.5 未实现范围

- 财务 ledger 表、模块、记账函数仍不存在；
- Provider adapter、真实 webhook 验签、退款、争议、结算均未实现；
- 真实资金、真实退款、真实结算、生产数据库、云部署和 S6–S8 均未授权。

## 3. 离线验证结果

| 项目 | 结果 | 证据 |
|---|---|---|
| 全仓 typecheck | PASS，exit 0 | `TYPECHECK.log` |
| 全仓 build | PASS，exit 0 | `BUILD.log` |
| API 全量测试 | PASS：40 passed / 12 skipped files；398 passed / 159 skipped tests | `API_TEST_FINAL.log` |
| checkout attempt 回归 | 12 tests PASS | `API_TEST_FINAL.log` |
| PAY-EI store 回归 | 15 tests PASS | `API_TEST_FINAL.log` |
| PAY-EI service 回归 | 10 tests PASS | `API_TEST_FINAL.log` |
| settlement adapter | 5 tests PASS | `API_TEST_FINAL.log` |
| expected evidence provider | 3 tests PASS | `API_TEST_FINAL.log` |
| internal controller | 3 tests PASS | `API_TEST_FINAL.log` |
| buyer checkout runtime integration | 4 tests SKIPPED | `API_TEST_FINAL.log` |
| 冻结文件 SHA | 9/9 MATCH，0 mismatch | `FROZEN_SHA_COMPARE.log` |
| 迁移注册本地文件 vs DB registry | 50/50 MATCH，0 missing | `FROZEN_SHA_COMPARE.log` |

## 4. 隔离 PG16 只读核验

目标身份：`gcos_mvp05_rt_down_test` / `gcos_test_admin` / PostgreSQL 16.6。

| 项目 | 结果 | 说明 |
|---|---|---|
| schema 只读探查 | PASS | `SCHEMA_PROBE.log` |
| Ledger 只读探查 | PASS | `LEDGER_STATE_PROBE.log` |
| registry 行数 | 50 | 与冻结注册一致 |
| UP CURRENT | 0001–0015、0023 | 17 个 migration id |
| applied | 52 | 历史成功方向转换 |
| attempts | 35 SUCCEEDED / 3 FAILED / 0 blocking | 无 ATTEMPTING / UNKNOWN |
| 缺失表 | 3 | `checkout_attempt`、`guest_order_trust_anchor`、`order_fulfillment_bridge` |
| 0016–0022 | NOT CURRENT | 未在当前库生命周期内应用 |

本轮没有对数据库执行任何写操作。

## 5. 运行态端到端阻断

真实运行态端到端验证被以下条件阻断：

1. Buyer Checkout 写 `checkout_attempt`、`guest_order_trust_anchor`、`order_fulfillment_bridge`，当前库无这三张表；
2. expected evidence 依赖 `checkout_attempt`，当前库无法提供可信证据；
3. settlement adapter 依赖 `order_fulfillment_bridge`，当前库无法完成履约桥接；
4. 本任务禁止未经另行批准执行 Migration，因此不能补跑 0016–0022；
5. 财务 ledger 实现不存在，无法验证 ledger consistency。

最小决策请求见 `DECISION_REQUEST_RUNTIME_SCHEMA_BASELINE_001.md`。推荐选项 A：在同一隔离库通过既有 V2 Ledger 正式流程执行已存在的 0016–0022 Up Migration，然后重跑运行态 E2E。

## 6. 安全与租户隔离

- `PaymentTenantGate` 拒绝非 ULID tenant；
- `OrderExpectedEvidenceProvider` 检查 tenant 与 payment intent 为 ULID，并使用 `withTenant`；
- `OrderSettlementAdapter` 所有 SQL 都带 tenant 条件并使用 `withTenant`；
- expected evidence 来自 checkout attempt + customer order + quote 的已提交快照，不接受事件自证；
- 内部入口要求 token，未配置 token 时 fail closed；
- 跨租户同 `external_event_id`、非法 tenant、缺失 evidence 继续由既有 PAY-EI Fail-Closed 路径处理，但本轮未做真实 PG16 端到端复验。

## 7. P0 备份

P0 非破坏性备份已执行：

```text
BACKUP_ID: GCOS_BACKUP_20261202_215138
FILE_COUNT: 13555
TOTAL_BYTES: 1566112787
ZIP_COUNT: 22
CRC: PASS
RESTORE_SAMPLE: 12/12 PASS
MISSING_FILES: 0
PRUNE: PRUNE_SKIPPED
OLD_BACKUPS_DELETED: 0
```

详见 `BACKUP_RESULT.md` 与 `P0_BACKUP_RUN.log`。`SHA256_MANIFEST.txt` 与该备份段落为备份完成后生成，因此最终清单本身不在快照内；未删除任何旧备份。

## 8. 最终状态

```text
END-TO-END TRANSACTION INTEGRATION: SOURCE IMPLEMENTATION COMPLETE / RUNTIME E2E BLOCKED — 0016–0022 NOT CURRENT AND 3 REQUIRED TABLES MISSING
PAYMENT / ORDER CONSISTENCY: OFFLINE PASS / RUNTIME UNVERIFIED
FULFILLMENT SAFETY: SOURCE GUARDS PASS / RUNTIME UNVERIFIED
LEDGER CONSISTENCY: NOT VERIFIED — NO FINANCIAL LEDGER IMPLEMENTATION IN AUTHORIZED SCOPE
SECURITY / TENANT ISOLATION: OFFLINE PASS / RUNTIME UNVERIFIED
COMMERCIAL BLOCKERS: OPEN — RUNTIME SCHEMA BASELINE, FINANCIAL LEDGER, REAL PROVIDER, REAL FUNDS/REFUND/SETTLEMENT, PRODUCTION DEPLOYMENT, S6–S8
COMMERCIAL RELEASE STATUS: NOT READY
```

## 9. 证据索引

见 `EVIDENCE_INDEX.md`。
