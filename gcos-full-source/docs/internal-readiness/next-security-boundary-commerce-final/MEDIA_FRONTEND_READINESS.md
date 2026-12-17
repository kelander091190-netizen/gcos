# 商户 Media 控制台 — 前端就绪与浏览器 E2E 核对表

> 任务：`GCOS-NEXT-SECURITY-BOUNDARY-AND-COMMERCE-FINAL-CLOSURE-001`
> 作者：media-frontend
> 代码基线：`apps/web/src/app/dashboard/media/**`、`apps/web/src/components/media/**`、`apps/web/src/lib/media-api.ts`、`apps/web/src/lib/media-format.ts`、`apps/web/src/__tests__/media-helpers.test.ts`
> 后端权威来源（只读核对，均未修改）：`apps/api/src/media/media.controller.ts`（@Controller('media')，mtime 13:46）、`media.dto.ts`、`media.errors.ts`、`platform-media.controller.ts`、`media-public.controller.ts`、`media-leads.service.ts`、`media-distributions.service.ts`、`media-analytics.service.ts`、`media-growth.service.ts`、`media-campaigns.service.ts`

---

## 1. 通用契约（所有商户 Media 页面共用）

| 项目 | 口径 |
|---|---|
| 基路径 | 同源 `/api/v1`；`mediaGet/mediaRequest` 自动补 `/media` 前缀（`lib/media-api.ts`） |
| 鉴权 | 商户 cookie session（`credentials: include` 由 `api-client` 统一设置）+ 写操作 `csrfHeaders()` 发送 `x-csrf-token`（读取 `gcos_csrf`） |
| 缓存 | `cache: no-store`（`apiGetWithRetry`） |
| 成功信封 | `{ ok: true, data, request_id }`；错误信封 `{ error: { code, message, request_id, retryable, details? } }` |
| 错误展示 | 一律经 `errorMessage(result)` 生成 `"<CODE>: <message> [引导语]（request_id: <rid>）"`，**不抛异常、对未知/改名错误码安全**（缺失码回落 `UNKNOWN_ERROR`） |
| 权限拒绝态 | `MediaState` 在错误文本匹配 `MEDIA_FORBIDDEN / HTTP_401 / HTTP_403 / SESSION / UNAUTHENTICATED` 时渲染 `PermissionDeniedState`（带 request_id 与重试），**不降级为空列表** |
| 限流态 | `isRateLimitedCode()` 识别 `MEDIA_RATE_LIMITED / RATE_LIMITED / MEDIA_PUBLIC_RATE_LIMITED / HTTP_429`；`errorMessage()` 追加「请求被服务端限流…本次操作未生效，请按 retry_after_seconds / Retry-After 稍候再试」，页面按普通错误态展示并保留重试按钮，不崩溃 |
| 状态冲突引导 | `MEDIA_STATE_CONFLICT` → 「当前状态不允许该操作；请刷新详情确认最新状态后再执行。」；`MEDIA_FENCING_REJECTED` → 「并发状态已被其他代次推进（fencing 拒绝）…请刷新后按最新状态重新核对。」；`MEDIA_IDEMPOTENCY_CONFLICT` → 「幂等键已被另一份分发请求使用…重新生成幂等键后再提交。」 |
| loading / empty / error | `MediaState`：loading → `LoadingState`；错误 → `ErrorState`/`PermissionDeniedState`（含 request_id + 重试）；空 → `EmptyState`。网络/HTTP/权限错误绝不伪装为空业务结果 |
| 响应式 | 卡片栅格 `grid gap-4 xl:grid-cols-2/3`；表格外包 `overflow-x-auto`（分发详情 attempt 表 `min-w-[1000px]`，追踪链接表 `min-w-[820px]`） |
| 金额 | 权威整数 minor units → `formatMinorMoney()` 以 `Intl.NumberFormat("zh-CN", CNY)` 展示；缺失或非法显示 `—` |
| 时间 | `formatDateTime()` 以 `Asia/Shanghai` 展示 ISO 时间；非法/缺失显示 `—` |

### 1.1 状态词表（前后端一致）

- `media_distribution.status`（10 值）：`DRAFT / QUEUED / PROCESSING / PUBLISHING / RETRY_WAIT / SUCCEEDED / FAILED / CANCELLED / DEAD_LETTER / UNKNOWN_RESULT`。`DISTRIBUTION_STATUSES` 常量与后端 `media.constants.ts` 一致；**不存在 `PUBLISHED`**。
- `media_distribution_attempt.status`（6 值）：`PROCESSING / SUCCEEDED / FAILED / TIMEOUT / UNKNOWN / FENCED`（`ATTEMPT_STATUSES`；**不含 PUBLISHING**）。
- 文案映射（`statusLabel()`）：
  - `UNKNOWN_RESULT` → 「结果待核对」（琥珀，中性；**不是成功也不是失败**）
  - `PUBLISHING` → 「发布中」
  - `FENCED` → 「已被新代次隔离」
  - `TIMEOUT` → 「本次调用超时」（红）
  - `UNKNOWN` → 「结果待核对」（琥珀；与 TIMEOUT 语义不同）
  - `PENDING_BUSINESS_DECISION` → 「需业务决策」
