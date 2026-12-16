# GCOS Media 原生后端模块 — API 契约

- 基础前缀：`/api/v1`（`config.prefix`）+ 控制器 `@Controller('media')` → **`/api/v1/media/...`**
- 控制器：`apps/api/src/media/media.controller.ts`；DTO：`apps/api/src/media/media.dto.ts`；错误：`apps/api/src/media/media.errors.ts`
- 认证：全部端点（含只读）要求有效会话（类级 `SessionGuard`）。`tenantId / userId` 仅取自 `req.auth`。

## 1. 通用契约

### 1.1 响应包装
- 成功：`ok(data, requestId)` → 信封 `{ ok: true, data, request_id }`（`@gcos/shared` 的 `ok()` 实现）。每个响应都携带 `request_id`（来自 `RequestIdMiddleware` 的 `req.requestId`；缺失时为 `'unknown'`）。
- 缓存：`MediaNoStoreInterceptor`（类级 `@UseInterceptors`）为所有 Media 响应设置 `Cache-Control: no-store`（读与写一致）。
- 错误：`mediaHttpException()` 将 `MediaDomainError` 转为 `HttpException`，消息体为 JSON 字符串：

```json
{ "error": { "code": "MEDIA_SCAN_NOT_CLEAN", "message": "...", "request_id": "...", "retryable": false, "details": { "scan_status": "INFECTED" } } }
```

  全局 `AllExceptionsFilter` 解析该 JSON 并保留 `error.code` / `error.message`；未识别异常一律 500 `INTERNAL_ERROR`（`message: "Internal server error"`，不泄露 SQL/堆栈）。`details` 仅在存在时出现。

### 1.2 校验与输入约定
- 全局 `ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true })`：任何未在 DTO 声明的字段（如 `tenant_id`、`merchant_id`、`status`、`attempt_count`）→ 400。
- 路径 `:id` 必须为 26 位 Crockford base32 ULID（`^[0-9A-HJKMNP-TV-Z]{26}$`），否则 400 `MEDIA_INVALID_INPUT`。
- 路径 `:orderNo` 必须匹配 `^GC-[0-9]{8}-[A-Z0-9]{8}$`（权威 `customer_order.order_no` 形状），否则 400。
- 分页：`page`（默认 1，≥1）、`page_size`（默认 20，1..100）；列表响应 `data = { items, pagination: { page, page_size, total, has_more } }`。
- 时间：`schedule_at / starts_at / ends_at` 为 ISO-8601；`day` 为 `YYYY-MM-DD`（UTC 日历日，服务层用 `parseUtcDayKey` 再做真实日历校验，非法日期如 `2026-02-30` → 400）。
- 幂等键：`Idempotency-Key` 请求头或 body `idempotency_key`，8..128 位 `[A-Za-z0-9._:-]`；两者同时提供时必须一致，否则 `MEDIA_INVALID_INPUT`。
- 跨租户 id：在 RLS 下不可见 → **404 `MEDIA_NOT_FOUND`**（不区分“不存在”与“属于他租户”）。

### 1.3 错误码表

