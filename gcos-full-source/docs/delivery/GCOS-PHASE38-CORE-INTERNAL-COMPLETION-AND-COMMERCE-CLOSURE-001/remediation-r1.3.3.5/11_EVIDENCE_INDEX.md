# 11 证据索引

所有路径相对于本目录。全部为原始命令输出日志，未经裁剪伪装。

| 编号 | 文件 | 内容 | 结果 |
|---|---|---|---|
| 00 | `evidence/00_git_baseline_final_check_r1334.log` | 针对最终 HEAD 5403c81d 的 R1.3.3.4 manifest 独立核验 | 52/52、SHA 28dd0b8c、25 日志、clean |
| 01 | `evidence/01_baseline_existing_module_tests.log` | 既有 media module + worker least privilege 基线 | 17/17 PASS |
| 02 | `evidence/02_worker_real_module_assembly_8.log` | 真实生产 Module Worker 装配 | 8/8 PASS |
| 03 | `evidence/03_worker_db_privilege_11.log` | 逐 Worker DB 角色/权限/跨租户 | 11/11 PASS |
| 04 | `evidence/04_worker_idempotency_5.log` | 真实 PG16 definer 幂等/失败释放 | 5/5 PASS |
| 05 | `evidence/05_bullmq_real_bootstrap_4.log` | 真实 BullMQ bootstrap（live Redis） | 4/4 PASS |
| 06 | `evidence/06_http_authorization_regression_13.log` | HTTP 授权 13 项回归 | 13/13 PASS |
| 07 | `evidence/07_core_regression_quota_rls.log` | Quota + 全局 RLS 回归 | 35/35 PASS |
| 08 | `evidence/08_media_worker_regression_16.log` | Media Worker E2E 回归 | 16/16 PASS |
| 09 | `evidence/09_api_typecheck.log` | API typecheck | EXIT 0 |
| 10 | `evidence/10_worker_typecheck.log` | Worker typecheck | EXIT 0 |
| 11 | `evidence/11_api_full_test.log` | API 全量 | 2347 PASS / 0 FAIL / 273 SKIP |
| 12 | `evidence/12_worker_full_test.log` | Worker 全量 | 26/26 PASS |
| 13 | `evidence/13_shared_test.log` | Shared | 81/81 PASS |
| 14 | `evidence/14_contracts_test.log` | Contracts | 76/76 PASS |
| 15 | `evidence/15_web_test.log` | Web | 344/344 PASS |
| 16 | `evidence/16_api_lint.log` | API lint | EXIT 0 |
| 17 | `evidence/17_worker_lint.log` | Worker lint | EXIT 0 |
| 18 | `evidence/18_api_build.log` | API build | EXIT 0 |
| 19 | `evidence/19_worker_build.log` | Worker build | EXIT 0 |
| 20 | `evidence/20_web_build.log` | Web build（独立） | EXIT 1（safe-delete guard 阻断，保留真实失败） |
| 21 | `evidence/21_sensitive_scan.log` | 变更文件与交付目录敏感信息扫描 | 38 文件、0 hits |
| 22 | `evidence/22_backup_bootstrap.log` | 安全备份 bootstrap（加固后一次成功） | PASS；34932 文件 / 2420870239 字节；key 66/66；restore 35/35；post-publish manifest PASS、single PASS |
| 23 | `evidence/23_backup_independent_verify.log` | 独立 verify（gcos_rolling_sync.py verify，全新逐文件读取） | PASS；9/9 check True；manifest 34932/34932；bad=0、dup=0；key 66/66；restore 35/35 |
| 24 | `evidence/24_backup_guard_decision.log` | 工具护栏处置与三次瞬时锁失败后的工具加固决策（原始记录） | 局部单次放行、未改全局护栏；retry 不改变验证语义；原始失败日志保留 |

## 说明

- 本轮新增源码测试 4 个文件（3 个 API + 1 个 Worker），均为真实 Module/PG16/Redis 验证，非构造 mock 冒充实运行。
- `.log` 因仓库 `.gitignore` 含 `*.log`，提交时必须 `git add -f` 显式纳入。
- 历史失败/旧版本证据（如 R1.3.3.4 `22_git_final_check.log` 的 61d3989e 状态）保留不删，本轮有独立的 00 日志说明最终状态。
- 安全备份 bootstrap 曾三次因 Windows 瞬时文件共享锁（PermissionError 13，失败点各异）中断，原始失败日志见备份系统目录 `R1_3_3_5_SAFETY_BACKUP_20261221P/bootstrap_FAILED.log` 与 `bootstrap_run.log` 历史记录；工具加固（仅对 PermissionError 做指数退避重试、每次重试重读+重哈希，验证语义不变）后一次成功，详见 24 日志。未跳过任何文件、未伪造哈希、未关闭护栏。
- 备份闭环以独立 verify（23）PASS 为准，bootstrap 自带 post-publish verify（22）仅作辅助，不替代独立核验。
