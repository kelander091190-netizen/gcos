# GCOS 后端与数据库差距

GENERATED_AT: 2026-12-10T00:33:12+08:00

## 11 个新增领域模块核查

| 模块 | 真实 API | Controller | Repository | PostgreSQL | 页面调用 | 业务 E2E | 性质 | 状态 |
|---|---|---|---|---|---|---|---|---|
| subscription.ts | NO | NO | NO | NO | NO | NO | Subscription/Plan/权益 | IMPLEMENTED_NOT_VERIFIED |
| usage-metering.ts | NO | NO | NO | NO | NO | NO | 用量事件/配额/未定价账单 | IMPLEMENTED_NOT_VERIFIED |
| fee-simulation.ts | NO | NO | NO | NO | NO | NO | 费用模拟 | IMPLEMENTED_NOT_VERIFIED |
| incident.ts | NO | NO | NO | NO | NO | NO | 事故生命周期 | IMPLEMENTED_NOT_VERIFIED |
| sla.ts | NO | NO | NO | NO | NO | NO | SLA 计算 | IMPLEMENTED_NOT_VERIFIED |
| buyer-identity-claim.ts | NO | NO | NO | NO | NO | NO | 买家显式认领 | IMPLEMENTED_NOT_VERIFIED |
| order-acceptance.ts | NO | NO | NO | NO | NO | NO | 自动验收保护 | IMPLEMENTED_NOT_VERIFIED |
| reconciliation.ts | NO | NO | NO | NO | NO | NO | 三方对账差异 | IMPLEMENTED_NOT_VERIFIED |
| notification-preferences.ts | NO | NO | NO | NO | NO | NO | 通知偏好/退订 | IMPLEMENTED_NOT_VERIFIED |
| tenant-lifecycle.ts | NO | NO | NO | NO | NO | NO | 租户关闭/导出范围 | IMPLEMENTED_NOT_VERIFIED |
| unified-domain.test.ts | NO | NO | NO | NO | NO | NO | 15 项定向单测 | IMPLEMENTED_NOT_VERIFIED |

结论：11 个文件均位于 `apps/api/src/unified/`，仅在自身文件或定向单测中存在；未发现业务 Controller、Repository、PostgreSQL、公开 API、前端页面或业务 E2E 引用。它们是有价值的内部规则/数据模型，不能称为真实用户可操作的生产能力。

## INTERNAL_SIMULATION / 内部规则

- `subscription.ts`：权益判断与套餐变更预览固定 `INTERNAL_SIMULATION`。
- `usage-metering.ts`：`InMemoryUsageRepository`、`NOT_PRICED`、`monetaryEffect: NONE`。
- `fee-simulation.ts`：`INTERNAL_SIMULATION`、`monetaryEffect: NONE`，不得视为真实报价或资金效果。
- `buyer-identity-claim.ts`：显式认领规则为内部模拟，未接 API。
- `reconciliation.ts`：差异可识别但 `correctionApplied: false`。
- `tenant-lifecycle.ts`：关闭资格与导出范围规则，`deletionPerformed: false`。
- `incident.ts` / `sla.ts`：事故状态机与 SLA 计算，无持久化/API。
- `order-acceptance.ts`：自动验收保护规则，未接订单服务。
- `notification-preferences.ts`：偏好/退订规则，未接通知服务。

## 数据库边界

- Migration 0028/0042/0043 未执行；0043 主迁移哈希仍为 `fec919d2f43b8d409dcdd304412e72b2fa79d71cceb7f3ea8b6e024699f61fac`。
- `public.identity_entity` 缺失；服务履约与 MerchantEntityBinding 仍受阻。
- `buyer_identity_link`、`ops_ticket`、`ops_dispute` 未 FORCE RLS；`product`、`customer_order` 已 ENABLE+FORCE；`gcos_app` bypassrls=false。
- 默认 Repository 仍为 memory，在线 cutover 未授权。
