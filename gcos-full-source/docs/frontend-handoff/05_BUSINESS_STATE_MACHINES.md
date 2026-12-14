# 05 业务状态机

所有状态来自当前源码常量与 SQL 约束。前端只能展示并驱动已存在的转换；不得自行增加状态或跳过条件。

## 1. 账户状态

来源：`apps/api/src/identity/account-lifecycle.ts`

- 状态：`ACTIVE / EXPORT_REQUESTED / CLOSURE_REQUESTED / VERIFIED / GRACE / CLOSED / RETAINED / PURGED_ELIGIBLE`
- 合法转换：`ACTIVE→EXPORT_REQUESTED|CLOSURE_REQUESTED|RETAINED`；`EXPORT_REQUESTED→ACTIVE|CLOSURE_REQUESTED|RETAINED`；`CLOSURE_REQUESTED→VERIFIED|RETAINED`；`VERIFIED→GRACE|RETAINED`；`GRACE→CLOSED|RETAINED`；`CLOSED→RETAINED`；`RETAINED→PURGED_ELIGIBLE`；终点 `PURGED_ELIGIBLE`。
- 角色：账户本人 / 平台治理，按 `account-lifecycle.controller.ts` 权限。
- 持久化：`ACCOUNT_LIFECYCLE_PERSISTENCE_MODE` 默认 `memory`；`postgres` 需 0032 且未 cutover。
- 失败：legal hold、缺少 retention basis、非法状态跳转换 `LIFECYCLE_*`。

## 2. 商户状态

来源：`0001_auth_tenant.sql` enum `tenant_status`

- 状态：`active / suspended / closed`
- 转换由平台商户状态接口驱动；商户前端只能读。
- 持久化：PG 已建模；平台侧运行证据为 Phase23/24 隔离虚构数据。
- 失败：非平台权限 `PLATFORM_FORBIDDEN`；不存在 `PLATFORM_TENANT_NOT_FOUND`。

## 3. 店铺状态

来源：`store` 表 + `public_store_index`

- `store` 无独立状态枚举；公开可见性由 `is_public` 与 `public_store_index` 决定。
- 前端不得用本地字段推断公开状态；以 `GET /public/stores/{slug}` 结果为准。

## 4. 网站发布状态

来源：`0011_website_builder.sql`

- 网站 `website.status`：`draft / published / unpublished`
- 发布版本 `website_release` / publish 状态：`published / unpublished / failed`
- 发布版本 `immutable=true`，不得编辑；编辑只改 draft blocks 后生成新 release。
- 前端必须区分草稿预览与公开发布视图。

## 5. 商品状态

来源：`0004_product.sql`

- `draft / active / archived`
- 只有 `active` 且通过类别政策、且绑定可用数字文件/服务配置时才可进入公开目录。
- 持久化：PG 已建模；公开目录运行态 PASS。

## 6. 订单状态

来源：`0006_orders_delivery.sql`

- `pending_payment / paid / cancelled / payment_failed`
- 支付成功由权威支付事实驱动；前端不得把“点击支付”当作 paid。
- `order_no` 是对外显示号；内部 `id` 不返回给买家。

## 7. 支付状态

来源：`packages/contracts/src/payment.ts` + 冻结 `payment-state-machine.ts`

- 状态：`requires_payment / processing / succeeded / failed / cancelled / unknown_review / needs_review`
- `fact.to` 是唯一履约出口；`CANDIDATE` 是事实信号，不是发货授权。
- 冻结：不得新增状态、不得改 intent 白名单、不得用退款改变 PAY-SM。
- 前端只展示由 API 返回的状态与事实模式。

## 8. 退款状态

来源：`refund.types.ts` + `refund.state-machine.ts`

- `REQUESTED / UNDER_REVIEW / APPROVED / REJECTED / PROCESSING / SUCCEEDED / FAILED / UNKNOWN / CANCELLED`
- 转换：`REQUESTED→UNDER_REVIEW|REJECTED|CANCELLED`；`UNDER_REVIEW→APPROVED|REJECTED`；`APPROVED→PROCESSING|CANCELLED`；`PROCESSING→SUCCEEDED|FAILED|UNKNOWN`；`UNKNOWN→PROCESSING|SUCCEEDED|FAILED`（仅平台）；终态 `SUCCEEDED/REJECTED/FAILED/CANCELLED`。
- 创建退款必须满足冻结的权威 binding/settlement evidence；Phase24 E2E 因缺证据返回 422，不应放宽。
- Mock 退款不得显示为真实资金退回。

