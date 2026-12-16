# GCOS Media 原生后端模块 — 分析与归因报告

- 分析：`apps/api/src/media/media-analytics.service.ts` + 纯函数 `media-analytics.logic.ts`
- 归因：`apps/api/src/media/media-attribution.service.ts` + 纯函数 `media-attribution.models.ts`
- 增长规则：`apps/api/src/media/media-growth.rules.ts` + `media-growth.service.ts`
- 线索脱敏/转化：`apps/api/src/media/media-leads.logic.ts`
- 单测：`media-analytics.logic.test.ts`（24）、`media-attribution.models.test.ts`（17）、`media-growth.rules.test.ts`（25）、`media-leads.logic.test.ts`（20）
- 原则：**所有数字来自本租户数据库行；没有真实 AI 生成，增长洞察是确定性规则；Mock 来源数据带明确标记；订单金额只取权威订单表。**

---

## 1. 数据来源与溯源头

| 数据 | 写入方 | 表 | 备注 |
| --- | --- | --- | --- |
| 模拟平台流量 `IMPRESSION/CLICK/VISIT` | `MediaDistributionWorker`（发布成功后同事务） | `media_traffic_event`（`source_type='MOCK_ADAPTER'`） | `metadata` 带 `mock:true, simulated:true, adapter:'mock', provider_code, distribution_id, attempt_no, platform_post_ref, event_order` |
| 门店/第一方访问 `VISIT` | `MediaAnalyticsService.recordStoreVisitEvent()`（内部服务方法；当前未挂 HTTP 端点） | `media_traffic_event`（`source_type='GCOS_STORE'`） | `metadata` 带 `source:'gcos_store', mock:false` |
| 追踪链接事件 | `POST /api/v1/media/attribution/ingest` | `media_traffic_event`（`source_type='INTERNAL'`）+ `media_attribution_touch` | 事件类型来自 DTO；`CLICK/VISIT` 同时产生触点 |
| 触点 | 同上 | `media_attribution_touch`（追加写） | `is_first_touch` 由服务在租户内判断（此前无该访客触点则为 true）；部分唯一索引保证每人至多一个首触 |
| 订单事实（只读） | 订单域（`customer_order`，0006） | `public.customer_order` | Media 从不写订单/支付表；仅读取本租户 `paid` 订单 |
| 归因结果 | `POST /attribution/orders/:orderNo/compute` | `media_order_attribution` | 每订单每模型一行，`ON CONFLICT (tenant_id, order_no, model) DO UPDATE` |
| 日汇总 | `POST /analytics/refresh`、worker 成功后 best-effort | `media_analytics_daily` | 幂等 upsert，绝对赋值 |
| 增长洞察 | `POST /growth/insights/recompute` | `media_growth_insight` | 规则引擎产物 + 用户状态操作 |

数据来源标签（`TRAFFIC_SOURCE_TYPES`）：`MOCK_ADAPTER`（Mock 适配器模拟）、`GCOS_STORE`（第一方门店访问）、`INTERNAL`（商家内部追踪链接上报）。Any 分析接口的 `by_source` 均按这三个真实来源分列；模拟数据绝不会以“真实平台”名义呈现。

汇总表另有三个**仅存在于 `media_analytics_daily` / 趋势输出**的哨兵（不是流量来源）：`LEAD`（线索日桶）、`ATTRIBUTION`（LAST_TOUCH 归因日桶）、`ALL`（跨来源合计的趋势行）。

## 2. 分析口径与计算规则

### 2.1 基础工具（`media-analytics.logic.ts`，纯函数）

