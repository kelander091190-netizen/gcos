# EVIDENCE_INDEX — GCOS 售后运营与租户安全闭环

- 工作包：`GCOS-AFTERSALES-OPERATIONS-AND-TENANT-SECURITY-CLOSURE-001`
- 目录：`docs/internal-readiness/aftersales-operations-tenant-security/`
- 基线：`1ca62e7aebbdae7261c71a1fb2af68eb08621251`（`delivery/full-source-20261214`）
- 口径：每条证据均为本机隔离环境实测输出或静态源码证据；`SKIP/BLOCKED_AUTH/BLOCKED_EXTERNAL/NOT_IMPLEMENTED` 不计 PASS；本目录逐文件 SHA-256 见 `SHA256SUMS.txt`。

## 1. 技术文档（17 份）

| 文件 | 用途 |
|---|---|
| `BASELINE_AND_REUSE_MATRIX.md` | 基线、六类文件级复用矩阵、§7 UNKNOWN 闭合、冻结边界 |
| `REFUND_EVIDENCE_AND_WORKFLOW_DESIGN.md` | 四级退款证据、422 冻结、DR-R1～R4、权益联动 OPEN_DECISION |
| `DISPUTE_OPERATIONS_DESIGN.md` | 三角色争议端点、状态机、权限、任务中心与阻断记录 |
| `SLA_AND_TASK_CENTER_DESIGN.md` | SLA 生命周期 OPEN_DECISION、0048 任务中心实现、BLOCKED_AUTH 记录 |
| `OUTBOX_WORKER_RECOVERY_DESIGN.md` | Outbox/Worker 幂等、lease/fencing、调度/死信/真实投递缺口 |
| `TENANT_ISOLATION_REMEDIATION.md` | DB-ISO-01 三表访问路径、归属判定、RLS/FORCE/双GUC/definer 方案 |
| `MIGRATION_DECISION_REQUESTS.md` | DR-MIG-01～06（含 0050 权限回归），全 PENDING / NOT EXECUTED |
| `DEPENDENCY_SECURITY_REVIEW.md` | 当前 lockfile 705 deps、56 advisories 的重新分类与可达性分析 |
| `FILE_SECURITY_REVIEW.md` | 上传/预签名/文件名/MIME/MinIO/ClamAV 复核与缺口 |
| `THREE_END_UI_API_MAP.md` | 买家/商户/平台页面→API→事实对照、E3 假数据清理与任务中心接线 |
| `DATABASE_AND_RLS_TEST_REPORT.md` | 三表跨租户 LEAK 实测、未授权项 BLOCKED_AUTH/PENDING |
| `E2E_TEST_REPORT.md` | 13 层测试、场景 A–G、B08 历史 FAIL 与修复后复跑、最终统计 |
| `SECURITY_TEST_REPORT.md` | 安全测试计划与结果、假数据清单、QA 独立结论 |
| `PHASE_E_REMAINING_FINDINGS_CLOSURE.md` | E1–E5 阶段 E 遗留闭合表，E6/E7 无定义不虚构 |
| `FINAL_DELIVERY_REPORT.md` | 十项门禁、§14 22 问逐项回答、备份/Git 交付与最终状态 |
| `EVIDENCE_INDEX.md` | 本索引 |
| `SHA256SUMS.txt` | 除自身外全部交付文件 SHA-256 清单 |

## 2. 依赖、基线与静态复核

