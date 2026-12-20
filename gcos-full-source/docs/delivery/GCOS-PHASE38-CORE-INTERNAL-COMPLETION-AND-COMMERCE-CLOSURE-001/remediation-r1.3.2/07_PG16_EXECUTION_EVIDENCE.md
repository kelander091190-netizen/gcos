# 07 — PG16 执行证据汇总

## 1. 迁移 Up/Down/Re-Up 演练

- 脚本：`scripts/r1_3_2_pg16_migration_drill.sh`
- 日志：`evidence/pg16_r1_3_2_migration_drill.log`（39 KB，含每步 SQL、退出码、状态快照）
- 演练库：`gcos_r1_3_2_pg16_test`（容器 `gcos-r1-3-1-pg16`）
- 结果：`R1_3_2_MIGRATION_DRILL_END status=PASS`

演练步骤（均 exit 0）：

```text
export_roles_and_schema        (从权威源 gcos_r1_pg16_test 导出 roles/schema)
create_isolated_database       (重建 gcos_r1_3_2_pg16_test)
restore_roles_and_schema
reapply_0073_up_owner_boundary (恢复 definer owner 边界，--no-owner 导出所需)
seed_reference_provider_data   (从权威源复制 media_channel_provider 参考数据)
truncate_domain_data
0074_UP / 0075_UP
(权限/攻击状态检查)
0075_DOWN / 0074_DOWN          (回滚演练)
0074_REUP / 0075_REUP
```

演练脚本的两处必要修正（本轮发现并修复）：
1. `--no-owner` 导出导致函数 owner 变成 migadmin，补跑 0073 Up 恢复权威 definer 边界（0073 Up 幂等，R1.3.1 已验证可安全重跑）。
2. `--schema-only` 导出无参考数据，补 seed `media_channel_provider`，使媒体 Worker E2E 回归可运行。

## 2. 最终状态快照（AFTER_0075_REUP_FINAL）

```json
{
  "gate_exists": true,
  "confirm_owner": "gcos_quota_definer_owner",
  "secret_exists": true,
  "app_exec_meter": false,
  "app_read_secret": false,
  "verifier_exists": true,
  "app_exec_confirm": true,
  "app_update_quota": false,
  "quota_rls_forced": true,
  "app_exec_verifier": false,
  "confirm_prosecdef": true,
  "assert_owner_attrs": { "login": false, "super": false, "bypassrls": false },
  "public_exec_verifier": false,
  "app_exec_global_expire": false
}
```

## 3. 真实测试执行汇总（均在 0075 环境下）

| 测试 | 结果 | 日志 |
|---|---|---|
| 跨租户攻击 16 项 | 16/16 | `cross_tenant_attack_r1_3_2.log` |
| 租户上下文隔离 6 项 | 6/6 | `tenant_context_isolation_r1_3_2.log` |
| 商户配额 15 项 | 15/15 | `merchant_quota_r1_3_2.log` |
| 文件计量 8 项 | 8/8 | `file_metering_r1_3_2.log` |
| 媒体计量 14 项 | 14/14 | `media_metering_r1_3_2.log` |
| 配额幂等 6 项 | 6/6 | `quota_idempotency_r1_3_2.log` |
| NestJS 媒体模块 12 项 | 12/12 | `nestjs_media_module_r1_3_2.log` |
| 保护性回归 84 项 | 84/84 | `p1_regression_r1_3_2.log` |
| QuotaExpiryWorker 10 项 + 攻击 16 + 隔离 6 | 32/32 | `r132_core_regression_recheck.log` |
| 权限攻击复测 13 项 | 13/13 | `p1_permission_attack_recheck.log` |

## 4. 结论

所有 PG16 真实测试在本地隔离容器中执行，未连接生产或预发数据库。演练覆盖 Up/Down/Re-Up 全周期，权限与 RLS 状态断言均通过。
