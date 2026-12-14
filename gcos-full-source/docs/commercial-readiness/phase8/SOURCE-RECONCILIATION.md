# Phase 8 — 源码与运行配置快速核对记录

任务：`GCOS-PHASE8-INTERNAL-RUNTIME-ACTIVATION-001`
性质：只读核对，不改代码。核对时间 2026-12-06。

## 环境变量真名（与任务书简写的差异）
| 任务书写法 | 源码真名 | 读取位置 |
|---|---|---|
| `OPS_PERSISTENCE_MODE` | `OPS_PERSISTENCE_MODE` | `apps/api/src/ops/persistence/ops-persistence-mode.ts` |
| `LIFECYCLE_PERSISTENCE_MODE` | `ACCOUNT_LIFECYCLE_PERSISTENCE_MODE` | `apps/api/src/identity/lifecycle-persistence-mode.ts` |
| Outbox Worker（任务书未列） | `OPS_OUTBOX_PERSISTENCE=postgres` | `apps/worker/src/worker.ts:69` |
| Worker 开关 | `NOTIFICATION_RELAY_ENABLED=true` | `apps/worker/src/main.ts:9` |
| Worker ID | `WORKER_ID` | `apps/worker/src/worker.ts:72` |

**注意**：任务书里的 `LIFECYCLE_PERSISTENCE_MODE` 与源码真名不同，隔离测试进程使用源码真名，否则会静默退回 memory。

## DI 与调用链核对
- `OpsAtomicService` 在 `apps/api/src/ops/ops.module.ts` 注册，`BuyerOpsController` 注入；postgres 模式真实调用 `PostgresOpsStore.createDispute/createTicket`。
- `AccountLifecycleFacade` 在 `identity.module.ts` 注册，两个生命周期控制器注入；postgres 模式调用 `PostgresAccountLifecycleStore`。
- 两者都在服务构造时读 env（启动时固定），fail-closed 非法值。

## 关键接线缺口（本阶段发现并修复）
**现象**：真实 Worker 启动路径 `main.ts → GcosWorker → runNotificationRelayOnce → relayPendingBatch` 在 `OPS_OUTBOX_PERSISTENCE=postgres` 时使用的 `PostgresOutboxSource` **只实现 `listPending()`（只读 SELECT）**，没有 claim/mark。带 claim/mark/lease fencing/retry/dead-letter 的 `PostgresOutboxRelay` 只在单测中实例化，从未进入真实 Worker 进程。

**影响**：若直接用 Phase 7 源码运行，Worker 端到端只能"读到 PENDING"但不会写回 SENT，无法完成任务书 Workstream C 的核心 E2E 要求。

**最终修复（以实际源码为准）**：
- `apps/worker/src/worker.ts`：postgres 模式且未注入自定义 source 时，直接实例化 `PostgresOutboxRelay`，由 `runNotificationRelayOnce()` 调用 `runOnce()` 完成真实 claim → NOOP deliver → mark。
- 未采用 `PostgresOutboxRelaySource` 包装：该方案会在 `listPending()` 内 claim/mark 后又被 `relayPendingBatch()` 再次投递，存在双重投递风险，已撤销。
- `apps/worker/src/notification-relay.ts`：新增 `PostgresNoopDelivery`，确保 PostgreSQL outbox 条目被 NOOP  sink 明确标记为 `SENT`；`LocalNoopRelay` 只保留本地内存模式语义。
- 验证：Worker typecheck PASS；4 files / 16 tests PASS；真实 API→PG→Worker E2E `attempted=2 sent=2`。

## 启动前置
- API `config.ts` 要求 `RATE_LIMIT_KEY_SECRET`（fail-closed，未提供则启动失败）。
- DB 连接：需隔离 profile（development + 显式 POSTGRES_HOST/PORT/DB + APP_DB_PASSWORD）。
- PG16：`gcos-mvp05-s2-pg16-test`（127.0.0.1:55432），Redis：`gcos-rt-redis`（127.0.0.1:16379）。
- 测试库允许列表需含专用库（沿用 Phase 7 `gcos_phase7_mfa_pg16_rt_001`，本阶段新建 E2E 库需审计允许列表）。

## 残留状态
Phase 7 运行证据库：`gcos_phase7_migration_test_001`、`gcos_phase7_a_ops_atomic_pg16_rt_001`、`gcos_phase7_b_lifecycle_pg16_rt_001`、`gcos_phase7_mfa_pg16_rt_001`。本阶段新建独立 E2E 库，不复用、不清理历史库。

## 冻结边界复核
`session.guard.ts` / `platform.guard.ts` / `payment-state-machine.ts` / 0030/0031/0032 语义均不修改。Phase 8 实际源码修复均不触及冻结文件：

## Phase 8 真实启动暴露的接线修复

1. `apps/api/src/identity/identity.module.ts` 显式导入 `MfaPolicyModule`。
2. `apps/api/src/identity/postgres-account-lifecycle.store.ts` 将 `MfaPolicyService` 从 `import type` 改为普通 import，避免 Nest 注入元数据退化为 `Function`。
3. `apps/api/src/product/category-policy.service.ts` 为可选 `RestrictedPolicyOptions` 参数增加显式 token 与 `@Optional()`，避免 Nest 注入 `Object`。
4. `apps/api/src/buyer/buyer-order.service.ts` 直接建单路径不再写 `order_fulfillment_bridge`；该表 0019 外键为 `(quote_id, tenant_id) MATCH FULL`，无 quote 的直接路径写入会违反约束。D-7 Quote Checkout 路径仍写 bridge。
5. `apps/api/src/ops/ops.ids.ts` 新增 26 字符 `opsOutboxId()`；`PostgresOutboxWriter` 改用它，避免 `opsout_...` 超过 `ops_outbox_entry.id CHAR(26)`。

## Phase 8 运行态发现的未关闭缺口

- 平台法律保留 API：`PlatformAccountLifecycleController` 要求 `platform:account:legal-hold`，但 `gcos_platform_role_permissions()` 未向任何平台角色授予该权限；真实 API 返回 403。未通过 SQL 业务写入绕过，登记为缺口。
- MFA 恢复码：`verifyMfaFactor()` 支持恢复码，但 `MfaCodeDto` 仅接受 6 位数字；生命周期 DTO 又不允许恢复码中的 `_`。设备丢失 API 恢复未完全就绪。
- 全量回归的 `verify:baseline` 因工作区缺少 `GCOS_M0_BASELINE_MANIFEST.md` 无法执行；冻结守卫哈希已手工核验 2/2 匹配。
