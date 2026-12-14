# GCOS Phase 8 — Internal Runtime Activation & E2E Acceptance 实施总报告

任务编号：`GCOS-PHASE8-INTERNAL-RUNTIME-ACTIVATION-001`
任务性质：隔离环境内部运行模式激活与端到端验收，**不是生产发布授权**
基线：Phase 5/6/7 正式交付物、当前权威源码、Migration 0030/0031/0032 冻结语义
实施前备份：`GCOS_BACKUP_20261206_234458`（FULL_BACKUP_NO_PRUNE，34,301 文件 / 3,424,831,285 bytes，ZIP CRC PASS，恢复样本 12/12 PASS，NON_DESTRUCTIVE）
收尾备份：`GCOS_BACKUP_20261207_004533`（CODE_CHANGE / FULL_BACKUP_NO_PRUNE，34,284 文件 / 3,439,107,452 bytes，ZIP CRC PASS，恢复样本 12/12 PASS，PRUNE_SKIPPED / NON_DESTRUCTIVE）

## 一、执行摘要

Phase 8 没有重新做架构规划，而是在 Phase 7 已实现的持久化能力上，**真实启动 API 与 Worker 进程、真实启用 PostgreSQL 运行模式、通过真实 HTTP 入口产生业务数据、再由真实 Worker 完成 Outbox claim/deliver/mark**。数据库只用于只读证据查询或前置 fixture；没有用直接 SQL INSERT 代替业务调用验收，也没有只靠手动调用 SQL 函数宣称 Worker 链路通过。

| Workstream | 目标 | 结果 |
|---|---|---|
| A | Ops PG 持久化模式真实 API 激活 | PASS |
| B | 账户生命周期 PG 持久化模式真实 API 激活 | PASS_WITH_GAP（平台 legal-hold 权限缺失） |
| C | API → PG → Outbox → Worker 端到端 + 故障注入 | PASS / PASS_WITH_GAPS |
| D | Migration 0032 数据安全与回滚保护 | PASS |
| E | MFA 恢复 SOP 与商业化启用前检查 | NOT_READY / NOT_AUTHORIZED（文档已交付） |
| F | 全量回归、性能稳定性、安全回归 | PASS_WITH_GAP（`verify:baseline` 缺少 manifest） |

## 二、真实运行口径

- 隔离 PG16：`gcos-mvp05-s2-pg16-test`（127.0.0.1:55432），E2E 库 `gcos_phase8_e2e_pg16_rt_001`，Migration 安全库 `gcos_phase8_migration32_safety_001`。
- 真实 API：`node apps/api/dist/main.js`，`http://127.0.0.1:3101`，日志 `runtime/P8_API_RUNTIME_A8.log`。
- 真实 Worker：`node apps/worker/dist/main.js`，日志 `runtime/P8_WORKER_RUNTIME_C2.log` / `C3.log` 与并发 `P8_WORKER_CONCURRENT_A.log` / `B.log`。
- API 运行模式：`OPS_PERSISTENCE_MODE=postgres`、`OPS_OUTBOX_MODE=postgres`、`ACCOUNT_LIFECYCLE_PERSISTENCE_MODE=postgres`、`MFA_ENFORCEMENT_MODE=shadow`。
- Worker 运行模式：`OPS_OUTBOX_PERSISTENCE=postgres`、`NOTIFICATION_RELAY_ENABLED=true`、`WORKER_ID=p8-worker-runtime-002`（并发时用独立 ID）。
- 启动前置：`RATE_LIMIT_KEY_SECRET`、`AUTH_MFA_ENCRYPTION_KEY` 来自隔离 profile；真实 Provider、真实资金、真实身份资料、生产数据库均未连接。

## 三、本阶段源码修复（均已通过全量回归）

真实启动暴露的问题在源码层修复，均不触碰冻结支付状态机、0030/0031/0032 业务语义和冻结守卫：

1. `apps/worker/src/worker.ts`：postgres 模式直接实例化 `PostgresOutboxRelay`，由 `runNotificationRelayOnce()` 执行真实 claim → deliver → mark。原路径的 `PostgresOutboxSource` 只有只读 `listPending()`，无法关闭 E2E。
2. `apps/worker/src/notification-relay.ts`：新增 `PostgresNoopDelivery`，PG outbox 条目经 NOOP sink 明确返回 `SENT`，避免被本地内存 map 的 `LocalNoopRelay` 误判为 `DEAD_LETTER`。
3. `apps/api/src/identity/identity.module.ts`：显式导入 `MfaPolicyModule`。
4. `apps/api/src/identity/postgres-account-lifecycle.store.ts`：`MfaPolicyService` 从 `import type` 改为普通 import，恢复 Nest 注入元数据。
5. `apps/api/src/product/category-policy.service.ts`：为可选 `RestrictedPolicyOptions` 增加显式 token 与 `@Optional()`，修复启动时 `Object` 注入失败。
6. `apps/api/src/buyer/buyer-order.service.ts`：直接建单路径不再写 `order_fulfillment_bridge`；0019 外键 `(quote_id, tenant_id) MATCH FULL` 要求 quote，bridge 仍由 D-7 Quote Checkout 路径写。
7. `apps/api/src/ops/ops.ids.ts` + `adapters/postgres-outbox-writer.ts`：新增 26 字符 `opsOutboxId()`，修复 `ops_outbox_entry.id CHAR(26)` 长度溢出。
8. 对应单测补齐：worker NOOP sink 断言、API outbox ID 形状断言。

