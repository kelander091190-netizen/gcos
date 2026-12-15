# DATABASE_AND_RLS_TEST_REPORT — DB-ISO-01 隔离探针实测报告
## GCOS-AFTERSALES-OPERATIONS-AND-TENANT-SECURITY-CLOSURE-001（P0）

- 性质：本报告记录**已执行的只读探针**与**未授权执行项的 BLOCKED_AUTH**；不改任何 DB 结构，不执行任何修复 Migration。
- 环境：隔离 PG16 容器 `gcos-phaseE-remediation-pg16`（127.0.0.1:55435），库 `gcos_test`（57/57 UP，隔离 synthetic），PG 16.6。
- 运行角色：**gcos_app（非 superuser）**，`psql -h 127.0.0.1 -U gcos_app -d gcos_test`；实测 `current_user=gcos_app / session_user=gcos_app`。
- 原始证据：`evidence/db/probe_00_catalog.sql/.out`、`probe_01_tenant_isolation.sql/.out`、`PROBE_RESULTS_SUMMARY.txt`。

---

## 1. 已执行探针（真实结果）

| # | 探针 | 运行角色 | 原始输出 | 结果 | 判定 |
|---|---|---|---|---|---|
| CAT | 三表 catalog（RLS/FORCE/权限/策略/约束） | gcos_app | `probe_00_catalog.out` | order_access/ops_dispute/ops_dispute_evidence 均 rls=f force=f；gcos_app 权限 S/I/U/D = t/t/t/t、t/t/t/f、t/t/f/f；policies=0 | **泄漏前置确认**（数据库层无隔离） |
| NEG-01 | order_access 跨租户读（A 上下文读 B） | gcos_app | `probe_01...out` | `rows_visible_tenant_b = 2`（期望 0） | **FAIL / LEAK** |
| NEG-01b | order_access 跨租户 UPDATE（A→B 行） | gcos_app | 同上 | `UPDATE 1`（期望 0 affected） | **FAIL / LEAK** |
| NEG-ops-dispute | ops_dispute 跨租户读（synthetic A/B 夹具，A 上下文） | gcos_app | 同上 | `rows_visible = 1`（期望 0） | **FAIL / LEAK** |
| NEG-ops-evidence | ops_dispute_evidence 经 dispute_id 跨租户读 | gcos_app | 同上 | `rows_visible = 1`（期望 0） | **FAIL / LEAK** |
| CLEAN | 事务 ROLLBACK 清理 synthetic 夹具 | gcos_app | 同上 | leftover_probe_rows=0、leftover_evidence=0 | PASS（隔离库未被污染） |

> 说明：四项 NEG 的 "FAIL" 指**当前安全状态不合格（泄漏确实存在）**，探针本身执行成功并给出真实原始输出；不是探针脚本失败。

## 2. 未执行项（需授权，标 BLOCKED_AUTH / PENDING）

| 项 | 状态 | 原因 |
|---|---|---|
| order_access FORCE RLS + definer 解析函数 + REVOKE UPDATE/DELETE | **BLOCKED_AUTH** | 需新 Migration 编号/账本 Phase B 授权；本轮禁止执行 Migration 与权限变更 |
| ops_dispute / ops_dispute_evidence FORCE RLS + 双 GUC 策略 | **BLOCKED_AUTH** | 同上；且归属判定（buyer NULL tenant / platform）需业务确认 |
| 修复后 Up/Down/ReUp 与 NEG 复验（目标 0 行） | **PENDING** | 依赖上述授权；本轮只提供计划（`TENANT_ISOLATION_REMEDIATION.md §5`） |
| 生产执行、默认持久化切换、真实资金/Provider | **BLOCKED_AUTH** | 本工作包禁生产/真实 Provider/资金 |

---

## 3. 结论

1. **三表跨租户隔离在数据库层缺失已由 gcos_app 非 superuser 实测确认**（order_access 2 行 + UPDATE 1；ops_dispute 1；evidence 1）。当前隔离完全依赖应用层 WHERE，不满足任务书 §3.2 的强制隔离要求。
2. 修复方案（ENABLE+FORCE RLS + 双 GUC + definer 解析入口 + 权限收敛）已设计，但**需要新 Migration 与账本授权**，状态 BLOCKED_AUTH/PENDING。
3. `order_access` 的买家未认证 token_hash 解析路径是兼容性关键点：直接加 FORCE RLS 会使其失效，必须配套 definer 解析函数（DR-MIG-01）。
4. 本轮未修改任何表/权限/账本，未连生产；所有修复停在授权请求，不计 PASS。
5. 与 `02_DATABASE_RLS_LEDGER_MAP.md`（V2 seed 0001–0022、0054/0055 仅文件）、`07_DECISION_REQUESTS.md`、`08_PG16_ISOLATION_EVIDENCE_PLAN.md` 口径一致。

## 4. 纪律声明
- 未执行任何 Migration Up/Down/ReUp；未改 `infrastructure/db/*.sql` 冻结文件与权威账本；未连生产；未关闭/绕过 RLS；未改 SessionGuard/PlatformGuard。
- 只用隔离库 `gcos_test`；未写 `gcos_chain_verify_003` / `gcos_phase8_e2e_pg16_rt_001` / `gcos_fee_snapshot_rls_verify_002`。
- NEG 结果真实、未伪造 PASS；synthetic 夹具已 ROLLBACK 清理。