| HTTP | code | 触发场景 |
| --- | --- | --- |
| 400 | `MEDIA_INVALID_INPUT` | DTO/路径参数校验失败、幂等键不一致、非法状态迁移参数、引用资源不存在（FK 23503/CHECK 23514 翻译） |
| 404 | `MEDIA_NOT_FOUND` | 资源不存在或属于其他租户 |
| 409 | `MEDIA_CONFLICT` | 唯一冲突（同 provider 下外部账号重复、tracking slug 冲突重试耗尽等） |
| 409 | `MEDIA_STATE_CONFLICT` | 非法状态迁移（如取消 PROCESSING 分发、暂停非 CONNECTED 渠道、对终态洞察操作） |
| 409 | `MEDIA_IDEMPOTENCY_CONFLICT` | 同一幂等键被用于不同的分发请求（指纹不一致） |
| 409 | `MEDIA_MERCHANT_BINDING_REQUIRED` | 租户没有 `ACTIVE` 的 `merchant_entity_binding`，写操作无法确定权威 `merchant_id` |
| 422 | `MEDIA_SCAN_NOT_CLEAN` | 当前资产版本 `scan_status != CLEAN` 时入队发布（`details.scan_status`） |
| 422 | `MEDIA_CHANNEL_UNAVAILABLE` | 渠道未 `CONNECTED`、不满足能力、文案超长、provider 无适配器等 |
| 422 | `MEDIA_FILE_NOT_READY` | 导入/新版本引用的 `file_object` 处于 failed 状态 |
| 422 | `MEDIA_ORDER_NOT_ATTRIBUTABLE` | 订单非 `paid`（`pending_payment / cancelled / payment_failed`） |
| 403 | `MEDIA_FORBIDDEN` | 缺少 `req.auth` 等；RBAC 拒绝由 `MerchantRoleGuard` 按其原有契约返回 |
| 429/`MEDIA_RATE_LIMITED` | `MEDIA_RATE_LIMITED` | 错误词汇表保留项；当前版本未在任何端点主动抛出（无速率限制器） |
| 500 | `INTERNAL_ERROR` | 未预期异常（不透明） |

### 1.4 权限（复用冻结的 `MerchantPermission` 矩阵）

| 权限 | 端点 |
| --- | --- |
| 仅需登录（READ 隐含） | 所有 `GET` 端点 |
| `CREATE` | `POST channels`、`POST assets/import`、`POST distributions`、`POST distributions/batch`、`POST leads`、`POST leads/:id/notes`、`POST leads/:id/activity`、`POST campaigns`、`POST tracking-links`、`POST attribution/ingest` |
| `UPDATE` | 除下列外的 `POST/PATCH`：渠道 `health-check/pause/resume/disconnect`、`PATCH assets/:id`、`archive`、`assets/:id/versions`、`distributions/:id/retry|cancel`、`analytics/refresh`、`growth/insights/recompute` 与 `:id/acknowledge|action|dismiss`、`PATCH leads/:id`、`PATCH campaigns/:id`、`POST campaigns/:id/status`、`POST attribution/orders/:orderNo/compute` |
| `DELETE` | `DELETE assets/:id` |
| `REVIEW` | `POST assets/:id/review` |
| `PUBLISH` + `@MerchantOwnerOnly()` | `POST distributions/dispatch` |

所有写路由均为 `@UseGuards(MerchantRoleGuard)` + `@RequireMerchantPermission(...)`。财务等只读角色仍可访问全部 `GET`。

---

## 2. 端点清单

> 下表“data”列描述 `ok(data, requestId)` 中 `data` 的形态；实体字段以 `media.*` 行到 camel→snake 映射（`mapX` 函数）为准。写操作的 `merchant_id` 由服务端解析，不接受客户端传入。

### 2.1 首页与用量

| 方法 | 路径 | 权限 | 请求 | data | 说明 |
| --- | --- | --- | --- | --- | --- |
| GET | `/home/overview` | 登录 | — | `{ overview: {...} }` | 真实 DB 计数驱动的总览：渠道统计（total/connected/attention）、资产统计（含 pending_scan / scan_blocked）、分发统计与成功率、线索、开放洞察数、流量与归因摘要、待办列表（`buildTodos`）、趋势；不含任何编造数字 |
| GET | `/usage` | 登录 | — | `{ usage: { assets, asset_versions, distributions_month, leads, channel_accounts, campaigns, limits: null } }` | 真实行数；无配额表，`limits` 恒为 `null` |

### 2.2 渠道 `channels`

