# 02 — 媒体真实计量闭环

## 1. 根因

R1.1 的媒体 worker 计量入口把完整 `metric:businessRef` 键传给 `gcos_meter_and_confirm`，但 SQL 侧用 `idempotency_key LIKE '%:' || p_business_ref` 做后缀模糊匹配。入库键为 `video_publish:<id>` 或 `post_publish:<id>`，模糊模式变成 `%:video_publish:<id>`，因此真实 worker 路径必然返回 `RESERVATION_NOT_FOUND`。R1.1 测试传的是裸 businessRef，掩盖了该断链。

## 2. 修复

- `gcos_meter_and_confirm` 第二参数语义固定为完整 `p_idempotency_key`，SQL 使用 `idempotency_key = p_idempotency_key` 精确匹配。
- 从键解析 metric 与 businessRef，并校验 reservation 的 tenant、metric、businessRef、state 一致。
- 移除 `ORDER BY created_at DESC LIMIT 1`，改由 `UNIQUE(tenant_id, idempotency_key)` 保证单行命中。
- Bridge 除了检查外层 `ok`，还检查嵌套 `confirm.ok` 与 `confirm.code`，防止 usage 已插入但 reservation 未确认。
- 计量仍由服务端 reservation 派生 metric/quantity/eventId，worker 不传入可伪造计量字段。

## 3. 生命周期

- `SUCCEEDED`：在 finalize 的同一事务内调用真实 Bridge 计量并确认 reservation。
- 对账得到 `PUBLISHED`、人工判定 `PUBLISHED`：同样计量并确认，避免对账成功但漏计量。
- `FAILED` / `DEAD_LETTER`：同事务释放 reservation，不写 usage。
- `RETRY_WAIT` / `UNKNOWN_RESULT`：保留 reservation，不释放；继续走 provider 幂等查询与对账恢复。
- 计量失败：抛错使成功状态事务回滚，provider idempotency key 保持不变；后续 lease 回收与对账可重试，不会把外部已成功事实永久丢失。
- 重复 finalize、重复对账：依赖 fencing token、reservation 状态 CAS 与 usage 幂等键，不重复计量。

## 4. 用户取消

`MediaDistributionsService.cancel()` 在允许取消的状态下，于同一租户事务中调用 Bridge 释放 reservation。`UNKNOWN_RESULT` 与 `PUBLISHING` 仍按原规则禁止取消；已 CONFIRMED 的 reservation 不允许释放。

## 5. 证据

真实 Bridge 入口测试见 `evidence/media_metering_pg16.log`，覆盖视频/帖子成功、重复 finalize、重复对账、reservation 缺失、tenant 不匹配、状态异常、终态失败释放与取消释放。测试不得仅直接调用 SQL 函数代替 Bridge。