| 函数 | 规则 |
| --- | --- |
| `safeRatio(n, d, digits=4)` | `d <= 0` → 0；非有限输入按 0 处理；四舍五入到 `digits` 位小数；**永不返回 NaN/Infinity** |
| `sumTraffic(rows)` | 对 `impressions/clicks/visits` 求和，空列表返回全 0 |
| `computeDistributionRates(counts)` | **仅终态**（`succeeded + failed`）作分母：`success_rate = succeeded / (succeeded+failed)`，`failure_rate = failed / (succeeded+failed)`；`failed` 已包含 `DEAD_LETTER`；`cancelled / in_flight` 不进入分母；无终态时返回 0/0 |
| `buildDailyTrend(dayKeys, eventRows, leadRows, orderRows)` | 对请求窗口内每个 UTC 日补零输出；同日多行相加；窗口外日期忽略；每行 `source_type='ALL'` |
| `detectVisitAnomalies(points, {window=3, threshold=0.5, minPriorMean=0})` | 对第 i 天（i ≥ window）取前 `window` 天 visits 均值；基线 ≤ 0 或 < `minPriorMean` 跳过；`visits / prior_mean < threshold` 才报（**恰好 50% 不报**）；严重度 `ratio ≤ 0.25 → HIGH`，`≤ 0.4 → MEDIUM`，其余 `LOW`；`prior_mean` 保留 2 位、`ratio` 保留 4 位 |
| `buildTodos(input)` | 仅由真实计数生成待办：`DISTRIBUTION_FAILURES`（`failed+dead_letter > 0`，有 dead_letter 时 HIGH 否则 MEDIUM）、`CHANNEL_ATTENTION`（HIGH）、`ASSET_SCAN_BLOCKED`（HIGH）、`ASSET_SCAN_PENDING`（LOW）、`GROWTH_INSIGHTS_OPEN`（MEDIUM）；零或负数不产生条目 |
| `buildUsageView(counts)` | 原样复制 6 个真实行数计数，`limits` 恒为 `null`（无配额表，不编造额度） |
| `normalizeBySource(rows)` | pg 字符串计数（BIGINT）转数字；`null`/空串/非法 → 0；保留 `source_type` |

### 2.2 接口口径

- **`GET /analytics/overview`**（`days` ∈ {7,14,30}，默认 14；窗口为含今天的最近 N 个 UTC 日 `[todayStart-(N-1), todayStart+1)`，`timezone:'UTC'`）：
  - `totals`：流量（`media_traffic_event` 三事件计数，全来源）+ 线索数（窗口内 `media_lead`）+ 订单数与营收（窗口内 `media_order_attribution` 且 **`model = 'LAST_TOUCH'`**，按 `computed_at` 落在窗口）与币种。
  - `rates`：`ctr = clicks/impressions`、`visit_rate = visits/clicks`、`lead_rate = leads/visits`、`conversion_rate = orders/visits`（均 `safeRatio`）。
  - `by_source`：按真实 `source_type` 分组的事件计数。
  - `daily`：`buildDailyTrend` 输出——事件按 `to_char((occurred_at AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD')` 分日；线索按 `first_seen_at` 的 UTC 日；归因按 `computed_at` 的 UTC 日且只取 LAST_TOUCH；零填充。
  - `distributions`：窗口内创建的分发按状态计数（`total, succeeded, failed, cancelled, in_flight`）及终态口径成功率/失败率。
  - `attribution_model: 'LAST_TOUCH'` 随响应返回，明确报表口径。
- **`GET /analytics/channels`** / **`content`**：`{ window, attribution_model, items }`。每项流量来自事件表（窗口内按渠道/资产）；订单与营收来自 LAST_TOUCH 归因并通过归因行的最后一个 `touch_id`（`touch_ids[array_length(touch_ids,1)]`）关联到触点上的 `channel_account_id` / `asset_id`；分母为 0 时比率 0；`content` 额外附资产当前版本 `scan_status` 与分发计数。
- **`GET /analytics/quality`**：分发状态计数 + 终态口径比率、`attempts` 汇总、`error_codes` 分布、`sources` 来源分布（窗口内数据）。
- **`GET /analytics/anomalies`**：窗口内每日 `VISIT`（全来源）序列 → `detectVisitAnomalies(points, {window: 3, threshold: 0.5})`；响应含 `method` 说明（指标、基线、阈值、规则、caveat），`items` 为命中的异常日。
- **`POST /analytics/refresh`**（`day?` 或 `days?` 1..90 默认 30；`day` 用 `parseUtcDayKey` 做真实日历校验）：
  - 对每个目标日、每个商户上下文（写事务内解析 `merchant_id`），按维度 `(channel_account_id, asset_id, source_type)` 从真实事件重算 `impressions/clicks/visits`；线索按 `source_channel_account_id/source_asset_id`（空串哨兵）重算 `leads` 到 `source_type='LEAD'` 桶；归因按 LAST_TOUCH 触点维度重算 `orders/revenue_minor/currency` 到 `source_type='ATTRIBUTION'` 桶；
  - 全部 `INSERT ... ON CONFLICT (tenant_id, day, channel_account_id, asset_id, source_type) DO UPDATE SET ... = EXCLUDED...`（绝对赋值，重复执行结果一致）；
  - 返回 `{ refreshed_days, from, to, rows_upserted, refreshed_at }`。
  - Worker 在 `succeeded > 0` 时对涉及租户 best-effort 刷新当天（独立租户事务，系统 actor；失败不影响发布）。