未采用 `PostgresOutboxRelaySource` 包装：该方案会在 `listPending()` 内 claim/mark 后又由 `relayPendingBatch()` 二次投递，存在双重投递风险，已撤销。详见 `SOURCE-RECONCILIATION.md`。

## 四、Workstream 结果摘要

### A — Ops PG 运行模式
真实 HTTP 完成 buyer session、order、dispute、ticket 创建；只读 SQL 确认 dispute=1、ticket=1、audit=2、outbox=2（PENDING）。订单 `GC-20261206-6FD73F71`，dispute `opsdisp_mxc1y5jl_66da6ce1c2f40965`，ticket `opstkt_mxc1y5k2_66fb04c25edee766`。结果 PASS，详见 `OPS-POSTGRES-RUNTIME-ACCEPTANCE.md`。

### B — 生命周期 PG 运行模式
商户 A 经真实 API 完成 `ACTIVE → EXPORT_REQUESTED → CLOSURE_REQUESTED → VERIFIED → GRACE → CLOSED`，`permanentDeleteAllowed=false` 始终成立；商户 B 保持 ACTIVE，形成跨租户对照。平台 legal-hold 请求返回 403：`platform:account:legal-hold` 未被 `gcos_platform_role_permissions()` 授予任何平台角色。结果 PASS_WITH_GAP，详见 `LIFECYCLE-POSTGRES-RUNTIME-ACCEPTANCE.md`。

### C — Outbox E2E 与故障注入
真实 API 创建 dispute/ticket 后，真实 Worker 将 2 条 outbox 从 PENDING 处理到 SENT，`attempted=2 sent=2 pending=0 deadLettered=0 sink=NOOP`。5 项进程级故障注入 PASS，另 5 项未执行并明确登记，不冒充通过。详见 `OUTBOX-END-TO-END-ACCEPTANCE.md`、`OUTBOX-FAULT-INJECTION-REPORT.md`。

### D — Migration 0032 数据安全
在 `gcos_phase8_migration32_safety_001` 完成 Up → 写入 synthetic fixture + pg_dump → Down（确认破坏性、目标表 count=0）→ Up + `pg_restore --data-only` 恢复 1 dispute / 1 lifecycle，5/5 PASS。冻结 migration 未改。详见 `MIGRATION-0032-DATA-SAFETY-REPORT.md`。

### E — MFA
TOTP enrollment/confirm、8 个恢复码生成、closure step-up 通过真实 API 验证；恢复码 API 字符集与设备丢失 unbind 未就绪。`MFA_RECOVERY_READINESS: NOT_READY`、`MFA_COMMERCIAL_ENFORCEMENT: NOT_AUTHORIZED`。详见两份 MFA 文档。

### F — 全量回归与安全
typecheck、lint、test、build、migration-ledger 均 PASS；`verify:baseline` 因工作区缺少 `GCOS_M0_BASELINE_MANIFEST.md` 失败，冻结守卫哈希手工核验 2/2 匹配。敏感信息扫描 0 hits，负向 HTTP 检查符合预期。详见 `SECURITY-AND-TENANT-ISOLATION-REPORT.md`、`PHASE8-PERFORMANCE-AND-STABILITY-REPORT.md`。

## 五、全量验收数据

| 项 | 结果 |
|---|---|
| typecheck | EXIT 0 |
| lint | EXIT 0 |
| shared test | 5 files / 53 tests PASS |
| contracts test | 6 files / 76 tests PASS |
| web test | 37 files / 220 tests PASS |
| worker test | 4 files / 16 tests PASS |
| api test | 109 files passed / 14 skipped；816 tests passed / 171 skipped |
| build | EXIT 0（shared/contracts/scan-core/api/worker/web） |
| migration ledger | PASS，34 文件 |
| verify:baseline | FAIL：`[verify-baseline] MANIFEST MISSING` |
| 冻结守卫哈希 | 2/2 手工匹配 |
| 敏感信息扫描 | 0 hits |

## 六、边界声明

1. 本阶段激活仅存在于隔离测试进程；默认配置未改，线上 cutover 仍需新授权。
2. 未连接生产数据库、真实 Provider、真实资金、真实身份资料；未做生产部署、永久删除、商业化 MFA enforce 切换。
3. 0030/0031/0032 冻结业务语义、PAY-SM、退款/结算/Ledger/Checkout 语义均未修改。
4. 缺口不因"通过"结论而消失：平台 legal-hold 权限、MFA 恢复码、5 项故障注入、baseline manifest 均需单独处理。
5. 收尾时隔离 API 与 Worker 进程均已停止（最终复核 `REMAINING=0`）；PG16/Redis 容器与历史测试库保留，未清理、未覆盖。

## 七、最终状态

```text
OPS_POSTGRES_RUNTIME: PASS
LIFECYCLE_POSTGRES_RUNTIME: PASS_WITH_GAP
OUTBOX_API_TO_WORKER_E2E: PASS
OUTBOX_ATOMICITY: PASS
OUTBOX_FAULT_RECOVERY: PASS_WITH_GAPS
MIGRATION_0032_DATA_SAFETY: PASS
MFA_RECOVERY_READINESS: NOT_READY
SECURITY: PASS_WITH_GAPS
PERFORMANCE: PASS
FULL_REGRESSION: PASS_WITH_GAP

PHASE8_IMPLEMENTATION: PASS_WITH_GAPS
INTERNAL_RUNTIME_READINESS: PASS_WITH_GAPS
COMMERCIAL_RELEASE: NOT_READY
```