| 方法 | 路径 | 权限 | 请求 DTO | data | 主要错误 |
| --- | --- | --- | --- | --- | --- |
| GET | `/channels/providers` | 登录 | — | `{ items: [{ provider_code, display_name, capabilities, enabled, auth_mode: 'MOCK', adapter: 'mock'\|null }] }` | — |
| GET | `/channels` | 登录 | `ListChannelsQueryDto`（`status`, `provider_code`, `attention_only`, `q`, 分页） | `{ items, pagination }` | 400 |
| POST | `/channels` | CREATE | `BindChannelDto`（`provider_code`, `external_account_ref`, `display_name`, `granted_scopes?`） | 渠道账户对象 | 400、404（provider 不存在）、409 `MEDIA_CONFLICT`（重复外部账号）、409 `MEDIA_MERCHANT_BINDING_REQUIRED`、422 `MEDIA_CHANNEL_UNAVAILABLE`（provider 未启用/无适配器） |
| GET | `/channels/:id` | 登录 | — | 渠道账户对象 | 400、404 |
| POST | `/channels/:id/health-check` | UPDATE | — | 渠道账户对象（含 `last_health_at/status`） | 400、404 |
| POST | `/channels/:id/pause` | UPDATE | — | 渠道账户对象 | 仅 `CONNECTED → PAUSED`；`PAUSED` 重复调用为幂等 no-op；其余状态 409 `MEDIA_STATE_CONFLICT` |
| POST | `/channels/:id/resume` | UPDATE | — | 渠道账户对象 | 仅 `PAUSED → CONNECTED`；`CONNECTED` 重复调用为幂等 no-op；其余状态 409 |
| POST | `/channels/:id/disconnect` | UPDATE | — | 渠道账户对象 | 经适配器置 `DISCONNECTED`（清除 token 过期时间）；已 `DISCONNECTED` 重复调用为幂等 no-op；不删除记录 |

- 绑定只允许 `auth_mode = 'MOCK'`：`MockChannelAdapter.connect` 根据 `external_account_ref` 前缀（`mock-expired* → AUTH_EXPIRED`、`mock-noscope* → INSUFFICIENT_SCOPE`、`mock-paused* → PAUSED`、`mock-disconnected* → DISCONNECTED`、`mock-error* → ERROR`，其他 → `CONNECTED`）给出初始状态。
- “需要关注”的状态集合：`AUTH_EXPIRED, INSUFFICIENT_SCOPE, ERROR`（`PAUSED` 与 `DISCONNECTED` 不计入）。

### 2.3 资产 `assets`

| 方法 | 路径 | 权限 | 请求 DTO | data | 主要错误 |
| --- | --- | --- | --- | --- | --- |
| GET | `/assets` | 登录 | `ListAssetsQueryDto`（`status`, `review_status`, `tag`, `q`, 分页） | `{ items, pagination }` | 默认排除 `DELETED`（除非显式按状态查询） |
| POST | `/assets/import` | CREATE | `ImportAssetDto`（`title`, `description?`, `category?`, `tags?`, `source_type?`, `file_id?` 或 `file_name/content_type/size_bytes/sha256?`） | 资产对象 | 400、422 `MEDIA_FILE_NOT_READY`（`file_object` 失败态）。`file_id` 存在时以 `file_object` 元数据与扫描映射为准；否则采用 DTO 元数据并 `scan_status = PENDING_SCAN`；当前版本 `CLEAN` 才 `ACTIVE`，否则 `DRAFT` |
| GET | `/assets/:id` | 登录 | — | 资产对象 + `versions: [...]` | 400、404 |
| PATCH | `/assets/:id` | UPDATE | `UpdateAssetDto`（`title?`, `description?`, `category?`, `tags?`, `review_status?`；显式 `null` 清空可空字段） | 资产对象 | 400、404、409（已删除/归档不可改） |
| POST | `/assets/:id/archive` | UPDATE | — | 资产对象（`ARCHIVED`） | 活跃分发存在 → 409 |
| DELETE | `/assets/:id` | DELETE | — | `{ id, deleted: true, deleted_at }` | 软删（`deleted_at`）；活跃分发存在 → 409 |
| POST | `/assets/:id/versions` | UPDATE | `CreateAssetVersionDto`（`file_id?` 或文件元数据, `sha256?`） | 资产对象（含新版本；`current_version` 递增） | 400、404、409、422 `MEDIA_FILE_NOT_READY` |
| POST | `/assets/:id/review` | REVIEW | `ReviewAssetDto`（`review_status ∈ APPROVED/REJECTED/PENDING`，`note?` 仅审核记录不入库为字段） | 资产对象 | 400、404、409 |

