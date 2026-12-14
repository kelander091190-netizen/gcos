# GCOS Phase 9 — Outbox 进程级故障注入报告（10 个原始场景合并）

## 1. 来源与口径

原始缺口来自 `docs/commercial-readiness/phase8/runtime/P8_C_FAULT_INJECTION.evidence.json`：

- Phase 8 已执行：F-01～F-05（5/5 PASS）；
- Phase 8 未执行：G-F-06～G-F-10（Phase 9 本次执行）。

Phase 9 新增证据：`runtime/P9_C_FAULT_INJECTION.evidence.json`。业务写入全部经真实 HTTP API，Worker 为真进程，SQL 只读。

## 2. 合并矩阵

| 编号 | 场景 | 阶段 | 结果 | 关键证据 |
| --- | --- | --- | --- | --- |
| F-01 | API commit 后进程崩溃 | Phase 8 | PASS | 业务行与 PENDING outbox 存活 |
| F-02 | Worker 停止后重启恢复 | Phase 8 | PASS | attempted=2 sent=2 pending=0 |
| F-03 | NOOP sink 正确性 | Phase 8 | PASS | 无外部投递 |
| F-04 | 双 Worker 并发 | Phase 8 | PASS | 仅一个 Worker 处理批次 |
| F-05 | 数据库重启 | Phase 8 | PASS | API 写路径恢复 |
| G-F-06 | 重复 Ops API 请求幂等性 | Phase 9 | DOCUMENTED_LIMITATION | 3 次相同请求 → 3 业务行 / 3 独立 dedupe key / 3 SENT |
| G-F-07 | Worker claim 后 mark 前崩溃 | Phase 9 | PASS | SIGKILL → 第二 Worker 重新 claim → SENT，generation 2→3 |
| G-F-08 | 租约过期与第二 Worker 抢占 | Phase 9 | PASS | 旧 Worker mark 抛 `OPS_OUTBOX_MARK_FENCED`，终态 SENT |
| G-F-09 | API 遭遇 DB 暂时不可用 | Phase 9 | PASS | `docker pause` 期间 TimeoutError，unpause 后 200 且新事件 SENT |
| G-F-10 | API 业务 commit 前崩溃 | Phase 9 | PASS | PRE_COMMIT SIGKILL 后孤儿行 0，重试后 SENT |

合并结论：10 个原始场景全部执行，**9 PASS + 1 DOCUMENTED_LIMITATION**。无“未执行”项。

## 3. Phase 9 注入机制（默认惰性）

| 注入点 | 环境变量 | 默认 | 作用 |
| --- | --- | --- | --- |
| Worker claim 后 | `GCOS_P9_FAULT_HOOK=AFTER_CLAIM` | 未设置即 inert | 写信号文件并可选暂停 |
| Worker deliver 后 mark 前 | `GCOS_P9_FAULT_HOOK=AFTER_DELIVER_BEFORE_MARK` | 未设置即 inert | 同上 |
| Worker 租约 | `GCOS_P9_LEASE_MS` | 30000（0031 原语义） | 仅测试缩短至 2000 |
| Worker relay 周期 | `GCOS_P9_RELAY_INTERVAL_MS` | 0 → 保留 60s | 测试用 3000 |
| API 提交前 | `GCOS_P9_API_FAULT_HOOK=PRE_COMMIT` | 未设置即 inert | 写信号文件并可选暂停 |

注入点只写信号/暂停，不改 SQL、业务数据、事务边界、投递语义或默认配置。静态测试锁定这些约束：`apps/api/src/ops/persistence/phase9-api-fault-hook.static.test.ts`、`apps/worker/src/phase9-relay-hook.static.test.ts`。

## 4. G-F-06 说明

原始登记已明确：“Ops create endpoints do not expose an idempotency key; repeated calls create distinct disputes/tickets and distinct outbox dedupe keys. No claim of idempotency is made.” Phase 9 按该目标实测并确认行为一致，故记录为 `DOCUMENTED_LIMITATION`，不将其包装成幂等 PASS。若要引入 Ops 幂等键，属于新业务语义变更，需单独授权。

## 5. fencing 与恢复语义

- claim：`gcos_ops_outbox_claim()` 使用 `SKIP LOCKED`，设置 `lease_owner` / `lease_until_ms`，`generation` 单调递增；
- mark：`gcos_ops_outbox_mark()` 校验 `lease_owner`，过期 owner 的 mark 抛 `OPS_OUTBOX_MARK_FENCED`；
- 终态：`SENT` 无残留 lease，attempts 不变；投递为 NOOP，无重复外部副作用；
- at-least-once，不宣称 exactly-once。

## 6. 结论

```text
OUTBOX_FAULT_INJECTION: PASS_WITH_GAPS
OUTBOX_RECOVERY_AND_FENCING: PASS
```

GAP 仅为 G-F-06 已验证的非幂等设计限制，不是未执行或测试失败。
