# 任务 #551 基线门禁记录

## 授权与停止条件

```text
TASK: GCOS-FIRST-COMMERCIAL-RELEASE-DB-CONFIG-AND-ENV-INJECTION-REPAIR-001
STATUS: APPROVED (创始人明确批准)
AUTHORIZATION SCOPE: 仅源码配置加载逻辑、配置单测、配置说明与测试报告
DATABASE CONNECTION: NOT PERMITTED IN THIS TASK
gcos_app AUTH RETRY: NOT PERMITTED IN THIS TASK
SECRET VALUE READ: NOT PERMITTED IN THIS TASK
```

## 修改前基线

完整逐文件 SHA-256、字节数与行数只保留一份真实来源：

```text
evidence/BASELINE_BEFORE.json
evidence/BASELINE_BEFORE.txt
```

基线覆盖：

- `apps/api/src/db/database.module.ts`
- `apps/api/src/db/test-db.config.ts`
- `apps/api/src/db/test-db.config.test.ts`
- `apps/api/src/app.module.ts`
- `apps/api/src/main.ts`
- `apps/api/src/config.ts`
- `apps/api/src/cart/cart.module.ts`
- `apps/api/src/cart/cart.postgres.ts`
- `apps/api/src/cart/cart.postgres.integration.harness.ts`
- `apps/api/package.json`

冻结边界判定：Cart 业务逻辑与 PostgreSQL 适配器、Credgen/DL-01/D21–D24、RLS、权限、FeeLine、Checkout、Ledger、Refund、支付链路均不得修改。本轮只改数据库配置入口及其测试；冻结文件纳入基线，收尾以差异证明未变。

## 修改前验证

```text
TYPECHECK_BEFORE: PASS
VITEST_BEFORE: 15 files passed / 11 files skipped
TESTS_BEFORE: 176 passed / 155 skipped / 331 total
DB_TESTS_EXECUTED: NO
SECRET_VALUES_READ: NO
```

## 允许变更清单

1. 新增统一数据库配置加载模块，明确 `production` / `development` / `isolated-test` 边界。
2. 修改 `database.module.ts`，移除 `APP_DB_PASSWORD ?? 'gcos_app_dev_only'` 硬编码回退。
3. 集中 `APP_DB_PASSWORD`（规范键）与 `APP_PASSWORD`（历史文件别名）映射，禁止生产进程环境隐式别名。
4. 新增隔离测试配置入口，只暴露/recheck 非秘密目标参数。
5. 新增不含真实凭证的配置单测。
6. 生成配置说明、差异清单、测试报告与 SHA-256 清单。

## 门禁结论

```text
SCOPE_GATE: PASS
READY_FOR_CONTROLLED_SOURCE_EDIT: YES
STOP_CONDITION_ENCOUNTERED: NO
```