- 分发动作守卫（与后端常量一致）：
  - 可重试：`FAILED / DEAD_LETTER / CANCELLED`
  - 可取消：`DRAFT / QUEUED / RETRY_WAIT`
  - 可排队：仅 `DRAFT`
  - `PROCESSING / PUBLISHING / SUCCEEDED / UNKNOWN_RESULT`：不出现重试或取消按钮
  - 对账入口：**仅当服务端返回 `reconciliation_required === true`**（`canReconcile()`）；仅 `status=UNKNOWN_RESULT` 但该标志为 false 时只显示等待说明，不猜入口

---

## 2. 页面 — API — 权限 — 可观察特征核对表

> 路由均为前端页面路径；API 为相对 `/api/v1` 的完整路径。`PUBLISH/CREATE/UPDATE/DELETE/REVIEW` 指后端 `@RequireMerchantPermission` 所需权限（未标注者为会话内商户可读）。E2E 断言建议基于「可见文案 + 网络响应码/字段」。

### 2.1 Media Home — `/dashboard/media`

| 项 | 内容 |
|---|---|
| API | `GET /api/v1/media/home/overview`（响应 `{ overview: { traffic{distributions/content/attribution/leads/usage/todos/trends/generated_at...} } }`） |
| 权限 | 商户会话可读 |
| 可观察 | 标题「Media 内容与流量」；KPI 卡：展示/点击/访问/分发成功/待处理分发/线索/归因订单/资产；流量来源按 `sourceLabel()` 区分 Mock（内部模拟）/GCOS 店铺/内部系统；渠道、资产、分发、失败任务、Campaign 与 usage 计数（`assets/asset_versions/distributions_month/leads/channel_accounts/campaigns`）；用量限制 `limits=null` 时显示「服务端未登记（不伪造额度）」；权威订单金额以 CNY 展示 |
| 错误态 | 401/403 → 权限拒绝态；其他错误 → `ErrorState` 含 request_id；网络失败不显示空数据 |

### 2.2 Channel Center — `/dashboard/media/channels`

| 项 | 内容 |
|---|---|
| API | `GET /media/channels/providers`；`GET /media/channels?page=&page_size=&status=&provider_code=`；`POST /media/channels`（CREATE，body: `provider_code/display_name/...`）；`POST /media/channels/:id/health-check`（UPDATE）；`POST /media/channels/:id/pause`（UPDATE）；`POST /media/channels/:id/resume`（UPDATE）；`POST /media/channels/:id/disconnect`（UPDATE） |
| 可观察 | Provider 与账号列表；账号 `status` 徽标（CONNECTED/DISCONNECTED/AUTH_EXPIRED/INSUFFICIENT_SCOPE/PAUSED/ERROR）；**授权失效/权限不足告警**：`AUTH_EXPIRED`、`INSUFFICIENT_SCOPE`、`ERROR` 状态显示红色 `role="alert"` 告警（「授权或健康状态…请先执行健康检查并核对授权范围与失效原因；本页不会连接真实社交 OAuth」）；详情字段 `status/auth_mode/granted_scopes/token_expires_at/last_health_at/last_health_status/last_error`（与后端 `media-channels.service.ts` 字段一致），并展示「授权失效时间：<token_expires_at> · 最近健康检查：<last_health_at>」与 capabilities JSON；绑定表单、健康检查/暂停/恢复/断开按钮（写操作均带 CSRF） |
| E2E 注意 | 「断开」「暂停」等为 `ConfirmButton` 二次确认（先点按钮 → 出现「确认…？」+ 确认/取消） |

### 2.3 Content Asset — `/dashboard/media/assets` 与 `/dashboard/media/assets/[id]`

| 项 | 内容 |
|---|---|
| API | `GET /media/assets?q=&status=&tag=&page=&page_size=`；`POST /media/assets/import`（CREATE，body 含 `file_id/file_name/content_type/size_bytes/title...`）；`GET /media/assets/:id`；`PATCH /media/assets/:id`（UPDATE）；`POST /media/assets/:id/archive`（UPDATE）；`DELETE /media/assets/:id`（DELETE）；`POST /media/assets/:id/versions`（UPDATE）；`POST /media/assets/:id/review`（REVIEW，`decision: APPROVED\|REJECTED`） |
| 可观察 | 搜索/状态筛选/标签筛选/分页（`items` + `pagination{page,page_size,total,has_more}`）；导入表单；扫描状态徽标（`CLEAN/INFECTED/SCANNING/...`）；**文件安全边界文案**：资产只引用 `file_id`，文件扫描与授权由文件安全服务负责，Media Asset 不是独立文件授权系统；详情页展示元数据、版本、审核、归档、软删除 |
| E2E 注意 | 归档/删除为 `ConfirmButton` 二次确认；`DELETE` 为软删除（服务端语义） |

### 2.4 Distribution — `/dashboard/media/distributions`