### 2.4 分发 `distributions`

| 方法 | 路径 | 权限 | 请求 DTO | data | 主要错误 |
| --- | --- | --- | --- | --- | --- |
| POST | `/distributions` | CREATE | `CreateDistributionDto`（`asset_id`, `channel_account_id`, `caption?`, `campaign_id?`, `schedule_at?`, `max_attempts?` 1..10, `idempotency_key?`） | `{ distribution, idempotent_replay }`；新建 **201**，幂等重放 **200** | 400（含幂等键不一致）、404（资产/渠道/活动不存在或他租户）、409 `MEDIA_IDEMPOTENCY_CONFLICT`、409 `MEDIA_MERCHANT_BINDING_REQUIRED`、422 `MEDIA_SCAN_NOT_CLEAN` / `MEDIA_CHANNEL_UNAVAILABLE`（非 CONNECTED、能力不匹配、文案过长、不可定时却给了 `schedule_at`） |
| POST | `/distributions/batch` | CREATE | `BatchDistributionsDto`（`items: CreateDistributionDto[]`，1..50） | `{ results, created, replayed, failed, total }`；HTTP **200** | 顶层 400；逐项结果含 `created / replayed / error`，不因单项失败回滚其他项 |
| POST | `/distributions/dispatch` | PUBLISH + OwnerOnly | `DispatchDistributionsDto`（`limit?` 1..50） | `{ dispatch: { claimed, succeeded, failed, retry_wait, dead_letter, skipped, errored } }` | **只返回聚合计数**，绝不暴露其他租户的 id；内部调用 `worker.runOnce(new Date(), { limit })` |
| GET | `/distributions` | 登录 | `ListDistributionsQueryDto`（`status`, `asset_id`, `channel_account_id`, `campaign_id`, 分页） | `{ items, pagination }` | 400 |
| GET | `/distributions/:id` | 登录 | — | 分发对象 + `attempts: [...]`（按尝试时间排序） | 400、404 |
| POST | `/distributions/:id/retry` | UPDATE | — | 分发对象（`QUEUED`，新 `request_id`，`attempt_count` 单调不重置） | 仅 `FAILED / DEAD_LETTER / CANCELLED` 可重试，其余 409 `MEDIA_STATE_CONFLICT`；404 |
| POST | `/distributions/:id/cancel` | UPDATE | — | 分发对象（`CANCELLED`） | 仅 `DRAFT / QUEUED / RETRY_WAIT` 可取消；`PROCESSING` 及其他 → 409 |

幂等语义（`POST /distributions`）：
- 键优先级：`Idempotency-Key` 头 > body `idempotency_key` > 服务端生成（`newUlid()`）；头与 body 同时存在且不一致 → 400；形状非法 → 400。
- 同键同指纹（资产、渠道、文案、活动、`schedule_at`、`max_attempts` 一致）→ 返回原记录，HTTP 200，`idempotent_replay: true`；同键不同指纹 → 409 `MEDIA_IDEMPOTENCY_CONFLICT`。
- 并发竞态由 `UNIQUE (tenant_id, idempotency_key)` + `ON CONFLICT DO NOTHING` 兜底：插入未命中时重新读取已存在行并按指纹判定重放或冲突。
- 指纹比较在读取既有分发时完成；重放不会重复入队、不会重置 `attempt_count`。

