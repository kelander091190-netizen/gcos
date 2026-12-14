# Phase 7 — Migration 与 PG16 验收报告

任务编号：`GCOS-PHASE7-INTERNAL-PLATFORM-CLOSURE-001`

## 结论
`MIGRATION: PASS`

## 新增 Migration
- `infrastructure/db/0032_phase7_ops_lifecycle_persistence.sql`（Up）
- `infrastructure/db/0032_phase7_ops_lifecycle_persistence.down.sql`（Down）
- 只新增 Phase 7 对象；不修改 0030/0031 冻结语义；不重复建 `ops_outbox_entry`。
- 修复记录：初版依赖 `gcos_identity_platform_review_visible()`（0028 helper）在模板库不存在导致 Up 失败；改为自包含服务端 GUC `app.platform_context='1'`（对齐 0024 的 `app.financial_platform` 形状），不引入跨 migration 依赖。

## Up / Down / Up
隔离 PG16 模板库 `gcos_phase3_runtime_integration_001` 派生：
```text
UP1=0
DOWN=0
UP2=0
tables count=9   # 8 新增 + 复用 ops_outbox_entry
```
- Down 只 drop Phase 7 表；`ops_outbox_entry`（0031）保留。
- 非空数据 Down 行为：Down 会删除 Phase 7 行（脚本明确注释），仅在隔离库验证，**未在权威库执行**，不为形式 PASS 删除非测试数据。

## 账本校验
`node scripts/verify-migration-ledger.mjs`：`PASS: 34 migration files verified OK`（含所有历史冻结 SHA 匹配）。

## 隔离实例
- 容器：`gcos-mvp05-s2-pg16-test`（127.0.0.1:55432），PostgreSQL 16。
- 专用库：`gcos_phase7_migration_test_001`、`gcos_phase7_a_ops_atomic_pg16_rt_001`、`gcos_phase7_b_lifecycle_pg16_rt_001`、`gcos_phase7_mfa_pg16_rt_001`。
- 全部为隔离测试数据，无生产/真实资金/真实身份资料。

## 权限与 RLS
- `gcos_app`：可变业务表 SELECT/INSERT/UPDATE；evidence/audit SELECT/INSERT；无 DELETE；无 BYPASSRLS/SUPERUSER。
- `account_lifecycle` / `_audit` 启用并 FORCE RLS，策略基于 `app.tenant_id` 或服务端 `app.platform_context='1'`。
- 完整权限/RLS 断言见 `SECURITY-AND-TENANT-ISOLATION-REPORT.md`（17 步 PASS）。
