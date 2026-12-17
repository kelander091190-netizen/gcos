# GCOS Media 模块真实完成度核验报告

- 任务：`GCOS-NEXT-PLATFORM-COMPLETION-AND-COMMERCE-CLOSURE-001`（Media 模块只读核验）
- 核验人：media-frontend；日期：2026-12-17（+08）
- 基线 HEAD：`cc74e17b`（按 team-lead 任务书；本角色**未执行任何 Git 操作**）
- 权威工作区：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`
- 核验方式：**只读源码/迁移/既有证据核验**。本轮未改源码、Migration、配置；未连生产；未跑浏览器 E2E。
- 状态定义：`IMPLEMENTED`=权威源码含完整契约且已有静态证据；`PARTIALLY_IMPLEMENTED`=核心能力在源码中存在但有明确未决项/待验证闭环；`NOT_IMPLEMENTED`=无实现；`BLOCKED_EXTERNAL`=依赖外部真实 Provider/OAuth 等本任务不可完成；`BLOCKED_AUTH`=因授权/权限授权流程阻塞。

---

## 0. 状态汇总

| 状态 | 数量 | 对应条目 |
|---|---:|---|
| IMPLEMENTED | 7 | 内容管理/编辑、媒体资源、发布任务、定时发布、发布结果、商户 Media Dashboard、平台 Media Operations |
| PARTIALLY_IMPLEMENTED | 7 | 渠道账号与授权状态、重试、UNKNOWN_RESULT reconcile、内容追踪、Lead、Analytics、审计与异常监控 |
| NOT_IMPLEMENTED | 0 | — |
| BLOCKED_EXTERNAL | 1 | 外部社交 OAuth / 真实平台发布 |
| BLOCKED_AUTH | 0 | — |

> 其中「重试」「UNKNOWN_RESULT reconcile」的源码与单元测试已落盘，但 **真 PG16 故障注入/并发对账验证仍由 media-backend 补齐中（待最终报告）**，故本轮保守记为 PARTIALLY_IMPLEMENTED，不写 PASS。
> 平台权限 P0 已按源码 + 0066 DB 实测证据 + 真实 HTTP 证据记为 IMPLEMENTED；**平台 403/商户会话矩阵与浏览器断言仍 NOT_RUN**（见 §4）。

---

## 1. 逐项核验（任务书 §7 条目）

### 1.1 内容管理/编辑 — `IMPLEMENTED`

| 维度 | 证据 |
|---|---|
| 后端路由 | `apps/api/src/media/media.controller.ts:209-267`：`GET /assets`、`POST /assets/import`、`GET/PATCH /assets/:id`、`POST /assets/:id/archive`、`DELETE /assets/:id`、`POST /assets/:id/versions`、`POST /assets/:id/review`（`decision: APPROVED\|REJECTED`） |
| 服务 | `media-assets.service.ts:22-43`：Media 仅存元数据，字节留在 files/MinIO，版本行只持有 `file_object.id`；`mapFileScanStatus()`（:96-99）把文件扫描状态映射为 Media 扫描状态，`skipped` 失败关闭映射为 `SCAN_FAILED`；版本与当前版本扫描状态由 SQL JOIN 提供（:34-43） |
| 前端 | `apps/web/src/app/dashboard/media/assets/page.tsx`（搜索/状态/标签/分页/导入/扫描状态）；`assets/[id]/page.tsx`（元数据、版本、审核、归档、软删除）；文件安全边界文案「Media Asset 不是独立文件授权系统」 |
| 边界说明 | 编辑对象是资产元数据/版本/审核，不是文件字节本身；文件授权与删除权限属于 files 模块（设计边界，非缺口） |

### 1.2 媒体资源 — `IMPLEMENTED`

| 维度 | 证据 |
|---|---|
| 存储模型 | `infrastructure/db/0060_phase_media_native_core.sql`：`media_asset`、`media_asset_version`（`file_id, sha256, scan_status, size_bytes`）；资产通过 `file_id` 逻辑引用文件对象，无独立授权系统 |
| 扫描门禁 | `media-assets.service.ts:22-30`：只有 `CLEAN` 扫描的当前版本可发布；worker 在发布前**再次**检查当前版本扫描状态（worker 文档 :26-30） |
| 前端 | 资产列表 `current_scan_status` 徽标；导入表单以 `file_id` 引用已上传文件；详情展示版本、sha256、扫描状态 |
| 未决 | 无（文件字节/扫描服务归 files 模块，本模块引用即可） |

### 1.3 渠道账号与授权状态 — `PARTIALLY_IMPLEMENTED`

| 维度 | 证据 |
|---|---|
| 已实现 | `media.controller.ts:157-200`：`channels/providers`、`GET/POST channels`、`GET channels/:id`、`health-check`、`pause`、`resume`、`disconnect`；`media-channels.service.ts:166-239` 绑定与健康检查写入 `last_health_at/last_health_status/last_error`；`media.constants.ts` 状态支持 `CONNECTED/DISCONNECTED/AUTH_EXPIRED/INSUFFICIENT_SCOPE/PAUSED/ERROR` |
| 前端 | `apps/web/src/app/dashboard/media/channels/page.tsx`：`AUTH_EXPIRED / INSUFFICIENT_SCOPE / ERROR` 显示 `role="alert"` 告警，展示 `token_expires_at / last_health_at / last_health_status / last_error / granted_scopes / capabilities`，本页明确不连接真实 OAuth |
| 缺口 | `media-channels.service.ts:28,120,195` 绑定账号**固定 `auth_mode='MOCK'`**，无真实 OAuth token 交换/刷新；`token_expires_at` 是状态展示字段，不是真实 OAuth 凭据生命周期。真实凭据流程归 §1.15 `BLOCKED_EXTERNAL`。 |

### 1.4 发布任务 — `IMPLEMENTED`

| 维度 | 证据 |
|---|---|
| 创建 DRAFT | `media.controller.ts:321` `POST /media/distributions`；`media-distributions.service.ts:218` INSERT 固定 `'DRAFT'`；响应 `media.controller.ts:333` = `{ distribution, created, idempotent_replay: !created }` |
| 排队 | `media.controller.ts:367` `POST /:id/queue`（`MerchantPermission.PUBLISH`）；`media-distributions.service.ts:284-360` 仅 DRAFT 可排队，在同事务内检查 CLEAN/ACTIVE 资产、CONNECTED 渠道、provider enabled、capabilities、caption 与排期能力；非 DRAFT → 409 `MEDIA_STATE_CONFLICT` |
| 列表/筛选/详情 | `media.controller.ts:345,353`；`ListDistributionsQueryDto.status` 用 10 值 `DISTRIBUTION_STATUSES`；前端 10 值筛选与「排队发布」「重试」「取消」按钮守卫一致 |
| 批量与 dispatch | `media.controller.ts:275,289`；`distribution-dispatch.scope.test.ts` 断言商户 dispatch 带租户谓词、平台后台循环保持跨租户、`dispatch` 响应仅聚合计数无行 ID |

### 1.5 定时发布 — `IMPLEMENTED`

| 维度 | 证据 |
|---|---|
| 契约 | `media.dto.ts:308-315` `schedule_at?` 与别名 `scheduled_at?` 互斥，均须 ISO8601；`media-distributions.service.ts:115-125` 归一化并拒绝冲突/非法值 |
| 执行门禁 | queue 时校验渠道 `capabilities.schedulable`（`media-distributions.service.ts:284-360`）；worker 依据 `schedule_at` 与 lease 选取到期行（`distribution.worker.ts:46-48,94-106`） |
| 前端 | `distributions/page.tsx` 创建表单 `datetime-local` → `toISOString()`；详情字段展示 `schedule_at` 与 `next_attempt_at` |
| 未决 | 无（仅 Mock 适配器真实投递仍受 §1.15 限制） |

### 1.6 发布结果 — `IMPLEMENTED`

| 维度 | 证据 |
|---|---|
| 状态词表 | `media.constants.ts` `DISTRIBUTION_STATUSES`（10 值：`DRAFT/QUEUED/PROCESSING/PUBLISHING/RETRY_WAIT/SUCCEEDED/FAILED/CANCELLED/DEAD_LETTER/UNKNOWN_RESULT`）；attempt 6 值（`PROCESSING/SUCCEEDED/FAILED/TIMEOUT/UNKNOWN/FENCED`，不含 PUBLISHING；`distribution.worker.ts:80-83`） |
| 结果字段 | `media-distributions.service.ts:46-84` `DISTRIBUTION_SELECT` 含 `generation/provider_idempotency_key/external_request_id/external_status/reconciliation_required/reconciled_at/published_at/last_attempt_id`；`attempts[]` 含 `generation/idempotency_key/external_request_id/external_status/result_payload/adapter_name` |
| 前端 | `distributions/[id]/page.tsx`：attempt 表列出 attempt_no/generation/幂等键/外部请求标识/外部状态/适配器/错误/起止时间，`TIMEOUT`→「本次调用超时」、`UNKNOWN`→「结果待核对」、`FENCED`→「已被新代次隔离」；结果载荷以原始 JSON 展示，前端不推导发布结果 |
| 注意 | 目前外部投递由 Mock Adapter 提供（成功≠真实平台发布成功，见 §1.15） |

### 1.7 重试 — `PARTIALLY_IMPLEMENTED`

| 维度 | 证据 |
|---|---|
| 服务 | `media-distributions.service.ts:529` `retry()` 仅 `FAILED/DEAD_LETTER/CANCELLED`，`UNKNOWN_RESULT` 明确禁止重试；重试沿用同一 provider idempotency key |
| Worker 修复 | `distribution.worker.ts:541-552` 失败分类 `retryable: !isDefinite`（team-lead 本任务已修 retry bug）；`distribution.worker.test.ts`（2026-12-17 18:56，55084 bytes）含「retry 复用相同幂等键」「provider duplicate=true 不重复发布」「终态失败不重试」「generation CAS fencing」等用例 |
| 既有测试证据 | `docs/internal-readiness/next-security-boundary-commerce-final/evidence/security/logs/api_vitest_final.log:17`：`src/media/distribution.worker.test.ts (41 tests)` 通过；注意该日志早于 12-17 18:56 的新版测试文件，**新用例的最终运行计数待 media-backend 最终报告** |
| 缺口 | media-backend 仍在做真 PG16 故障注入（掉线/超时/崩溃恢复），本轮无该证据 → 不声明完整闭环 |

### 1.8 UNKNOWN_RESULT reconcile — `PARTIALLY_IMPLEMENTED`

| 维度 | 证据 |
|---|---|
| API | `media.controller.ts:380` `POST /:id/reconcile`（UPDATE 权限）；`media.dto.ts:357-373` `resolution: SUCCEEDED\|FAILED`、`external_id?` 1–120 `[A-Za-z0-9._:-]`、`note` 3–500；仅 `UNKNOWN_RESULT` 或 `reconciliation_required=true`，否则 409 `MEDIA_STATE_CONFLICT`；fencing 冲突 → HTTP 409 + `MEDIA_FENCING_REJECTED`（`details.pg_code='40001'`） |
| 服务/审计 | `media-distributions.service.ts:594-669`：CAS on `generation`；SUCCEEDED 写 `published_at` 与 `platform_post_ref`，FAILED 写 `error_code='MANUAL_RECONCILE_FAILED'`；同事务写 `ops_audit_entry`（`actor_scope='MERCHANT'`、`action='MEDIA_DISTRIBUTION_RECONCILE'`、`reason=<note>`、`request_id`） |
| 前端 | `distributions/[id]/page.tsx` 只在 `canReconcile()`（服务端 `reconciliation_required===true`）时渲染对账表单；本地预校验 `reconcilePayload()`；UNKNOWN_RESULT 不提供 retry/cancel；`errorMessage()` 对 fencing/state conflict 有引导 |
| 缺口 | 真 PG16 并发对账/fencing 故障注入待 media-backend 最终报告；浏览器 E2E §4.2 的 11–12 项 NOT_RUN |

### 1.9 内容追踪 — `PARTIALLY_IMPLEMENTED`

| 维度 | 证据 |
|---|---|
| 追踪链接 | `media.controller.ts:625-644` `GET/POST /tracking-links`、`PATCH /:id`；`media-campaigns.service.ts:38-71,348-433` 服务端生成 slug，字段含 `expires_at/is_active/click_count/last_click_at`，创建校验 `destination_path` 仅站点相对路径、`expires_at` 必须在未来 |
| 匿名公开入口 | `media-public.controller.ts` `GET /api/v1/t/:slug`：200 仅 `{slug,destination_path,deduplicated}`；404 `SLUG_NOT_FOUND`、410 `LINK_GONE`、429 `RATE_LIMITED`；响应头 `X-RateLimit-Scope: in-process`；`media-public-tracking.service.ts:96-100` 审计 `actor_scope='SYSTEM'` 的 `MEDIA_PUBLIC_REDIRECT`，:167-219 60s 滑动去重与审计 |
| 归因 | `media-attribution.service.ts`：三种模型 FIRST_TOUCH/LAST_TOUCH/LINEAR，金额来自权威订单 `amount_minor` 的整数副本；`POST /attribution/ingest` 与 `attribution/orders/*` 已接线 |
| 缺口 | 去重/幂等依赖 `metadata->>'event_idempotency_key'` 查询，`media_traffic_event` 无专用幂等键列/唯一索引（team-lead 已列为后端/DB 未决，建议 0066+）；限流为进程内（非跨实例）。真实 HTTP 证据：`HTTP_E2E_REPORT.md`（2026-12-17）H4–H8 通过 |

### 1.10 Lead — `PARTIALLY_IMPLEMENTED`

| 维度 | 证据 |
|---|---|
| 核心 | `media.controller.ts:508-570` Lead CRUD/notes/activity；`media-leads.service.ts:39-63` 联系方式服务端脱敏字段（`contact_email/contact_phone/contact_masked`）；:416 重复检测 `duplicate_of_lead_id/duplicate_count`（仅标记不合并）；:258-270 过期/匿名化字段来自 DB（0063） |
| 保留策略 | `GET/PATCH /leads/retention-policy`（`media.controller.ts:520,525`）；`media-leads.service.ts:420-510` 默认 `auto_expire_enabled=false, auto_anonymize_enabled=false, retention_days=null, purge_mode=MARK_EXPIRED, decision_status=PENDING_BUSINESS_DECISION`；启用时要求 `retention_days` 非空并记录 `BUSINESS_DECISION_RECORDED` |
| 前端 | `leads/page.tsx` 独立 GET + 只读 `RetentionPolicyPanel`，显示「需业务决策」，**未提供 PATCH 入口**（D-005 未批准前 fail-closed，team-lead 已确认保持只读） |
| 缺口 | D-005 业务决策未落定，自动过期/匿名化保持禁用；前端 E2E §4.4 的 18–21 项 NOT_RUN |

### 1.11 Analytics — `PARTIALLY_IMPLEMENTED`

| 维度 | 证据 |
|---|---|
| 端点 | `media.controller.ts:402-442`：overview/channels/content/quality/anomalies/refresh；后端 `media-analytics.service.ts:510-532` `resolveWindow(query)` 统一处理 `days` 或成对 `from/to`，半对、`days`+`from/to`、`to<=from` 均 400；:547-560 返回 `raw_events/deduplicated_events/dedup_key='metadata.event_idempotency_key'`；各响应回显 `window{from,to,...}` |
| 来源区分 | `media-analytics.logic.ts` `normalizeBySource()`；`MOCK_ADAPTER / GCOS_STORE / INTERNAL` 三源在前端 `sourceLabel()` 显式区分 |
| 增长数据 | `growth/funnel` 4 段 `IMPRESSION/CLICK/LEAD/CONVERSION`（`buildGrowthFunnel()`，`media-reliability.logic.ts:442-459`），`mock_events` 单列不混入；`growth/lead-sources` 返回 `sources[{source,count,share}]` |
| 缺口 | 去重仍依赖 metadata key 查询（无专用列/唯一索引），跨实例限流/去重不具备；浏览器 E2E §4.5 的 22–26 项 NOT_RUN |

### 1.12 商户 Media Dashboard — `IMPLEMENTED`

| 维度 | 证据 |
|---|---|
| 页面 | `apps/web/src/app/dashboard/media/**`：Home、Channels、Assets(+详情)、Distributions(+详情)、Analytics、Growth、Leads(+详情)、Attribution(+Campaign/Order 详情) 共 8 子域 + 详情 |
| 接线 | 所有页面调用真实 `/api/v1/media/*`（完整端点清单见 `MEDIA_FRONTEND_READINESS.md` §2）；统一 `MediaState` loading/empty/error/PermissionDenied、request_id、`errorMessage()`、CSRF、响应式 |
| 验证 | 静态与单测：`tsc --noEmit` exit 0、`vitest run` 20 files/306 tests passed、所有权文件 eslint 0 error / 9 既有 warning（2026-12-17 实跑，见 `MEDIA_FRONTEND_READINESS.md` §6） |
| 注意 | 该页 32 条浏览器断言本轮 **NOT_RUN**（见 §4），IMPLEMENTED 指实现与静态验证，不代表 E2E PASS |

### 1.13 平台 Media Operations — `IMPLEMENTED`（P0）

| 维度 | 证据 |
|---|---|
| 8 条只读 GET | `platform-media.controller.ts:84/112/132/151/171/200/224/249`：`overview/channels/assets/distributions/analytics/growth/leads/attribution`，全部 `@RequirePlatform('platform:ops:media:read')`（常量 :10）；无写路由 |
| fail-closed 401/403 | `platform/platform.guard.ts:65-95`：无/无效 `gcos_platform_session` → 401 `PLATFORM_UNAUTHENTICATED`；缺权限 → 403 `PLATFORM_FORBIDDEN`。真实 HTTP 证据 `docs/internal-readiness/next-security-boundary-commerce-final/HTTP_E2E_REPORT.md`（2026-12-17，team-lead 执行）H2 401、H10/H11 平台登录后 H12 `GET /platform/media/overview` 200 |
| 平台池 | `platform-media.controller.ts:39` 注入 `PLATFORM_DATABASE_POOL`；`distribution.worker.ts:4,320` 同样切换平台池；`media.module.ts` imports `PlatformDatabaseModule` 并注册 `PlatformGuard/PlatformMediaService`；`HTTP_E2E_REPORT.md` H9 未设 `PLATFORM_DATABASE_URL` 时启动失败（`PLATFORM_DATABASE_URL_REQUIRED`），不回退共享池 |
| 迁移与角色边界 | `infrastructure/db/0066_phase_platform_security_boundary.sql:67` 建 `gcos_platform_app`（NOSUPERUSER/NOBYPASSRLS）；:89-187 平台 RLS 分支改为 `current_user='gcos_platform_app'`（GUC 降级为审计输入）；:403-428 `ops_audit_entry` append-only，`actor_scope='PLATFORM'` 仅平台角色可写/可读。db-lead 隔离 PG16 实测 `DB_ROLE_AND_RLS_AUDIT_0066_DB_EVIDENCE.md` + `evidence/db/next_0066_db_verify.log`：**PASS=108 / FAIL=0 / exit 0**，0 条策略再引用平台 GUC，39 条基于角色 |
| 列一致性 | `platform-media.controller.ts:119` 已将 `last_health_check_at` 修复为 `last_health_at AS last_health_check_at`（本角色 12-17 早些时候发现的原缺陷已消除）；其余 7 个子域 SELECT 列已逐一对照 0060/0063 存在 |
| 审计 | `platform-media.controller.ts:46-61`：每次读取在**同一事务**写 `ops_audit_entry(actor_scope='PLATFORM', action='PLATFORM_MEDIA_READ', request_id)`，走平台池角色 |
| 未决 | 商户/买家会话 403 矩阵 NOT_RUN（`HTTP_E2E_REPORT.md` §3）；浏览器 32 条断言 NOT_RUN；403 行为仅有源码 + DB 层拒绝证据 |

### 1.14 审计与异常监控 — `PARTIALLY_IMPLEMENTED`

| 维度 | 证据 |
|---|---|
| 审计写入 | 对账：`media-distributions.service.ts:651-660`（MERCHANT + note + request_id）；公开追踪：`media-public-tracking.service.ts:96-100`（SYSTEM + request_id）；平台只读：`platform-media.controller.ts:50`（PLATFORM + request_id）；0066 RLS 保证 PLATFORM 行只能由平台角色写 |
| 异常检测 | `media-analytics.service.ts:895` 调 `detectVisitAnomalies()`；`media-analytics.logic.ts:174-201` 以前一窗口均值 50% 阈值得出异常日；`buildTodos()`（:227-259）产出待办；Home 页展示 todos，Analytics 页展示 anomalies |
| Worker 异常 | `distribution.worker.ts:46-68` 记录 PROCESSING/PUBLISHING 超时租约、FENCED attempt、UNKNOWN_RESULT 待对账；attempt 表前端可见 |
| 缺口 | 无统一「Media 异常监控」平台面板（平台侧仅有通用 Outbox/SLA 页面，不属于 Media 8 子域）；真 PG16 故障注入 3 场景尚未由 media-backend 执行（`HTTP_E2E_REPORT.md` §3 明确 NOT_RUN），因此异常处置闭环缺少故障注入验证 |

### 1.15 外部社交 OAuth / 真实平台发布 — `BLOCKED_EXTERNAL`

| 维度 | 证据 |
|---|---|
| 绑定固定 Mock | `media-channels.service.ts:28,120,195`：`auth_mode='MOCK'`，无真实 OAuth authorize/token/refresh 流程；`media.constants.ts` provider 目录仅 Mock |
| 投递固定 Mock | `channel-adapter/mock-channel.adapter.ts`：Mock 适配器按 caption/ref 标记模拟 SUCCEEDED/TIMEOUT/RATE_LIMITED 等；`distribution.worker.ts` 调用 `ChannelAdapterRegistry` 而非真实平台 SDK |
| 前端声明 | Channels 卡片写明「本页不会连接真实社交 OAuth」；分发页写明「当前投递适配器为内部 Mock」 |
| 结论 | Mock Adapter 成功**不得**写成真实社交平台发布成功；真实 OAuth 凭据、真实 Provider API、回调与配额属于任务外阻塞 |

---

## 2. 平台权限 P0 专项核对（team-lead 特别要求）

| 要求 | 结论 | 证据 |
|---|---|---|
| 8 条只读 GET | 满足 | `platform-media.controller.ts:84,112,132,151,171,200,224,249` |
| `@RequirePlatform('platform:ops:media:read')` | 满足（逐条） | 同上，每条 handler 上方均有该装饰器；权限常量 :10；0065 迁移已登记该权限位 |
| fail-closed 401/403 | 源码满足；401/200 有真实 HTTP 证据；403 矩阵 NOT_RUN | `platform.guard.ts:65-95`；`HTTP_E2E_REPORT.md` H2/H12；§3 表把商户/买家 403 矩阵标为 NOT_RUN |
| 平台池 | 满足 | `platform-media.controller.ts:39`、`distribution.worker.ts:4,320`、`media.module.ts` imports PlatformDatabaseModule；H9 缺 `PLATFORM_DATABASE_URL` 启动即失败、不回退 |
| 同名审计列一致性 | 满足 | reconcile 写入 `reason=<note>`、`request_id`（`media-distributions.service.ts:651-660`），schema `0032:89-100` 证实列为 `reason` 而非 `note`（源码注释写成「note 为必须列」属措辞不准，非运行缺陷）；平台读写入 `action/target/result/request_id`，列名一致 |
| 同名错误码一致性 | 基本满足，有命名差异 | 公开入口控制器注释与 `media.errors.ts` 已统一为 `SLUG_NOT_FOUND/LINK_GONE/RATE_LIMITED`（`media-public.controller.ts` 12-17 版）；`MEDIA_RATE_LIMITED` 仍在类型联合中声明但无构造点。门禁码实际为 `MEDIA_SCAN_NOT_CLEAN`（422）与 `MEDIA_CHANNEL_UNAVAILABLE`（422），与早期口头口径 `MEDIA_ASSET_NOT_CLEAN` 不一致；前端 `errorMessage()` 以服务端实际 code 原样展示，不伪造引导 |
| 平台池 DB 边界 | 满足且有实测 | 0066 Up/Down/ReUp 隔离 PG16：PASS=108/FAIL=0；0 条 GUC 平台策略、39 条角色策略；`gcos_app` 无法 `SET ROLE`、无法插 PLATFORM 审计、无法调用平台 replay 函数 |
| 平台 channels 列修复 | 已修复 | `platform-media.controller.ts:119` `last_health_at AS last_health_check_at`；本角色早前发现的原 42703 缺陷已消除（12-17 14:25 落盘） |

---

## 3. 证据等级说明

| 等级 | 含义 | 本报告中的对应证据 |
|---|---|---|
| L1 静态源码/迁移 | 文件路径 + 行号可直接复核 | §1 全部条目 |
| L2 单元测试 | 源码内 `*.test.ts` 与既有 vitest 日志 | `distribution.worker.test.ts`、`distribution-dispatch.scope.test.ts`、`media-phase2.test.ts`、`api_vitest_final.log`（41 worker tests，旧版） |
| L3 隔离真实进程 HTTP | team-lead 2026-12-17 真实 API 进程 + PG16 scratch 库 | `HTTP_E2E_REPORT.md` H1–H13（含平台 Media 401/200、公开追踪 404/410/429） |
| L4 隔离 DB 实测 | db-lead 0066 PG16 108 项断言 | `DB_ROLE_AND_RLS_AUDIT_0066_DB_EVIDENCE.md`、`next_0066_db_verify.log` |
| L5 浏览器 E2E | 真实 Web 页面 + 登录 + 断言 | **本轮 NOT_RUN**（见 §4） |

---

## 4. 未执行验证（NOT_RUN，一律不计 PASS）

| 项 | 状态 | 说明 |
|---|---|---|
| `MEDIA_FRONTEND_READINESS.md` 的 32 条浏览器断言 | **NOT_RUN** | 文档日期 2026-12-17；由本角色在上一任务交付给 qa-lead。**本轮（本任务）未真实执行其中任何一条**；不要再引用其作为 PASS 证据 |
| qa-lead 的浏览器 E2E 启动 | BLOCKED（上一任务时点） | qa-lead 曾报告 API 启动 `EXIT=124`；但本轮证据 `evidence/qa/api_3105.log`（2026-12-17 18:56:31）显示 API 已成功启动并映射全部 Media/PlatformMedia 路由，说明启动问题已解除；**断言本身仍未执行** |
| 商户/买家会话访问平台 API 的 403 矩阵 | NOT_RUN | `HTTP_E2E_REPORT.md` §3 明示未构造会话；仅有 401 + DB 角色拒绝证据 |
| Media DRAFT→queue→409 / UNKNOWN_RESULT→reconcile 的真实 HTTP | NOT_RUN | `HTTP_E2E_REPORT.md` §3 明示未构造商户会话与资产/渠道夹具 |
| 真 PG16 Media 故障注入 3 场景 | NOT_RUN | media-backend 正在补；**待最终报告**，本轮不引用为 PASS |
| 真 PG16 Outbox 并发 8 场景 | NOT_RUN | 非 Media 模块，仅说明不越界引用 |

---

## 5. 最严重 5 个缺口（按影响排序）

1. **外部真实社交 OAuth / 真实发布缺失（BLOCKED_EXTERNAL）**：所有渠道 `auth_mode='MOCK'`、所有投递经 Mock Adapter；Mock 成功绝不能计为真实平台发布成功。证据：`media-channels.service.ts:28,120,195`、`mock-channel.adapter.ts`、`distribution.worker.ts` adapter registry。
2. **重试与 UNKNOWN_RESULT 对账缺少真 PG16 故障注入闭环（PARTIALLY_IMPLEMENTED）**：源码、单测、fencing CAS 与前端表单均在，但并发/崩溃/掉线场景待 media-backend 最终报告；`HTTP_E2E_REPORT.md` §3 标 NOT_RUN。
3. **浏览器 E2E 32 条断言 NOT_RUN**：商户 Media Dashboard 仅有静态/Vitest 证据；`MEDIA_FRONTEND_READINESS.md`（2026-12-17）不得作为 PASS 引用；平台 403 矩阵同样 NOT_RUN。
4. **事件去重无专用幂等键列/唯一索引**：`media_traffic_event` 依赖 `metadata->>'event_idempotency_key'` 查询去重；内容追踪与 Analytics 的 dedupe 为尽力而为，进程内限流不跨实例；需后端/DB 迁移（建议后续 006x）。
5. **D-005 保留策略业务决策未定 + Lead 自动处置禁用**：后端可配置但默认 fail-closed、前端刻意只读；过期/匿名化真实处置链路尚未经业务批准与 E2E 验证（`media-leads.service.ts:420-510`、`leads/page.tsx`、team-lead 本轮前序确认）。

（低优先级一致性备注：`MEDIA_SCAN_NOT_CLEAN` vs 早期口径 `MEDIA_ASSET_NOT_CLEAN`、门禁 422 vs 409；`MEDIA_RATE_LIMITED` 声明无构造点；reconcile 源码注释称 note 为审计列但 schema 实际列为 `reason`。均不影响现有前端展示，已原样记录。）

---

## 6. 本轮纪律与可追溯性

- 未做任何 Git 操作；未写 I 盘；未连生产；未修改源码、Migration、配置；只新增本报告一个文件。
- 未改 `apps/web/**`、`apps/api/**`、`infrastructure/**`；未改 team-lead 锁定的其它交付文档。
- 对 media-backend 正在进行的 PG16 故障注入只引用其**当前代码状态**，不引用未产出的结果，明确标注「待最终报告」。
- 对上一任务 `MEDIA_FRONTEND_READINESS.md` 的 32 条断言标注日期 2026-12-17 且明确 NOT_RUN；未把未执行项写成 PASS。