### 2.5 分析 `analytics`

| 方法 | 路径 | 权限 | 查询/请求 | data | 说明 |
| --- | --- | --- | --- | --- | --- |
| GET | `/analytics/overview` | 登录 | `AnalyticsOverviewQueryDto`：`days ∈ {7,14,30}`（默认 14）、`channel_account_id?`（ULID）、`asset_id?`（ULID） | `{ window:{days,from,to,timezone:'UTC'}, totals:{impressions,clicks,visits,leads,orders,revenue_minor,currency}, rates:{ctr,visit_rate,lead_rate,conversion_rate}, by_source, daily, distributions:{total,succeeded,failed,cancelled,in_flight,success_rate,failure_rate}, attribution_model:'LAST_TOUCH' }` | 流量按真实 `source_type` 分组（`by_source`）；成功率只以终态（succeeded+failed）为分母；订单/营收只读 `LAST_TOUCH` 归因（`PRIMARY_ATTRIBUTION_MODEL`）；`daily` 为按 UTC 日补零的日级合计（`source_type: 'ALL'` 哨兵） |
| GET | `/analytics/channels` | 登录 | `AnalyticsRangeQueryDto`（`days ∈ {7,14,30}`，默认 14） | `{ window, attribution_model, items: [...] }` | 按渠道账户的表现列表：流量 + 线索 + LAST_TOUCH 归因订单；分母为 0 时比率返回 0（绝不 NaN） |
| GET | `/analytics/content` | 登录 | 同上 | `{ window, attribution_model, items: [...] }` | 按资产的表现列表：流量 + LAST_TOUCH 订单/营收 + 分发计数 + 当前版本扫描状态 |
| GET | `/analytics/quality` | 登录 | 同上 | `{ window, attribution_model, distributions:{...}, attempts, error_codes, sources }` | 分发质量：状态计数 + `success_rate` / `failure_rate`（终态口径）、失败错误码分布、来源分布；`failed` 已包含 `DEAD_LETTER`，`cancelled / in_flight` 不入分母 |
| GET | `/analytics/anomalies` | 登录 | 同上 | `{ window, method:{metric,baseline,threshold:0.5,rule,caveat}, items:[{day,visits,prior_mean,ratio,window_days,threshold,severity}] }` | 简单统计异常：某日 visits 严格低于前 3 天均值的 50%（`< 0.5×`；恰好 50% 不报；基线为 0 不报）；严重度 `≤0.25 HIGH / ≤0.4 MEDIUM / 其余 LOW` |
| POST | `/analytics/refresh` | UPDATE | `RefreshAnalyticsDto`：`day?`（`YYYY-MM-DD`）或 `days?`（1..90，默认 30） | `{ refreshed_days, from, to, rows_upserted, refreshed_at }` | 幂等 upsert：按真实事件/线索/LAST_TOUCH 归因重算并覆盖当日桶；`day` 语义非法（如 `2026-02-30`）→ 400 |

### 2.6 增长洞察 `growth`

| 方法 | 路径 | 权限 | 请求 | data | 主要错误 |
| --- | --- | --- | --- | --- | --- |
| GET | `/growth/insights` | 登录 | `ListInsightsQueryDto`（`status?`, `severity?`, `insight_type?`, `rule_code?`, 分页） | `{ items, pagination }` | 400 |
| POST | `/growth/insights/recompute` | UPDATE | — | `{ evaluated_at, rules: growthRuleCatalog(), findings, created, ... }` | 规则为确定性纯函数；live（OPEN/ACKNOWLEDGED）洞察按 `(rule_code, entity_type, entity_id)` 原地更新（部分唯一索引 + `ON CONFLICT ... WHERE status IN ('OPEN','ACKNOWLEDGED') DO UPDATE`），不重复创建 |
| POST | `/growth/insights/:id/acknowledge` | UPDATE | — | 洞察对象（`ACKNOWLEDGED`） | 仅 `OPEN` 可确认，否则 409 `MEDIA_STATE_CONFLICT`；404 |
| POST | `/growth/insights/:id/action` | UPDATE | `InsightActionDto`（`note` 必填非空，长度受限） | 洞察对象（`ACTIONED` + `action_note`） | 仅 `OPEN/ACKNOWLEDGED` 可操作，否则 409；404；400 |
| POST | `/growth/insights/:id/dismiss` | UPDATE | `InsightDismissDto`（`note?`） | 洞察对象（`DISMISSED`） | 仅 `OPEN/ACKNOWLEDGED` 可忽略，否则 409；404 |

