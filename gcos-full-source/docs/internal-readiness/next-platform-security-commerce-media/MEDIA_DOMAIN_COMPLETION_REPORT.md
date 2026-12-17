# MEDIA_DOMAIN_COMPLETION_REPORT

任务：GCOS-NEXT-PLATFORM-SECURITY-COMMERCE-AND-MEDIA-CLOSURE-001（阶段 3 · 八子域补齐 + 公开追踪 + 平台只读监控）
变更范围：`apps/api/src/media/**`（含 `channel-adapter/**`）。未改 `app.module.ts`、`ops/**`、`files/**`、`db/**`、`infrastructure/db/**`。

## 1. 实际落盘路由（前缀 `/api/v1`；商户路由 SessionGuard + MerchantRoleGuard，tenant 仅来自会话）

### 1.1 Distribution
| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| POST | `/media/distributions` | CREATE | body `CreateDistributionDto`：`asset_id!`(ULID) `channel_account_id!`(ULID) `caption?` `schedule_at?` `scheduled_at?`(别名，二者不一致 400) `idempotency_key?` `max_attempts?` `campaign_id?`。**初始 status='DRAFT'**；响应 `{ distribution, created: boolean, idempotent_replay: boolean }`（`idempotent_replay === !created`） |
| POST | `/media/distributions/:id/queue` | PUBLISH | body `{ reason?: string 1..200 }`；仅 DRAFT 可入队（否则 409 `MEDIA_STATE_CONFLICT`），同事务执行完整门禁（资产 CLEAN/ACTIVE、渠道 CONNECTED、provider enabled、capabilities、caption 长度、排期能力）；响应 `{ distribution, queued: true, reason }` |
| POST | `/media/distributions/:id/reconcile` | UPDATE | body `{ resolution: 'SUCCEEDED'\|'FAILED', external_id?: 1..120 [A-Za-z0-9._:-], note: string 3..500 }`；仅 `UNKNOWN_RESULT` 或 `reconciliation_required=true` 允许（否则 409）；generation CAS 失败 → 409 `MEDIA_FENCING_REJECTED`；同事务写 `ops_audit_entry(action='MEDIA_DISTRIBUTION_RECONCILE', actor_scope='MERCHANT', reason=note, request_id)`；响应 `{ distribution, resolution, reconciled: true, external_id }` |
| POST | `/media/distributions/:id/retry` | UPDATE | FAILED/DEAD_LETTER/CANCELLED 可重试；UNKNOWN_RESULT → 409 |
| POST | `/media/distributions/:id/cancel` | UPDATE | UNKNOWN_RESULT / PUBLISHING / PROCESSING → 409 |
| GET | `/media/distributions` | — | `status` @IsIn 10 值：DRAFT/QUEUED/PROCESSING/PUBLISHING/RETRY_WAIT/SUCCEEDED/FAILED/CANCELLED/DEAD_LETTER/UNKNOWN_RESULT |
| GET | `/media/distributions/:id` | — | 新增字段：generation, publish_intent_at, provider_idempotency_key, external_request_id, external_status, reconciliation_required, reconciled_at, published_at, last_attempt_id；attempts[] 新增 generation, idempotency_key, external_request_id, external_status, result_payload, adapter_name（status 仅 6 值） |

### 1.2 Tracking Links
| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| POST | `/media/tracking-links` | CREATE | body `CreateTrackingLinkDto`：`campaign_id!`(ULID，必填) `destination_path!` 必须匹配 `SAFE_DESTINATION_PATH_RE = /^\/(?!\/)(?!.*\.\.)[A-Za-z0-9\-._~/%]*$/`（与 `/t/:slug` 读路径复用同一函数 `isSafeDestinationPath`）`expires_at?`(ISO8601\|null，必须晚于当前时间否则 400) + 既有 utm_*/channel_account_id?/asset_id?。slug 由服务端 `crypto.randomInt` CSPRNG 生成 `^[0-9a-z]{10}$`，并 `ON CONFLICT (slug) DO NOTHING` 重试 6 次 |
| PATCH | `/media/tracking-links/:id` | UPDATE | body `{ is_active: boolean }`，返回 TrackingLink |
| GET | `/media/tracking-links` | — | 项含 `slug/destination_path/expires_at/is_active/click_count/last_click_at` |

