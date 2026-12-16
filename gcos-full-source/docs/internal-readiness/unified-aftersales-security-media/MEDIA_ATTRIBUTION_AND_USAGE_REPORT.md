# MEDIA ATTRIBUTION AND USAGE REPORT

状态：**设计文档；归因/用量代码 NOT_IMPLEMENTED**

## 1. Attribution Center（复用 Commerce 订单权威数据）

原则：
- 订单唯一权威为 `public.customer_order` / `public.order_item` / `public.delivery_entitlement`（0006）。Media 不复制订单、不新建支付/退款表。
- 归因输入：
  1. 触点 `media_attribution_touch`（由带参落地页/线索/分发链接产生，`buyer_ref` 来自既有订单访问凭据解析或买家会话，`channel_id/distribution_id` 服务端校验属于当前租户）；
  2. 订单事实：服务端在同租户事务内读取 `customer_order`（`tenant_id = gcos_tenant_id()`，FORCE RLS），按 `order_no` 或 `order_id` 关联；
  3. 结果写入 `media_attribution_result`，字段：`order_id, order_no, lead_id?, channel_id?, distribution_id?, model, confidence, attributed_at`，`UNIQUE(tenant_id, order_id, model)`。
- 归因模型（首期）：`LAST_TOUCH`（订单前最近触点）与 `FIRST_TOUCH`；多点触点时的 `confidence` 规则需业务确认后固化（默认：单触点=1.0，多触点 LAST_TOUCH=0.7/FIRST_TOUCH=0.5 的占位规则必须在实现前由业务签字，当前仅为草案）。
- 严禁：把未支付/已取消订单计为转化；需通过权威订单状态过滤（`customer_order.status` 既有枚举）。不读取/不暴露买家明文敏感信息，仅引用 `buyer_ref`/`lead_id`。

数据流（拟）：
```
订单创建/支付成功（既有 Commerce 事务后事件）
  → 同租户读取订单状态
  → 匹配 media_attribution_touch（tenant_id + buyer_ref/lead_id，时间窗口）
  → upsert media_attribution_result（幂等唯一键）
  → 写 ops_audit_entry? 归因属派生统计，写 media 事件表即可
  → 刷新 media_usage_counter / 分析查询
```
幂等：`UNIQUE(tenant_id, order_id, model)` + `ON CONFLICT DO NOTHING/UPDATE`；重复处理不重复计数。

## 2. Usage & Billing（复用 GCOS 订阅/用量）

- 计量口径草案：`ASSETS`（当前非归档资产数，快照）、`DISTRIBUTIONS`（当期提交次数）、`CHANNELS`（活跃渠道数）、`METRIC_ROWS`（当期入库指标行数）、`LEADS`（当期新增线索）。
- 汇总表 `media_usage_counter(tenant_id, metric_date, metric, value)` 由每日聚合任务或写路径增量维护（实现时选定并测试一致性）；账单草稿 `media_billing_brief` 只记录 `period_start/period_end/total_units/source_usage_digest`（SHA-256 防篡改），**不扣款、不生成支付单**。
- 订阅周期/状态引用 `0053_phase33_subscription_lifecycle.sql` 的订阅生命周期；费率/限额如需要引用 `0052_phase33_fee_rules.sql` 的规则快照语义，但首期只出用量与草稿，不接支付。
- 平台只读治理视图可跨租户聚合（平台双 GUC 上下文，仅统计值，无 PII）。

## 3. 测试计划（实施时必须）

- 归因：单触点/多触点/无触点/未支付订单/取消订单/重复事件幂等/跨租户订单号不可见；
- 订单查询走 `withTenant` + FORCE RLS 负例（租户 A 不能归因租户 B 订单）；
- 用量：日切、重复写入幂等、账单草稿 digest 稳定性、订阅暂停期处理；
- 不产生任何真实扣款或支付调用（静态断言无 provider/payment 调用）。

## 4. 结论

归因与用量仅为设计口径与数据模型草案，未实现任何代码或迁移，状态 **NOT_IMPLEMENTED**；其中 `confidence` 规则与账期口径需业务确认后方可实现。
