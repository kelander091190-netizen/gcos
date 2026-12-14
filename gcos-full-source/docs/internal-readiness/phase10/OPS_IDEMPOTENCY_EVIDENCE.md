# Phase 10 Ops 幂等与 Outbox 原子一致性证据

## 1. 结论

`OPS_IDEMPOTENCY_BUYER: PASS`（14/14）  
`OPS_IDEMPOTENCY_MERCHANT: PASS`（5/5）  
`OUTBOX_ATOMIC_CONSISTENCY: PASS`  
`BUSINESS_WRITES_BY_SQL: NO`

Phase 10 在隔离 PG16 与真实 API 进程上验证了数据库级 Ops 幂等。所有业务写入、权限判定与幂等冲突处理均通过真实 HTTP 入口完成；SQL 仅用于隔离身份/会话 fixture 和只读证据读取。

## 2. 证据文件

| 文件 | 内容 |
|---|---|
| `runtime/P10_A_OPS_IDEMPOTENCY.evidence.json` | 买家 Ops 14 项幂等与故障注入测试 |
| `runtime/P10_A2_MERCHANT_IDEMPOTENCY.evidence.json` | 商户工单 5 项真实 API 幂等测试 |
| `runtime/P10_E_CONSOLIDATED_EVIDENCE.evidence.json` | 幂等 + Outbox 原子一致性合并结论 |

合并脚本：`runtime/P10_E_CONSOLIDATED_EVIDENCE.py`

## 3. 买家 Ops 14 项

`P10_A_OPS_IDEMPOTENCY.py` 全部 PASS：

1. 首次创建：ticket + audit + outbox + idempotency claim 同时写入。
2. 同键同正文：返回原结果 ID，无新副作用。
3. 同键不同正文：409 `OPS_IDEMPOTENCY_CONFLICT`，claim 不变。
4. 并发 2 请求：一个业务结果、一个 outbox、一个 claim。
5. 并发 10 请求：同上。
6. 并发 50 请求：同上。
7. `PRE_COMMIT` 崩溃：无孤儿 claim，重试只创建一个结果。
8. `POST_COMMIT` 崩溃：已提交 claim 被重试识别，返回原结果。
9. 数据库唯一约束：重复 INSERT 报 `ops_idempotency_request_uq`，零持久化。
10. Worker 重启：一个 SENT 事件，无重复业务效果。
11. 跨买家相同 key：结果隔离。
12. 跨 operation 相同 key：结果隔离。
13. replay 后 audit/outbox 计数仍为 1。
14. 全部 13 个场景无重复业务副作用。

## 4. 商户 Ops 追加 5 项

`P10_A2_MERCHANT_IDEMPOTENCY.py` 全部 PASS：

1. 首次商户工单：ticket + audit + outbox + claim 计数 `1:1:1:1`。
2. 同键同正文：返回原 ticket ID，计数不变。
3. 同键不同正文：409，计数不变。
4. 另一商户租户使用相同 key：获得独立 ticket 与独立 claim。
5. 同一商户 10 并发请求：一个 ticket ID、一个 outbox、一个 claim；租户聚合计数 `2:2:2:1`（前序 key + 并发 key 共两张工单，并发 key 仅一条 claim）。

商户路径的关键代码变化：

- `apps/api/src/ops/merchant-ops.controller.ts` 注入 `OpsAtomicService`。
- `POST /merchant/ops/tickets` 在 postgres 模式调用 `atomic.createTicket()`，传入 `ownerScope='MERCHANT'`、`tenantId=actor.id`、`idempotencyKey=dto.idempotencyKey`。
- 静态测试 `phase10-ops-idempotency.test.ts` 已覆盖该调用点（6 tests）。

## 5. Outbox 原子一致性

合并脚本从买家证据中提取 4 个 Outbox ID，在隔离库只读查询：

```text
01M96AN4N8MSWD0DGQFSME5V5Y:SENT:0:-
01M96AN9KDWQ4SBN121WM5NCR9:SENT:0:-
01M96ANBPTXZ0BA7EXXZYBH8G9:SENT:0:-
01M96ANDS02CG1H01J7XQM7ZPM:SENT:0:-
```

全部 `SENT`，`attempts=0`，`last_error` 为空。

静态调用链断言：

- 两个真实 write path（buyer/merchant ticket）均调用 `claimIdempotency()`。
- claim 使用 `ON CONFLICT (scope, principal_id, tenant_key, operation, idempotency_key) DO NOTHING RETURNING id`。
- `claim → business → audit → outbox → COMMIT → postCommitFaultHook` 顺序正确。
- `PostCommit` hook 位于 COMMIT 之后，仅用于崩溃窗口验证，不改变事务原子性。
- 业务行从未由测试 SQL 写入。

## 6. 边界

- 默认 `OPS_PERSISTENCE_MODE=memory` 未改；本证据运行于隔离环境显式 `postgres` 模式。
- 未启用真实 Provider、真实资金、真实邮件或生产投递。
- Outbox 为 at-least-once；本轮验证的是 claim 与事件写入的原子性和无重复业务副作用，不宣称 consumer 严格 exactly-once。
- `COMMERCIAL_RELEASE: NOT_READY`。