| 项 | 内容 |
|---|---|
| API | `GET /media/distributions?status=&page=&page_size=`；`GET /media/assets?page_size=100` 与 `GET /media/channels?page_size=100`（筛 CLEAN 资产 / CONNECTED 渠道）；`POST /media/distributions`（CREATE）；`POST /media/distributions/dispatch`（PUBLISH，body `{limit:20}`）；`POST /media/distributions/:id/queue`（PUBLISH）；`POST /media/distributions/:id/retry`（UPDATE）；`POST /media/distributions/:id/cancel`（UPDATE） |
| 创建契约 | body：`asset_id`(必填 ULID)、`channel_account_id`(必填 ULID)、`caption?`、`schedule_at?`（datetime-local → ISO8601 UTC）、`idempotency_key`（与请求头 `Idempotency-Key` 同值，8–128 `[A-Za-z0-9._:-]`；每次提交后刷新） |
| 响应 | `{ distribution, created, idempotent_replay }`；前端 `replay = idempotent_replay === true \|\| created === false`：新建提示「分发草稿已创建（DRAFT）；需“排队发布”并通过服务端门禁后才会进入 QUEUED。」；重放提示「幂等重放：服务端返回已存在的分发，未重复创建。」 |
| 可观察 | 表单标题「创建分发草稿」，提交按钮「创建草稿（DRAFT）」；说明「创建即 DRAFT 草稿（不做 CLEAN/CONNECTED 门禁）；排队时服务端才校验…」；状态筛选下拉包含全部 10 个状态值（`DRAFT…UNKNOWN_RESULT`）；行内：`StatusBadge`、「排队发布」仅 DRAFT 行出现、重试（FAILED/DEAD_LETTER/CANCELLED）、取消（DRAFT/QUEUED/RETRY_WAIT）；`UNKNOWN_RESULT` 行显示「外部结果待核对：不可重试/取消，须在详情页对账。」且无重试/取消按钮，详情链接文案为「详情 / 对账」；`reconciliation_required=true` 行附注该标志；分页「上一页/下一页 · 第 N 页 · 共 M 条」；顶部「状态语义」卡列出 10 状态徽标与动作说明 |
| 错误态 | 409 `MEDIA_STATE_CONFLICT`（非 DRAFT 排队等）、422 `MEDIA_SCAN_NOT_CLEAN` / 409 `MEDIA_CHANNEL_UNAVAILABLE`（门禁失败）、409 `MEDIA_IDEMPOTENCY_CONFLICT`、403/401、429 均以 `errorMessage()` 文案展示在表单内或行内 alert，含 request_id |

### 2.5 Distribution Detail — `/dashboard/media/distributions/[id]`

| 项 | 内容 |
|---|---|
| API | `GET /media/distributions/:id`；`POST /media/distributions/:id/queue`（PUBLISH，body `{}`；可选 `reason` 1–200 未在 UI 暴露）；`POST /media/distributions/:id/retry`（UPDATE）；`POST /media/distributions/:id/cancel`（UPDATE）；`POST /media/distributions/:id/reconcile`（UPDATE） |
| 可观察（顶部） | `UNKNOWN_RESULT` 时显示琥珀色 `role="status"` 横幅「结果待核对」+「本状态不计为成功或失败；在服务端完成对账前，不提供重试或取消。」 |
| 可观察（状态卡） | 字段包含 `status/schedule_at/generation/idempotency_key/provider_idempotency_key/publish_intent_at/external_request_id/external_status/reconciliation_required/reconciled_at/published_at/last_attempt_id/attempt_count/max_attempts/next_attempt_at/error_code/error_message/platform_post_ref/...`；DRAFT 时出现按钮「排队发布（DRAFT → QUEUED）」及草稿门禁说明；PROCESSING/PUBLISHING 显示「由服务端 Worker 推进中，页面不提供重试或取消」；重试/取消按钮仅按 §1.1 守卫出现 |
| 对账表单 | 仅 `reconciliation_required === true` 时出现卡片「人工对账」：`SelectField`「对账结论 resolution」（`SUCCEEDED`=已发布 / `FAILED`=发布失败）、`TextField`「外部发布标识 external_id（可选）」、`TextAreaField`「对账说明 note（必填，3–500 字符）」、提交按钮「提交对账结论」。前端先 `reconcilePayload()` 预校验：resolution 仅 `SUCCEEDED\|FAILED`；note trim 后 3–500 且不含控制字符；external_id 1–120 `[A-Za-z0-9._:-]`；校验失败仅显示本地提示不发请求。成功提示「对账已提交：服务端已记录对账结论与审计条目。」；409 `MEDIA_FENCING_REJECTED` → 显示 fencing 引导；仅 `UNKNOWN_RESULT` 但 `reconciliation_required!==true` → 只显示等待说明（无表单） |
| Attempt 历史表 | 表头「尝试/代次/状态/幂等键/外部请求标识/外部状态/适配器/错误/开始 / 结束」；列：`attempt_no`（`#n`）、`generation`、`status`（`StatusBadge`）、`idempotency_key`、`external_request_id`、`external_status`、`adapter_name`、`error_code`+`error_message`、`started_at`/`finished_at`。表上方图例列出 6 个 attempt 状态徽标；`TIMEOUT` 单元格附「本次调用明确超时」，`UNKNOWN` 附「结果待核对，需外部确认」；无记录显示「暂无尝试记录。」；`<details>`「查看完整尝试 JSON」 |
| 结果载荷 | 「结果载荷」卡直接 JSON 展示 `result_payload/result`，不在前端推导 |

### 2.6 Traffic Analytics — `/dashboard/media/analytics`

