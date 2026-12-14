# PAY-EI-001 定向源码修复最终集中报告

任务：`GCOS-MVP05-PAY-EI-001-TARGETED-SOURCE-REPAIR-001`
授权：创始人正式批准选项 A；聊天批准有效；签署形式豁免；未代签、未伪造签署日期。
范围：离线源码修复、源码测试、原专用隔离 PG16 数据库定向复验。

## 最终状态

```text
SOURCE REPAIR: PASS
OFFLINE TESTS: PASS
PG16 TARGETED REVALIDATION: PASS
MIGRATION LEDGER STATUS: 0023 UP CURRENT / LEDGER STATE UNCHANGED
FROZEN SHA STATUS: UNCHANGED
COMMERCIAL RELEASE STATUS: NOT READY
```

---

## 1. SOURCE REPAIR

### 1.1 已修复问题

PAY-EI-001 原始缺陷是 adapter 只把 `provider_event_inbox_l1_uq` 识别为 L1 身份冲突，而真实重复投递首先命中主键 `provider_event_inbox_pkey`。选项 A 第一阶段已将两者都归入 L1 身份冲突分类。

本轮 PG16 首次定向复验进一步暴露真实 PostgreSQL 事务语义：23505 之后整笔事务进入 aborted 状态，adapter 虽然正确分类了 `provider_event_inbox_pkey`，但随后在同一事务内读取 `first_digest` 前没有恢复事务，导致整笔 `ROLLED_BACK`，服务结果不是预期的 `DUPLICATE_NOOP` / `EVENT_ID_CONFLICT`。首次失败证据见 `PG16_TARGETED_REVALIDATION_FIRST_ATTEMPT.log`。

### 1.2 最小修复

只修改获授权的两个文件：

- `apps/api/src/payment-intake/postgres-payment-intake.store.ts`
- `apps/api/src/payment-intake/postgres-payment-intake.store.test.ts`

源码修复内容：

1. 保留 `PAY_EI_CONSTRAINTS.providerEventL1Pk` 与 `PROVIDER_EVENT_L1_IDENTITY_CONSTRAINTS` 的双约束识别。
2. 在 `commitIntakeInTransaction()` 中为 `provider_event_inbox` 身份插入增加专用 savepoint：
   - `SAVEPOINT pay_ei_provider_event_identity`
   - 成功：`RELEASE SAVEPOINT ...`
   - L1 身份冲突：`ROLLBACK TO SAVEPOINT ...` 后再读取首次摘要，然后 `RELEASE SAVEPOINT ...`
   - 非 PAY-EI 23505：不恢复为可继续路径，直接抛出并由外层整笔 `ROLLBACK`，保持 Fail-Closed。
3. 测试 fake pool 增加 aborted-transaction 语义，确保未来测试不会在 PostgreSQL 事务已 aborted 后错误地允许后续 SELECT。

### 1.3 明确未修改

未修改 Migration 0001–0023、V2 Ledger 控制文件、PAY-SM reducer、`payment.ts`、`webhook.ts`、`amount.ts`、订单支付源码、finalize 签名、intent 白名单、D-7 决策、真实资金/退款/结算路径。

---

## 2. OFFLINE TESTS

证据：`OFFLINE_VALIDATION.log`

```text
PAY-EI 定向测试：37/37 PASS
API 全量测试：387 passed / 159 skipped，exit 0
API typecheck：PASS
全仓 typecheck：6/6 PASS
全仓 build：PASS
冻结 SHA：0 mismatch
```

定向测试覆盖：

- `provider_event_inbox_pkey` 命中且摘要相同 → `DUPLICATE`
- `provider_event_inbox_pkey` 命中且摘要不同 → `EVENT_ID_CONFLICT`
- `provider_event_inbox_l1_uq` 原有行为保持
- 非 PAY-EI 23505 继续 Fail-Closed
- duplicate 不写 state / audit / alert / conflict record
- conflict 保留首次摘要、写 conflict record、写 needs_review audit、写 alert outbox
- SAVEPOINT 在首次摘要读取之前恢复事务

---

## 3. PG16 TARGETED REVALIDATION

证据：`PG16_PAY_EI_001_TARGETED_REVALIDATION.js`、`PG16_TARGETED_REVALIDATION.log`、`PG16_TARGETED_REVALIDATION_FIRST_ATTEMPT.log`

目标身份：

```text
host=127.0.0.1
port=55432
database=gcos_mvp05_rt_down_test
user=gcos_test_admin
server_version=16.6 (Debian 16.6-1.pgdg120+1)
```

复验结果：

```text
status: PASS
db_identity: PASS
ledger_before: PASS
service_results: PASS
real_pkey_probe: PASS
first_summary_immutable: PASS
conflict_record: PASS
no_fulfillment_authorization: PASS
alert_outbox: PASS
operation_side_effect: PASS
ledger_after: PASS
settlement_calls: 0
```

关键运行态结果：

```text
seed:       APPLIED / INSERTED / COMMITTED
duplicate:  DUPLICATE_NOOP / DUPLICATE / COMMITTED
conflict:   EVENT_ID_CONFLICT / needs_review / fulfillment_signal=NONE / settlement=NOT_ATTEMPTED / alertQueued=true
real pkey probe constraint: provider_event_inbox_pkey
first digest retained: true
first summary retained: true
duplicate audit rows: 0
conflict audit: needs_review / NONE / EVENT_ID_CONFLICT / requires_alert=true
alert outbox rows: 1
operation side_effect_status: NONE
```

本轮未执行 0023 Down，未删除任何证据，未连接真实 Provider，未调用真实资金、退款或结算。

---

## 4. MIGRATION LEDGER STATUS

复验前后快照一致：

```text
registry: 50
current: 18
applied: 52
attempts: 38
blocking_attempts: 0
0023_payment_event_intake: UP CURRENT / generation 1
0023 file_sha256: 7aee7f8f390eb80668e1665af984c4fe87978f95474cecfc62b0877d75268ee8
ledger_after == ledger_before: true
```

结论：Migration Ledger 状态未被本轮改变；0023 保持 `UP CURRENT`。

---

## 5. FROZEN SHA STATUS

```text
infrastructure/db/0023_payment_event_intake.sql
  7aee7f8f390eb80668e1665af984c4fe87978f95474cecfc62b0877d75268ee8  UNCHANGED

infrastructure/db/0023_payment_event_intake.down.sql
  82bdc0a91a0b931f61fd5c052ab2aba0e24aa67924b22cc783b96e373e217de4  UNCHANGED

packages/contracts/src/payment-state-machine.ts
  10e832358481bfcc587cc62d8e695a04e817bdcf494f721bb15b8f8352a0f869  UNCHANGED
```

冻结边界未被突破。

---

## 6. COMMERCIAL RELEASE STATUS

```text
COMMERCIAL RELEASE: NOT READY
```

本轮仅关闭 PAY-EI-001 在专用隔离 PG16 库上的定向运行态阻断，证明真实重复投递与冲突 payload 在隔离环境下能正确走 `DUPLICATE_NOOP` / `EVENT_ID_CONFLICT` 且无履约授权。它不代表完整 PAY-EI 生产验收完成，也不代表 GCOS 生产就绪或商业发布批准。真实 Provider、真实资金、退款、结算、生产数据库、云部署及 S6–S8 仍未授权。
