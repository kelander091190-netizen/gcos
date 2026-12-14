# P0-A Frozen Boundary Regression Report

任务编号：`GCOS-POST-E-P0-A-RESOLVE-UNKNOWN-SAFETY-CONTAINMENT-001`  
报告生成时间：2026-12-05T08:39:55Z

---

## 1. 结论

```text
FROZEN_BOUNDARY_STATUS: PASS
PAY_SM_CHANGED: NO
PAY_EI_CHANGED: NO
LEDGER_V1_SEMANTICS_CHANGED: NO
REFUND_R2_SEMANTICS_CHANGED: NO
MIGRATION_SQL_CHANGED: NO
DATABASE_RUNTIME_CHANGED: NO
```

P0-A 仅在应用层新增退款 UNKNOWN 恢复的权威证据门禁。未修改任何冻结状态机、冻结业务语义、Migration SQL、数据库结构、RLS、角色、GRANT 或 DEFINER 函数。

---

## 2. 逐文件哈希比对

比较对象：

```text
当前工作区: E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127
前置基线:   I:/GCOS/GCOS_BACKUP_20261205_160933/source_code
```

| 文件 | 结果 | SHA-256（前 16） |
|---|---|---|
| `apps/api/src/refund/refund.state-machine.ts` | OK | `53fe1971bf0ab97a` |
| `apps/api/src/refund/refund.types.ts` | OK | `afb30d5617eb8a92` |
| `apps/api/src/refund/refund.errors.ts` | OK | `17b2546801e1bc2c` |
| `apps/api/src/refund/refund.evidence.ts` | OK | `65c4468b63a2dd2d` |
| `apps/api/src/refund/refund.dto.ts` | OK | `0f8574500614054c` |
| `apps/api/src/refund/platform-refund.controller.ts` | OK | `02db606dd25c46db` |
| `packages/contracts/src/payment-state-machine.ts` | OK | `10e832358481bfcc` |
| `apps/api/src/financial-ledger/domain/refund-policy.ts` | OK | `ecbd127f1d2027f9` |
| `infrastructure/db/0027_mock_order_binding.sql` | OK | `67eb053b567d025c` |
| `infrastructure/db/0027_mock_order_binding.down.sql` | OK | `6cc8259224d1c57a` |
| `infrastructure/db/0025_refund_lifecycle.sql` | OK | `9adf2d08254dd748` |

结论：11/11 冻结边界文件与 P0-A 前置完整备份逐字节一致。

---

## 3. 状态机边界

未修改：

```ts
UNKNOWN: ['PROCESSING', 'SUCCEEDED', 'FAILED']

MANUAL_ONLY_TRANSITIONS = new Set([
  'UNKNOWN->PROCESSING',
  'UNKNOWN->SUCCEEDED',
  'UNKNOWN->FAILED',
])
```

P0-A 只新增前置门禁；`resolveUnknown()` 仍调用 `assertRefundTransition()` 使用同一冻结状态机，没有新增或删除转换边。

---

## 4. 金融语义边界

未修改：

- Financial Ledger v1 observation-only 策略。
- `MOCK_ONLY` Binding 的 journalId null 约束。
- `gcos_refund_load_order_context_v2()` Binding-only 语义。
- `gcos_order_binding_verify_v1()` 的 Future-F 注释边界。
- Ledger v1 不创建 `MOCK_ONLY` Journal 的创始人裁决。
- Dr-M1A2-002 继续 OPEN 的状态。
- 退款 R2 的 CAS generation、evidence identity、DUPLICATE/CONFLICT 语义。

P0-A 中没有：

```text
journal insert
reversal journal
journal_line insert
AR / Revenue / Cash Clearing posting
merchant balance
payout
provider fund movement
```

`resolveUnknown()` 明确不再设置 `providerFundSource: 'GCOS_CASH_CLEARING'`；生产证据适配器 fail-closed，因此不会到达 `finalizeSuccess()`。

---

## 5. 数据库边界

```text
DATABASE_CONNECTED: NO
SQL_EXECUTED: NO
MIGRATION_CREATED: NO
MIGRATION_EXECUTED: NO
RLS_CHANGED: NO
ROLE_CHANGED: NO
GRANT_CHANGED: NO
DEFINER_CHANGED: NO
```

`OrderBindingUnknownRecoveryAdapter` 只调用现有 `OrderBindingService.getAuthoritative()`，该函数使用现有 `gcos_order_binding_get_v1()` 读取路径。P0-A 没有新增 Binding 表读取函数，也没有绕过 tenant context。

---

## 6. 回归测试证据

冻结语义相关测试全部通过：

```text
refund-flow.test.ts                      19/19 PASS
refund-state-machine.test.ts              4/4 PASS
refund-policy-b.test.ts                   7/7 PASS
refund-ledger-integration.test.ts         6/6 PASS
refund-evidence.test.ts                   4/4 PASS
refund-controller.test.ts                 4/4 PASS
order-binding.domain.test.ts              2/2 PASS
```

具体已回归：

- UNKNOWN 占用退款金额且 fail-closed。
- DUPLICATE 不改变业务状态。
- EVENT_ID_CONFLICT 保持首次摘要、进入 UNKNOWN / NEEDS_REVIEW、无履约。
- 全成功退款 observation-only 且只撤权一次。
- 部分退款不撤权。
- Policy B 无权威证据时 422。
- Binding digest canonical serializer 与 PostgreSQL 格式一致。

---

## 7. 结论

P0-A 未触碰冻结边界，且冻结语义回归通过。该 PASS 仅表示边界未被破坏，不表示 P0-04 最终关闭，不表示 F/G/H 已授权，不表示商业发布 READY。
