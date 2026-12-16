# GCOS Media 原生后端模块 — 数据库模型（迁移 0060）

- Up：`infrastructure/db/0060_phase_media_native_core.sql`
- Down：`infrastructure/db/0060_phase_media_native_core.down.sql`
- 范围：15 张 `media_*` 表（1 张全局只读目录 + 14 张租户表）、RLS 策略、最小权限授权、3 条 mock provider 种子。**不创建任何函数、触发器、类型或扩展。**

## 0. 迁移文件哈希（sha256）

| 文件 | sha256 |
| --- | --- |
| `infrastructure/db/0060_phase_media_native_core.sql` | `ade77418a120f39e22307188ead4d1941795d8fcaedb63b92d863861f5122104` |
| `infrastructure/db/0060_phase_media_native_core.down.sql` | `98407b1244772bbb2b99f8ebbae184d4704dbbc431693410012922f5c41f983b` |

验证命令：`sha256sum infrastructure/db/0060_phase_media_native_core.sql infrastructure/db/0060_phase_media_native_core.down.sql`（工作区根目录）。

## 1. 迁移结构

- Up：单事务 `BEGIN; ... COMMIT;`。
  1. 前置 DO 块：校验 `gcos_app` 角色存在且非 SUPERUSER / 非 BYPASSRLS；校验 `public.gcos_tenant_id()`、`public.tenant`、`public.customer_order`、`public.merchant_entity_binding` 存在（依赖 0001/0006/0043/0050 等既有迁移）。
  2. `media_channel_provider` 建表 → 种子 3 个 mock provider（`ON CONFLICT (code) DO NOTHING`）→ ENABLE + FORCE RLS → 仅 SELECT 策略 → `REVOKE ALL ... FROM PUBLIC` → `GRANT SELECT ... TO gcos_app`。种子刻意放在 ENABLE/FORCE RLS **之前**，迁移角色无需 INSERT 策略。
  3. 其余 14 张租户表建表、索引、约束。
  4. DO 循环对 14 张表 `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY`，`DROP POLICY IF EXISTS` 后重建 `<table>_tenant_platform_isolation`。
  5. `REVOKE ALL ... FROM PUBLIC`；按表分类 `GRANT ... TO gcos_app`；防御性 `REVOKE DELETE, TRUNCATE ... FROM gcos_app`。
- 幂等性：全部 `CREATE TABLE IF NOT EXISTS`、`CREATE [UNIQUE] INDEX IF NOT EXISTS`、约束 `IF NOT EXISTS`（内联/`ADD CONSTRAINT IF NOT EXISTS` 不可用之处采用新建表内联定义）、策略 `DROP POLICY IF EXISTS` 后重建、种子 `ON CONFLICT DO NOTHING`、DO 块本身幂等（重复执行 Up 不报错）。
- Down：单事务，先显式 `DROP POLICY IF EXISTS`（`media_channel_provider_read_all` + 14 条 `<table>_tenant_platform_isolation`），再按 FK 安全顺序（子表先于父表）`DROP TABLE IF EXISTS` 15 张表：`media_order_attribution → media_attribution_touch → media_lead_activity → media_lead → media_growth_insight → media_analytics_daily → media_traffic_event → media_distribution_attempt → media_distribution → media_tracking_link → media_campaign → media_asset_version → media_asset → media_channel_account → media_channel_provider`。Up 未创建函数/触发器/类型，故 Down 无需恢复其他对象；不触碰 0060 之外的任何对象。

## 2. 表清单（15）

