# P0-A 冻结边界独立复核报告

任务编号：`GCOS-POST-E-P0-A-INDEPENDENT-SECURITY-ACCEPTANCE-001`  
报告时间：2026-12-05T08:56:00Z  
对照基线：`I:/GCOS/GCOS_BACKUP_20261205_160933/source_code`  
当前工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`  
复核性质：只读 SHA-256 对比与源码语义核验。

---

## 1. 结论

```text
PAY_SM_CHANGED: NO
PAY_EI_CHANGED: NO
FINANCIAL_LEDGER_V1_CHANGED: NO
MIGRATION_0024_CHANGED: NO
MIGRATION_0025_CHANGED: NO
MIGRATION_0027_CHANGED: NO
REFUND_R2_FROZEN_SEMANTICS_CHANGED: NO
REFUND_R2_AUTHORIZED_P0_A_FILES_CHANGED: YES
DATABASE_RUNTIME_CHANGED: NO
MIGRATION_EXECUTED: NO
SQL_EXECUTED: NO
RLS_ROLE_GRANT_DEFINER_CHANGED: NO
```

P0-A 的源码变更集中在 `apps/api/src/refund` 的 10 个授权文件。PAY-SM、PAY-EI、Financial Ledger v1、0024、0025、0027 与当前工作区逐字节一致。Refund R2 中的冻结语义文件未修改；变更文件全部属于已授权的 P0-A containment 文件或测试文件。

---

## 2. 独立哈希比对汇总

比对方法：对当前工作区与前置完整备份中的对应文件逐文件计算 SHA-256，并按冻结边界分组统计。

| 冻结范围 | 当前文件数 | 与备份一致 | 变更/新增 | 结论 |
|---|---:|---:|---:|---|
| PAY-SM（`packages/contracts/src/payment-state-machine.ts`） | 1 | 1 | 0 | PASS |
| PAY-EI（`apps/api/src/payment-intake` + `packages/contracts/src/webhook.ts`） | 23 | 23 | 0 | PASS |
| Financial Ledger v1（`apps/api/src/financial-ledger`） | 33 | 33 | 0 | PASS |
| Migration 0024 | 2 | 2 | 0 | PASS |
| Migration 0025 | 2 | 2 | 0 | PASS |
| Migration 0027 | 2 | 2 | 0 | PASS |
| Refund R2（`apps/api/src/refund`） | 29 | 19 | 10 | 见第 3 节 |

---

## 3. Refund R2 变更文件分类

### 3.1 修改文件（6 个）

| 文件 | 当前 SHA-256 | 备份 SHA-256 |
|---|---|---|
| `apps/api/src/refund/refund.module.ts` | `aa30cacd9040f9792912690095ac9e7604a852bcc57f7c3819f7cf1f040f7bad` | `7a5469cdffa8c480ef560f482ffc0de87d5498956422dd267b273b98634830dc` |
| `apps/api/src/refund/refund.ports.ts` | `01016ef0eab7f60f21947c4d994255f254405eabfd91595dee74ff58aee5f403` | `8116438d761b6521d454e4feddfd5c1751415c4c96549ffe0ed2ffbde0eb4801` |
| `apps/api/src/refund/refund.service.ts` | `569d9067a696a443ccac4e8441d05abc17030abb8710a3e40929bdf77158fcf6` | `28a86dffc795b20fe838375a9461fdb59513cb1fa6c6aee804207e22ba1912da` |
| `apps/api/src/refund/refund.tokens.ts` | `5f503265ffdbdffcd6a3eb51af60d96a56304b4575543f633df9c26577f96cd1` | `f1fab3eae7c68b5dc1b446653aa3c05d6185bc7821d880f2adc84c68b357034d` |
| `apps/api/src/refund/tests/refund-flow.test.ts` | `e644081779608589d11c7a8b58c40a6ae0fade9bc01efdad1a08365dcdb2015c` | `cc388f91e8ba1be7d548fdebb69f6df3782b3f63ffa32d627edbd0e648e2170c` |
| `apps/api/src/refund/tests/refund-test-helpers.ts` | `06741c2def2dd2f370d369f1d9506b07d51fbea5191da0020806ce8f10b9ac1f` | `8343b17dd2d16f3ca4efd58204594aaac5a79c6a487c061fbe90723f68a6856f` |

### 3.2 新增文件（4 个）

| 文件 | SHA-256 |
|---|---|
| `apps/api/src/refund/refund-unknown-evidence.ts` | `fffdf4b7d483fa78c2fdb15d57699acfa853d928f56e8c04c8dbf2b8b01e163e` |
| `apps/api/src/refund/adapters/fail-closed-unknown-recovery-evidence.adapter.ts` | `9fded3cca6568e35627e53e292e41111d77e564b42afababb2b1e5b47123265a` |
| `apps/api/src/refund/adapters/order-binding-unknown-recovery.adapter.ts` | `8283f66afb4973c8c493b9d73d1a5f986c7a0c1befd94b5ba155dc8aa9046ee1` |
| `apps/api/src/refund/tests/refund-unknown-containment.test.ts` | `74f2f22c7ef19624b6b6f872c1ac88c30829ac789908dfad28ff75d36ee2a0a0` |

以上 10 个文件与 P0-A 授权实施清单完全一致。

---

## 4. Refund R2 冻结语义文件

以下文件与前置备份逐字节一致，未发现被修改：

```text
apps/api/src/refund/refund.state-machine.ts
apps/api/src/refund/refund.types.ts
apps/api/src/refund/refund.errors.ts
apps/api/src/refund/refund.evidence.ts
apps/api/src/refund/refund.dto.ts
apps/api/src/refund/platform-refund.controller.ts
apps/api/src/refund/adapters/postgres-refund.repository.ts
apps/api/src/refund/adapters/mock-refund.adapter.ts
apps/api/src/refund/services/refund-ledger-integration.service.ts
```

关键冻结语义：

```ts
UNKNOWN: ['PROCESSING', 'SUCCEEDED', 'FAILED']