- **`GET /home/overview`**：组合真实计数（渠道 total/connected/attention、资产 pending_scan/scan_blocked、分发 failed/dead_letter、开放洞察数、线索等）→ `buildTodos` 生成待办；无任何硬编码业务数字。
- **`GET /usage`**：真实行数 `assets, asset_versions, distributions_month`（本月 UTC 起始至今创建的分发）, `leads, channel_accounts, campaigns`；`limits: null`。

## 3. 归因模型（`media-attribution.models.ts`）

### 3.1 输入与排序

- 触点集合：本租户该访客（`visitor_ref`）的全部 `media_attribution_touch` 行；`orderTouches` 按 `(occurred_at ASC, id ASC)` 排序（时间相同按 id 字典序，结果确定且不修改入参）。
- 权威金额：`customer_order.amount_minor`（BIGINT，最小货币单位整数）；币种 `customer_order.pricing_currency`。DTO 不接受任何金额字段；金额非合法非负整数时以 `MEDIA_ORDER_NOT_ATTRIBUTABLE` 拒绝。

### 3.2 三模型分配

| 模型 | 规则 | `touch_ids` | 示例（金额 100，3 触点 t1<t2<t3） |
| --- | --- | --- | --- |
| `FIRST_TOUCH` | 100% 记给最早触点 | `[t1]` | shares: `t1=100` |
| `LAST_TOUCH` | 100% 记给最后触点 | `[t3]` | shares: `t3=100` |
| `LINEAR` | 每个触点 `floor(total/n)`；余数 `total - floor×n` 全部给**最后一个**触点 | `[t1,t2,t3]` | shares: `t1=33, t2=33, t3=34` |

- `allocateLinear` 示例：`(100,3)→[33,33,34]`；`(10,4)→[2,2,2,4]`；`(1,3)→[0,0,1]`；`(0,3)→[0,0,0]`；`(99,3)→[33,33,33]`。非法触点数量（≤0 或非整数）或非法金额（负数/非整数/NaN）直接抛错。
- **收入守恒**：每个模型 `sum(shares[].amount_minor) === attributed_revenue_minor === 权威金额`；单测对金额 `{0,1,7,100,9999,100000}` × 触点数量 `1..3` × 三模型全组合断言（`media-attribution.models.test.ts`）。
- `primaryCreditTouchId(allocation)` 返回分配中最后一个 `touch_id`（FIRST/LAST 即其唯一触点；LINEAR 为最后触点），用于按渠道/资产/活动分桶时确定主归属触点。

### 3.3 持久化与可重算

- `computeOrderAttribution` 在一个租户写事务内：
  1. 读取本租户 `customer_order`（`WHERE tenant_id=$1 AND order_no=$2`）；不存在 → 404；`status !== 'paid'` → 422 `MEDIA_ORDER_NOT_ATTRIBUTABLE`。
  2. 确定 `visitor_ref`：优先 DTO 提供的 `visitor_ref`；否则从该订单已有归因行的 `touch_ids` 反查最早的 touch 的 `visitor_ref`；均无 → 422 `MEDIA_ORDER_NOT_ATTRIBUTABLE`。
  3. 读取该访客全部 touch（按 `occurred_at, id` 排序）；无 touch → 422 `MEDIA_ORDER_NOT_ATTRIBUTABLE`。
  4. `computeAllModels(amount_minor, touches)` 得三模型分配，逐模型 upsert 到 `media_order_attribution`（`UNIQUE (tenant_id, order_no, model)`；`order_id` 写权威订单 id；`currency` 取订单币种；`computed_at = now`）。重复调用覆盖为最新结果，不产生重复行。
  5. 调用 `markLeadsConvertedForOrder`：把本租户 `converted_order_no = :orderNo` 且状态非 CONVERTED、未软删的线索更新为 `CONVERTED`，并为每条追加 `CONVERSION` 活动（`media_lead_activity` 仅 INSERT）；返回 `conversion.leads_converted`。
  6. 返回 `{ order_no, order{id, order_no, status, amount_minor, currency, paid_at}, visitor_ref, touch_count, models[{...行, shares}], conversion }`。
