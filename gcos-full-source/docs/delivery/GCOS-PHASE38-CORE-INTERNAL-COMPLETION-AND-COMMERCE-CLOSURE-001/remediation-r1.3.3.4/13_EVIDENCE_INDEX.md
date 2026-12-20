# 13 证据索引

所有路径相对于本目录。

| 编号 | 文件 | 内容 |
|---|---|---|
| 01 | `evidence/01_api_typecheck.log` | P1-02 修改后 API 类型检查 |
| 02 | `evidence/02_p1_02_http_authorization_13_cases.log` | 真实 HTTP 授权 13 项 |
| 03 | `evidence/03_worker_db_privileges.log` | Worker 角色、表权限、definer 函数权限 |
| 04 | `evidence/04_quota_worker_pg16.log` | QuotaExpiryWorker 15 项 PG16 回归 |
| 05 | `evidence/05_media_worker_pg16.log` | 媒体 Worker 首次失败原始日志（membership 夹具缺失） |
| 05b | `evidence/05b_media_worker_pg16_retry.log` | 补齐 membership 后 28 项通过 |
| 06 | `evidence/06_global_rls_attack_pg16.log` | 全局 RLS 25 项攻击 |
| 07 | `evidence/07_worker_least_privilege_typecheck.log` | Worker 最小权限新测试类型检查 |
| 08 | `evidence/08_worker_least_privilege_pg16.log` | NestJS Worker 装配与 PG16 权限 5 项 |
| 09 | `evidence/09_root_full_test.log` | 首次全仓测试（14 项夹具失败，保留原始证据） |
| 09b | `evidence/09b_full_test_fixes_recheck.log` | 修复 membership/HMAC 夹具后 40 项复跑 |
| 09c | `evidence/09c_root_full_test_final.log` | 最终全仓测试：2846 PASS / 0 FAIL / 273 SKIP |
| 10 | `evidence/10_migration_0078_up_down_reup.log` | 0078 隔离 PG16 Up/Down/Re-Up |
| 11 | `evidence/11_rls_policy_full_check.log` | 全量 RLS 表状态与 policy 清单 |
| 12 | `evidence/12_migration_ledger_check.log` | 迁移账本检查 |
| 13 | `evidence/13_sensitive_scan.log` | 变更文件敏感信息扫描 |
| 14 | `evidence/14_root_typecheck.log` | 全仓 typecheck |
| 15 | `evidence/15_root_build.log` | 根构建（Web 被本地 safe-delete guard 阻断） |
| 16 | `evidence/16_root_lint.log` | 全仓 lint |
| 17 | `evidence/17_api_build.log` | API 独立构建 |
| 18 | `evidence/18_worker_build.log` | Worker 独立构建 |
| 19 | `evidence/19_backup_independent_verify.log` | 初始 O 轮备份独立 Verify（因执行中源码变更导致 key hash 5 项失败，保留原始失败证据） |
| 20 | `evidence/20_backup_final_sync.log` | 最终安全备份增量同步（PASS；40 new / 9 modified / 66/66 key hash / 35/35 restore sample） |
| 21 | `evidence/21_backup_final_verify.log` | 最终安全备份独立 Verify（PASS；34927/34927 manifest rows；key hash 66/66；single backup audit PASS） |
| 22 | `14_SOURCE_CHANGE_MANIFEST.csv` | 基于最终 Git blob 实际字节计算的变更清单 |
| 23 | `14_SOURCE_CHANGE_MANIFEST.csv.sha256` | 上述 manifest 自身的 SHA256 |
| 24 | `evidence/22_git_final_check.log` | Git 推送、远端 HEAD、main 未变、manifest 与日志跟踪数最终核对（保留代理 502 失败原始记录） |

初始备份 Bootstrap 结果位于备份系统目录，不在本交付目录内；最终同步与独立 Verify 日志已归档为本目录 `20`、`21`。

所有 `.log` 文件必须确认 Git 跟踪状态；因仓库 `.gitignore` 含 `*.log`，提交时需显式 `git add -f`。
