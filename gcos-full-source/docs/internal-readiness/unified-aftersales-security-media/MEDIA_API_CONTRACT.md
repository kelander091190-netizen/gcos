# MEDIA API CONTRACT

状态：**契约草案；控制器/路由 NOT_IMPLEMENTED**

## 1. 通用约定

- 响应包：沿用 `ok(data, requestId)`（`@gcos/shared`）；错误经 `AllExceptionsFilter`/`apiError`；请求 ID 头沿用现有中间件。
- 认证：商户侧既有商户会话 + `BuyerCsrfGuard` 等价的 CSRF 保护；平台侧 `@RequirePlatform(bit)`。
- 分页：复用 `parseStrictQueryInt`（`apps/api/src/ops/dto/ops-task.dto.ts`），`limit` 默认 50、范围 1–200；`offset` 范围 0–100000；非法返回 400。
- 幂等：写接口可带 `Idempotency-Key` 头或 body `idempotencyKey`（≤64 字符），重放返回首次结果。
- 时间：ISO-8601 UTC；金额最小货币单位 `*_minor`；币种 ISO-4217。

## 2. 端点草案（商户端 `/merchant/media`，全部需会话且租户来自服务端）

| 方法/路径 | 用途 | 权限位（拟） | 关键 DTO |
| --- | --- | --- | --- |
| `GET /channels` | 渠道列表（含 Mock 标识） | `media:channel:read` | 严格分页 + `channelType` 过滤 |
| `POST /channels` | 新建 Mock/内部渠道 | `media:channel:write` | `displayName(1..120)`, `channelType IN ('MOCK','INTERNAL')`, `externalRef(≤200)`, `capabilities` |
| `POST /channels/:id/disable` | 禁用渠道 | `media:channel:write` | `reason` |
| `GET/POST /assets` | 资产台账 | `media:asset:read/write` | `assetType`, `title`, `fileObjectId`/`externalUrl`, `tags[]` |
| `GET/PATCH /assets/:id` | 资产详情/归档 | 同上 | 仅允许 `DRAFT→READY/ARCHIVED` |
| `GET/POST /campaigns` | 活动 | `media:campaign:read/write` | `name`, `objective`, `startsAt/endsAt`, `channelIds[]` |
| `POST /campaigns/:id/status` | 状态迁移 | `media:campaign:write` | 目标状态（服务端校验 DRAFT→ACTIVE/PAUSED/ENDED，ENDED 终态） |
| `POST /distributions` | 创建分发（DRAFT） | `media:distribution:write` | `assetId`, `channelId`, `campaignId?`, `scheduledAt?`, `idempotencyKey?` |
| `POST /distributions/:id/submit` | DRAFT→QUEUED | `media:distribution:write` | 状态机校验 |
| `POST /distributions/:id/cancel` | QUEUED/DRAFT→CANCELLED（PROCESSING 不可取消） | `media:distribution:write` | |
| `GET /distributions/:id` | 详情 + 事件时间线 + 来源标注 | `media:distribution:read` | |
| `GET /analytics/traffic` | 流量指标（按日期/渠道/分发） | `media:analytics:read` | 返回每项 `source` 与 `collectedAt` |
| `GET /growth/insights` | 增长建议（带 `dataSources`/`inputsDigest`） | `media:growth:read` | 只读计算/缓存 |
| `GET/POST /leads`、`GET/POST /audiences` | 线索/受众 | `media:lead:read/write` | 联系方式最小化 |
| `GET /attribution` | 归因结果（引用订单号/ID） | `media:attribution:read` | 返回 `model`,`confidence`,`orderId` |
| `GET /usage`、`GET /billing-briefs` | 用量/账单草稿 | `media:usage:read` | 引用订阅周期 |

## 3. 平台端 `/platform/media`（`PlatformGuard`）

| 方法/路径 | 用途 | 权限位（拟） |
| --- | --- | --- |
| `GET /overview` | 跨租户用量/渠道/分发健康快照（平台只读上下文） | `platform:media:read` |
| `GET /distributions` | 跨租户失败/死信排查 | `platform:media:read` |
| `POST /channels/:id/force-disable` | 风控禁用（写审计） | `platform:media:manage` |

## 4. 状态机（Distribution）

```
DRAFT ──submit──▶ QUEUED ──worker claim──▶ PROCESSING ──adapter ok──▶ PUBLISHED
  │                 │                         │
  └──cancel──▶ CANCELLED ◀──cancel────────────┘ (仅 DRAFT/QUEUED)
                    QUEUED/PROCESSING ──adapter fail──▶ FAILED ──retry──▶ QUEUED (attempts<max)
```
非法迁移返回 409 `MEDIA_STATE_CONFLICT`；跨租户/不存在统一 404/403 不泄露存在性。

## 5. OpenAPI 与前端契约

operationId 规范：`merchantMediaChannelList`、`merchantMediaDistributionCreate`、`platformMediaOverview` 等；`apps/web/src/lib/api-endpoints.ts` 增键同 operationId。当前均未实现。
