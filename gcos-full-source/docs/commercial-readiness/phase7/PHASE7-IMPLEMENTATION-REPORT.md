# GCOS Phase 7 — Internal Platform Closure 实施总报告

任务编号：`GCOS-PHASE7-INTERNAL-PLATFORM-CLOSURE-001`
任务性质：内部平台工程实施，**不是商业发布授权**
基线：Phase 5 `docs/commercial-readiness/phase5/`，Phase 6 实际源码与 `docs/commercial-readiness/phase6/`，Migration 0030/0031 冻结语义
实施前备份：`GCOS_BACKUP_20261206_222819`（34,063 文件 / 3,408,343,344 bytes / SHA-256 PASS / ZIP CRC PASS / 恢复样本 12/12 PASS / NON_DESTRUCTIVE）

## 一、执行摘要

Phase 7 把 Phase 6 声明的四个核心阻塞（W-P6-001/002/003/004）从"内存态基础能力"推进到"隔离 PG16 持久化 + 运行态验证"。所有工作均在本地 E 盘权威工作区与隔离 PG16（gcos-mvp05-s2-pg16-test）完成，未连接生产、真实 Provider、真实资金、真实身份资料，未做生产部署，未永久删除。

| Workstream | 目标 | 结果 |
|---|---|---|
| A | Ops 业务仓储 PG 持久化 + 业务写与 Outbox 同事务（W-P6-001） | PASS |
| B | 账户生命周期持久化 + 导出保护 + 过期清理基础（W-P6-003/004） | PASS |
| C | MFA 真实因子流程验证 + 防锁死矩阵（W-P6-002 启用前验证） | PASS |
| D | 跨模块安全与回归 | PASS |

## 二、关键交付

### Workstream A — Ops 持久化与同事务原子性
- 新增 Migration `0032_phase7_ops_lifecycle_persistence.sql` / `.down.sql`：8 张表（ops_dispute/evidence/ticket/reply/notification/audit + account_lifecycle/audit），复用 0031 `ops_outbox_entry`，不改 0030/0031。
- 新增 `OPS_PERSISTENCE_MODE=memory|shadow|postgres`：postgres 模式 PG 为唯一权威；shadow 为 rollback-only 投影（不发双写权威）；非法值 fail-closed。
- 新增 `PostgresOpsStore`：业务行 + audit 行 + outbox INSERT 在单 `PoolClient` 单事务提交；失败全回滚。
- 新增 `OpsAtomicService` facade 并接入 `BuyerOpsController.createDispute/createTicket` 真实调用点；shadow 投影补齐 audit 步骤（测试驱动修复）。
- `OpsModule` 完成 DI 注册。
- 证据：原子性单元测试 13 项 PASS；PG16 运行态 34 步 PASS。

### Workstream B — 账户生命周期持久化
- 抽取共享安全纯函数（状态矩阵/视图投影/角色门禁/迁移校验），保持 `permanentDeleteAllowed=false` 与导出哈希不外泄。
- 新增 `LIFECYCLE_PERSISTENCE_MODE=memory|postgres`（无 shadow：法律保留状态不允许双权威）。
- 新增 `PostgresAccountLifecycleStore`：全套状态机持久化到 0032 表，事务化 UPDATE + append-only audit，legal hold 门禁，dry-run 清理（只 SELECT，尊重 legal_hold/retention_basis）。
- 新增 `AccountLifecycleFacade` 并在两个生命周期控制器按 mode 分流；默认 memory 保持 Phase 6 兼容。
- 证据：facade 路由单测 4 项 PASS；PG16 运行态 24 步 PASS。

### Workstream C — MFA 真实因子流程
- 新增 `AccountSecurityService.disableMfa()`：需活体因子 step-up 才能解绑，原子销毁恢复码，写审计；新增 `POST auth/mfa/unbind`（限流 + SessionGuard）。
- 更新 `MFA_SAFE_HANDLERS` 纳入 unbind，避免设备丢失恢复路径永久锁死。
- 新增 `currentTotp` 测试辅助（RFC 6238），不改动现有 verify 语义。
- 证据：真实 `AccountSecurityService` + 真实 PG16 + 真实 TOTP 的 7 项集成测试 PASS（加密落库、真实 TOTP 确认、恢复码一次性、step-up、fail-closed、解绑、防锁死）。

### Workstream D — 跨模块安全与回归
- PG16 安全回归 17 步 PASS：FORCE RLS、最小权限、无 DELETE/DDL、DEFINER-only outbox、跨租户隔离、append-only 审计、SQL 注入载荷惰性数据化、冻结对象完好、0032 未新增 DEFINER 函数。
- 冻结守卫哈希 2/2 匹配 Phase 6：`session.guard.ts` `ae4ce7cd…`、`platform.guard.ts` `1f2cf6c2…`。
- 敏感信息泄露扫描：无凭据输出。
- 浏览器冒烟 E2E PASS（首页/语言切换/隐私政策/帮助中心，0 console error）。

## 三、全量验收

| 项 | 结果 |
|---|---|
| API typecheck | EXIT 0 |
| API 全量测试（默认无 gate） | 109 files / 816 tests PASS（14 skipped） |
| API 全量测试（含 MFA gate） | 7/7 MFA runtime PASS |
| 全仓 lint | EXIT 0 |
| 全仓 build（shared/contracts/scan-core/api/worker/web） | EXIT 0（Web 需 NODE_OPTIONS 清空规避环境 safe-delete shim，非代码问题） |
| Migration 账本校验 | PASS（34 文件 SHA 匹配） |
| Migration 0032 Up/Down/Up（隔离 PG16） | PASS（UP1=0 DOWN=0 UP2=0） |
| 冻结守卫哈希 | 2/2 PASS |
| 浏览器 E2E | PASS |

## 四、边界与未关闭事项

1. **OPS_PERSISTENCE_MODE 默认仍为 `memory`**：postgres 模式代码与 PG16 验证完成，但真实 API 进程默认切换/灰度未授权（生产 DI cutover 属发布行为）。
2. **ACCOUNT_LIFECYCLE_PERSISTENCE_MODE 默认仍为 `memory`**：同上，避免未授权的在线数据迁移。
3. **MFA 商业化 enforce 未启用**：仅完成真实因子验证与启用前检查表，见 `MFA-REAL-FLOW-ACCEPTANCE-REPORT.md`。
4. **恢复码耗尽后的人工身份复核 SOP** 为外部依赖，未实现自动化。
5. **非空数据 Down**：0032 Down 会删除 Phase 7 行；仅在隔离库验证，未在权威库执行。
6. Worker 真实调用点仍以 0031 DEFINER claim/mark 运行（Phase 6 已验证），本阶段未改 Worker 源码。

## 五、最终状态

```text
OPS_PERSISTENCE: PASS
OUTBOX_ATOMICITY: PASS
OUTBOX_WORKER_RECOVERY: PASS
ACCOUNT_LIFECYCLE_PERSISTENCE: PASS
DATA_EXPORT_SECURITY: PASS
RETENTION_AND_LEGAL_HOLD: PASS
MFA_REAL_FLOW: PASS
MFA_COMMERCIAL_ENFORCEMENT: NOT_AUTHORIZED
SECURITY: PASS
MIGRATION: PASS
FULL_REGRESSION: PASS

PHASE7_IMPLEMENTATION: PASS_WITH_GAPS
INTERNAL_PLATFORM_CLOSURE: PASS_WITH_GAPS
COMMERCIAL_RELEASE: NOT_READY
```
