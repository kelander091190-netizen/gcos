# MEDIA DOMAIN ARCHITECTURE

状态：**设计文档；代码 NOT_IMPLEMENTED**

## 1. 模块划分（8 个子域）

| 子域 | 职责 | 关键聚合 | 边界（做什么 / 不做什么） |
| --- | --- | --- | --- |
| Channel Center | 渠道账号/主页/能力与凭据引用 | `media_channel`（类型：MOCK/INTERNAL、`channel_account_ref`、`status`、`capabilities`） | 只做 Adapter 与内部 Mock 发布；不实现真实 OAuth 授权与真实平台 API 调用 |
| Content Asset Center | 资产台账与元数据 | `media_asset`（引用 `file_object_id`、类型、标题、标签、状态） | 不做内容生产/AI 生成/剪辑；字节由 file_object 托管 |
| Distribution Center | 发布任务状态机 | `media_distribution`（`DRAFT→QUEUED→PROCESSING→PUBLISHED/FAILED/CANCELLED`） | 状态迁移只能经服务端状态机；Mock 渠道返回模拟 `external_post_id` |
| Traffic Analytics | 流量指标入库与查询 | `media_traffic_metric`（`metric_date`、`impressions`、`clicks`、`visits`、`conversions` 等） | 每条指标必须带 `source`（`MOCK/WEBHOOK/IMPORT/MANUAL`）与 `collected_at`，前端展示来源；不伪造真实平台数据 |
| Growth Intelligence | 基于站内指标的规则/建议 | `media_growth_insight`（规则命中/建议/置信度，`inputs_digest`） | 仅统计与规则计算；不调用外部 LLM；结论需标注数据来源与时间窗 |
| Leads & Audience | 线索与受众名单 | `media_lead`、`media_audience`、`media_audience_member` | 不采集未授权个人数据；`tenant_id` + FORCE RLS；PII 最小化并标记来源/同意基线 |
| Attribution Center | 线索/转化归因到 Commerce 订单 | `media_attribution_touch`、`media_attribution_result` | 仅引用 `customer_order`/`order_access` 权威数据；不建平行订单；归因结果带 `model`（如 LAST_TOUCH）与 `confidence` |
| Campaign Center | 活动编排与预算占位 | `media_campaign`、`media_campaign_channel` | 仅编排引用渠道/资产/分发；预算为展示字段，不触发真实资金流 |
| Usage & Billing | 用量计量与账单草稿 | `media_usage_counter`、`media_billing_brief` | 复用 `0053` 订阅生命周期与既有用量语义；不扣款 |

## 2. 一致性/事务原则

- 任一写操作在单个 PG 事务内完成：业务 HEAD + 事件（append-only）+ outbox + audit（与 `OpsTaskService.transition` 修复后的模式一致）。
- 状态机只在服务层转移，并由 SQL CHECK 作为第二道防线（如 `media_distribution_status_chk`）。
- 平台监控只读快照走 `applyOpsPlatformReadContext` 事务上下文；租户查询走 `withTenant`。
- 幂等：创建/派发接口接受 `idempotencyKey`，唯一键 `(tenant_id, idempotency_key)`；重复请求返回原结果引用。

## 3. Mock 渠道 Adapter 契约

```ts
interface MediaChannelAdapter {
  readonly kind: 'MOCK' | string;
  publish(input: { channelId: string; assetRef: string; caption: string; scheduledAt?: string })
    : Promise<{ ok: true; externalPostId: string } | { ok: false; errorCode: string; retryable: boolean }>;
  fetchMetrics?(externalPostId: string): Promise<Array<{ metric: string; value: number; at: string; source: 'MOCK' }>>;
}
```
内部 `MockChannelAdapter` 仅用于本地/隔离测试，响应带 `source:'MOCK'` 并写入 `media_traffic_metric.source='MOCK'`，前端必须展示该标识。

## 4. 结论

架构边界、状态机与一致性原则已定义完整；本轮未创建 `apps/api/src/media`、未新增 Media Migration、未注册 AppModule/前端菜单，状态 **NOT_IMPLEMENTED**，不得视为已交付可用功能。
