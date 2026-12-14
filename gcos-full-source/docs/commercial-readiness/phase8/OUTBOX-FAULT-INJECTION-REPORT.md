# Phase 8 — Outbox 故障注入与恢复报告

任务编号：`GCOS-PHASE8-INTERNAL-RUNTIME-ACTIVATION-001` / Workstream C
证据：`runtime/P8_C_FAULT_INJECTION.evidence.json` 及其中列出的 API/Worker 日志
结论：`OUTBOX_FAULT_RECOVERY: PASS_WITH_GAPS`

## 1. 口径

本报告的 PASS 只覆盖**真实进程级**故障注入。未执行的项目一律登记为缺口，不用 Phase 7 的 PG16 测试或单元测试冒充 Phase 8 进程级证据。

## 2. 已执行（5/5 PASS）

| ID | 场景 | 方法 | 实际结果 |
|---|---|---|---|
| F-01 | API commit 后进程崩溃 | 真实 API 创建 dispute/ticket，HTTP 成功后杀进程，Worker 未 claim | 业务行与 PENDING outbox 行存活；API 重启成功；无重复副作用 |
| F-02 | Worker 缺席后重启恢复 | PENDING 期间停 Worker，重启 API 与 Worker | `attempted=2 sent=2 pending=0 deadLettered=0`，两行 SENT，无重复 |
| F-03 | Worker NOOP sink 正确性 | 真实 Worker 处理 PG outbox 条目 | `sent=2`，`sink=NOOP`，无外部投递调用 |
| F-04 | 两个 Worker 并发 | 两个独立 Worker 进程、`WORKER_ID` 不同、同一 API 事件批次 | worker-a `attempted=2 sent=2`；worker-b 无 relay 结果；行 SENT，无重复 |
| F-05 | 数据库重启 | `docker restart gcos-mvp05-s2-pg16-test`，随后 API docs 与 buyer session | `docs_status=200`、`buyer_session_after_db_restart=200`，outbox 聚合完整 |

## 3. 未执行缺口（5 项）

| ID | 场景 | 状态 | 原因 |
|---|---|---|---|
| G-F-06 | 重复 Ops API 请求幂等 | NOT_EXECUTED_AS_PASS | Ops create 端点不暴露 idempotency key；重复请求会创建不同 dispute/ticket 与不同 dedupe key。不宣称幂等。 |
| G-F-07 | Worker claim 后 mark 前崩溃 | NOT_EXECUTED | 需要 claim→deliver→mark 窗口内的受控进程终止；当前 Worker 只暴露整批入口。lease/fencing 仅有 Phase 7 PG16 证据。 |
| G-F-08 | lease 过期后第二 Worker 重新 claim | NOT_EXECUTED | 未做进程级 lease 过期注入；0031 lease/fencing 仍仅由 Phase 7 PG16 证据覆盖。 |
| G-F-09 | API 遭遇数据库暂时不可用窗口 | NOT_EXECUTED | 已做数据库重启，但未单独测量连接中断期间 API 行为。 |
| G-F-10 | API business commit 前崩溃 | NOT_EXECUTED | 未在事务 COMMIT 前受控 kill；回滚语义由单测/PG16 原子性证据覆盖，不是 Phase 8 进程级证据。 |

## 4. 处置建议

1. `G-F-06`：为 Ops create 端点设计显式 idempotency key 与 dedupe key 生成规则，再补进程级重复请求测试。
2. `G-F-07/G-F-08`：在 Worker 增加可控的测试钩子或独立单条 relay 入口，使 claim→mark 窗口可被故障注入；不得用 SQL 直接改状态代替。
3. `G-F-09/G-F-10`：使用隔离网络/代理注入与事务前 kill 的专用 harness，补齐进程级证据。
4. 以上均属于新授权工作，不在 Phase 8 内擅自扩展到真实 Provider 或生产环境。

## 5. 结论

```text
EXECUTED_FAULT_CASES: 5/5 PASS
UNEXECUTED_FAULT_CASES: 5 (explicit gaps)
OUTBOX_FAULT_RECOVERY: PASS_WITH_GAPS
```