规则（`media-growth.rules.ts`，`GROWTH_RULE_VERSION = 'v1'`）：

| rule_code | insight_type | 阈值（`GROWTH_THRESHOLDS`） | 判定 |
| --- | --- | --- | --- |
| `LOW_CTR` | PERFORMANCE | `min_impressions=100, ctr_below=0.01` | `impressions ≥ 100` 且 `clicks/impressions < 0.01`（严格小于） |
| `HIGH_PERFORMING_ASSET` | CONTENT | `min_clicks=20, multiplier_of_median=2` | 点击最高资产（并列取 id 最小）`clicks ≥ 20` 且 `clicks ≥ 2 × median(有点击资产的 clicks)`；中位数包含该资产本身 |
| `CHANNEL_UNDERPERFORMING` | CHANNEL | `min_visits=50, max_orders=0` | 每渠道 `visits ≥ 50` 且 `orders ≤ 0`（订单为 LAST_TOUCH 归因） |
| `TRAFFIC_DROP` | TRAFFIC | `window_days=3, ratio_below=0.5` | 至少 6 个日点；最近 3 天 visits 之和 / 前 3 天之和 `< 0.5`，且前半段 > 0 |
| `FAILURE_RATE_HIGH` | RELIABILITY | `window_days=7, min_distributions=5, rate_above=0.3` | 近 7 天创建的分发 `total ≥ 5` 且 `(failed+dead_letter)/total > 0.3` |

每个 finding 都携带 `rule_code, rule_version, insight_type, severity, entity_type, entity_id, title, summary, evidence{rule, formula, window, ...输入值, 阈值}, metric_snapshot`，可追溯到产生它的数字。

### 2.7 线索 `leads`

| 方法 | 路径 | 权限 | 请求 | data | 主要错误 |
| --- | --- | --- | --- | --- | --- |
| GET | `/leads` | 登录 | `ListLeadsQueryDto`（`status?`, `consent_status?`, `q?`（仅匹配 `display_name`）, 分页） | `{ items, pagination }`；**所有项联系方式始终脱敏**，并带 `contact_masked: true` | 400 |
| POST | `/leads` | CREATE | `CreateLeadDto`（`display_name?`, `contact_email?`, `contact_phone?`, `consent_status`, `consent_source?`, `source_*?`, `converted_order_no?`） | 线索对象（**详情口径**：CONSENTED 返回完整联系方式） | 400（`CONSENTED` 无任何联系方式；非 `CONSENTED` 无 `display_name`；来源 id 非本租户或不存在） |
| GET | `/leads/:id` | 登录 | — | 线索对象 + `activities`（最近 ≤ 200 条）；仅 `consent_status = CONSENTED` 返回完整联系方式，其余脱敏 | 400、404 |
| PATCH | `/leads/:id` | UPDATE | `UpdateLeadDto`（`display_name?`, `contact_email?`, `contact_phone?`, `consent_status?`, `status?`, `assigned_to?`, `converted_order_no?`；至少一个字段） | 线索对象（详情口径） | 400（空 body / 非法状态迁移 / 未同意却写联系方式）、404、409 `MEDIA_STATE_CONFLICT`（状态迁移不允许或终态）、409 `MEDIA_MERCHANT_BINDING_REQUIRED` |
| POST | `/leads/:id/notes` | CREATE | `AddLeadNoteDto`（`note` 非空） | `{ activity, lead }` | 400、404 |
| POST | `/leads/:id/activity` | CREATE | `AddLeadActivityDto`（`activity_type ∈ NOTE/CONTACT/ASSIGNMENT/CONVERSION`, `note?`） | `{ activity, lead }` | `CONVERSION` 会把线索置为 `CONVERTED` 并记录活动；`STATUS_CHANGE` 不允许手动写入（400）；非法迁移 409；404 |