| # | 表 | 类别 | RLS | gcos_app 权限 |
| --- | --- | --- | --- | --- |
| 1 | `media_channel_provider` | 全局只读目录（非租户） | ENABLE+FORCE，仅 `media_channel_provider_read_all FOR SELECT USING (true)` | SELECT |
| 2 | `media_channel_account` | 租户表 | 租户/平台隔离策略 | SELECT, INSERT, UPDATE |
| 3 | `media_asset` | 租户表 | 同上 | SELECT, INSERT, UPDATE |
| 4 | `media_asset_version` | 租户表 | 同上 | SELECT, INSERT, UPDATE |
| 5 | `media_campaign` | 租户表 | 同上 | SELECT, INSERT, UPDATE |
| 6 | `media_tracking_link` | 租户表 | 同上 | SELECT, INSERT, UPDATE |
| 7 | `media_distribution` | 租户表 | 同上 | SELECT, INSERT, UPDATE |
| 8 | `media_distribution_attempt` | 租户表 | 同上 | SELECT, INSERT, UPDATE |
| 9 | `media_traffic_event` | 租户表 · **追加写** | 同上 | SELECT, INSERT |
| 10 | `media_analytics_daily` | 租户表 | 同上 | SELECT, INSERT, UPDATE |
| 11 | `media_growth_insight` | 租户表 | 同上 | SELECT, INSERT, UPDATE |
| 12 | `media_lead` | 租户表 | 同上 | SELECT, INSERT, UPDATE |
| 13 | `media_lead_activity` | 租户表 · **追加写** | 同上 | SELECT, INSERT |
| 14 | `media_attribution_touch` | 租户表 · **追加写** | 同上 | SELECT, INSERT |
| 15 | `media_order_attribution` | 租户表 | 同上 | SELECT, INSERT, UPDATE |

- 可变表 11 张：`media_channel_account, media_asset, media_asset_version, media_campaign, media_tracking_link, media_distribution, media_distribution_attempt, media_analytics_daily, media_growth_insight, media_lead, media_order_attribution`。
- 追加写 3 张：`media_traffic_event, media_lead_activity, media_attribution_touch`（无 UPDATE/DELETE 授权；更正以追加新事实表达）。
- 任何表都不向 `gcos_app` 授予 `DELETE` 或 `TRUNCATE`；`PUBLIC` 对全部 15 张表 `REVOKE ALL`。
- 软删除：`media_channel_account / media_asset / media_lead` 使用 `deleted_at`；其余表为事实/历史表不可删。

## 3. 公共列约定

- 主键：`id CHAR(26)`（应用层 `newUlid()` 生成，Crockford base32 26 位）。
- 租户列：`tenant_id CHAR(26) NOT NULL REFERENCES public.tenant(id)`。
- 商户列：`merchant_id CHAR(26) NOT NULL`。**不是 `tenant_id` 的别名**：写入前由 `resolveMerchantId()` 从 `public.merchant_entity_binding`（`0043:89`，`UNIQUE(tenant_id)`）读取 `status='ACTIVE'` 行的 `entity_id`（→ `identity_entity`）；无绑定则整个写操作以 `MEDIA_MERCHANT_BINDING_REQUIRED` 失败。详见 `MEDIA_DOMAIN_ARCHITECTURE.md` §4。
- 时间：全部 `TIMESTAMPTZ`（UTC）；`media_analytics_daily.day` 为 `DATE`（UTC 日历日）。
- 枚举：使用 `TEXT + CHECK (...)`，不在 DB 层建 ENUM 类型（Down 可完全回滚，且与应用层常量解耦）。

## 4. 逐表要点

### 4.1 `media_channel_provider`（全局目录）
- PK `code`（CHECK `^[a-z][a-z0-9_]{1,63}$`）、`display_name`(1..120)、`capabilities JSONB`、`enabled BOOLEAN`、`created_at/updated_at`。
- 种子（全部 `mock_*`，`enabled = true`）：
  - `mock_social_feed`：`{image:true, video:true, text:true, max_caption:2200, schedulable:true}`
  - `mock_video_channel`：`{image:false, video:true, text:true, max_caption:1500, schedulable:true}`
  - `mock_shop_broadcast`：`{image:true, video:false, text:true, max_caption:500, schedulable:false}`

### 4.2 `media_channel_account`
- `provider_code → media_channel_provider(code)`；`external_account_ref`、`display_name`、`status ∈ (CONNECTED, DISCONNECTED, AUTH_EXPIRED, INSUFFICIENT_SCOPE, PAUSED, ERROR)`、`auth_mode CHECK (auth_mode='MOCK')`（本阶段只允许 Mock）、`granted_scopes TEXT[]`、`token_expires_at`、`last_health_at / last_health_status / last_error`、`created_by`、`created_at/updated_at`、`deleted_at`。
- 索引：`(tenant_id, deleted_at)`；部分唯一索引 `(tenant_id, provider_code, external_account_ref) WHERE deleted_at IS NULL AND external_account_ref IS NOT NULL`（同租户同 provider 下未删除的外部账号引用唯一；`external_account_ref` 为空时不约束）。