| 项 | 内容 |
|---|---|
| API | `GET /media/analytics/{overview,channels,content,quality,anomalies}`，查询参数二选一：`?days=7\|14\|30` 或成对 `?from=<ISO8601>&to=<ISO8601>`；`POST /media/analytics/refresh`（UPDATE，body `{days}`，仅 days 模式可用） |
| 可观察 | 页头含模式下拉「时间范围模式」（`最近 N 天（days）` / `自定义区间（from / to）`）；days 模式出现「最近 7/14/30 天」下拉；range 模式出现两个 `type=date` 输入（aria-label「开始日期（UTC）」「结束日期（UTC）」）；提示行「当前请求参数：<qs>」真实显示最终查询串（range 模式注明 UTC ISO8601 成对发送）；非法区间（缺一侧、结束早于开始）显示本地告警且**不发请求**；range 模式下「刷新分析」禁用 |
| 契约保证 | `analyticsQuery()` 只输出 `?days=N` 或成对 `?from=&to=`；半对或 `days` 与 `from/to` 混用直接抛错（单测覆盖）；`MEDIA_FORBIDDEN`/401/403 → 权限拒绝态 |
| 卡片 | 「统计窗口与事件去重」：展示服务端 `overview.window.{from,to}`（`window_from/window_to`）、`raw_events`、`deduplicated_events`、`dedup_key`，缺失显示 `null` 不推算；去重说明「按 `metadata.event_idempotency_key` 对流量事件去重（窗口 24 小时）」；KPI 卡「展示/点击/访问」；「来源拆分」用 `sourceLabel()` 区分 `MOCK_ADAPTER`/`GCOS_STORE`/`INTERNAL`；渠道对比/内容对比/质量/异常卡；成功/失败率安全计算（不除零） |
| 后端一致性 | 已核对 `media-analytics.service.ts`：`analyticsOverview()` 与其余 4 端点统一使用 `resolveWindow(query, now)`；`from/to` 半对 400、`days` 与 `from/to` 同给 400、`to<=from` 400 |

### 2.7 Growth Intelligence — `/dashboard/media/growth`

| 项 | 内容 |
|---|---|
| API | `GET /media/growth/insights?status=&severity=&page_size=50`；`GET /media/growth/funnel?from=<ISO>&to=<ISO>`；`GET /media/growth/lead-sources?from=<ISO>&to=<ISO>`；`POST /media/growth/insights/recompute`（UPDATE）；`POST /media/growth/insights/:id/acknowledge`（UPDATE）；`POST /media/growth/insights/:id/action`（UPDATE，body `{note}` 1–2000，prompt 输入）；`POST /media/growth/insights/:id/dismiss`（UPDATE） |
| 可观察 | 页头按钮「重新计算」；「漏斗与来源统计窗口（from / to）」卡：两个 date 输入（默认最近 7 天 UTC，自动转 ISO 成对发送）+「刷新漏斗与来源」按钮；区间非法时显示 amber 告警且不发请求；「转化漏斗」卡按后端 4 阶段 `IMPRESSION/CLICK/LEAD/CONVERSION` 展示（中文 展示/点击/线索/转化 + 原始 `stage` 码、`count`、`conversion_rate*100` 百分比与进度条），并单列「MOCK_ADAPTER 模拟事件（不混入漏斗）：<mock_events>」；「线索来源」卡表格列：来源（`source` 经 `sourceLabel()`）、线索数（`count`）、占比（`share` 为 0..1 小数时 ×100 显示 `%`）；漏斗/来源各自独立加载与错误卡（错误含 request_id + 「未伪造…数据」），404 不会显示假数据；洞察列表带状态/严重度筛选、证据 JSON `<details>`、动作按钮（确认知悉/标记已行动/忽略，后两者 `window.prompt` 输入说明，取消则抛错不提交） |

### 2.8 Leads — `/dashboard/media/leads` 与 `/dashboard/media/leads/[id]`

