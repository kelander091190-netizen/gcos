# 源码变更清单

## 结论

```text
PRODUCTION SOURCE CHANGES: NONE
TEST HARNESS CHANGES: NONE
FROZEN DECISION CHANGES: NONE
DATABASE STRUCTURE CHANGES: NONE
```

本轮在写操作前的认证门禁停止，没有修改工作区任何生产源码、测试源码、配置、SQL、迁移文件或冻结决策文件。

## 新增文件范围

所有新增文件仅位于本任务交付目录：

```text
docs/recovery/post-zip-history/GCOS_FIRST_COMMERCIAL_RELEASE_CART_POSTGRES_INTEGRATION_VERIFICATION_002/
```

包括十份指定交付物、前置检查脚本 `PREFLIGHT.py`、证据子目录 `evidence/` 及其中的 SHA 基线、认证分类和停止摘要。

## 明确未修改的关键文件

- `apps/api/src/cart/cart.module.ts`
- `apps/api/src/cart/cart.postgres.ts`
- `apps/api/src/cart/cart.service.ts`
- `apps/api/src/cart/cart.postgres.integration.harness.ts`
- `apps/api/src/cart/cart.postgres.integration.test.ts`
- `apps/api/src/db/database.module.ts`
- `apps/api/src/db/test-db.config.ts`
- `infrastructure/db/0014_cart.sql`
- `infrastructure/db/0014a_cart_guard_fix.sql`
- `infrastructure/db/postgres_migration_ledger_control.sql`
- D-21 / D-22 / D-23 / D-24 / DL-01 决策与保护文件

## 基线证据

当前关键文件的 SHA 分段登记见 `evidence/FROZEN_SHA_PRECHECK_V2.csv`。其中 Migration 与账本 5 项与历史验收值 `MATCH`；其余 10 项为当前基线记录，未被本轮修改。