### 4.3 `media_asset`
- `title`(1..200)、`description`、`category`、`tags TEXT[]`（GIN 索引）、`cover_file_id CHAR(26)`（逻辑引用 `file_object.id`，无 FK）、`status ∈ (DRAFT, ACTIVE, ARCHIVED, DELETED)`、`review_status ∈ (NOT_REQUIRED, PENDING, APPROVED, REJECTED)`、`current_version >= 1`、`source_type ∈ (UPLOAD, IMPORT)`、`created_by`、`archived_at`、`deleted_at`。
- 索引：`(tenant_id, status)`、`GIN(tags)`。
- 创建/新版本后：当前版本 `scan_status = CLEAN` 且资产处于 `DRAFT` → `ACTIVE`；否则保持 `DRAFT`（扫描门）。

### 4.4 `media_asset_version`
- `asset_id → media_asset(id)`；`version_no >= 1`；`UNIQUE (asset_id, version_no)`；`file_id CHAR(26)`（逻辑引用 `file_object.id`，无 FK）、`file_name`、`content_type`、`size_bytes >= 0`、`sha256`（可空，`^[0-9a-f]{64}$`）、`scan_status ∈ (UPLOADED, PENDING_SCAN, SCANNING, CLEAN, INFECTED, SCAN_FAILED, QUARANTINED)`。
- 索引：`(tenant_id, file_id)`。
- 为什么 `file_id` 不建 FK：`file_object.purpose` CHECK 仅允许 `product_cover` / `digital_delivery`，且 `src/files/**` 属其他所有权域；Media 导入允许没有 `file_object` 行（此时取 DTO 元数据并 `PENDING_SCAN`）。当 `file_id` 存在时服务以 `file_object` 的元数据为准并映射扫描状态（`clean→CLEAN`、`pending→PENDING_SCAN`、其他/`skipped`→不可发布状态），不伪造 `CLEAN`。

### 4.5 `media_campaign`
- `name`(1..120)、`objective`、`status ∈ (DRAFT, ACTIVE, PAUSED, ENDED)`、`starts_at`、`ends_at`、`created_by`；CHECK `ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at`；索引 `(tenant_id, created_at DESC)`。

### 4.6 `media_tracking_link`
- `campaign_id → media_campaign(id)`（可空）；`slug TEXT NOT NULL UNIQUE CHECK (slug ~ '^[0-9a-z]{10}$')`（10 位 base36）；`destination_path`（必须以 `/` 开头且不得为 `//` 或包含 `..`/scheme，CHECK `~ '^/[^/].{0,298}$' OR destination_path = '/'`）；UTM 四列；`channel_account_id`、`asset_id`；索引 `(tenant_id, campaign_id)`。

### 4.7 `media_distribution`（发布任务）
- 维度和来源：`asset_id → media_asset(id)`、`channel_account_id → media_channel_account(id)`、`campaign_id → media_campaign(id)`（**附加扩展列**：可空活动维度，便于 worker 给 `MOCK_ADAPTER` 流量事件写入 `campaign_id`；这是相对旧草案的新增列，已在迁移内注释）、`idempotency_key`(1..200)、`caption`、`schedule_at`、`created_by`、`request_id`（入队请求的 request_id）。
- 状态：`status ∈ (DRAFT, QUEUED, PROCESSING, RETRY_WAIT, SUCCEEDED, FAILED, CANCELLED, DEAD_LETTER)`，默认 `DRAFT`（HTTP 只产生 `QUEUED` 及之后状态）。
- 重试/租约：`attempt_count >= 0`、`max_attempts 1..10`（默认 3）、`next_attempt_at`、`lease_owner`、`lease_until`、`result JSONB`、`error_code`、`error_message`、`platform_post_ref`、`cancelled_at`。
- 约束/索引：
  - `UNIQUE (tenant_id, idempotency_key)` `media_distribution_tenant_idempotency_uq` —— 幂等键按租户唯一，插入用 `ON CONFLICT (tenant_id, idempotency_key) DO NOTHING`，重放时比对请求指纹（相同时返回原记录 200 + `idempotent_replay: true`；不同时 409 `MEDIA_IDEMPOTENCY_CONFLICT`）。
  - `(tenant_id, status, next_attempt_at)`；`(tenant_id, created_at DESC)`；
  - 部分索引 `(status, next_attempt_at) WHERE status IN ('QUEUED','RETRY_WAIT')`（到期领取）；
  - 部分索引 `(lease_until) WHERE status = 'PROCESSING'`（租约过期重领）。

