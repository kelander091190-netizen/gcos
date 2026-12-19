# 07 — PG16 证据索引

本轮所有安全与计量断言均使用隔离 PostgreSQL 16，不以 HTTP 403、mock 数据库或 InMemory 实现替代。

## 1. 迁移

- 新增 `infrastructure/db/0073_phase38_r1_3_quota_definer_least_privilege.sql`
- 新增 `infrastructure/db/0073_phase38_r1_3_quota_definer_least_privilege.down.sql`
- 实际应用到隔离 PG16 并以 `COMMIT` 结束：`evidence/pg16_migration_0073.log`。
- 迁移末尾断言检查 GUC policy 残留、函数 owner、owner 属性、`gcos_app` 过期权限、直接 UPDATE 权限。

## 2. 角色

| 角色 | 属性 / 用途 |
|---|---|
| `gcos_app` | 普通应用角色，`NOSUPERUSER NOBYPASSRLS` |
| `gcos_platform_app` | 平台 Worker 角色，`LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION` |
| `gcos_quota_definer_owner` | 0073 新增，`NOLOGIN NOSUPERUSER NOBYPASSRLS`，仅作 definer owner |
| `migadmin` | 隔离测试/引导身份，不用于应用授权 |

## 3. 测试证据

| 证据 | 结果 |
|---|---|
| `evidence/pg16_migration_0073.log` | 0073 应用 COMMIT |
| `evidence/db_permission_attack.log` | 13/13 PASS |
| `evidence/quota_expiry_worker.log` | 5/5 PASS |
| `evidence/media_worker_e2e.log` | 16/16 PASS |
| `evidence/r1_1_r1_2_protection_regression.log` | 50/50 PASS |
| `evidence/engineering_tests.log` | 全仓测试 PASS（含既有 SKIP） |

## 4. 账本说明

`pnpm verify:migration-ledger` PASS：54 个登记文件哈希一致，见 `evidence/verify_migration_ledger.log`。该账本是只读派生视图，未登记 0066/0072/0073；0073 的完整性由本轮迁移应用日志、迁移断言、PG16 权限测试与源码 manifest 共同证明。未擅自改冻结账本。

## 5. 基线核验

`pnpm verify:baseline` PASS：21 个基线文件哈希一致，见 `evidence/verify_baseline.log`。
