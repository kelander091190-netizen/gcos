# Phase 8 — API → PostgreSQL → Outbox → Worker 端到端验收

任务编号：`GCOS-PHASE8-INTERNAL-RUNTIME-ACTIVATION-001` / Workstream C
证据：`runtime/P8_C_OUTBOX_E2E.evidence.json`、`runtime/P8_A_OPS_RUNTIME.py`、`runtime/P8_WORKER_RUNTIME_C2.log`、`runtime/P8_API_RUNTIME_A8.log`
结论：`OUTBOX_API_TO_WORKER_E2E: PASS`、`OUTBOX_ATOMICITY: PASS`

## 1. 链路定义

```text
真实 HTTP API (buyer dispute/ticket create)
  → OpsAtomicService (postgres mode)
  → PostgresOpsStore: business row + audit row + outbox INSERT (single transaction)
  → ops_outbox_entry PENDING
  → 真实 Worker 进程: PostgresOutboxRelay.runOnce()
  → claim / NOOP deliver / mark SENT
```

关键约束：`sql_writes_used_for_business_records = false`。业务记录全部由真实 API 产生；SQL 只用于只读核对 outbox 状态。

## 2. 进程与模式

| 角色 | 命令 | 模式 |
|---|---|---|
| API | `node apps/api/dist/main.js` | `OPS_PERSISTENCE_MODE=postgres`、`OPS_OUTBOX_MODE=postgres`、`ACCOUNT_LIFECYCLE_PERSISTENCE_MODE=postgres` |
| Worker | `node apps/worker/dist/main.js` | `OPS_OUTBOX_PERSISTENCE=postgres`、`NOTIFICATION_RELAY_ENABLED=true`、`WORKER_ID=p8-worker-runtime-002` |

隔离库：`gcos_phase8_e2e_pg16_rt_001`。

## 3. 业务标识与 outbox 状态迁移

真实 API 创建：

```text
orderNo   = GC-20261206-11596DEC
disputeId = opsdisp_mxc1w8nc_340d9b7e28ef8033
ticketId  = opstkt_mxc1w8no_34b0b9beb469398e
```

| outbox id | type | API 后 | Worker 后 | attempts |
|---|---|---|---|---|
| `01M962NN6AYMQWJDZKPZYSGTN1` | `DISPUTE_CREATED` | PENDING | SENT | 0 |
| `01M962NN6P8DZ8JF53ZNGYKQCF` | `TICKET_EVENT` | PENDING | SENT | 0 |

Worker 日志证据：

```text
event=notification_relay trigger=SCHEDULED
attempted=2 sent=2 pending=0 deadLettered=0 sink=NOOP
```

`PostgresNoopDelivery` 明确返回 `SENT`，没有发邮件、短信、HTTP 或 Provider 调用；本阶段验证的是内部投递语义闭环，不是真实通知送达。

## 4. 接线修复依据

Phase 7 源码中真实 Worker 启动路径使用的是只读 `PostgresOutboxSource.listPending()`，不会 claim/mark；带 claim/mark 的 `PostgresOutboxRelay` 只在单测实例化。Phase 8 修复为 `GcosWorker` 在 postgres 模式直接调用 `PostgresOutboxRelay.runOnce()`，并用 `PostgresNoopDelivery` 承接 PG outbox 条目。该修复已通过 typecheck、4 files / 16 tests 与上述真实 E2E 验证。

详见 `SOURCE-RECONCILIATION.md`；未采用会在 `listPending()` 内 claim/mark 后再被 `relayPendingBatch()` 二次投递的 `PostgresOutboxRelaySource` 包装。

## 5. 原子性口径

- 业务行、audit 行、outbox 行由 `PostgresOpsStore` 在同一 `PoolClient` 事务提交。
- Phase 7 PG16 34 步原子性测试继续有效；Phase 8 的真实 API 进程验证了调用点确已进入该路径。
- `ops_outbox_entry.id` 使用 26 字符 ULID，满足 0031 `CHAR(26)` 约束；`opsout_...` 溢出问题已修复并有单测断言。

## 6. 结论

```text
OUTBOX_API_TO_WORKER_E2E: PASS
OUTBOX_ATOMICITY: PASS
OUTBOX_WORKER_CLAIM_MARK: PASS
REAL_NOTIFICATION_DELIVERY: NOT_TESTED (NOOP sink only)
```