### 4.8 `media_distribution_attempt`（每次尝试一行）
- `distribution_id → media_distribution(id)`；`attempt_no >= 1`；`UNIQUE (distribution_id, attempt_no)`；`status ∈ (PROCESSING, SUCCEEDED, FAILED, TIMEOUT)`；`worker_id`、`error_code`、`error_message`、`request_id`、`started_at`、`finished_at`；索引 `(tenant_id, started_at DESC)`。
- 租约过期被重新 claim 时，旧的 `PROCESSING` attempt 会被标记 `TIMEOUT` / `error_code='LEASE_EXPIRED'`。

### 4.9 `media_traffic_event`（追加写）
- `event_type ∈ (IMPRESSION, CLICK, VISIT)`；`source_type ∈ (MOCK_ADAPTER, GCOS_STORE, INTERNAL)`；维度 `channel_account_id / asset_id / distribution_id / campaign_id / tracking_link_id`；`visitor_ref`；`occurred_at`；`metadata JSONB`（mock 流量携带 `mock:true, simulated:true, adapter:'mock', provider_code, distribution_id, attempt_no, platform_post_ref, event_order`）。
- 索引：`(tenant_id, occurred_at)`、`(tenant_id, event_type, source_type)`、`(tenant_id, distribution_id)`。
- 仅 SELECT/INSERT 授权；无 UPDATE/DELETE。

### 4.10 `media_analytics_daily`（幂等日汇总）
- 维度键：`(tenant_id, day, channel_account_id, asset_id, source_type)` `UNIQUE media_analytics_daily_key_uq`。
- `channel_account_id CHAR(26) NOT NULL DEFAULT ''`、`asset_id CHAR(26) NOT NULL DEFAULT ''`：**空串是“无维度”哨兵**。`CHAR(26)` 存储时会补空格，但 `bpchar` 比较忽略尾随空格，因此与 `''` 比较相等，UNIQUE 约束把所有哨兵行视为同一键（迁移内 `COMMENT ON COLUMN` 已说明）。
- 指标：`impressions / clicks / visits / leads / orders / revenue_minor BIGINT >= 0`、`currency CHAR(3)`（默认 `'CNY'`，取自订单 `pricing_currency` 时会写入对应值）、`created_at/updated_at`。
- `source_type` 语义：真实流量桶取 `TRAFFIC_SOURCE_TYPES` 之一；线索桶用哨兵 `'LEAD'`（`ROLLUP_LEAD_SOURCE`）；归因桶用哨兵 `'ATTRIBUTION'`（`ROLLUP_ATTRIBUTION_SOURCE`，仅 `PRIMARY_ATTRIBUTION_MODEL='LAST_TOUCH'` 且订单 `paid`）。哨兵值只存在于汇总表，不会出现在 `media_traffic_event`。
- 刷新策略：`POST analytics/refresh` 对指定日或最近 N 天（默认 30，上限 90）先按真实事件/线索/归因重算并 `INSERT ... ON CONFLICT DO UPDATE`（绝对赋值而非累加，天然幂等）；worker 成功发布后 best-effort 刷新当天。

