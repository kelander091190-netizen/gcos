# 07 — 迁移 0073/0074 真实 PG16 Up/Down/Re-Up

## 1. 演练环境

- 独立 PG16 容器：`gcos-r1-3-1-pg16`（端口 55436），避免源库角色依赖阻塞 0073 Down。
- 隔离数据库：`gcos_r1_3_1_pg16_test`。
- 服务器版本：`16.6 (Debian 16.6-1.pgdg120+1)`。
- 演练脚本：`scripts/r1_3_1_pg16_migration_drill.sh`。
- 原始日志：`evidence/pg16_r1_3_1_migration_drill.log`（含每步 SQL、退出码、状态快照）。

采用独立容器的原因：在源库模板库执行 0073 Down 时失败（`role "gcos_quota_definer_owner" cannot be dropped because some objects depend on it`）。按任务书要求不修改冻结的历史迁移，改用全新数据库从零导出 roles/schema 后完整演练。

## 2. 演练步骤

| 步骤 | 文件 | exit_code |
|---|---|---|
| 0073_DOWN_TO_PRE_UP_BASELINE | `0073_...down.sql` | 0 |
| 0073_UP | `0073_...sql` | 0 |
| 0073_DOWN | `0073_...down.sql` | 0 |
| 0073_REUP | `0073_...sql` | 0 |
| 0074_UP | `0074_...sql` | 0 |
| 0074_DOWN | `0074_...down.sql` | 0 |
| 0074_REUP | `0074_...sql` | 0 |

最终标记：`R1_3_1_MIGRATION_DRILL_END status=PASS`。

## 3. 关键状态快照

**0074 Down 后（不安全状态，仅演练）**：

```json
{
  "confirm_prosecdef": false,
  "release_prosecdef": false,
  "confirm_search_path": null,
  "release_search_path": null,
  "app_execute_confirm": true,
  "app_execute_release": true,
  "public_execute_confirm": false,
  "public_execute_release": false,
  "app_execute_global_expire": false,
  "app_update_quota_reservation": false
}
```

**0074 Re-Up 后（最终安全状态）**：

```json
{
  "confirm_owner": "gcos_quota_definer_owner",
  "release_owner": "gcos_quota_definer_owner",
  "confirm_prosecdef": true,
  "release_prosecdef": true,
  "confirm_search_path": ["search_path=pg_catalog, public"],
  "release_search_path": ["search_path=pg_catalog, public"],
  "app_update_quota_reservation": false,
  "app_execute_confirm": true,
  "app_execute_release": true,
  "app_execute_global_expire": false,
  "public_execute_confirm": false,
  "public_execute_release": false
}
```

## 4. 诚实说明

- 0073 Down 与 0074 Down 恢复的是 pre-R1.3/pre-R1.3.1 的权限状态（含 invoker-rights 冲突），**不是安全生产状态**，仅用于隔离回滚演练。
- Down 步骤的 `app_update_quota_reservation=false` 反映 0073 Down 已重建表权限基线，但 confirm/release 恢复为 invoker 后商户路径实际不可用；这一点在 01 文档中已明确标注。
- 未执行任何生产迁移；演练全程在隔离容器。

## 5. 迁移账本

0074 未注册进冻结的迁移账本（脚本明确标注 "NOT registered in the frozen migration ledger"）。账本核验：

```text
[verify-migration-ledger] PASS: 54 migration files verified OK
```

证据：`evidence/verify_migration_ledger.log`。
