# 证据索引

任务：`GCOS-MVP05-FINANCIAL-LEDGER-SOURCE-IMPLEMENTATION-001`

---

## 1. 交付报告

- `FINAL_ACCEPTANCE_REPORT.md` — 最终验收结论、实现范围、状态分层。
- `IMPLEMENTATION_MATRIX.md` — FL2-S-001～S-020 覆盖矩阵。
- `MIGRATION_0024_STATIC_REVIEW.md` — 0024 Up/Down 静态复核。
- `UNFINISHED_AND_PG16_CHECKLIST.md` — 未完成事项与 PG16 67 项验证清单。
- `BUILD_RESULT.md` — 上一轮 typecheck/测试/编译与 safe-delete 构建守卫说明。
- `SECURITY_VERIFICATION_FINAL_GATE.md` — tenant context、platform reader、ALREADY_PAID 核实与修复。
- `BUILD_RESULT_FINAL_GATE.md` — 真实 NestJS `nest build --tsc` 隔离构建结果。
- `REGISTRY_0024_BOUNDARY.md` — V2 Ledger 追加注册机制和 0024 后续步骤。
- `BACKUP_RESULT.md` — P0 非破坏性备份与恢复抽样验证结果。

## 2. 原始验证日志

- `TARGETED_TEST.log` — 上一轮 Financial Ledger 32/32 PASS。
- `API_TEST.log` — 上一轮 API 430 passed / 159 skipped。
- `TYPECHECK.log` — 上一轮全仓 6/6 PASS。
- `BUILD_API_TSC.log` — 上一轮 API 隔离输出目录 tsc 编译 PASS。
- `FROZEN_SHA_COMPARE.log` — 上一轮冻结源码 9/9、migration registry 50/50、合计 59/59 MATCH。
- `API_TEST_FINAL_GATE.log` — 本轮 API 442 passed / 159 skipped。
- `TYPECHECK_FINAL_GATE.log` — 本轮全仓 6/6 PASS。
- `NEST_BUILD.log` — 本轮真实 NestJS build PASS。
- `FROZEN_SHA_COMPARE_FINAL_GATE.log` — 本轮冻结源码 9/9、registry 50/50、合计 59/59 MATCH。
- `FROZEN_SHA_COMPARE_OFFLINE.js` — 离线 SHA 复核脚本；无数据库连接。

## 3. 新增正式 Migration

- `infrastructure/db/0024_financial_ledger.sql`
- `infrastructure/db/0024_financial_ledger.down.sql`

## 4. 新增 Financial Ledger 源码

### Domain

- `apps/api/src/financial-ledger/domain/money.ts`
- `apps/api/src/financial-ledger/domain/quote-snapshot.ts`
- `apps/api/src/financial-ledger/domain/account.ts`
- `apps/api/src/financial-ledger/domain/financial-event.ts`
- `apps/api/src/financial-ledger/domain/idempotency.ts`
- `apps/api/src/financial-ledger/domain/journal.ts`
- `apps/api/src/financial-ledger/domain/refund-policy.ts`
- `apps/api/src/financial-ledger/domain/policy.ts`

### Ports

- `apps/api/src/financial-ledger/ports/ledger-store.port.ts`
- `apps/api/src/financial-ledger/ports/ledger-posting.port.ts`
- `apps/api/src/financial-ledger/ports/settlement-transaction.port.ts`
- `apps/api/src/financial-ledger/ports/reconciliation.port.ts`
- `apps/api/src/financial-ledger/ports/quote-evidence.port.ts`

### Services

- `apps/api/src/financial-ledger/services/consistency-check.service.ts`
- `apps/api/src/financial-ledger/services/financial-event.service.ts`
- `apps/api/src/financial-ledger/services/journal-posting.service.ts`
- `apps/api/src/financial-ledger/services/refund-reversal.service.ts`
- `apps/api/src/financial-ledger/services/reconciliation.service.ts`
- `apps/api/src/financial-ledger/services/ledger-recovery.service.ts`
- `apps/api/src/financial-ledger/services/financial-ledger-posting.service.ts`

### Adapters / workers / module

- `apps/api/src/financial-ledger/adapters/in-memory-ledger.store.ts`
- `apps/api/src/financial-ledger/adapters/postgres-ledger.store.ts`
- `apps/api/src/financial-ledger/adapters/quote-evidence.provider.ts`
- `apps/api/src/financial-ledger/adapters/account-mapping.provider.ts`
- `apps/api/src/financial-ledger/adapters/order-settlement-ledger.adapter.ts`
- `apps/api/src/financial-ledger/workers/ledger-recovery.worker.ts`
- `apps/api/src/financial-ledger/financial-ledger.module.ts`
- `apps/api/src/financial-ledger/financial-ledger.tokens.ts`
- `apps/api/src/financial-ledger/index.ts`

### Tests

- `apps/api/src/financial-ledger/tests/domain.test.ts`
- `apps/api/src/financial-ledger/tests/posting-services.test.ts`
- `apps/api/src/financial-ledger/tests/order-settlement-transaction.test.ts`
- `apps/api/src/financial-ledger/tests/migration-0024.static.test.ts`
- `apps/api/src/db/database.tenant-context.test.ts` — FINAL GATE 新增 tenant context 测试。

## 5. FINAL SOURCE GATE 修改/新增文件

- `apps/api/src/db/database.module.ts`
- `apps/api/src/auth/auth.service.ts`
- `apps/api/src/financial-ledger/adapters/order-settlement-ledger.adapter.ts`
- `apps/api/src/financial-ledger/tests/migration-0024.static.test.ts`
- `apps/api/src/financial-ledger/tests/order-settlement-transaction.test.ts`
- `infrastructure/db/0024_financial_ledger.sql`
- `apps/api/tsconfig.final-gate.json`
- `apps/api/tsconfig.final-gate-2.json`
- `apps/api/src/merchant/merchant.service.test.ts`（测试 ULID 修正）
- `apps/api/src/payment-intake/integration/order-settlement.adapter.test.ts`（测试 ULID 修正）

既有接线文件：

- `apps/api/src/app.module.ts`
- `apps/api/src/payment-intake/payment-intake.module.ts`

## 6. 完整性

`SHA256_MANIFEST.txt` 覆盖本节所有交付文件、源码、Migration、测试与日志；清单自身不计入哈希项。