### 4.11 `media_growth_insight`
- `insight_type`（PERFORMANCE/CONTENT/CHANNEL/TRAFFIC/RELIABILITY）、`severity ∈ (INFO, LOW, MEDIUM, HIGH)`、`entity_type`（TENANT/ASSET/CHANNEL）、`entity_id`、`rule_code`、`rule_version`、`title`、`summary`、`evidence JSONB`、`metric_snapshot JSONB`、`status ∈ (OPEN, ACKNOWLEDGED, ACTIONED, DISMISSED)`、`action_note`。
- 去重：部分唯一索引 `media_growth_insight_live_uq (tenant_id, rule_code, entity_type, entity_id) WHERE status IN ('OPEN','ACKNOWLEDGED')`。重算使用 `INSERT ... ON CONFLICT (tenant_id, rule_code, entity_type, entity_id) WHERE status IN ('OPEN','ACKNOWLEDGED') DO UPDATE`，live 洞察原地刷新并保留其 id；已 `DISMISSED/ACTIONED` 的旧洞察不阻塞新洞察生成（但若同一规则已不再命中，不会关闭旧洞察——旧洞察由用户 dismiss/action 或后续规则改进收敛）。
- 索引：`(tenant_id, status, created_at DESC)`。

### 4.12 `media_lead`
- 身份与联系：`display_name`、`contact_email`、`contact_phone`、`consent_status ∈ (CONSENTED, WITHDRAWN, UNKNOWN)`、`consent_source`、`consent_at`。
- 约束 `media_lead_consent_contact_chk CHECK (consent_status = 'CONSENTED' OR (contact_email IS NULL AND contact_phone IS NULL))`：DB 层强制“未同意不存联系方式”。应用层 `normalizeLeadContact` 在 `UNKNOWN/WITHDRAWN` 时丢弃调用方传入的 contact 与 consent_source，并要求提供 `display_name`；`CONSENTED` 时至少需要 email 或 phone 之一。
- 管道：`status ∈ (NEW, CONTACTED, QUALIFIED, CONVERTED, LOST)`、`first_seen_at`、`last_seen_at`、`converted_order_no`、`assigned_to`、`retention_until DATE`。
- 来源：`source_channel_account_id / source_asset_id / source_campaign_id / source_tracking_link_id`（无 FK，服务层在租户内校验存在性）。
- 保留期：`retention_until` 默认 `NULL`（待业务决策，不编造默认值）；仅当部署设置 `MEDIA_LEAD_RETENTION_DAYS`（1..3650 的整数）时 = `first_seen_at + N 天` 的 UTC 日期。无自动清理任务。
- 索引：`(tenant_id, status)`、`(tenant_id, last_seen_at DESC)`、部分索引 `(tenant_id, converted_order_no) WHERE converted_order_no IS NOT NULL`（订单归因时按订单号把线索标为 CONVERTED）。
- 软删除：`deleted_at`。

### 4.13 `media_lead_activity`（追加写）
- `lead_id → media_lead(id)`；`activity_type ∈ (NOTE, STATUS_CHANGE, ASSIGNMENT, CONTACT, CONVERSION)`；`note`、`actor_id`、`created_at`；索引 `(tenant_id, lead_id, created_at DESC)`。手动 API 只允许 `NOTE/CONTACT/ASSIGNMENT/CONVERSION`，`STATUS_CHANGE` 仅由服务内部写入；详情接口最多返回最近 200 条。仅 SELECT/INSERT 授权。

### 4.14 `media_attribution_touch`（追加写）
- `visitor_ref`(1..80)、`touch_type ∈ (CLICK, VISIT)`、维度 `channel_account_id / asset_id / campaign_id / tracking_link_id / traffic_event_id`、`occurred_at`、`is_first_touch BOOLEAN`。
- 部分唯一索引 `media_attribution_touch_first_uq (tenant_id, visitor_ref) WHERE is_first_touch`：每个租户每个访客至多一个首触标记（插入时用子查询判断是否已有 touch）。
- 索引：`(tenant_id, visitor_ref, occurred_at)`。仅 SELECT/INSERT 授权。
- `traffic_event_id` 为逻辑引用（同一事务内先写 `media_traffic_event` 的 `INTERNAL` 事件再写 touch）。