### 1.3 Leads 留存策略与重复检测
| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | `/media/leads/retention-policy` | — | 无记录返回默认：`{ policy_id: null, retention_days: null, auto_expire_enabled: false, auto_anonymize_enabled: false, purge_mode: 'MARK_EXPIRED', decision_status: 'PENDING_BUSINESS_DECISION', pending_business_decision: true, updated_at: null }` |
| PATCH | `/media/leads/retention-policy` | UPDATE | body `{ retention_days?: 1..3650\|null, auto_expire_enabled?: boolean, auto_anonymize_enabled?: boolean }` 部分更新。`auto_expire_enabled=true` 且无 retention_days → 400；`auto_anonymize_enabled=true` 需 auto_expire=true 且有 retention_days，否则 400。映射：auto_expire_enabled→`enabled`，auto_anonymize_enabled→`purge_mode='ANONYMIZE'`（否则 `MARK_EXPIRED`）；启用后 `decision_status='BUSINESS_DECISION_RECORDED'` |
| GET | `/media/leads`、`/media/leads/:id` | — | 新增 `duplicate_of_lead_id: string\|null`、`duplicate_count: number`（email→phone→name 规范化键，仅标记不合并，最多扫描同租户 5000 条） |

### 1.4 Analytics
- 既有 `days: 7|14|30` 保留；新增 `from`/`to`（ISO8601）。**修正 team-lead 口述**：`from` 与 `to` 必须成对——只给其一 → 400；`days` 与 `from/to` 同时给 → 400；`to <= from` → 400。缺省 `days=14` 走原逻辑。
- 五个 analytics 端点（overview/channels/content/quality/anomalies）**全部**经 `resolveWindow(query, now)` 解析，响应回显 `window: { days, from, to, timezone: 'UTC' }`。
- 每个 analytics 响应新增：`raw_events`、`deduplicated_events`、`dedup_key: 'metadata.event_idempotency_key'`（口径：`media_traffic_event.metadata->>'event_idempotency_key'` 去重，缺失回退 row id）。

