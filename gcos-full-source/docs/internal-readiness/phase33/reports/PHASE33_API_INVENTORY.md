# PHASE33 API 清单

TASK_ID: `GCOS-PHASE33-PAYMENTS-FUNDS-SUBSCRIPTIONS-001`
来源: 实读 `apps/api/src/**/*.controller.ts` 的 @Controller/@Get/@Post/@Patch/@Put/@Delete 装饰器；前端端点映射见 `apps/web/src/lib/api-endpoints.ts`。

## 1. 支付商业域端点分类统计（实读）

| 域 | Controller 前缀 | 端点数（约） | 关键能力 |
|---|---|---|---|
| 支付事件 | `internal/payment-events` | 8+ | 事件接收、状态同步、恢复 worker、内部查询 |
| 支付查询【P33新增】 | `internal/payments`（A 组） | 2+ | 支付详情、时间线（只读） |
| Provider | `merchant/provider-account` | 5+ | binding、activate、capabilities、provider 操作 |
| Webhook | `provider-webhooks` | 1+ | 原始事件接收 |
| 退款（商户） | `merchant/refunds` | 3 | 列表、申请、详情 |
| 退款（买家） | `buyer/refunds`、`buyer/orders/:orderNo/refund-requests` | 3+ | 详情、取消、申请；【P33】列表 |
| 退款（平台） | `platform/refunds` | 6+ | 列表、decision/review/submit/resolve-unknown、result |
| 争议 | `{buyer,merchant,platform}/ops/disputes` | 20+ | 三方案件、证据、裁决、状态流转 |
| 资金观察/对账 | `platform/financial-observation`、`platform/reconciliation` | 2+ | 观察投影、对账；【P33】差异端点 |
| 费用规则【P33新增】 | `platform/fee-policies`（C 组待集成） | 3+ | 规则版本管理 |
| 订阅 | `merchant/subscription` | 5 | 当前订阅、transitions、plan-preview、entitlement、bill |
| 用量 | `merchant/usage` | 2 | quota、notifications |
| 结算 | `merchant/settlement` | 2 | center、applications |
| 财务治理 | `merchant/finance`、`platform/finance` | 4 | 审批申请、决策、期间锁定 |

## 2. 全平台规模（Phase32 基线参考）
Phase32 统一基线曾重提 276 operations / 247 paths。本阶段在此基础上增量新增支付查询、费用规则、对账差异、buyer 退款列表等端点，最终以集成后 API 测试与 OpenAPI 核验为准。

## 3. 端点纪律
- 每端点必须：服务端权限校验（RBAC/PlatformGuard/MerchantRoleGuard）+ 租户范围（withTenant）+ 参数 DTO 校验 + 错误处理 + 幂等（写操作）。
- 金额整数 minor + 显式 currency；前端不算最终金额。
- 高风险操作复用 Step-up / Maker-checker；不另建绕过机制。
- 新端点 wiring 由总负责人集成到 app.module；各组不擅自改共享模块。

## 4. 【P33新增】端点集成状态
| 端点 | 负责组 | 状态 |
|---|---|---|
| `GET /internal/payments/:id`、`/status`、`/timeline` | A | 代码已落盘；总负责人已接入 payment-intake.module.ts（controllers + PaymentQueryService provider + exports），internal token gate + TenantGate 服务端强制 |
| `GET /buyer/refunds`（列表） | C | 待 C 组报告确认 |
| `GET /platform/reconciliation/differences` | C | 待 C 组报告确认 |
| `GET/POST /platform/fee-policies` | C | 待 C 组报告确认 |
| Provider 能力扩展字段 | B | 现有端点扩展，无新路由 |

集成后由总负责人核对上表并更新为实测状态。
