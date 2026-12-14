# PAY-EI Postgres 持久化 — 文件清单

## 新建 / 修改源码

| 文件 | 状态 | 备注 |
|---|---|---|
| `infrastructure/db/0023_payment_event_intake.sql` | 新建 | 独立 Migration，未执行，未注册 Ledger |
| `infrastructure/db/0023_payment_event_intake.down.sql` | 新建 | fail-closed Down，未执行 |
| `apps/api/src/payment-intake/postgres-payment-intake.store.ts` | 新建 | Postgres adapter，实现全部 `PaymentIntakeStore` 方法 |
| `apps/api/src/payment-intake/index.ts` | 修改 | 仅新增 adapter re-export |
| `apps/api/src/payment-intake/postgres-payment-intake.store.test.ts` | 新建 | 12 项 Fake Pool / 源码测试 |
| `apps/api/src/payment-intake/payment-event-intake-migrations.static.test.ts` | 新建 | 7 项 SQL 静态安全测试 |

## 冻结文件（未修改）

| 文件 | 判定 |
|---|---|
| `packages/contracts/src/payment-state-machine.ts` | SHA 匹配，未修改 |
| `packages/contracts/src/payment.ts` | SHA 匹配，未修改 |
| `packages/contracts/src/webhook.ts` | SHA 匹配，未修改 |
| `packages/contracts/src/amount.ts` | SHA 匹配，未修改 |
| `apps/api/src/order/order.service.ts` | SHA 匹配，未修改 |
| `infrastructure/db/0001_*.sql` – `0022_*.sql`（46 个 Up/Down 文件） | 未新增、未修改、未注册 0023 |
| `infrastructure/db/postgres_migration_ledger_control_v2.sql` | SHA 匹配，未修改 |
| `infrastructure/db/postgres_migration_ledger_control_v2_baseline_extension.sql` | SHA 匹配，未修改 |

## 证据文件

见 `EVIDENCE_INDEX.md`。
