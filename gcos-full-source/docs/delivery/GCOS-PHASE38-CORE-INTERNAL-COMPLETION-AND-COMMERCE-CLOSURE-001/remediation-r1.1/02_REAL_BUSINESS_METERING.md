# 02 — 真实业务用量事件接线

## 1. 结论

**REAL_USAGE_METERING：PASS（在真实 PG16 业务事务路径上验证）**

R1 已具备“可信业务事实 → 用量事件”派生能力，但仍主要停留在内部模拟验证。R1.1 将该能力接入真实文件存储和媒体发布服务，并确保计量发生在真实持久化成功事务内。

## 2. 接线点

| 业务 | 预留点 | 成功确认/计量点 | 失败释放点 | 服务端 metric |
|---|---|---|---|---|
| 文件存储 | `FileService.createUploadIntent()` 插入 `file_object` 前 | `FileService.confirmUpload()` 文件记录成功更新为 `quarantined/pending` 后 | 安全阻断/确认失败路径 | `FILE_STORED` |
| 视频发布 | `MediaDistributionsService.queue()` 状态成功转为 `QUEUED` 后 | `DistributionWorker.finalize()` 收到 `SUCCEEDED` 后 | worker 失败或事务回滚 | `VIDEO_PUBLISH` |
| 帖子发布 | 同上，按 `content_type` 判定非视频 | 同上 | 同上 | `POST_PUBLISH` |

CMS 内存演示服务不是真实计量入口，本轮未把它当作业务闭环证据。

## 3. 服务端派生，不信任客户端

新增/使用的统一桥：

- `apps/api/src/unified/business-metering.bridge.ts`
- `apps/api/src/unified/db-quota-enforcement.service.ts`
- `apps/api/src/unified/database-quota.repository.ts`

关键规则：

- `metricOf(action)` 固定映射业务动作到 metric，不接受商户请求提供 metric。
- `eventId`、`metric`、`quantity`、`tenantId`、`occurredAt` 由服务端派生。
- `FILE_STORED` 数量由服务端观察到的实际字节数换算为 MB。
- `businessRef` 使用真实业务对象 ID，不是客户端自由文本。
- 同一成功事实通过稳定幂等键防止重复计量。
- 计量失败不吞掉：worker 路径抛错使事务回滚，后续 provider-idempotent 发布重试不会造成“业务成功但永久未计量”。

## 4. 文件存储路径

`apps/api/src/files/file.service.ts`：

- 构造器可选注入 `BusinessMeteringBridge`，未启用时 no-op，保持既有 memory 模式测试兼容。
- `createUploadIntent()` 在真实 `file_object` 插入前调用 `reserveInTx()`。
- `confirmUpload()` 在安全失败路径调用 `onBusinessFailureInTx()`。
- `confirmUpload()` 在文件记录成功更新后调用 `onBusinessSuccessInTx()`，同事务确认预留并写入 `usage_event`。
- 原 `FileQuotaService` 容量与滥用 gate 保留，未被替换。

`apps/api/src/files/file.module.ts` 通过 `forwardRef(() => UnifiedModule)` 解析桥依赖。

## 5. 媒体发布路径

`apps/api/src/media/media-distributions.service.ts`：

- `queue()` 在状态成功变为 `QUEUED` 后预留配额。
- action 由服务端 `mediaKindOf(asset.content_type)` 推导：
  - `video` → `VIDEO_PUBLISH`
  - 其他 → `POST_PUBLISH`

`apps/api/src/media/distribution.worker.ts`：

- `finalize()` 的 `SUCCEEDED` 分支是真实发布成功提交点。
- 在同一个 `withPlatformContext` 事务内调用 `meterAndConfirmOnClient()`。
- 该函数调用 `public.gcos_meter_and_confirm(...)`，使没有 `app.tenant_id` GUC 的 cross-tenant platform worker 也能以 SECURITY DEFINER 安全计量。
- metric 与 quantity 来自服务端 reservation，不来自 worker 输入。

`apps/api/src/media/media.module.ts` 通过 `forwardRef(() => UnifiedModule)` 解析桥依赖。

## 6. memory 模式兼容

`BusinessMeteringBridge.isEnabled()` 仅在以下条件全部满足时为 true：

- `SUBSCRIPTION_PERSISTENCE_MODE=postgres`
- PG Pool 可用
- Quota repository、DB quota repository 均可用

默认 memory 模式下桥 no-op，因此 R1 20 项 E2E 和既有单元测试不被破坏。这不是把模拟当真实；真实路径由 PG16 集成测试单独证明。

## 7. 相关证据

- `evidence/real_module_integration.log` / `evidence/real_module_integration_after_format.log`
- `evidence/phase38-r1-e2e-regression.log` / `evidence/phase38-r1-e2e-regression-after-format.log`
- `evidence/db_quota_concurrency.log` / `evidence/db_quota_concurrency_after_format.log`
