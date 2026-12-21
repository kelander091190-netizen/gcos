# 11 证据索引

| 文件 | 内容 |
|---|---|
| `evidence/00_git_baseline.log` | 基线 HEAD、分支、工作区状态、远端 SHA（Git 与 GitHub connector） |
| `evidence/01_backup_bootstrap.log` | 大规模修改前安全备份 bootstrap：34932 files / 2420870239 bytes / key 66/66 / restore 35/35 |
| `evidence/02_backup_independent_verify.log` | 安全备份独立只读 verify：status=PASS，9/9 checks true |
| `evidence/03_backup_guard_decision.log` | 备份工具护栏/重试决策记录，no-prune，历史失败日志保留 |
| `evidence/04_worker_runtime_execution.log` | Worker 实际执行 8 cases |
| `evidence/05_cross_tenant_precondition.log` | 跨租户前置条件 8 cases |
| `evidence/06_all_new_tests.log` | 两个新增套件联合运行 16/16 |
| `evidence/07_r135_regression.log` | R1.3.3.5 专项回归 24/24 |
| `evidence/08_api_full_test.log` | API 全量 2363 PASS / 0 FAIL / 273 SKIP |
| `evidence/09_api_typecheck.log` | API typecheck EXIT 0 |
| `evidence/10_api_lint.log` | API lint EXIT 0 |
| `evidence/11_api_build.log` | API build EXIT 0 |
| `evidence/12_worker_build.log` | Worker build EXIT 0 |
| `evidence/13_worker_test.log` | Worker 包 26 PASS |
| `evidence/14_shared_test.log` | Shared 包 81 PASS |
| `evidence/15_contracts_test.log` | Contracts 包 76 PASS |
| `evidence/16_web_test.log` | Web 包 344 PASS |
| `evidence/17_web_typecheck.log` | Web typecheck EXIT 0 |
| `evidence/18_web_lint.log` | Web lint EXIT 0，0 errors / 9 warnings |
| `evidence/19_assertion_probe_before.log` | 0075 原实现错误 key 8/200 接受 |
| `evidence/20_assertion_probe_after.log` | 0079 修复后错误 key 0/200 接受 |

安全备份 bootstrap 与独立 verify 均已 PASS；任何历史失败日志保留，不做删除或覆盖。