## 9. 履约状态

来源：`fulfillment.types.ts` + `fulfillment.state-machine.ts`

- 服务订单：`NOT_STARTED / IN_PROGRESS / DELIVERED / COMPLETED / BLOCKED / EXCEPTION / CANCELLED`
- 合法链：`NOT_STARTED→IN_PROGRESS→DELIVERED→COMPLETED`；非终态可转 `BLOCKED/EXCEPTION/CANCELLED`；终态不可再转。
- 数字权益：`active / revoked`（`delivery_entitlement`）。
- 履约桥：`pending / ready / fulfilled`（`order_fulfillment_bridge`）。
- 买家 B-03 视图中服务履约仍显式 `BLOCKED_MIGRATION_0043`；前端不得把空数组显示为“已完成”。

## 10. 团队邀请状态

来源：`merchant-team.dto.ts`

- `PENDING / ACCEPTED / CANCELLED / EXPIRED / REVOKED`
- CREATE/RESEND/CANCEL/ACCEPT 事件持久化到 `ops_idempotency_request`；接受使用最新 tokenHash 并校验 rotation。
- OWNER-only 管理动作；通知默认 `SUPPRESSED`，不是真实邮件。

## 11. 工单状态

来源：`ops.constants.ts`

- `OPEN / ASSIGNED / IN_PROGRESS / WAITING_CUSTOMER / RESOLVED / CLOSED / REOPEN`
- 转换：`OPEN→ASSIGNED|CLOSED`；`ASSIGNED→IN_PROGRESS|CLOSED`；`IN_PROGRESS→WAITING_CUSTOMER|RESOLVED|CLOSED`；`WAITING_CUSTOMER→IN_PROGRESS|RESOLVED|CLOSED`；`RESOLVED→CLOSED|REOPEN`；`CLOSED→REOPEN`。
- 注意：SQL 0032/0040 中还存在 `REOPENED` 拼写，源码运行态常量使用 `REOPEN`；前端以 API 返回为准，`UNVERIFIED` 是否所有路径一致。

## 12. 争议状态

来源：`ops.constants.ts`

- `OPEN / EVIDENCE_REQUESTED / RESPONDED / UNDER_REVIEW / RESOLVED_BUYER / RESOLVED_MERCHANT / CANCELLED / CLOSED`
- 转换：`OPEN→EVIDENCE_REQUESTED|UNDER_REVIEW|CANCELLED|CLOSED`；`EVIDENCE_REQUESTED→RESPONDED|CANCELLED|CLOSED`；`RESPONDED→UNDER_REVIEW|CLOSED`；`UNDER_REVIEW→EVIDENCE_REQUESTED|RESOLVED_BUYER|RESOLVED_MERCHANT|CLOSED`。
- 终态：`RESOLVED_BUYER / RESOLVED_MERCHANT / CANCELLED / CLOSED`。

## 13. 风险事件状态

来源：`platform-risk-policy.ts`

- RiskKind：`REFUND_UNKNOWN / REFUND_LEDGER_REVIEW / ORDER_ENTITLEMENT_MISSING / MERCHANT_SUSPENDED`
- SLA：`NONE / ON_TRACK / DUE_SOON / BREACHED`
- 当前为领域/测试证据，未接入独立持久化与公开 API；前端不得把规则评分显示为“已持久化风险事件”。

## 14. 财务审批状态

来源：`finance-governance.service.ts` + `approval-and-period-lock.ts`

- 申请：`REQUESTED` → `APPROVED` 或 `REJECTED`（已决策后不可重复决策）。
- 动作：`APPROVE / REJECT`；必须 reviewer ≠ requester，reason 至少 3 字符，账期 OPEN。
- 事件 append-only 写入 `ops_idempotency_request`；重启后读取 PASS。

## 15. Period Lock 状态

来源：`approval-and-period-lock.ts`

- `OPEN / LOCKED / CLOSED`
- 单调推进；锁定后审批被拒 `PERIOD_NOT_OPEN`。
- Phase24 E2E 已验证 `2027-03` LOCKED 并重启保留；解锁权限/审计未完整 E2E。

## 16. 购物车与信任锚点

- 购物车：`active / checked_out / cancelled`（`0014_cart.sql`）。
- 订单信任锚点：`ACTIVE / REVOKED`（`0020_guest_order_trust_anchor.sql`）。
- Buyer 身份链接包含显式 Claim；不得仅凭邮箱相同自动合并。
