# PAY-EI 故障与恢复证据

## 1. 覆盖矩阵

| 场景 | 测试位置 | 预期 | 实测 |
|---|---|---|---|
| 正常事件 | `payment-intake.service.test.ts` | `APPLIED`，`succeeded`，`CANDIDATE`，一次 settlement | PASS |
| 重复投递 | 同上 | `DUPLICATE_NOOP`，不新增审计，不重复 settlement | PASS |
| 乱序 TIMEOUT → retrieve | 同上 | `unknown_review → succeeded`，一次 settlement | PASS |
| EVENT_ID_CONFLICT | 同上 | `needs_review`，首次摘要保留，告警，零 settlement | PASS |
| commit 成功但确认丢失 | 同上（UNKNOWN 注入） | 不视为成功/失败，不 settlement，创建恢复任务 | PASS |
| UNKNOWN 权威恢复 | 同上 + worker 测试 | 新读 audit/event 后 settlement 一次 | PASS |
| 并发重复消费 | 同上（6 并发） | 1 APPLIED / 5 DUPLICATE，仅一次 settlement | PASS |
| 跨租户 | 同上 | `TENANT_MISMATCH`，零状态写入 | PASS |
| 事件自证证据 | 同上 | `EXPECTED_EVIDENCE_MISSING`，零 settlement | PASS |
| 非法转换 | 同上 | `REJECTED_ILLEGAL`，原状态不变 | PASS |
| 告警失败重试 | `alert-outbox-worker.test.ts` | 业务状态不变，第二次投递成功 | PASS |
| dedupe key 去重 | 同上 | 同 key 只入队一次 | PASS |
| 最大尝试 dead-letter | 同上 | `DEAD_LETTER`，不再 due | PASS |
| Worker 崩溃重启 | 同上（T-reap） | 旧 lease 回收，generation 提升，旧 completion 被拒 | PASS |
| Worker 新权威读 | 同上 | UNKNOWN 恢复任务完成，settlement 一次 | PASS |

## 2. UNKNOWN 语义

`commitOutcomeOverride = 'UNKNOWN'` 模拟“业务写入可能已提交，但调用方未得到确认”。测试中：

- 返回值 `kind = INTAKE_UNKNOWN`；
- `transactionResult = UNKNOWN`；
- `paymentState = null`；
- `fulfillmentSignal = NONE`；
- `settlement = NOT_ATTEMPTED`；
- 创建 `RECOVER_UNKNOWN` 任务；
- 恢复前 settlement 调用数为 0；
- 恢复后 settlement 调用数为 1。

这证明 UNKNOWN 没有被当作成功或失败，也没有触发履约。

## 3. Worker / T-reap fencing

- ghost worker 领取后 generation=1；
- 时钟推进到 lease 过期；
- `tReap()` 回收任务，generation 提升；
- ghost worker 用 generation=1 调用 `completeTask` 返回 false；
- 新 worker 领取并完成后 `tick.processed=1`、`tick.recovered=1`。

说明过期租约不可复活，旧 generation 无法覆盖新租约。

## 4. 告警 outbox

- 外部 transport 失败时，业务状态不回滚；
- outbox 状态回到 `PENDING` 并进入重试；
- transport 恢复后成功发送，状态为 `SENT`；
- 同 dedupe key 不重复入队；
- 达最大尝试次数进入 `DEAD_LETTER`；
- 外部 IO 在业务事务/锁之外执行；
- 不宣称 exactly-once。

## 5. 尚未覆盖的真实 DB 场景

以下必须在真实 PG16 隔离库验证，当前未在 Mock 中声称完成：

- `FOR UPDATE SKIP LOCKED` 并发领取；
- `operation_control → operation_attempt` 行锁与死锁行为；
- 23505 按约束名分类；
- READ COMMITTED 锁等待后重读；
- `RLS ENABLE + FORCE` 与 `SECURITY DEFINER` 权限；
- append-only 守卫触发器；
- 真实 `clock_timestamp()` lease 边界。