| 证据 | 内容 |
|---|---|
| `evidence/AFTERSALES_pnpm_audit.json` | 本轮 `pnpm audit --json` 原始输出，705 deps、exit 1 |
| `evidence/AFTERSALES_api_default.log`、`AFTERSALES_independent_checks.log`、`AFTERSALES_browser_e2e_round2.log` | 上一工作包归档日志副本，只作历史基线，不替代本轮 |
| `evidence/ev_baseline_shared_test.log` | Shared 5 files / 81 passed |
| `evidence/ev_baseline_contracts_test.log` | Contracts 6 files / 76 passed |
| `evidence/ev_baseline_api_unit.log` | API 默认门控 1290 passed / 215 skipped / 1505 total |
| `evidence/ev_aftersales_unit_ops_refund.log` | 售后 ops/refund 33 files / 210 passed |
| `evidence/ev_baseline_web_unit.log` | 早期 Web 16 files / 203 passed（历史基线） |
| `evidence/ev_web_unit_after79.log` | #79 后 Web 17 files / 220 passed |
| `evidence/ev_web_unit_b08_rerun.log` | B08 修复后 Web 18 files / 226 passed |
| `evidence/ev_api_build_aftersales.log` | API 生产构建 exit 0 |
| `evidence/ev_web_build_aftersales.log`、`ev_web_build_aftersales_attempt1_failed.log` | 最终 Web build exit 0 与首次工具链失败原始记录 |

## 3. DB / RLS / 事务

| 证据 | 内容 |
|---|---|
| `evidence/db/probe_00_catalog.sql/.out` | 三表 RLS/FORCE/policies/gcos_app 权限目录探针 |
| `evidence/db/probe_01_tenant_isolation.sql/.out`、`PROBE_RESULTS_SUMMARY.txt` | 跨租户读/更新/证据读 LEAK 实测与汇总 |
| `evidence/db/FROZEN_SQL_HASH_CHECK.txt` | 119 个冻结 SQL 聚合哈希 MATCH、三冻结文件 MATCH |
| `evidence/db/PROPOSED_NOT_APPLIED/*.sql` | 3 份仅供审计的未执行迁移草案，均 NOT APPROVED / NOT EXECUTED |
| `evidence/ev_ops_task_pg16_catalog.log` | 0048 两表 RLS+FORCE、策略、gcos_app 非 super/bypass 实测 |
| `evidence/ev_ops_task_sql_atomicity.log` | UPDATE + event INSERT 同事务提交、非法 actor_ref 回滚实证 |
| `evidence/ev_ops_task_integration.log`、`ev_ops_task_stdout.log` | 任务中心 API 24 PASS / 0 FAIL / 7 BLOCKED_AUTH 原始响应 |

## 4. 浏览器 / 三端 / 服务状态

| 证据 | 内容 |
|---|---|
| `evidence/ev_browser_task_center*.log/.png` | 首次任务中心浏览器 9 PASS / 1 FAIL 与截图 |
| `evidence/ev_browser_task_center_b08_fail_historical.log`、`attempt1_redirectloop.log` | B08 历史失败证据，保留不覆盖 |
| `evidence/ev_browser_b08_rerun.log`、`ev_b08_rerun_*.png`、`ev_b08_rerun_stdout.log` | B08 修复后 5 PASS / 0 FAIL，含登录/跳转/任务列表截图 |
| `evidence/ev_api_3103_b08_rerun.log`、`ev_web_3104_b08_rerun.log` | B08 复跑期间 API/Web 服务日志 |
| `evidence/ev_service_stop.log` | 最终 API/Web 停止、3103/3104 无监听、curl rc=7、容器保留 |
| `evidence/runlog.sh`、`setsum.py` | 证据运行与哈希辅助脚本，仅工程用途 |

## 5. 未闭合证据说明

- `ev_browser_task_center_b08_fail_historical.log` 为已修复缺陷的历史 FAIL，不计最终 FAIL，但不得删除。
- `ev_web_build_aftersales_attempt1_failed.log` 为 sandbox safe-delete 工具链失败，非代码缺陷；最终 build 成功日志另存。
- `PROPOSED_NOT_APPLIED/*.sql` 不是已执行迁移，不得作为 APPLIED 或 RLS 修复通过证据。
- `AFTERSALES_*` 上一轮日志副本仅作历史口径；本轮最终以 `E2E_TEST_REPORT.md` 与其列明的本目录日志为准。