MANUAL_ONLY_TRANSITIONS = new Set([
  'UNKNOWN->PROCESSING',
  'UNKNOWN->SUCCEEDED',
  'UNKNOWN->FAILED',
])
```

P0-A 未新增或删除状态转换边，只在 `resolveUnknown()` 中增加成功前置门禁。

---

## 5. PAY-SM 与 PAY-EI

PAY-SM 文件：

```text
packages/contracts/src/payment-state-machine.ts
```

与前置备份一致。

PAY-EI 检查范围：

```text
apps/api/src/payment-intake/**
packages/contracts/src/webhook.ts
```

共 23 个文件，全部与前置备份一致。未修改 Webhook DTO、PaymentIntake Service、Internal Controller、expected evidence provider 或 alert/outbox worker。

---

## 6. Financial Ledger v1

检查范围：

```text
apps/api/src/financial-ledger/**
```

共 33 个文件，全部与前置备份一致。未修改：

- observation-only 策略；
- journal / journal_line / financial_event 模型；
- `postRefundSucceeded()`；
- `DUPLICATE_NOOP` / `FINANCIAL_IDEMPOTENCY_CONFLICT` 处理；
- reconciliation service；
- ledger adapter 与 store。

---

## 7. Migration 边界

| Migration | Up 文件 | Down 文件 | 结果 |
|---|---|---|---|
| 0024 | `infrastructure/db/0024_financial_ledger.sql` | `infrastructure/db/0024_financial_ledger.down.sql` | 与备份一致 |
| 0025 | `infrastructure/db/0025_refund_lifecycle.sql` | `infrastructure/db/0025_refund_lifecycle.down.sql` | 与备份一致 |
| 0027 | `infrastructure/db/0027_mock_order_binding.sql` | `infrastructure/db/0027_mock_order_binding.down.sql` | 与备份一致 |

未新增 Migration，未修改权威控制 SQL，未执行任何 SQL。

---

## 8. 数据库与权限边界

本次独立验收未执行：

```text
DATABASE_CONNECT: NO
SQL_EXECUTE: NO
MIGRATION_UP: NO
MIGRATION_DOWN: NO
RLS_CHANGE: NO
ROLE_CHANGE: NO
GRANT_CHANGE: NO
DEFINER_CHANGE: NO
PROVIDER_CALL: NO
REAL_FUNDS_TOUCH: NO
```

`OrderBindingUnknownRecoveryAdapter` 只调用现有 `OrderBindingService.getAuthoritative()`；未新增 Binding 读取 SQL，也未绕过 tenant context。

---

## 9. 冻结边界判定

```text
FROZEN_BOUNDARY_INDEPENDENT_STATUS: PASS
REFUND_R2_CHANGES: AUTHORIZED_P0_A_SCOPE_ONLY
BYPASS_FOUND: NO
DATABASE_RUNTIME_STATUS: NOT_VERIFIED_IN_THIS_READ_ONLY_TASK
F_G_H_AUTHORIZED: NO
COMMERCIAL RELEASE STATUS: NOT READY
```