- `GET /attribution/orders` 列表（可按 `model`、`order_no` 过滤，分页）；`GET /attribution/orders/:orderNo` 返回全部模型行及各自 `shares` 与相关 touches（由 `touch_ids` 反查）。
- 报表去重：三模型都保留供分析，但 overview / daily / channels / content / campaign performance / `CHANNEL_UNDERPERFORMING` 规则只读 `PRIMARY_ATTRIBUTION_MODEL = 'LAST_TOUCH'`，保证同一订单只计一次；`LINEAR` 的 `attributed_revenue_minor` 仍等于订单金额（不用于求和报表）。

## 4. 线索转化与隐私（详见 API 契约与安全矩阵）

- 触点/追踪链接 ingest 不直接创建线索；线索通过 `POST /leads` 建立并可带 `converted_order_no`；订单归因成功时自动把匹配线索置为 `CONVERTED` 并追加 `CONVERSION` 活动。
- 仅 `CONSENTED` 存联系方式（应用 + DB CHECK 双门）；列表恒脱敏，详情仅 CONSENTED 展示完整；`retention_until` 默认 `NULL`。

## 5. 增长规则引擎（确定性，无 AI）

`GROWTH_RULE_VERSION = 'v1'`；5 条规则按固定顺序 `LOW_CTR → HIGH_PERFORMING_ASSET → CHANNEL_UNDERPERFORMING → TRAFFIC_DROP → FAILURE_RATE_HIGH` 评估（`evaluateGrowthRules`），纯函数：相同输入必得相同输出。

| 规则 | 类型/严重度 | 阈值 | 判定细节 |
| --- | --- | --- | --- |
| `LOW_CTR` | PERFORMANCE / MEDIUM | `min_impressions=100, ctr_below=0.01` | `impressions ≥ 100` 且 `clicks/impressions < 0.01`（等于 1% 不触发） |
| `HIGH_PERFORMING_ASSET` | CONTENT / INFO | `min_clicks=20, multiplier_of_median=2` | 在有点击资产中取点击最高者（并列取 `asset_id` 最小）；`top.clicks ≥ 20` 且 `top.clicks ≥ 2 × median(有点击资产的 clicks)`（中位数含 top 本身；偶数个取中间两值均值；恰好 2 倍触发） |
| `CHANNEL_UNDERPERFORMING` | CHANNEL / MEDIUM | `min_visits=50, max_orders=0` | 每个渠道 `visits ≥ 50` 且 LAST_TOUCH 归因订单数 `≤ 0`；按渠道 id 排序输出 |
| `TRAFFIC_DROP` | TRAFFIC / HIGH | `window_days=3, ratio_below=0.5` | 至少 6 个日点（零填充后取最近 6 个）：最近 3 天 visits 之和 / 前 3 天之和 `< 0.5`，且分母 > 0（恰好 0.5 不触发） |
| `FAILURE_RATE_HIGH` | RELIABILITY / HIGH | `window_days=7, min_distributions=5, rate_above=0.3` | 近 7 天创建的分发 `total ≥ 5` 且 `(failed + dead_letter)/total > 0.3`（等于 30% 不触发） |

