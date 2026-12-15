# Outbox / Worker 恢复设计（OUTBOX_WORKER_RECOVERY_DESIGN）

- 任务：`GCOS-AFTERSALES-OPERATIONS-AND-TENANT-SECURITY-CLOSURE-001` / Task #77
- 作者：backend-lead；日期：2026-12-16
- 范围：内部 MOCK_ONLY 工程证据；**COMMERCIAL_RELEASE: NOT_READY**。无真实邮件/SMS/HTTP/webhook 外发。

## 1. 现状事实（从当前代码）

| 能力 | 证据（文件:行） | 判定 |
|---|---|---|
| API 侧 PG outbox 写入 | `apps/api/src/ops/adapters/postgres-outbox-writer.ts:8-20,44-83`，`INSERT ... ON CONFLICT (dedupe_key) DO NOTHING` | 已实现；幂等键在 DB 唯一 |
| 写入仅在调用方事务内 | 同上 `:67-71`（`enqueueInTransaction(client, ...)`），提交权归调用方 | 与业务写入同事务；无 API 侧自行 COMMIT |
| Outbox 模式默认 | `apps/api/src/ops/outbox-mode.ts:1-16`，`OPS_OUTBOX_MODE` 默认 `memory`，可选 shadow/postgres | 未切默认；切 PG 需授权 |
| Alert relay 协议 | `apps/api/src/payment-intake/alert-outbox.relay.ts:26-69`：lease/fencing、attempts、DEAD_LETTER | 已实现协议，但只在一次 `relayOnce` 内 |
| 通知 sink | `apps/api/src/ops/adapters/noop-notification.sink.ts`、`payment-intake/runtime/noop-alert.transport.ts:13-24` | NOOP_NO_EXTERNAL_IO，无真实投递 |
| 支付恢复 worker | `payment-intake/payment-worker.ts:21-74`：generation fencing，T-reap 可夺回过期 lease | 已实现，手动触发 |
| 一次有界恢复 | `payment-intake/runtime/recovery-orchestrator.ts:27-31`，顺序 `T_REAP → TICK → RELAY` | 已实现，只有 HTTP token 触发（`runtime/recovery-runtime.controller.ts:22-26`） |
| 自动调度 | 全仓无 cron/scheduler 调用 `runOnce()` | **NOT_IMPLEMENTED** |

## 2. 幂等键、可恢复消费与并发防重

- 业务写入幂等：`PostgresOutboxWriter.enqueueInTransaction` 使用 `dedupe_key` 唯一约束 + `ON CONFLICT DO NOTHING`（`:8-20,67-83`），同键重复调用返回既有 entry，不重复入队。
- 消费幂等：worker 以 generation fencing 防止崩溃 worker 完成过期 lease（`payment-worker.ts:4-5,43-65`）；T-reap 只能对过期 lease 提升 generation 后重领（`:74`）。
- relay 失败路径：`alert-outbox.relay.ts:69` 进入 `DEAD_LETTER`，不会静默成功；当前 transport 是 Noop，因此所有“投递”只记录协议状态，不代表真实送达。

## 3. 尚未实现（BLOCKED / NOT_IMPLEMENTED）

| 需求 | 状态 | 说明 |
|---|---|---|
| 自动调度 / 启动停止 | NOT_IMPLEMENTED | 只有 token HTTP `POST .../runOnce`、`worker/tick`、`worker/treap` |
| 失败重试上限与退避 | PARTIAL | relay 记录 attempts/DEAD_LETTER，但无统一重试策略/上限配置 |
| 过期、死信、手动重放权限 | PARTIAL | `DEAD_LETTER` 状态存在；无运营端点按权限重放，需复用 `OPS_PERMISSIONS.OUTBOX_MUTATE` 并写审计 |
| 消费者锁与并发冲突验证 | PARTIAL | generation/lease 已有，但本轮未跑并发冲突/崩溃恢复 E2E |
| 异常退出 / 重启恢复验证 | NOT_PROVEN | 无自动进程，无法验证真实重启恢复；只能说明协议设计 |
| 重复事件验证 | PARTIAL | `payment-intake.service.ts:211-217` 对 L1 重复返回 `DUPLICATE_NOOP`；未做跨进程并发 E2E |
| 失败审计 | PARTIAL | `OpsAuditService.record()` 存在；relay 失败是否逐条写 ops audit 未接线 |

## 4. 建议实施顺序（需授权，不自行启用）

1. 先定义 SLA 与任务来源（见 `SLA_AND_TASK_CENTER_DESIGN.md`），否则自动升级只会造出无政策依据的任务。
2. 在隔离 PG16 上补 worker 契约测试：启动/停止、领取、generation 冲突、成功、失败、异常退出、重启恢复、重复事件、死信；SKIP 不计 PASS。
3. 增加运营手动重放端点（复用 `platform:refund:decide` 权限位）+ 审计；禁止新增权限位。
4. 才允许评估 `OPS_OUTBOX_MODE=postgres` 的切换；当前默认 memory 不动。
5. 真实 transport（邮件/SMS/HTTP）属外部授权，当前一律 Noop。

## 5. 验证命令

```bash
cd apps/api
npx vitest run src/ops/outbox src/payment-intake/runtime src/payment-intake/alert-outbox-worker.test.ts
pnpm --filter @gcos/api exec tsc -p tsconfig.json --noEmit
```

> 上述测试证明协议与内存行为，不证明真实投递、真实调度或生产恢复；后三者保持 BLOCKED/UNVERIFIED。
