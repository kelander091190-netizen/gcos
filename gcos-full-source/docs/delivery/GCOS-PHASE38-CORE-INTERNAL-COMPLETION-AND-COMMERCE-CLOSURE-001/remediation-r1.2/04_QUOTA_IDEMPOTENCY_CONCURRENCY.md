# 04 — 数据库配额同幂等键并发

## 1. 原缺陷

`gcos_quota_reserve` 的幂等检查位于 `pg_advisory_xact_lock` 之前。两个并发事务都可能看不到已有记录；锁内只重新读取用量与 RESERVED 预留，没有再次检查幂等键。后到事务 INSERT 触发 `UNIQUE(tenant_id, idempotency_key)`，把 23505 抛给业务，而不是幂等返回同一 reservation。

## 2. 修复契约

- 先取 `pg_advisory_xact_lock(hashtextextended(tenant|metric|period))`。
- 锁内再次精确检查 `tenant_id + idempotency_key`。
- 命中已有记录时校验 tenant、metric、business_ref、billing_period、quantity、quota_limit；字段不一致返回 `IDEMPOTENCY_CONFLICT`。
- INSERT 捕获 `unique_violation` 后安全重读并再次校验；冲突不视为正常成功，字段不一致返回 `IDEMPOTENCY_CONFLICT`。
- 同键 RESERVED 重放返回 `allowed=true`、`replayed=true` 和同一个 reservation_id。
- 不同 tenant、metric、billing period 使用不同 advisory lock key，互不污染。

## 3. 并发验证

`evidence/quota_idempotency_pg16.log` 使用两个独立 Pool 与至少 20 个并发请求争抢同一个幂等键，断言：

- 没有未处理的 23505 异常。
- 数据库只有一个 reservation 行。
- 所有成功响应返回相同 reservation_id。
- usage 最多一条。
- 同键不同业务字段返回 `IDEMPOTENCY_CONFLICT`，不静默复用旧决策。

## 4. 边界

`confirmAndMeterOn()` 的动作映射已改为从 reservation.metric 派生，修正 POST_PUBLISH 被错映射为 VIDEO_PUBLISH 的潜伏缺陷。该路径此前无生产调用点，本轮清理后不会产生新行为分支。
