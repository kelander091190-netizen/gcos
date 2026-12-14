# Settlement Center Seven-State Report

任务：GCOS Phase 13 P0-B  
目标：分列展示 Provider Funds、Fulfillment、Dispute、Observation、Settlement Eligibility、Settlement Request、Payout 七状态，禁止余额表达。

## 1. 七状态契约

`apps/api/src/settlement/types.ts` 分列定义：

| 状态域 | 字段 | 权威来源 |
|---|---|---|
| Provider Funds | `provider_funds_status` | 0036 Provider 事实；无验证事实时 `PENDING_PROVIDER_CONFIRMATION` / `UNKNOWN` |
| Fulfillment | `fulfillment_status` | 0021 bridge / 订单履约状态 |
| Dispute | `dispute_status` | 0025 refund / 0032 ops_dispute |
| Observation | `observation_status` | Provider 合同/观察期；未确认则 `UNVERIFIED_FROM_OFFICIAL_DOCS` |
| Settlement Eligibility | `settlement_eligibility` | 以上事实 + 订单/退款/争议的内部业务判定 |
| Settlement Request | `settlement_request_status` | 0037 append-only 申请记录 |
| Payout | `payout_status` | Provider payout 事实；无事实时 `PENDING_PROVIDER_CONFIRMATION` |

响应另含 `sources`、`timeline`、`ineligible_reasons`、`fact_mode`。静态测试禁止 `balance` / `available` / `withdrawable` / `payout_execute` 字段。

## 2. 业务规则

- 履约完成不代表资金到账；无争议不代表 Provider 资金可用。
- 业务结算资格不等于 Provider Available；申请提交不代表已付款。
- 无已验证 Provider 事实时 `eligible=false`，原因 `PROVIDER_FUNDS_NOT_VERIFIED`，`factMode=UNVERIFIED/MOCK`。
- 不按 Provider/binding 聚合金额；不显示可提现余额。
- 结算申请当前 fail-closed：能力未 ENABLED 或资格不满足即拒绝，无 payout 执行路由。

## 3. 权限与持久化

- 读：`SETTLEMENT_READ`；申请：`SETTLEMENT_REQUEST` + `MerchantOwnerOnly` + CSRF。
- 0037 `settlement_application`：真实 tenant_id、RLS ENABLE+FORCE、幂等唯一键、append-only、状态禁止 PAID/COMPLETED。
- 商户页 `/dashboard/settlement` 以七卡/分栏展示，附来源、时间线、不可结算原因与 MOCK/NOT_VERIFIED 标识。

## 4. 测试

`settlement-eligibility.policy.test.ts`、`settlement-center.service.test.ts`、`settlement.contract.static.test.ts`；定向 API 测试全通过。

## 5. 判定

`SETTLEMENT_CENTER_SEVEN_STATE: PASS_WITH_GAPS`。七状态分列、资格 fail-closed、申请权限与持久化静态/API 测试通过；运行态 `/merchant/settlement/center` 未认证 401；商业 E2E 确认无真实 Provider 事实时不显示可提现余额、不执行 payout。缺口：Provider 资金事实仍 `PENDING_PROVIDER_CONFIRMATION` / `UNVERIFIED`；无真实 Payout、对账或争议资金证据。