| 项 | 内容 |
|---|---|
| API | `GET /media/leads?q=&status=&page=&page_size=`；`GET /media/leads/retention-policy`；`POST /media/leads`（CREATE，body 含 `consent_status: CONSENTED\|UNKNOWN`；未勾选同意时不提交 `contact_email/contact_phone`）；`GET /media/leads/:id`；`PATCH /media/leads/:id`（UPDATE）；`POST /media/leads/:id/notes`（CREATE）；`POST /media/leads/:id/activity`（CREATE） |
| **刻意不调用** | `PATCH /media/leads/retention-policy`：后端会启用真实数据处置（`auto_expire_enabled=true` → `decision_status=BUSINESS_DECISION_RECORDED` 并启用策略）。D-005 未批准前前端**不出现任何开启/修改保留策略的写入口**（只读展示 + 明文说明），页面仅 `GET` |
| 保留策略面板 | 独立加载（与线索列表并行、互不掩盖）；加载中显示「正在读取线索保留策略…」；失败显示红色卡「读取保留策略失败（…含 request_id）。本页不会伪造默认策略，也不提供任何过期/匿名化/删除操作。」；成功渲染 `RetentionPolicyPanel`：标题「线索保留策略」、徽标 `需业务决策 (PENDING_BUSINESS_DECISION)`、`role="alert"` 文案「需业务决策（PENDING_BUSINESS_DECISION）：策略尚未批准，自动过期与自动匿名化默认禁用；本页不提供过期、匿名化或删除操作。」；展示 `policy_id/retention_days/auto_expire_enabled/auto_anonymize_enabled/purge_mode/decision_status/pending_business_decision/updated_at`；`policy_id=null` 附注「服务端尚未登记策略记录…按默认值展示为全部禁用」 |
| 线索列表 | 搜索框（placeholder「搜索显示名称」，后端 `q` 仅按 `display_name ILIKE`）、状态筛选（NEW/CONTACTED/QUALIFIED/CONVERTED/LOST）、「共 N 条」、分页；列：姓名（重复时显示 `role="status"`「服务端检测到疑似重复：关联线索 <duplicate_of_lead_id> · 重复计数 <duplicate_count>（仅标记不合并）」）、脱敏联系方式（`contact_email/contact_phone/contact_masked` 取服务端返回）、状态、同意、数据状态（`anonymized_at`→已匿名化 / `expired_at`→已过期 / 否则 保留中）、保留至（`retention_until`）、负责人、详情链接 |
| 创建线索表单 | 「显示名称」「邮箱（需同意）」「电话（需同意）」「同意来源」；未勾选「我已获得该线索明确联系同意（CONSENTED）」时后三项 `disabled`；提交后提示「线索已创建」 |
| 线索详情 `/dashboard/media/leads/[id]` | 「线索信息」字段含 `contact_email/contact_phone/contact_masked/retention_until/expired_at/anonymized_at/duplicate_of_lead_id/duplicate_count/...`；重复时顶部琥珀卡提示「服务端重复检测：…仅标记不合并，也不会自动处置数据。」；「更新状态与负责人」表单（PATCH）、「活动时间线」、「添加跟进备注」 |

### 2.9 Attribution & Campaign — `/dashboard/media/attribution`、`/attribution/campaigns/[id]`、`/attribution/orders/[orderNo]`

| 项 | 内容 |
|---|---|
| API | `GET /media/campaigns?page_size=50`；`POST /media/campaigns`（CREATE）；`POST /media/campaigns/:id/status`（UPDATE，body `{status: ACTIVE\|PAUSED\|ENDED}`）；`GET /media/campaigns/:id/performance`；`GET /media/tracking-links?page_size=50`；`POST /media/tracking-links`（CREATE）；`PATCH /media/tracking-links/:id`（UPDATE，body `{is_active: boolean}`）；`GET /media/attribution/orders?model=&page_size=50`；`GET /media/attribution/orders/:orderNo`；`POST /media/attribution/orders/:orderNo/compute`（UPDATE，可选 `{visitor_ref}`，prompt 输入） |
| 创建追踪链接 | 表单「创建追踪链接」：`campaign_id`（必填下拉）、`destination_path`（必填，placeholder `/products/example`；说明仅站点相对路径，禁止 scheme/http(s)、`//`、`..`）、`expires_at`（`datetime-local`，可选 → ISO8601 UTC，留空不提交；说明必须为未来时间，服务端校验）、`utm_source/utm_medium/utm_campaign`；成功提示「追踪链接已创建（slug 由服务端生成）」 |
| 追踪链接表 | 列：Slug / 目标（`/t/<slug>` 与 `destination_path`）、状态（`is_active===true`→启用 / `false`→已停用 / 缺失→「未提供」）、过期时间（`expires_at`）、点击数（`click_count`）、最后点击（`last_click_at`）、操作：仅当 `is_active` 为布尔值时出现 `ConfirmButton`「停用」/「启用」（`destructive` = 停用时）→ `PATCH /media/tracking-links/:id`；成功提示「追踪链接已停用（公开入口将返回 410 LINK_GONE）」/「追踪链接已启用」；失败显示 `role="alert"` 的 `errorMessage()` |
| 活动/订单 | 活动列表带状态徽标与「启动/暂停/结束」（`ConfirmButton` 二次确认）；「归因订单」表含订单号、权威金额（`attributed_revenue_minor ?? revenue_minor`，CNY）、模型、计算时间、「详情」「重算」（prompt 输入 `visitor_ref` 可留空）；模型下拉 FIRST_TOUCH/LAST_TOUCH/LINEAR（默认 LAST_TOUCH） |

---

## 3. 路由不存在时的降级

- 任何端点若返回 404/未实现：页面进入 `MediaState` 错误态（显示 code + message + request_id + 重试），不会显示伪造数据、不会显示空业务结果。
- 保留策略端点失败与线索列表失败互相独立，不会互相吞掉。
- Growth 漏斗/来源各自独立错误卡；Analytics 任一子端点失败即整页错误态（避免窗口口径混合）。

---

## 4. 给 qa-lead 的浏览器 E2E 关键断言清单

### 4.1 身份与权限

1. 未登录（无商户 cookie）访问 `/dashboard/media` → 跳转登录或 `PermissionDeniedState`/错误态，**不得出现 KPI 0 值的正常空态**。
2. 使用缺少 `media:*` 权限的商户会话访问任一 Media 页面 → `PermissionDeniedState`（含 request_id）。后端返回码为 `MEDIA_FORBIDDEN`（403）或 `HTTP_401/HTTP_403`；不被当作空列表。
3. 平台只读监控 `/platform/(console)/media`（frontend-lead 所有权）：未带平台会话（`gcos_platform_session`）→ 401 `PLATFORM_UNAUTHENTICATED`；平台会话缺 `platform:ops:media:read` → 403 `PLATFORM_FORBIDDEN`；页面均显示统一拒绝态**而非空列表**。商户 cookie 访问 `/api/v1/platform/media/*` 同样被 `PlatformGuard` 拒绝。
4. 匿名访问 `/api/v1/media/*` → 401；不带 CSRF 头做写请求 → 拒绝（4xx）。

