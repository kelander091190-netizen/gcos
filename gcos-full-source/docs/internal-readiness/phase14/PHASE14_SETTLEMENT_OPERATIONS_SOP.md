# Phase 14 结算与报表运营 SOP

任务：GCOS Phase 14 P1-C（处理 PRD-06、IN-03）
基线：`docs/internal-readiness/phase13/SETTLEMENT_CENTER_SEVEN_STATE_REPORT.md` + `docs/internal-readiness/phase13/PLATFORM_REPORTING_COMPLETION_REPORT.md`
适用范围：仅内部平台就绪演练（Mock / 隔离 PG16）；不接真实 Provider、不处理真实资金、不生产部署。

## 1. 目的与硬边界

本 SOP 定义商户结算中心七状态的日常运营读取顺序、判定口径与升级路径，以及平台报表的完整性标注。它不改变 Phase 13 已冻结的结算语义。

硬边界（继承 PRD v2.2 与冻结决策）：
- GCOS 不做 MoR、不托管商户本金、不建 GCOS 钱包、不自行二次清算。
- 严禁把 Provider 权威资金状态、GCOS 业务结算资格、展示信息三者混同。
- 无已验证 Provider 事实时，一律 `PENDING_PROVIDER_CONFIRMATION` / `UNKNOWN`，禁止填 0、禁止显示“可提现余额 / 可用余额 / withdrawable”。
- 结算申请当前 fail-closed：无 payout 执行路由；申请提交不代表已付款。

## 2. 结算七状态读取 SOP

来源：`apps/api/src/settlement/types.ts`、`settlement-center.service.ts`。商户端点 `/merchant/settlement/center`（`SETTLEMENT_READ`）。

| 步骤 | 状态域 | 字段 | 运营读取口径 | 无事实/异常时 |
|---|---|---|---|---|
| 1 | Provider Funds | `provider_funds_status` | 只读 0036 Provider 事实；对照 Provider 对账单 | `PENDING_PROVIDER_CONFIRMATION` |
| 2 | Fulfillment | `fulfillment_status` | 0021 bridge / 订单履约状态 | 未完成即不可判定履约完成 |
| 3 | Dispute | `dispute_status` | 0025 refund + 0032 ops_dispute 未结争议 | 有未结争议则结算资格阻断 |
| 4 | Observation | `observation_status` | Provider 合同/观察期确认 | `UNVERIFIED_FROM_OFFICIAL_DOCS` |
| 5 | Settlement Eligibility | `settlement_eligibility` | 综合 1–4 + 内部订单/退款/争议判定 | `eligible=false` + `ineligible_reasons` |
| 6 | Settlement Request | `settlement_request_status` | 0037 append-only 申请记录（幂等键、租户隔离） | 无申请即未申请 |
| 7 | Payout | `payout_status` | Provider payout 事实 | `PENDING_PROVIDER_CONFIRMATION` |

运营判定顺序（必须按序）：
1. 先看 Provider Funds 与 Observation：任一为未验证 → 整个结算停在“不可结算”，原因 `PROVIDER_FUNDS_NOT_VERIFIED`，`factMode=UNVERIFIED/MOCK`。
2. 再看 Fulfillment 与 Dispute：履约未完成或有未结争议 → `eligible=false`，记录具体原因。
3. 只有在 1–2 全部满足时，Settlement Eligibility 才可能为 true；这是 GCOS 内部业务资格，不等于 Provider 资金可用。
4. Settlement Request 仅表示申请已 append-only 落库，绝不表示已付款。
5. Payout 只认 Provider 事实；GCOS 内部 ledger 仅作观察（`observationOnly`）。

升级路径：
- Provider 事实缺失/矛盾 → 升级至 Provider 集成负责人，禁止手工填数或推断。
- 争议/退款与履约状态冲突 → 升级至运营 + 风控，保留 `timeline` 与 `sources` 证据。
- 任何需要真实资金动作的诉求 → 停止，回到创始人授权门禁（当前未授权）。

## 3. 平台报表数据完整性 SOP

来源：`apps/api/src/reporting/**` + Phase 14 新增 0040 全量聚合函数 `gcos_platform_report_aggregates()` + `PLATFORM_AGGREGATE_SQL`。

### 3.1 完整性口径（必须在每次报表交付声明）
- 时区：UTC（字段 `timezone`，`REPORT_TIMEZONE`）。
- 时间窗：半开区间 `[from, to)`，`isInPeriod` 语义，`<= from` 与 `>= to` 不重复计入。
- 币种：按 `pricing_currency` 分列；金额为 minor unit 字符串（BigInt 安全），不跨币种相加。
- 去重：遵循 `dedupe.rule`；幂等键冲突不得静默改成 0。
- factMode：`MOCK_ONLY`；paymentMode 与 providerStatus 不可用时不填 0，标注 `availability: NOT_AVAILABLE` + 原因。

### 3.2 400/200 行限制治理（Phase 14 处理 IN-03）
问题：0007 平台 dashboard DEFINER 行列表有上限（`PLATFORM_ORDER_LIMIT=400`、`PLATFORM_MERCHANT_LIMIT=200`），旧实现用截断行列表计算状态分布与金额，导致超限后统计不完整。

治理：
- 状态分布、币种金额、日趋势改由 0040 DEFINER 全量聚合函数 `gcos_platform_report_aggregates()` 提供，覆盖时间窗内所有行，不受行列表上限约束。
- 0007 行列表仅作明细预览，保留 bounded 上限。
- 报表 `boundedRead` 显式声明 `aggregateComplete: true`、`aggregateSource: 'DEFINER(0040):gcos_platform_report_aggregates'`、`note`，说明明细仍受限、聚合完整。
- 日趋势按 `utc_day + currency` 分组（不再按状态拆分产生重复点），带 `sum(amount_minor)`，避免同日同币种多次计数。

运营检查清单：
1. 核对 `boundedRead.aggregateComplete == true` 且 `aggregateSource` 指向 0040 函数。
2. 核对金额按币种分列、无跨币种相加、无 minor/major 混用。
3. 核对 `trends` 每个 `(utcDay, currency)` 唯一，无重复点。
4. 核对不可用指标（refunds / providerStatus / tasks）均为 `NOT_AVAILABLE` + 原因，而非 0。

## 4. 权限与审计
- 结算读 `SETTLEMENT_READ`；申请 `SETTLEMENT_REQUEST` + `MerchantOwnerOnly` + CSRF；报表 `platform:dashboard:read`。
- 0040 聚合函数 `REVOKE ... FROM PUBLIC` + `GRANT EXECUTE TO gcos_app`，仅平台报表路径调用。
- 所有结算申请与报表导出均需 request_id 贯穿审计；不得伪造租户身份。

## 5. 判定
`PHASE14_SETTLEMENT_OPERATIONS_SOP: PASS`（内部运营口径已定义；0040 全量聚合已在隔离 PG16 通过 Up→Down→Up 与权限验证）。
商业 Provider 资金事实、真实 Payout、真实对账仍未验证（`PENDING_PROVIDER_CONFIRMATION`），`COMMERCIAL_RELEASE: NOT_READY`。
