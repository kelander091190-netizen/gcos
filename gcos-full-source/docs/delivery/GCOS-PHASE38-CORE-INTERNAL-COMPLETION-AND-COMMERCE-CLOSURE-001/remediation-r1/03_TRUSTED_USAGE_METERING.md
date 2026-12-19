# 03 — 可信用量计量

## 结论

**USAGE_METERING：PASS（INTERNAL_SIMULATION 边界）**

商户公开用量接口不再接受计量事件。`eventId`、`metric`、`quantity`、`occurredAt` 全部由服务端根据成功业务事实派生。

## 改造点

1. 新增 `trusted-usage-metering.ts`
   - 固定动作集：`VIDEO_PUBLISH`、`POST_PUBLISH`、`FILE_STORED`
   - 固定动作 → metric 映射：
     - `VIDEO_PUBLISH → video_publish`
     - `POST_PUBLISH → post_publish`
     - `FILE_STORED → file_storage_mb`
   - `eventId = METER-<ACTION>-<sha256(tenantId, action, businessRef) 前 32 位>`，稳定且由服务端生成。
   - `quantity` 固定由服务端规则生成；`FILE_STORED` 使用服务端实际字节数换算 MB，不接受客户端 quantity。
   - `tenantId` 来自可信上下文，不接受商户请求字段。
2. `UsageService.recordBusinessAction()` 是唯一计量入口。`UsageService.record()` 保留为内部诊断入口，HTTP 商户路由不再暴露。
3. `usage.controller.ts` 移除 `POST /merchant/usage/events`，只保留只读 quota / bill 诊断。
4. `InMemoryUsageRepository` 与 `PostgresUsageRepository` 继续按 `(tenantId, eventId)` 去重；重复业务动作产生相同事件 ID，因此只计量一次。
5. `InternalSaasController` 提供平台守卫的 `POST /api/v1/internal/saas/usage/business-actions`，用于成功业务事实的可信模拟与 reserve/confirm/release 闭环验证。

## 一致性规则

- 业务动作失败：不调用 `recordBusinessAction()`，并释放预留额度。
- 业务动作成功：确认预留后写入一条可信用量事件。
- 重复业务引用：派生事件 ID 相同，仓储层幂等忽略。
- 跨租户：事件 ID 包含 tenantId；RLS 与仓储唯一键双重隔离。

## 验收证据

- `evidence/phase38-r1-e2e.log`
  - 13 成功业务动作计量一次：PASS
  - 14 失败业务动作计量零次并释放预留：PASS
  - 15 重复业务事件幂等：PASS
  - 18 跨租户隔离：PASS
- `evidence/pg16_integration.log`：FILE_STORED 依据服务端字节数写入 PG16，并在重连后读取到 2 MB 用量：PASS
- `evidence/rls_pg16.log`：gcos_app 角色无法读取或写入其他租户的 usage_event：PASS

## 边界说明

本轮未接入真实视频发布 / 帖子发布 / 文件上传总线；可信事实入口由 `PlatformGuard` 严格保护，并明确处于 `INTERNAL_SIMULATION`。这满足服务端派生计量与可信来源边界，但不等于已经接入真实业务事件流。