### 4.2 Distribution 状态机（核心）

5. 在 `/dashboard/media/distributions` 提交「创建草稿（DRAFT）」→ 网络 `POST /api/v1/media/distributions` 返回 201，`data.distribution.status === "DRAFT"`、`created === true`、`idempotent_replay === false`；页面出现成功提示与「分发草稿已创建（DRAFT）…」，列表首行状态徽标 `DRAFT` 且出现「排队发布」。
6. 相同幂等键重放（如重复点击或重放请求）→ 200，`created === false`、`idempotent_replay === true`；页面提示「幂等重放…未重复创建」；用**同一幂等键但不同内容**（不同 asset/channel/caption/schedule）→ 409 `MEDIA_IDEMPOTENCY_CONFLICT`，表单内 alert 含「幂等键已被另一份分发请求使用」+ request_id。
7. 造一个门禁不满足的草稿（资产非 CLEAN 或渠道非 CONNECTED / provider 未启用）→ 点「排队发布」→ 4xx（422 `MEDIA_SCAN_NOT_CLEAN` 或 409 `MEDIA_CHANNEL_UNAVAILABLE`），行内/页面 alert 显示对应 code 与 request_id，状态仍为 `DRAFT`。注意：资产/渠道下拉本身只列出 CLEAN/CONNECTED，需要构造该场景时应通过 API 预置草稿（先创建草稿，再把资产/渠道状态改为非 CLEAN/CONNECTED）后在页面点「排队发布」。
8. 满足门禁的草稿点「排队发布」→ `POST /api/v1/media/distributions/:id/queue` 200，`data.queued === true`，状态变 `QUEUED` 或由 Worker 推进；页面「排队发布」按钮消失。
9. 对非 DRAFT 的分发调用 `/queue`（API 级或双击）→ 409 `MEDIA_STATE_CONFLICT`；页面 alert 含「当前状态不允许该操作…」。
10. 将分发推进到 `UNKNOWN_RESULT`（由 mock 适配器 `TIMEOUT`/未知结果或 DB 夹具构造）→ 列表与详情徽标为「结果待核对 (UNKNOWN_RESULT)」，详情顶部横幅「结果待核对」+「不计为成功或失败」；**不存在重试/取消按钮**；直接 `POST /retry` 或 `/cancel` 返回 409 `MEDIA_STATE_CONFLICT`；列表筛选项可选 `UNKNOWN_RESULT` 并返回该行。
11. `UNKNOWN_RESULT` 且 `reconciliation_required=true` 时详情出现「人工对账」表单。本地校验：resolution 空/note <3 字 → alert「对账说明必填，长度 3–500 字符。」且无网络请求；normal 提交 `{resolution:"SUCCEEDED", external_id?:"...", note:"..."}` → 200 `{reconciled:true, resolution, distribution}`；刷新后 `reconciliation_required=false`、`reconciled_at` 非空、SUCCEEDED 时 `published_at` 非空且 `status=SUCCEEDED`，FAILED 时 `error_code=MANUAL_RECONCILE_FAILED` 且 `status=FAILED`。对非 UNKNOWN 且 `reconciliation_required=false` 的分发直接调用 reconcile → 409 `MEDIA_STATE_CONFLICT`。
12. 并发/陈旧代次对账（若可构造）→ 409 `MEDIA_FENCING_REJECTED`，页面 alert 含「fencing」引导与 request_id，不改写状态。
13. Attempt 历史：进入有尝试记录的分发详情，表格应出现 `#attempt_no`、代次、状态徽标、幂等键、外部请求标识、外部状态、适配器、错误码/信息、开始/结束时间；含 `TIMEOUT` 行时单元格可见「本次调用明确超时」；含 `UNKNOWN` 行时可见「结果待核对，需外部确认」；`FENCED` 徽标文案「已被新代次隔离 (FENCED)」。整个页面不应出现 `PUBLISHING` 作为 attempt 状态（仅允许出现在分发自身状态筛选/徽标里）。

### 4.3 Tracking Links

14. 在 `/dashboard/media/attribution` 创建追踪链接：`campaign_id` 必填、`destination_path` 填 `https://evil.example/x` 或 `//evil.example` 或 `/a/../b` → 400（`MEDIA_INVALID_INPUT`），`errorMessage()` 展示；填 `/products/example` 与未来 `expires_at` → 201，响应含 `slug`（10 位 `[0-9a-z]`）、`destination_path`、`expires_at`、`is_active=true`、`click_count`、`last_click_at`；表格新行显示 `/t/<slug>` 与「启用」。
15. 过期时间填过去时间 → 400（服务端 `expires_at must be in the future`），页面 alert 展示。
16. 点击某行「停用」→ 二次确认 → `PATCH /api/v1/media/tracking-links/:id` body `{is_active:false}` → 200；行状态显示「已停用」，按钮变「启用」，成功提示含「410 LINK_GONE」；再点「启用」→ body `{is_active:true}` → 200，恢复「启用」。
17. 匿名访问停用/过期的 `/t/<slug>` → 410 且 `error.code === "LINK_GONE"`（不区分停用与过期）；不存在或格式非法 slug → 404；具体以 media-backend 实际 `media.errors.ts` 为准（详见 §5 备注）。