### 1.5 Growth
| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/media/growth/funnel?from=&to=`（或 `days`/缺省 14 天） | `{ window, stages: [{ stage: 'IMPRESSION'\|'CLICK'\|'LEAD'\|'CONVERSION', count, conversion_rate }], visits, mock_events, simulated_traffic_excluded: true, attribution_model }`。conversion_rate = 本阶段/前一阶段（4 位小数），首阶段=0。`source_type='MOCK_ADAPTER'`/`metadata.adapter='mock'` 的事件只计入 `mock_events`，永不混入 stages |
| GET | `/media/growth/lead-sources?from=&to=` | `{ window, total, sources: [{ source, count, share }] }`，source = 来源渠道 provider_code，缺省 `UNKNOWN` |

## 2. 平台只读 Media 监控（新文件 `platform-media.controller.ts`，已注册进 `MediaModule.controllers`）
- 守卫：`@UseGuards(PlatformGuard)` + 每个 handler `@RequirePlatform('platform:ops:media:read')`（0065 已落库该权限位；PlatformGuard 只读 handler 元数据，故注解放在方法上）。普通商户会话（无平台 cookie）→ 401；平台角色无该位 → 403。
- 全部 GET，只读：`/api/v1/platform/media/overview|channels|assets|distributions|analytics|growth|leads|attribution`。
- 每条 SQL 都在 `withPlatformContext(pool, 'platform:'+actorId, …)` 事务内执行（`set_config('app.platform_ops_scope','1',true)` + `app.platform_actor_id`），不依赖 superuser/BYPASSRLS；商户作用域路由的 RLS 未放宽。
- 响应信封：`{ subdomain, read_only: true, cross_tenant: true, tenant_scoped: true, items: [...], not_implemented: items.length === 0 }`；所有 items 带 `tenant_id`；不返回 lead 联系方式/凭据/result_payload。
- 每次读取在同一事务写入 `ops_audit_entry(actor_scope='PLATFORM', action='PLATFORM_MEDIA_READ', target='platform/media/<subdomain>')`。
- 注册：`MediaModule` 的 `controllers: [MediaController, MediaPublicController, PlatformMediaController]`、`providers` 追加 `MediaPublicTrackingService, PlatformMediaService, PlatformGuard`。**未改 `app.module.ts`**（其 imports 已含 MediaModule）。

## 3. 匿名公开追踪 `GET /api/v1/t/:slug`（`media-public.controller.ts` + `media-public-tracking.service.ts`）
- 无 SessionGuard / 不读 Cookie / 不要求任何头。
- 成功 200：`{ ok: true, data: { slug, destination_path, deduplicated }, request_id }`——仅此 2 个业务字段 + deduplicated，无 tenant/merchant/内部 ID。
- 错误（统一 JSON envelope `{ error: { code, message, request_id, retryable, details? } }`）：
  - 404 `SLUG_NOT_FOUND`：slug 格式非法 / 不存在 / **存储的 destination_path 不匹配安全正则（fail-closed，与不存在不可区分）**
  - 410 `LINK_GONE`：`is_active=false` 或 `expires_at <= now`，两者 message 完全相同
  - 429 `RATE_LIMITED`：IP+slug 滑动窗口超限（details.retry_after_seconds）
- 限流：进程内滑动窗口，`MEDIA_PUBLIC_RATE_LIMIT_WINDOW_MS`（默认 60000）、`MEDIA_PUBLIC_RATE_LIMIT_MAX`（默认 60）；多实例需网关/Redis（响应头 `X-RateLimit-Scope: in-process`、`X-RateLimit-Limit`、`Cache-Control: no-store`、`Referrer-Policy: no-referrer`）。
- 审计：每次访问（OK / DEDUPLICATED / NOT_FOUND / GONE / UNSAFE_TARGET / RATE_LIMITED）写 `ops_audit_entry(actor_scope='SYSTEM', actor_id='system:media-public-redirect', action='MEDIA_PUBLIC_REDIRECT', target=slug)`；审计失败不影响跳转。
- 计数：每次成功访问 `UPDATE media_tracking_link SET click_count = click_count + 1, last_click_at = $now`。
- 去重：同 `(slug, 客户端指纹)` 在 `MEDIA_PUBLIC_DEDUPE_WINDOW_SECONDS`（默认 60s）内只写一次 `media_traffic_event(CLICK, source_type='GCOS_STORE')` + `media_attribution_touch(CLICK)`；重复点击仍递增 click_count，响应 `deduplicated: true`。
- 不落库原始 IP/UA：`visitor_ref = 'pub_' + sha256(salt|ip|ua)[:32]`，salt 为进程内存随机值（重启轮换）。
- 跨租户读取说明：匿名无租户上下文，slug 查找在平台双 GUC 下进行（actor `system:media-public-redirect`），这是 FORCE RLS 下按全局 slug 定位的唯一路径；返回值仅 slug + 已校验目标。

## 4. 子域补齐摘要
- Home：`homeOverview` 既有；`usage` 未变；D-005 留存建议值 `PROPOSED_LEAD_RETENTION_DAYS = 365`（仅提案，默认不启用）。
- Channel Center / Content Asset：未改逻辑；归档/删除/取消门禁已把 `PUBLISHING` 计入 ACTIVE 状态。
- Distribution：见 §1.1 与 MEDIA_DISTRIBUTION_RELIABILITY_REPORT.md。
- Traffic Analytics：见 §1.4（事件去重口径 `metadata.event_idempotency_key`）。
- Growth：见 §1.5（漏斗不混模拟数据、Lead 来源）。
- Leads：见 §1.3；留存策略 `decision_status` 默认 `PENDING_BUSINESS_DECISION`，未实现自动删除作业（`enabled=false` 时无副作用；`runRetentionPolicy` 方法未接线，待业务决策）。
- Attribution & Campaign：归因模型 FIRST_TOUCH/LAST_TOUCH/LINEAR 未变；`ATTRIBUTION_RULE_VERSION='v1'` 常量已定义但**未写入 DB、未在响应暴露**（0063 无对应列）——建议 0066 增加 `media_order_attribution.attribution_rule_version TEXT NOT NULL DEFAULT 'v1'`。

## 5. D-005（Lead 保留期，建议值，待业务决定）
- 建议 `retention_days = 365`（`LEAD_RETENTION_MIN_DAYS=1`，`LEAD_RETENTION_MAX_DAYS=3650`），`purge_mode='MARK_EXPIRED'` 优先（仅打 `expired_at`，可恢复），`ANONYMIZE` 为可选更激进模式（重写联系方式、写 `anonymized_at`，不可恢复）。
- 默认 `enabled=false`、`decision_status='PENDING_BUSINESS_DECISION'`；任何自动过期在业务书面确认前不得开启。

## 6. D-006（发布结果不确定时的 Adapter 查询 / 幂等 / 恢复协议建议）
- 幂等键格式 `media-pub:<distributionId>:publish`，创建草稿即持久化，重试/恢复永不重算。
- Adapter 契约：`publishReliable(request)` 必须返回 `uncertain: boolean`；`queryResult({ providerIdempotencyKey })` 必须返回 `{ found, state, externalRequestId, platformPostRef, publishedAt, payload, uncertain }`，`state ∈ PUBLISHED|FAILED|NOT_FOUND|PENDING|UNKNOWN`。
- 恢复协议：`uncertain` → `UNKNOWN_RESULT`；恢复/租约过期重领时必须先 `queryResult`；`NOT_FOUND` 才允许再发布；`STILL_UNKNOWN` 保持不动并退避 30s；`PUBLISHED` → 对账成功写 `reconciled_at/published_at`；人工对账需 `resolution ∈ SUCCEEDED|FAILED` + 3..500 note + 审计。
- 真实 Provider 接入前需补充：provider 侧幂等窗口 > 本系统最大重试跨度；`queryResult` 的读一致性级别；rate-limit 额度与 429 退避。

## 7. 待决问题 / 偏离
1. `/t/:slug` 错误码按 team-lead 最新口径为 `SLUG_NOT_FOUND` / `LINK_GONE` / `RATE_LIMITED`（早先消息中的 `MEDIA_PUBLIC_*` 已弃用）。
2. analytics `from`/`to` 语义：必须成对；只给其一 400；`days` 与 `from/to` 混用 400。
3. `ATTRIBUTION_RULE_VERSION` 无 DB 列、未暴露。
4. `media_traffic_event` 无专用幂等键列/唯一索引：去重依赖 `metadata->>'event_idempotency_key'` 查询，建议追加列 + 唯一索引。
5. worker 的自动对账依赖 claim 条件包含 `UNKNOWN_RESULT`，属于平台 worker（`system:media-worker`）跨租户运行。
6. 本报告未覆盖真实 PG16 上 0063 的集成验证（由 db-lead/qa-lead 执行）；本模块仅在 Fake Pool 单测与 tsc 下验证。

## 8. 实测结果（原始计数）
- `cd apps/api && ./node_modules/.bin/tsc --noEmit -p tsconfig.json` → exit 0，0 error（全仓）。
- `./node_modules/.bin/vitest run src/media` → 12 files passed，**345 passed**（既有 284 + worker 新增 18 + media-phase2 新增 43；其中既有 10 个文件 284 项未改）。
- `./node_modules/.bin/vitest run`（全量）→ exit 0，**200 passed | 20 skipped (220 files)**，**1804 passed | 215 skipped (2019 tests)**，0 failed。
- 未执行：真实 PG16 上应用 0063/0065 后的 HTTP 集成测试（属 db-lead / qa-lead 范围）。本报告不声称该项 PASS。

## 9. 第二轮任务遗留项核对（GCOS-NEXT-SECURITY-BOUNDARY-AND-COMMERCE-FINAL-CLOSURE-001）

### 9.1 平台池切换（0066）
- `platform-media.controller.ts:6,38`：`PlatformMediaService` 注入 `PLATFORM_DATABASE_POOL`（平台角色池），`withPlatformContext(this.pool, 'platform:'+actorId, …)` 走平台池；不再使用共享 `DATABASE_POOL`（gcos_app）。
- `media-tracking.service.ts`：`media-public-tracking.service.ts:4,55` 注入 `PLATFORM_DATABASE_POOL`，匿名 `/t/:slug` 的全局 slug 查找与 `ops_audit_entry` 审计写均走平台池。
- `media.module.ts:16,33`：`imports: [PlatformDatabaseModule]`（显式引入 backend-lead 的 `@Global()` 模块）；未改 `app.module.ts`。
- 0066 后 `gcos_app` 即使设 platform GUC 也读不到跨租户行：本模块两处平台作用域访问均不再依赖该路径。

### 9.2 遗留项逐条
| 项 | 结论 |
|---|---|
| `MEDIA_RATE_LIMITED` 限流器 | 匿名 `/t/:slug` 超限返回 HTTP 429，`error.code = 'RATE_LIMITED'`，头 `X-RateLimit-Scope: in-process`、`X-RateLimit-Limit`；`MediaErrorCode` 中的 `MEDIA_RATE_LIMITED` 保留但 media 目录无构造点（未用于 `/t/:slug`）。前端 `isRateLimitedCode()` 已同时兼容两种命名。 |
| DRAFT 状态 HTTP 行为 | 已实现：`POST /media/distributions` → `status='DRAFT'`；`POST /media/distributions/:id/queue` 仅 DRAFT 可入队，非 DRAFT → 409 `MEDIA_STATE_CONFLICT`，门禁失败 → 422 `MEDIA_SCAN_NOT_CLEAN` / `MEDIA_CHANNEL_UNAVAILABLE`。证据：服务层代码 `media-distributions.service.ts` `create()`/`queue()`；HTTP 级验证由 qa-lead 执行（media-backend 未起 HTTP 服务器）。 |
| Lead 自动保留期清理 | 保持默认禁用：`media_lead_retention_policy.enabled=false`、`decision_status='PENDING_BUSINESS_DECISION'`；无自动删除作业接线；`PATCH /media/leads/retention-policy` 仅在商户显式 `auto_expire_enabled=true` 且给出 `retention_days` 时才置 `enabled=true`（需业务确认，D-005 候选值 365 天 / `MARK_EXPIRED` 优先 / `ANONYMIZE` 可选且不可逆）。 |
| `file_id` 强一致引用 | 0063 已用 BEFORE INSERT/UPDATE 触发器 `gcos_media_asset_version_file_guard`（SECURITY INVOKER，`file_object` 同租户存在性，否则 23503 `MEDIA_ASSET_VERSION_FILE_MISSING`），缺失历史行由 `media_asset_version_missing_file_v` 暴露。评估：触发器已等价强制同租户存在性，且比 FK 多一层租户一致性校验（FK 只能约束 id、不能约束 tenant_id 相同）；**不向 db-lead 提 0067 需求**。 |
| 下载拒绝审计 / Outbox-SLA 独立权限 | 非 media 所有权（`files/**`、`ops/**`、`infrastructure/db/**`），media-backend 未核改。 |
| Media API 与前端权限/状态/错误码一致 | 状态 10 值（DRAFT/QUEUED/PROCESSING/PUBLISHING/RETRY_WAIT/SUCCEEDED/FAILED/CANCELLED/DEAD_LETTER/UNKNOWN_RESULT）与 0063 CHECK 一致；attempt 6 值（PROCESSING/SUCCEEDED/FAILED/TIMEOUT/UNKNOWN/FENCED）；`/t/:slug` 404 `SLUG_NOT_FOUND` / 410 `LINK_GONE` / 429 `RATE_LIMITED`；create 响应同时含 `created` 与 `idempotent_replay`。 |

### 9.3 八子域完整性（已实现 / 缺什么）
| 子域 | 已实现 | 缺什么 / 限制 |
|---|---|---|
| Home | `GET /media/home/overview`、`GET /media/usage`（复用 0060 表） | 无套餐配额明细（`limits` 未建模，未伪造） |
| Channel | `GET /media/channels/providers`、CRUD-ish：bind/list/get/health-check/pause/resume/disconnect | 健康检查为 Mock（无真实社交 OAuth/API，按纪律冻结） |
| Asset | import/list/get/update/archive/delete/createVersion/review（CLEAN 门禁） | 真实对象存储上传/扫描由 `files/**` 提供，media 只存 `file_id` 逻辑引用 |
| Distribution | DRAFT 创建 → queue → worker 可靠发布（claim/intent/外部调用/finalize CAS）→ retry/cancel/reconcile；attempt 全字段可追溯 | 真实 Provider 未接入（只有 Mock adapter）；自动对账依赖 `MEDIA_WORKER_ENABLED=1` |
| Analytics | overview/channels/content/quality/anomalies + refresh；`from/to` 窗口、`window` 回显、`raw_events/deduplicated_events/dedup_key` | 去重键存于 `metadata->>'event_idempotency_key'`，无专用列/唯一索引（建议后续迁移） |
| Growth | insights list/recompute/ack/action/dismiss；`GET /media/growth/funnel`（4 段，mock 流量单列 `mock_events`）、`GET /media/growth/lead-sources` | 无 AI 生成（按纪律）；漏斗阶段名对外为 `IMPRESSION/CLICK/LEAD/CONVERSION` |
| Leads | CRUD-lite、notes、activity、`duplicate_of_lead_id`/`duplicate_count`、留存策略 GET/PATCH（默认禁用） | 自动过期/匿名化作业未接线（等 D-005 业务确认）；重复检测为页内规范化键比对（最多 5000 条） |
| Attribution & Campaign | campaigns CRUD/status/performance；tracking-links list/create/PATCH `is_active`；attribution ingest/orders/compute/get；FIRST_TOUCH/LAST_TOUCH/LINEAR；`ATTRIBUTION_RULE_VERSION='v1'` 常量 | `attribution_rule_version` 无 DB 列、未在响应暴露（建议 0066+ 加列）；`media_order_attribution` 依赖内部 Mock 订单链路 `order_no` |

### 9.4 真实 PG16 故障注入
- 状态：**NOT EXECUTED**（media-backend 无隔离 PG16 口令；不改 db-lead/qa-lead 共享验证容器）。详见 `evidence/media/PG16_WORKER_FAULT_INJECTION_STATUS.md`（含给 qa-lead 的 3 场景 psql 执行步骤）。
- Mock 适配器通过 ≠ 真实社交平台发布成功；本模块**未**做真实社交发布。
