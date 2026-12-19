# 04 — 真实 MediaDistributionWorker 端到端计量

测试文件：`apps/api/src/unified/phase38-r1-3-media-worker-e2e.integration.test.ts`

结果：`Tests 16 passed (16)`，见 `evidence/media_worker_e2e.log`。

## 1. 真实对象

- `MediaDistributionWorker`：真实 Worker，不是替身。
- `ChannelAdapterRegistry` + `MockChannelAdapter`：确定性外部平台，只有外部社交平台被隔离。
- `BusinessMeteringBridge`：真实计量桥。
- `DatabaseQuotaRepository(appPool, platformPool)`：真实 PG16 仓库。
- `DbQuotaEnforcementService`：真实配额执行服务。
- 平台角色使用 `gcos_platform_app`；业务租户路径使用 `gcos_app`。

## 2. 覆盖项

| # | 场景 | 关键断言 |
|---|---|---|
| 01 | 视频成功 | reserve → publish → confirm，1 条 VIDEO_PUBLISH |
| 02 | 文本成功 | 1 条 POST_PUBLISH，0 条 VIDEO_PUBLISH |
| 03 | 已完成行 | 不重复 claim、不重复计量 |
| 04 | 可重试失败 | RETRY_WAIT，reservation 保留 |
| 05 | 终态失败 | DEAD_LETTER，reservation RELEASED |
| 06 | provider timeout | UNKNOWN_RESULT，reservation 保留 |
| 07 | 对账发现已发布 | RECONCILED，确认一次，只计量一次 |
| 08 | 对账仍未知 | 状态 UNKNOWN_RESULT，不释放、不计量 |
| 09 | 人工 PUBLISHED | 通过真实 Bridge 确认并计量 |
| 10 | 人工 FAILED | 通过真实 Bridge 释放 |
| 11 | 租户隔离 | 另一租户不能 claim |
| 12 | 双 Worker 竞争 | 只有一个成功，只有一条 usage |
| 13 | provider 幂等键 | 重试稳定 |
| 14 | 陈旧 RETRY_WAIT | 不受平台过期清理 |
| 15 | 已确认预留 | 过期 sweep 不破坏 |
| 16 | 缺 reservation | fail-closed，不提交 SUCCEEDED |

第 16 项日志中的 `Meter-and-confirm failed: RESERVATION_NOT_FOUND` 是预期告警，证明 fail-closed 生效。

## 3. 夹具修正记录

- `media_asset_version` 原先误把 `tenant_id` / `merchant_id` 绑定为 assetId，导致 0063 文件守卫抛 `MEDIA_ASSET_VERSION_FILE_MISSING`；已改为传入租户 `T`。
- 对账用例原先只写数据库状态，未在 provider 侧登记幂等键，Mock 查询必然 `NOT_FOUND`；已通过真实 `publishReliable()` 预置 published / indeterminate 状态。未改生产代码。
- `beforeEach` 重置 Mock provider 状态，避免用例间串扰。

## 4. 结论

真实 Worker、真实 Bridge、真实 PG16 的成功计量、失败释放、未知恢复、对账幂等、并发与租户隔离均通过。未使用内存实现替代数据库或计量桥。