### 4.4 Leads 保留策略与隐私

18. 全新租户（无策略记录）打开 `/dashboard/media/leads`：`GET /api/v1/media/leads/retention-policy` 返回 200 且 `policy_id=null, auto_expire_enabled=false, auto_anonymize_enabled=false, retention_days=null, purge_mode="MARK_EXPIRED", decision_status="PENDING_BUSINESS_DECISION", pending_business_decision=true`；页面显示「需业务决策 (PENDING_BUSINESS_DECISION)」与「需业务决策（PENDING_BUSINESS_DECISION）：策略尚未批准…」；`auto_expire_enabled`/`auto_anonymize_enabled` 显示 false；**页面 DOM 中不存在任何「启用自动过期 / 匿名化 / 删除 / 清理 / 修改保留策略」按钮或表单**，网络面板无 `PATCH /api/v1/media/leads/retention-policy` 请求。
19. 模拟 `GET retention-policy` 失败（如 500/403/429）→ 页面出现「读取保留策略失败（…）」红色卡含 request_id；线索列表仍独立加载；页面仍无任何处置按钮。
20. 创建线索：不勾选同意 → 请求 body `consent_status:"UNKNOWN"` 且不含 `contact_email/contact_phone`；勾选同意并填邮箱电话 → body `consent_status:"CONSENTED"`；列表联系方式由服务端脱敏返回。
21. 线索列表每行「数据状态」：`anonymized_at` 非空 → 已匿名化；否则 `expired_at` 非空 → 已过期；否则 保留中；「保留至」列显示 `retention_until`。重复线索在姓名下方显示「服务端检测到疑似重复：关联线索 <duplicate_of_lead_id> · 重复计数 <duplicate_count>（仅标记不合并）」；详情页顶部有同义琥珀卡且「线索信息」含 `duplicate_of_lead_id`、`duplicate_count`。

### 4.5 Analytics 时间区间与去重

22. `/dashboard/media/analytics` 默认 days 模式：网络请求为 5 个 `GET /api/v1/media/analytics/{overview,channels,content,quality,anomalies}?days=14`；切 7/30 → `?days=7` / `?days=30`；页面提示行「当前请求参数：?days=N」。
23. 切「自定义区间（from / to）」→ 出现两个日期输入；选合法区间（如 2026-12-01 至 2026-12-14）→ **5 个请求全部为 `?from=2026-12-01T00:00:00.000Z&to=2026-12-14T23:59:59.999Z`，URL 中不得出现 `days=`**；overview 响应 `window.from/window.to` 与请求一致，且「统计窗口与事件去重」卡展示的 `window_from/window_to` 等于服务端回显值；点「刷新分析」被禁用（不发 `/analytics/refresh`）。
24. 只改开始日期或只改结束日期导致缺一侧（清空另一侧）→ 页面本地 amber 告警「请同时选择开始与结束日期。」且**不发任何 analytics 请求**；结束日期早于开始日期 → 本地告警「结束日期不能早于开始日期。」且无请求。
25. 去重卡存在 `raw_events`、`deduplicated_events`、`dedup_key`（值 `metadata.event_idempotency_key`）与说明「按 metadata.event_idempotency_key 对流量事件去重（窗口 24 小时）」；来源拆分中 `MOCK_ADAPTER` 显示「Mock（内部模拟）」、`GCOS_STORE` 显示「GCOS 店铺」、`INTERNAL` 显示「内部系统」。
26. 直接以 `?days=7&from=...&to=...` 或半对 `?from=...` 调后端 → 400；以 `from >= to` 调 → 400（后端 `resolveWindow` 行为）。

### 4.6 Growth 漏斗与来源

27. `/dashboard/media/growth` 默认加载两个日期输入（最近 7 天 UTC）并发起 `GET /api/v1/media/growth/funnel?from=…&to=…` 与 `GET /api/v1/media/growth/lead-sources?from=…&to=…`（均为 ISO8601 成对参数，无 `days`）。
28. 「转化漏斗」卡展示 4 行：展示 IMPRESSION / 点击 CLICK / 线索 LEAD / 转化 CONVERSION，含 `count` 与 `conversion_rate` 百分比（首阶段 0.00%）；卡底部「MOCK_ADAPTER 模拟事件（不混入漏斗）：<值>」；「线索来源」卡表格列 来源/线索数/占比，来源经 `sourceLabel()` 映射（含 UNKNOWN → 「UNKNOWN」原样/未知）。
29. 将日期改为非法区间 → amber 告警且不发 funnel/lead-sources 请求；若某端点 404/500/403 → 仅对应卡片显示红色错误卡（含 code/message/request_id + 「未伪造…数据」），另一个卡片不受影响。
30. 洞察区：状态/严重度筛选、卡片显示 `rule_code`、`rule_version`、severity/status 徽标、消息与证据 JSON；「重新计算」「确认知悉」「标记已行动」「忽略」分别对应 `/recompute`、`/acknowledge`、`/action {note}`、`/dismiss {note?}`；prompt 取消时不发请求。

