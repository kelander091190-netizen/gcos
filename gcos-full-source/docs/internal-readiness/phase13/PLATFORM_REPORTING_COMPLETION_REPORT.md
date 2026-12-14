# Platform Reporting Completion Report

任务：GCOS Phase 13 P1-A  
目标：统一服务端聚合商户与平台报表，明确 UTC 时间范围、币种、口径与来源。

## 1. 商户报表

`GET /api/v1/merchant/reports/overview?from=&to=&currency=`：

- tenant 从 SessionGuard 派生，不接受客户端 tenant_id。
- 指标：商品数、订单数、成交金额、退款金额、订单状态分布、数字交付/履约数、商品销售表现、结算状态分布。
- 结算/退款/Provider/任务等尚未有统一权威事实的维度返回 `NOT_AVAILABLE`，不填 0。
- 金额按 minor unit 字符串传输，按币种分组，禁止跨币种相加；查询参数化且限定 UTC 时间范围。
- 响应标注 `factMode='SIMULATED_MOCK_ONLY'`、`paymentMode='MOCK_PAYMENT'` 与数据来源。

## 2. 平台报表

`GET /api/v1/platform/reports/overview?from=&to=&currency=`：

- 复用 `CommercialPlatformGuard` + `platform:dashboard:read`，不新增平台权限位。
- 指标：商户总量/状态、活跃商户、商品总量、订单总量/状态分布、退款/争议、风险事件、Provider 状态分布、Outbox 状态、任务状态和业务趋势。
- 趋势来自 0007 DEFINER `gcos_platform_dashboard` 的 recent orders；上限 400 行，商户列表上限 200 行，作为内部运营视图限制如实标注。
- `GET /api/v1/platform/ops/governance` 只读展示 mode/factMode、outbox 与任务状态、失败原因，不提供外部投递。

## 3. 准确性约束

- 时间：UTC 分桶，响应 `timezone:'UTC'`。
- 币种：按 `pricing_currency` / `currency` 分组，不在报表现算 FX。
- 去重：订单号、退款 ID、financial_event 幂等键、Ops 幂等键。
- 事实：Mock 数据不得进入真实资金统计；缺失数据不伪装为 0；NOOP `SENT` 不是真实外发。
- 0038 `reporting_metric_snapshot` 提供唯一键防重复，gcos_app 仅 SELECT/INSERT，无 DELETE。

## 4. 测试与页面

- `reporting.dto.test.ts`、`reporting-migrations.static.test.ts`；定向 API 测试全通过。
- Web：`/dashboard/reports` 与 `/platform/reports` 展示指标卡、UTC 范围、来源标识和 Mock 警告。

## 5. 判定

`REPORTING: PASS_WITH_GAPS`。商户/平台报表与平台治理端点已上线并通过定向测试；运行态 `/merchant/reports/overview`、`/platform/reports/overview`、`/platform/ops/governance` 未认证均 401；契约保持 UTC 分桶、按币种分组、minor unit、来源标识与 Mock 警告。缺口：平台趋势仍受 0007 DEFINER 400 行与商户列表 200 行上限约束；无真实 Provider 资金统计。
