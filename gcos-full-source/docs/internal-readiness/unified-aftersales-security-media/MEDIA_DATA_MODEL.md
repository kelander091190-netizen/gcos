# MEDIA DATA MODEL

状态：**设计草案（未创建 Migration；建议编号 0058+ 待账本决策后申请）**

## 1. 通用列约定

所有租户表：`id CHAR(26) PK`、`tenant_id CHAR(26) NOT NULL`、`created_at TIMESTAMPTZ NOT NULL DEFAULT now()`、`updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`、`created_by_ref TEXT`。审计/事件表追加写（无 UPDATE/DELETE 授权）。

## 2. 表清单（草案）

| 表 | 关键列 | 约束/索引 | 说明 |
| --- | --- | --- | --- |
| `media_channel` | `id, tenant_id, merchant_ref, channel_type CHECK IN ('MOCK','INTERNAL'), display_name, external_ref, status CHECK IN ('ACTIVE','DISABLED'), capabilities JSONB, credential_ref TEXT` | `(tenant_id, channel_type)` idx；`UNIQUE(tenant_id, channel_type, external_ref)` | `credential_ref` 仅存引用，不存明文密钥 |
| `media_channel_event` | `id, tenant_id, channel_id FK, event_type, payload JSONB, actor_ref, occurred_at` | append-only；`(channel_id, occurred_at)` | 连接/校验/禁用历史 |
| `media_asset` | `id, tenant_id, asset_type CHECK IN ('IMAGE','VIDEO','TEXT_LINK'), title, file_object_id CHAR(26) NULL, external_url TEXT NULL, tags TEXT[], status CHECK IN ('DRAFT','READY','ARCHIVED'), metadata JSONB` | `file_object_id` 引用既有 `file_object`；CHECK `(file_object_id IS NOT NULL) OR (external_url IS NOT NULL)` | 资产字节不由 Media 存储 |
| `media_campaign` | `id, tenant_id, name, objective, status CHECK IN ('DRAFT','ACTIVE','PAUSED','ENDED'), starts_at, ends_at, budget_minor BIGINT NULL, currency CHAR(3) NULL` | `CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at)` | 预算仅展示/编排 |
| `media_campaign_channel` | `campaign_id FK, channel_id FK, PRIMARY KEY(campaign_id, channel_id)` | | 多对多 |
| `media_distribution` | `id, tenant_id, campaign_id NULL, asset_id FK, channel_id FK, status CHECK IN ('DRAFT','QUEUED','PROCESSING','PUBLISHED','FAILED','CANCELLED'), scheduled_at, started_at, finished_at, external_post_id, last_error, attempts INT NOT NULL DEFAULT 0, idempotency_key TEXT` | `UNIQUE(tenant_id, idempotency_key)`；`(tenant_id, status, scheduled_at)` idx；CHECK `(status='PUBLISHED') = (external_post_id IS NOT NULL AND finished_at IS NOT NULL)` 需与 Mock 契约一致（草案可放宽为 `status<>'PUBLISHED' OR external_post_id IS NOT NULL`） | 服务端状态机 |
| `media_distribution_event` | `id, tenant_id, distribution_id FK, event, from_status, to_status, actor_ref, note, occurred_at` | append-only；`(distribution_id, occurred_at)` | 与 `ops_task_event` 风格一致 |
| `media_traffic_metric` | `id, tenant_id, channel_id NULL, distribution_id NULL, metric_date DATE, metric CHECK IN ('IMPRESSIONS','CLICKS','VISITS','LEADS','CONVERSIONS','SPEND_MINOR'), value BIGINT, source CHECK IN ('MOCK','WEBHOOK','IMPORT','MANUAL'), collected_at` | `UNIQUE(tenant_id, channel_id, distribution_id, metric_date, metric, source)`；`(tenant_id, metric_date)` | 来源必填；不得写无来源数据 |
| `media_growth_insight` | `id, tenant_id, insight_type, window_start, window_end, inputs_digest CHAR(64), summary, recommendation, confidence NUMERIC(4,3) CHECK 0..1, data_sources TEXT[]` | `(tenant_id, window_end DESC)` | 规则/统计输出 |
| `media_lead` | `id, tenant_id, display_name NULL, contact_ref TEXT NOT NULL, source_channel_id NULL, source_distribution_id NULL, consent_basis TEXT, captured_at, status CHECK IN ('NEW','QUALIFIED','CONVERTED','DISCARDED')` | `(tenant_id, captured_at DESC)`；`UNIQUE(tenant_id, contact_ref)` | 最小化 PII；联系方式建议仅存引用/哈希 |
| `media_audience` / `media_audience_member` | `id, tenant_id, name` / `(audience_id, lead_id)` | PK 联合 | 名单管理 |
| `media_attribution_touch` | `id, tenant_id, lead_id NULL, buyer_ref TEXT NULL, channel_id NULL, distribution_id NULL, touched_at, touch_meta JSONB` | `(tenant_id, buyer_ref, touched_at)` | 触点 |
| `media_attribution_result` | `id, tenant_id, order_id CHAR(26) NOT NULL, order_no TEXT NOT NULL, lead_id NULL, channel_id NULL, distribution_id NULL, model CHECK IN ('LAST_TOUCH','FIRST_TOUCH'), confidence NUMERIC(4,3), attributed_at` | `UNIQUE(tenant_id, order_id, model)`；`order_id` 仅引用 `customer_order(id)` | 不建平行订单；同租户校验由服务层 + 复合外键/触发器保证 |
| `media_usage_counter` | `tenant_id, metric_date, metric CHECK IN ('ASSETS','DISTRIBUTIONS','CHANNELS','METRIC_ROWS','LEADS'), value BIGINT, PRIMARY KEY(tenant_id, metric_date, metric)` | | 计量汇总 |
| `media_billing_brief` | `id, tenant_id, period_start, period_end, status CHECK IN ('DRAFT','FINALIZED'), total_units BIGINT, source_usage_digest CHAR(64)` | `UNIQUE(tenant_id, period_start, period_end)` | 账单草稿，不触发扣款 |

## 3. RLS 草案

- 全部租户表：`ENABLE + FORCE ROW LEVEL SECURITY`，策略 `(tenant_id = public.gcos_tenant_id()) OR (platform dual GUC)`；`gcos_app` 仅授予 SELECT/INSERT/UPDATE（事件/审计/指标表仅 SELECT/INSERT）。
- 跨表引用（`media_attribution_result.order_id`）使用同租户复合校验（服务端事务内 `SELECT 1 FROM customer_order WHERE id=$1 AND tenant_id=gcos_tenant_id()`），避免新建跨表 FK 破坏既有冻结表。

## 4. 结论

数据模型为设计草案，尚未创建任何 `0058+` Migration 或表；实施前需完成账本决策与独立隔离验证。