- 指标采集（`collectMetrics`）：14 天窗口的流量合计、有点击资产、渠道 visits 与 LAST_TOUCH 订单、最近 6 个完整 UTC 日的每日 visits（零填充）、近 7 天创建的分发按结果计数；全部在租户读事务内查询。
- 每个 finding 字段：`rule_code, rule_version, insight_type, severity, entity_type(TENANT|ASSET|CHANNEL), entity_id, title, summary, evidence{rule, formula, window, 输入值, 阈值...}, metric_snapshot` —— 可解释、可追溯。
- 去重与持久化（`persistFinding`）：`INSERT ... ON CONFLICT (tenant_id, rule_code, entity_type, entity_id) WHERE status IN ('OPEN','ACKNOWLEDGED') DO UPDATE ... RETURNING ..., (xmax = 0) AS inserted`；live 洞察原地更新并保留 id（`inserted=false`），不重复创建；`DISMISSED/ACTIONED` 的洞察不占位。
- 状态操作：`OPEN → ACKNOWLEDGED → ACTIONED`；`OPEN/ACKNOWLEDGED → DISMISSED`；`ACTIONED/DISMISSED` 再次操作 → 409 `MEDIA_STATE_CONFLICT`；`action` 必须带非空 `note`（写入 `action_note`）。
- `recompute` 响应：`{ evaluated_at, rules: growthRuleCatalog(), findings, created, ... }`（规则目录含每条规则阈值）。

## 6. 测试覆盖摘要

- `media-growth.rules.test.ts`（25）：`median`（空/奇/偶/不改入参）；5 条规则的触发、边界（等于阈值不触发、恰好 2 倍/50%/30%）、不触发与确定性排序；`evaluateGrowthRules` 固定顺序与证据字段、纯函数相等性、健康租户零输出；`growthRuleCatalog` 5 条规则及阈值。
- `media-attribution.models.test.ts`（17）：`orderTouches` 排序/并列/Date 入参/不改入参；`allocateLinear` 余数给最后触点与非法输入；FIRST/LAST 分配；LINEAR 顺序与零金额；三模型 × 金额 × 触点数的**守恒矩阵**；`computeAllModels` 一致性；空触点/负金额/非法模型抛错；`primaryCreditTouchId`。
- `media-analytics.logic.test.ts`（24）：`safeRatio`、`sumTraffic`、`computeDistributionRates`（终态口径/零分母/四舍五入）、`buildDailyTrend`（补零/合并/忽略窗口外）、`detectVisitAnomalies`（严格小于、严重度分级、窗口选项、基线为 0）、`buildTodos`（全部类别与顺序、负数忽略）、`buildUsageView`（`limits: null`）、`normalizeBySource`。
- `media-leads.logic.test.ts`（20）：`maskEmail`/`maskPhone` 全边界；`normalizeLeadContact` 同意门；`resolveRetentionUntil` 默认 null 与显式配置；`projectLeadContact` 列表恒脱敏/详情仅 CONSENTED；`markLeadsConvertedForOrder` 更新线索 + 追加 CONVERSION 活动（仅 UPDATE `media_lead` 与 INSERT `media_lead_activity`，无 UPDATE/DELETE 活动）。

## 7. 已知边界与未决事项

1. **无真实 AI**：增长洞察完全来自确定性规则；无 LLM 调用、无黑盒评分。
2. **`MOCK_ADAPTER` 流量是模拟序列**：每次成功发布固定产生 1 IMPRESSION / 1 CLICK / 1 VISIT（`occurred_at` 为 now、now+1s、now+2s），用于打通分析链路与演示；不代表真实投放效果，分析接口按来源分列以便识别。
3. **`recordStoreVisitEvent` 暂无 HTTP 入口**：作为内部服务方法存在，供后续公开/第一方埋点接入；当前未挂端点。
4. **报表以 `computed_at` 作为归因的日归属时间**：归因行在重算时 `computed_at` 更新，日汇总按此日入桶；窗口以 UTC 日历日计。账期口径如未来需要按订单支付时间归属，需要业务确认后调整。
5. **追踪链接匿名重定向 `/t/:slug` 未实现**：事件通过认证的 `POST /attribution/ingest` 进入；匿名公开端点需另行安全评审。
6. **异常检测是简单统计启发式**：前 3 天均值、50% 阈值、小基线噪声大（响应 `method.caveat` 已声明）。
7. **`media_analytics_daily` 仅覆盖事件/线索/LAST_TOUCH 归因三类桶**；渠道/内容/质量接口直接查询明细表聚合，不依赖日汇总表。
8. **归因币种**：同一订单的 `attributed_revenue_minor` 与 `currency` 直接取自权威订单；跨币种汇总不做汇率换算。
