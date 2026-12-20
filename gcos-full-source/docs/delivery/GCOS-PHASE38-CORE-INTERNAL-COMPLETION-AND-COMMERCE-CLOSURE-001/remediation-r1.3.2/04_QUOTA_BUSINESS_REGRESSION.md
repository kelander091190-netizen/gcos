# 04 — 配额业务回归（商户 / 文件 / 媒体）

所有回归均在应用 0075 的 R1.3.2 PG16 测试库上执行，验证新增安全边界不破坏既有业务。

## 1. 商户配额确认/释放（15/15 PASS）

- 文件：`src/unified/phase38-r1-3-1-merchant-quota.integration.test.ts`
- 日志：`evidence/merchant_quota_r1_3_2.log`
- 覆盖：上传成功确认、失败释放、媒体发布成功确认、终止失败释放、重复确认/释放幂等、已确认/已释放状态冲突、无预留 fail closed、跨租户确认/释放拒绝、缺失租户上下文拒绝、gcos_app 无表 UPDATE、平台角色 confirm、gcos_app 无全局过期权限。
- 调整：3 处旧断言严格匹配 `QUOTA_TENANT_CONTEXT_MISMATCH`，在 0075 下错误码加强为 `QUOTA_TENANT_ASSERTION_INVALID`。已改为兼容两种码（`/QUOTA_TENANT_CONTEXT_MISMATCH|QUOTA_TENANT_ASSERTION_INVALID/`），保留拒绝与最终状态断言，不删除任何安全断言。

## 2. 文件计量（8/8 PASS）

- 文件：`src/unified/phase38-r1-2-file-metering.integration.test.ts`
- 日志：`evidence/file_metering_r1_3_2.log`
- 覆盖：intent 预留 + 确认上传恰好一次计量、HEAD 404 明确失败释放零用量、sha256 不匹配释放、缺失预留 fail closed、重复确认不双计量、重复失败确认幂等、违规文件拦截释放、签名 URL 失败释放且不泄漏内存配额。

## 3. 媒体计量（14/14 PASS）

- 文件：`src/unified/phase38-r1-2-media-metering.integration.test.ts`
- 日志：`evidence/media_metering_r1_3_2.log`
- 覆盖：完整 metric:businessRef 键匹配、视频/帖子发布成功确认并计量一次、重复业务成功幂等、重复 worker reconcile 幂等、缺失预留 fail closed、租户不匹配 fail closed、businessRef 不匹配 fail closed、异常预留状态处理、FAILED 释放、CANCELLED 幂等释放、UNKNOWN_RESULT/RETRY_WAIT 保留预留、CONFIRMED 不可释放、confirm 失败不计量。

## 4. 配额幂等与过期（6/6 PASS）

- 文件：`src/unified/phase38-r1-2-quota-idempotency.integration.test.ts`
- 日志：`evidence/quota_idempotency_r1_3_2.log`
- 覆盖：24 并发同键预留唯一、同键不同字段冲突、meter_and_confirm 完整键匹配与幂等、release_by_key 幂等、过期仅清理旧 RESERVED 且保留 CONFIRMED、租户隔离。

## 5. 结论

商户、文件、媒体、幂等四组业务回归在 0075 新安全边界下全部通过（15+8+14+6 = 43 项）。新增 assertion 要求只影响直接的 raw SQL 调用路径，真实业务路径通过 `withTenant()` 自动签发 assertion，业务语义未改变。