线索 PII 规则：
- 持久化门：仅 `consent_status = 'CONSENTED'` 才写 `contact_email`（trim + 小写）/`contact_phone`/`consent_source`/`consent_at`；`UNKNOWN` / `WITHDRAWN` 时这些列一律 `NULL`（且 DB CHECK `media_lead_consent_contact_chk` 再次强制）。
- 展示门：列表永远脱敏（`maskEmail`: `a***@example.com`；`maskPhone`: 保留前 3 后 4 位）；详情仅 `CONSENTED` 返回完整值（冻结权限矩阵没有单独的 `lead:contact:read`，故以同意状态为门）。
- `retention_until`：默认 `NULL`；仅当部署设置 `MEDIA_LEAD_RETENTION_DAYS`（1..3650 整数）时 = `first_seen_at + N 天` 的 UTC 日期。

### 2.8 活动与追踪链接 `campaigns` / `tracking-links`

| 方法 | 路径 | 权限 | 请求 | data | 主要错误 |
| --- | --- | --- | --- | --- | --- |
| GET | `/campaigns` | 登录 | `ListCampaignsQueryDto`（`status?`, `q?`, 分页） | `{ items, pagination }` | 400 |
| POST | `/campaigns` | CREATE | `CreateCampaignDto`（`name`, `objective?`, `starts_at?`, `ends_at?`；`ends_at > starts_at`） | 活动对象（`DRAFT`） | 400（日期非法） |
| GET | `/campaigns/:id` | 登录 | — | 活动对象 | 400、404 |
| PATCH | `/campaigns/:id` | UPDATE | `UpdateCampaignDto`（`name?`, `objective?`, `starts_at?`, `ends_at?`） | 活动对象 | 400、404、409（`ENDED` 不可改/日期约束） |
| POST | `/campaigns/:id/status` | UPDATE | `CampaignStatusDto`（`status`） | 活动对象 | 400、404、409 `MEDIA_STATE_CONFLICT`（非法迁移）；同状态为幂等 no-op |
| GET | `/campaigns/:id/performance` | 登录 | — | `{ campaign, performance: { traffic: { impressions, clicks, visits, ... }, leads, attribution(LAST_TOUCH), tracking_links, distributions, ... } }` | 400、404 |
| GET | `/tracking-links` | 登录 | `ListTrackingLinksQueryDto`（`campaign_id?`, `channel_account_id?`, `asset_id?`, 分页） | `{ items, pagination }`；每项附 `tracking_url = '/t/<slug>'` | 400 |
| POST | `/tracking-links` | CREATE | `CreateTrackingLinkDto`（`destination_path`, `campaign_id?`, `channel_account_id?`, `asset_id?`, `utm_*?`, `slug?`（可选自定义 10 位 `[0-9a-z]`）） | 追踪链接对象（含 `tracking_url`） | 400（路径必须以 `/` 开头，禁止 `//`、`..`、scheme）、404（活动/渠道/资产不在本租户）、409 `MEDIA_CONFLICT`（slug 冲突重试 6 次仍失败） |

活动状态机：`DRAFT → ACTIVE | ENDED`；`ACTIVE → PAUSED | ENDED`；`PAUSED → ACTIVE | ENDED`；`ENDED` 仅同状态 no-op，其余 409。

### 2.9 归因 `attribution`

