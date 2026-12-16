# MEDIA WORKER AND DISTRIBUTION REPORT

状态：**设计文档；Worker/分发处理 NOT_IMPLEMENTED**

## 1. 分发状态机（服务端权威）

| 当前 | 动作 | 目标 | 触发者 | 副作用（同一事务） |
| --- | --- | --- | --- | --- |
| DRAFT | submit | QUEUED | 商户 API | `media_distribution_event(SUBMIT)` + audit + outbox `media.distribution.queued` |
| DRAFT | cancel | CANCELLED | 商户 API | event + audit |
| QUEUED | cancel | CANCELLED | 商户 API | event + audit（若已被 Worker 领取则 409） |
| QUEUED | claim | PROCESSING | Worker（`FOR UPDATE SKIP LOCKED`） | 设置 `started_at`、`attempts+1`、event |
| PROCESSING | adapter ok | PUBLISHED | Worker | `external_post_id`、`finished_at`、event `PUBLISHED`、outbox 指标回传模拟 |
| PROCESSING | adapter fail（不可重试或超限） | FAILED | Worker | `last_error`、event `FAILED` |
| FAILED | retry（attempts<max） | QUEUED | 商户/平台 API | event `RETRY`，`attempts` 不清零但重试次数上限受控 |
| PUBLISHED / CANCELLED | — | 终态 | — | 任何迁移 409 |

约束：`PROCESSING` 不可直接取消；`PUBLISHED` 不可回退；`external_post_id` 仅在 PUBLISHED 写入。

## 2. Worker 设计

- 领取：单条 SQL `UPDATE ... WHERE id IN (SELECT id FROM media_distribution WHERE status='QUEUED' AND (scheduled_at IS NULL OR scheduled_at<=now()) ORDER BY scheduled_at NULLS FIRST, id FOR UPDATE SKIP LOCKED LIMIT $n) RETURNING *`；租约 `locked_by/locked_until`（建议新增列或独立 `media_distribution_lease` 表）。
- 幂等：`external_post_id` 或 `(distribution_id, attempt)` 唯一；Adapter 调用超时后重试由 `idempotency_key` 去重（Mock Adapter 本地幂等表）。
- 退避：`next_attempt_at = now() + min(60s * 2^(attempts-1), 1h)`；默认 `max_attempts=5`。
- 中断恢复：Worker 启动时回收 `PROCESSING AND locked_until < now()` 的任务为 QUEUED（记 event `LEASE_EXPIRED`），或标记 FAILED 需人工重试（按策略配置）。
- 渠道 Adapter：`MockChannelAdapter` 仅测试路径；真实渠道一律不接（BLOCKED_EXTERNAL：未获真实 OAuth/发布授权）。
- 监控：`GET /platform/media/overview` 提供 QUEUED 积压、PROCESSING 超时、FAILED/死信计数与最近错误 top-N（与 `ops_outbox` 快照同风格）。

## 3. 与既有 Ops Outbox 的关系

- Media 分发任务不直接复用 `ops_outbox_entry` 作为任务队列（outbox 用于通知/外部事件），而是自有 `media_distribution` 状态表 + lease，避免把业务状态混入通知 outbox。
- 通知类事件仍写 `ops_outbox_entry`（同事务），由现有/未来 Outbox Worker 处理。注意：`OPS_OUTBOX_WORKER_REPORT.md` 指出自动 Outbox Worker 尚未实现，Media 通知自动投递同样依赖该底座。

## 4. 测试计划（实施时必须）

- 状态机全合法/非法迁移表驱动测试；
- 并发领取（多 Worker 模拟）无重复处理；
- Adapter 超时/成功/失败/重试上限/退避时间断言；
- 租约超时回收与重启恢复；
- 幂等重放不产生第二个 `external_post_id`；
- 事务回滚不留 event/outbox/audit；
- 跨租户 Worker 不应处理他租户任务（平台 Worker 内部上下文隔离）。

## 5. 结论

设计完整；代码、迁移、Worker 进程、Mock Adapter 均未创建，状态 **NOT_IMPLEMENTED**。