### 4.7 响应式与统一状态

31. 视口宽度 375px：任一 Media 页面无水平溢出遮挡主操作；宽表格（分发详情 attempt 表、追踪链接表）在自身容器内水平滚动；按钮可点击。
32. 任一页面 API 失败（断网/500/403/429）→ 显示 `ErrorState` 或 `PermissionDeniedState`，含 request_id 与重试按钮；点击重试重新请求；不得出现「暂无业务数据」空态冒充成功。

---

## 5. 核对中发现的后端口径备注（供 team-lead / media-backend / qa-lead 知晓，未修改后端）

1. `media.errors.ts` 的 `MediaErrorCode` 声明了 `MEDIA_RATE_LIMITED`，但当前 `apps/api/src/media` 中**没有任何构造点**（仅类型联合中声明）。实际 429 来自公开追踪 `publicRateLimited()`，码为 `RATE_LIMITED`。前端 `isRateLimitedCode()` 已同时识别 `MEDIA_RATE_LIMITED / RATE_LIMITED / MEDIA_PUBLIC_RATE_LIMITED / HTTP_429`，后端无论最终采用哪个命名前端均可正常展示。
2. `media-public.controller.ts` 顶部注释写 `404 MEDIA_PUBLIC_NOT_FOUND / 410 MEDIA_PUBLIC_GONE / 429 MEDIA_PUBLIC_RATE_LIMITED`，但 `media.errors.ts` 实际 `publicNotFound()/publicGone()/publicRateLimited()` 分别产出 `SLUG_NOT_FOUND / LINK_GONE / RATE_LIMITED`。`/t/:slug` 页面属 `app/t/**`（frontend-lead 所有权），本角色未改；E2E 断言公开页错误时请以后端实际错误码为准，或请 media-backend 统一注释/码名。
3. 平台只读监控 `platform-media.controller.ts` 8 个 GET 全部 `@RequirePlatform('platform:ops:media:read')`；`PlatformGuard` 未带平台会话 → 401 `PLATFORM_UNAUTHENTICATED`；缺权限 → 403 `PLATFORM_FORBIDDEN`。前端平台页（frontend-lead 的 `app/platform/(console)/media/page.tsx` + `lib/platform-media.ts`）已按 `/platform/media/<subdomain>` 直连并处理 401/403 拒绝态，本角色核对无冲突。
4. 商户分发创建的 `created` 与 `idempotent_replay` 均会返回（`media.controller.ts:333`），前端兼容两者。
5. **平台只读 `channels` 查询列名与 schema 不符（后端缺陷，已上报）**：`platform-media.controller.ts` 的 `GET /platform/media/channels` 查询 `SELECT ... last_health_check_at ... FROM media_channel_account`，但 `0060_phase_media_native_core.sql:147` 定义的实际列名是 `last_health_at`（全部 migration 中不存在 `last_health_check_at`）。在真实 PG 上该端点会以 `42703 undefined_column` 失败，进而使平台 Media 页的 channels 卡片进入错误态。修复归属 media-backend（改为 `last_health_at` 或显式别名 `last_health_at AS last_health_check_at`）；本角色未修改后端文件。
6. 已核对平台只读其余查询引用的列均存在：`media_asset.current_version/category/updated_at`、`media_distribution.generation/reconciliation_required/external_status`（0063）、`media_lead.expired_at/anonymized_at/consent_status`（0060/0063）、`media_traffic_event.metadata/source_type`、`media_order_attribution.model/attributed_revenue_minor/currency`。

---

## 6. 验证记录（本角色最终执行）

| 命令（`apps/web` 目录） | 结果 |
|---|---|
| `./node_modules/.bin/tsc --noEmit -p tsconfig.json` | exit 0 / 0 error |
| `./node_modules/.bin/vitest run` | Test Files 20 passed (20)，Tests 306 passed (306)，exit 0 |
| `./node_modules/.bin/eslint src/lib/media-format.ts src/lib/media-api.ts src/components/media/MediaKit.tsx src/app/dashboard/media src/__tests__/media-helpers.test.ts --ext .ts,.tsx` | 0 errors / 9 warnings（均为既有未使用导入），exit 0 |
| `next build` | 未由本角色运行（frontend-lead 负责），不声明 PASS |

本轮相对上一交付的改动（均在所有权内）：
- `lib/media-api.ts`：新增 `isRateLimitedCode()` 与 `MEDIA_RATE_LIMITED / RATE_LIMITED / MEDIA_PUBLIC_RATE_LIMITED / HTTP_429` 限流引导；`errorMessage()` 改为不抛异常的纯函数（缺失码回落 `UNKNOWN_ERROR`，缺失 request_id 回落 `unknown`）。
- `app/dashboard/media/**`：全部页面的加载错误统一改走 `errorMessage()`（原先直接拼接 code/message，缺少限流/冲突引导），使 429/403/409/未知码在所有页面展示一致且不崩。
- `__tests__/media-helpers.test.ts`：新增 3 项（限流码各命名识别、限流错误渲染含 code/限流/request_id、未知或缺失码安全渲染），共 53 项；既有断言未放宽。

本轮修改文件（bytes | SHA256 见交付回报消息，由脚本复算）。