### 4.15 `media_order_attribution`
- 业务键 `order_no TEXT NOT NULL`（对应权威订单 `public.customer_order.order_no`，**无 FK**，因为只归因 `paid` 订单且 Media 不写订单表）；`order_id CHAR(26)`（可空，`customer_order.id` 逻辑引用）；`model ∈ (FIRST_TOUCH, LAST_TOUCH, LINEAR)`；`attributed_revenue_minor BIGINT >= 0`；`currency CHAR(3)`；`touch_ids TEXT[]`；`computed_at`。
- `UNIQUE (tenant_id, order_no, model)` `media_order_attribution_tenant_order_model_uq`：三模型各占一行，重算使用 `ON CONFLICT (tenant_id, order_no, model) DO UPDATE`。
- 索引：`(tenant_id, model, computed_at DESC)`。
- 金额来源唯一：`customer_order.amount_minor`（BIGINT 最小货币单位）；`currency` 取 `customer_order.pricing_currency`。`attributed_revenue_minor` 在三个模型下都等于权威金额（LINEAR 的 `touch_ids` 全量，份额由 `attributed_revenue_minor` 按规则推导；FIRST/LAST 的 `touch_ids` 为单个触点）。报表/汇总只读 `model = 'LAST_TOUCH'`（`PRIMARY_ATTRIBUTION_MODEL`），避免一单三计。
- 仅 `customer_order.status = 'paid'` 可归因；其他状态（`pending_payment / cancelled / payment_failed`）→ 422 `MEDIA_ORDER_NOT_ATTRIBUTABLE`。非本租户订单在 RLS 下不可见 → 404/422 由服务层判定。

## 5. 外键关系图（仅显式 FK）

```
tenant(id) ◀── 全部 14 张租户表.tenant_id
media_channel_provider(code) ◀── media_channel_account.provider_code
media_channel_account(id) ◀── media_distribution.channel_account_id
media_asset(id) ◀── media_asset_version.asset_id
media_asset(id) ◀── media_distribution.asset_id
media_campaign(id) ◀── media_tracking_link.campaign_id
media_campaign(id) ◀── media_distribution.campaign_id   （附加扩展列）
media_distribution(id) ◀── media_distribution_attempt.distribution_id
media_lead(id) ◀── media_lead_activity.lead_id
```

其余关联（`file_id / cover_file_id → file_object.id`、订单号/订单 id、流量事件上的维度列、归因 touch 上的维度列、线索来源列）为**逻辑引用**，由服务在租户 RLS 上下文内校验；不建跨域 FK 的原因分别是 `file_object.purpose` 限制、订单域只读隔离、以及追加写事实表不阻塞维度软删。

## 6. RLS 与授权

- 租户表统一策略 `<table>_tenant_platform_isolation`（FOR ALL，USING 与 WITH CHECK 相同）：

```sql
(tenant_id = public.gcos_tenant_id())
OR (current_setting('app.platform_ops_scope', true) = '1'
    AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL)
```

- 租户分支：`app.tenant_id` 由 `withTenant()` 以 `set_config(..., true)` 事务本地设置；未设置时 `gcos_tenant_id()` 为空 → 默认拒绝（fail-closed）。
- 平台分支：仅当两个 GUC 同时满足（scope='1' 且 actor 非空）才放行；仅 `MediaDistributionWorker` 经 `withPlatformContext()` 事务本地设置（`system:media-worker`）。任何普通请求路径都不会设置平台 GUC。
- `gcos_app` 是 NOSUPERUSER NOBYPASSRLS 角色，RLS 实际生效（表同时 ENABLE + FORCE，表所有者亦受约束）。
- 完整威胁模型与验证矩阵见 `MEDIA_RLS_SECURITY_MATRIX.md`。

## 7. 验证记录

- 迁移 0060 由 team-lead 在隔离 PG16 中验证：`scripts/media_0060_db_verify.sh` → **54 PASS / 0 FAIL**（含 Up/幂等/结构/RLS 隔离/平台分支/最小权限/Down/ReUp）。
- 本模块另有一份静态单测 `apps/api/src/media/media.migration.test.ts`（12 个用例）固化以下不变量：15 张表名、单事务、3 个 mock 种子、无函数/触发器/类型、provider 只读策略、14 张租户表策略与双分支、11 可变 + 3 追加写授权、无 DELETE/TRUNCATE 授权、Down 顺序与策略删除。
- 账本：`docs/MIGRATION_LEDGER_*` 属冻结文件，本模块未改动；0060 的账本登记与生产发布按迁移账本流程另行处理。