| 方法 | 路径 | 权限 | 请求 | data | 主要错误 |
| --- | --- | --- | --- | --- | --- |
| POST | `/attribution/ingest` | CREATE | `IngestAttributionDto`（`slug`, `event_type ∈ IMPRESSION/CLICK/VISIT`, `visitor_ref?`, `occurred_at?`, `touch_type? ∈ CLICK/VISIT`） | `{ traffic_event: { id, event_type, source_type: 'INTERNAL', channel_account_id, asset_id, campaign_id, tracking_link_id, ... }, touch?: {...} }` | 400、404（slug 不存在或他租户）；`CLICK/VISIT` 事件同时写入 `media_attribution_touch`（`is_first_touch` 由租户内是否已有该访客 touch 决定）；`IMPRESSION` 仅写流量事件 |
| GET | `/attribution/orders` | 登录 | `ListAttributionOrdersQueryDto`（`model?`, `order_no?`, 分页） | `{ items, pagination }` | 400；仅返回 `media_order_attribution` 中本租户记录 |
| POST | `/attribution/orders/:orderNo/compute` | UPDATE | `ComputeOrderAttributionDto`（`visitor_ref?`） | `{ order_no, order: { id, order_no, status, amount_minor, currency, paid_at }, visitor_ref, touch_count, models: [{ ...归因行, shares }], conversion: { leads_converted } }` | 400（orderNo 形状）、404（本租户 `customer_order` 中无此订单）、422 `MEDIA_ORDER_NOT_ATTRIBUTABLE`（非 `paid`）、422（无可用触点且未提供 `visitor_ref`，或访客无任何 touch）、409 `MEDIA_MERCHANT_BINDING_REQUIRED` |
| GET | `/attribution/orders/:orderNo` | 登录 | — | 归因结果（含各模型 `shares` 与相关 touches） | 400、404（无归因记录） |

归因计算规则（`media-attribution.models.ts`）：
- 触点按 `(occurred_at ASC, id ASC)` 排序（时间相同按 id 决定，结果确定）。
- 金额只来自权威订单 `customer_order.amount_minor`（BIGINT 最小货币单位，整数）；客户端不能提供金额。
- `FIRST_TOUCH`：100% 记给最早触点；`LAST_TOUCH`：100% 记给最后触点；`LINEAR`：均分，`floor(total/n)`，余数（`total - floor×n`）全部给**最后一个触点**（例：100/3 → 33,33,34；10/4 → 2,2,2,4；1/3 → 0,0,1）。
- 三模型都写 `media_order_attribution`（`ON CONFLICT (tenant_id, order_no, model) DO UPDATE`，可重复计算）；每个模型 `shares` 之和严格等于 `attributed_revenue_minor` = 权威金额。
- 报表、日汇总、渠道/内容/活动表现与 `CHANNEL_UNDERPERFORMING` 规则只读 `LAST_TOUCH`（`PRIMARY_ATTRIBUTION_MODEL`），避免同一订单三倍计数。
- 计算成功后把本租户 `converted_order_no = :orderNo` 且尚未 CONVERTED 的线索改为 `CONVERTED`，并为每条追加 `CONVERSION` 活动（`media_lead_activity` 仅 INSERT）。

---

## 3. 兼容性与变更说明

- 本契约是新增命名空间 `/api/v1/media/**`，不修改任何既有的非 Media 端点、共享错误码枚举或冻结文件。
- `MEDIA_*` 错误码为模块内扩展词汇（`media.errors.ts`），信封形状与 `apiError` 完全一致。
- 新增的 `POST /distributions/batch`、`POST /distributions/dispatch` 为 Media 自有端点；dispatch 仅 Owner 可用且只返回聚合计数。
- 未提供匿名公开端点：`/t/:slug` 重定向与匿名事件上报不在本阶段范围（见 `MEDIA_DOMAIN_ARCHITECTURE.md` §10）。
