# 完整业务链路与状态机清单

当前源码核验：2026-12-09 重新核对状态机源码路径。

权威输入：PRD v2.2、当前源码状态机常量、Phase24 E2E 证据 `docs/internal-readiness/phase24/runtime/P24_E2E_RESULTS.json`，以及前端交接包 `05_BUSINESS_STATE_MACHINES.md`、`09_BUSINESS_WORKFLOW_INTEGRATION.md`。本任务未重跑 E2E，未把源码提取升级为运行 PASS。

## 1. 特别核对结果

| 核对项 | Phase24 既有证据 | 当前判定 | 前端/后续实施约束 |
| --- | --- | --- | --- |
| 数字服务履约 | HTTP 200 / BLOCKED_MIGRATION_0043 | 数字权益可读；服务履约仍 BLOCKED_MIGRATION_0043 | 空数组不得显示“已完成”；Migration 0043 未授权 |
| 退款权威证据链 | HTTP 422 / REFUND_AUTHORITATIVE_EVIDENCE_MISSING | 退款申请 422 为冻结语义正确拒绝 | 不得放宽 binding/settlement evidence；Mock 不得称真实退款 |
| Buyer Master ID 全链 | HTTP 401 / AUTH_UNAUTHENTICATED | 身份链接链路 401，未闭合 | 不得仅凭邮箱自动合并；需显式 Claim + 邮箱验证 |
| 购物车恢复 | HTTP 200 | 同会话恢复可读 | 不证明跨设备正式身份闭环 |
| 团队邀请 | HTTP 201 / PENDING; HTTP 200; HTTP 201; HTTP 200 | 隔离 PG16 持久化并重启可读 | 通知为 SUPPRESSED/模拟，不是真实邮件 |
| Ops Ticket | HTTP 201 / OPEN; HTTP 200 | 创建/列表可读；完整状态机未 E2E | 不得显示完整工单闭环 |
| Dispute | HTTP 201 / OPEN; HTTP 200 | 创建/列表可读（POST 需 CSRF） | 完整证据/决策/审计未闭合 |
| 财务审批 | HTTP 201 / REQUESTED; HTTP 200 / APPROVED; HTTP 200 / APPROVED | 隔离 PG16 持久化并重启可读 | 无 Ledger 写入、无资金移动 |
| Period Lock | HTTP 200; HTTP 200 | 锁定/读取 200，重启保留 | 解锁与锁定后全写入口未完整验证 |
| W3 模板中心 | HTTP 200; HTTP 200; HTTP 200 | gallery/detail/public 可读 | 导入/编辑继承 Phase23；D2 全矩阵未重跑 |
| ClamAV 实扫 | HTTP 0 | BLOCKED_EXTERNAL | 无 clamdscan/clamscan/mc、无 Worker，不得 Mock 冒充 clean |

## 2. 核心业务流程

每条流程基于当前源码与 Phase24/Phase23 E2E 证据。`BLOCKED` 表示后端或依赖未闭合，前端不得伪造成功态。

## 1. 商户注册、登录与进入后台

`POST /auth/register` → `POST /auth/login` → `GET /auth/me` → 依据 `role/permissions` 渲染 `/dashboard`。
阻塞：邮箱验证与真实邮件投递未授权；MFA enforce 未授权。

## 2. 商户创建店铺

`POST /merchant/stores` → `GET /store` / `PATCH /store`（以实际 controller 路由为准）→ `GET /public/stores/{slug}` 验证公开投影。
阻塞：无。

## 3. 商户使用 W1/W2/W3 创建网站

`POST /websites` → `POST /websites/:id/pages` → `PATCH /websites/:id/pages/:pageId/draft` → `POST /websites/:id/publish` → `GET /public/websites/{slug}`。
阻塞：W2 独立模板流程未在 Phase24 重跑；统一内核必须复用。

## 4. 网站编辑、保存、预览、发布

加载 draft blocks → 本地编辑 → `PATCH draft` → 预览路由 `/w/{slug}/{pageSlug}` → 发布生成 immutable release。
阻塞：任意嵌套拖放、参考线、响应式 Token、键盘顺序 D2 矩阵未在 Phase24 重跑。

## 5. 创建数字商品

`POST /products` → 上传文件 `POST /files/**` → 绑定 `digital_file_id` → `PATCH /products/:id` → 发布 `active`。
阻塞：ClamAV 真实扫描 BLOCKED；前端不得把未扫描文件显示为安全可用。

## 6. 商品绑定网站展示

在 W3 block registry 中选择 product block → 保存 draft → 发布 → `GET /public/websites/{slug}` 与 `GET /public/stores/{slug}/products`。
阻塞：无（Phase23 已验证）。

## 7. 买家浏览商品

`GET /public/stores/{slug}` → `GET /public/stores/{slug}/products` → `GET /public/stores/{slug}/products/{id}`。
阻塞：无。

## 8. 买家 Checkout

`POST /buyer/session`（如需）→ `POST /buyer/carts/prepare` 或 `POST /buyer/checkout` → `GET /buyer/carts/{cartId}` → 提交订单。
阻塞：Buyer Master ID 全链绑定 401；只可展示购物车恢复 PASS。

## 9. Mock 支付

`POST /public/orders/{orderNo}/pay { accessToken }` → 服务端确认 `paid` 与 entitlement。
阻塞：真实 Provider 未接；必须显示 `MOCK_ONLY`。

## 10. 订单生成

`POST /public/orders` 或 `POST /buyer/orders` → 返回 `order_no` 与一次性 access token。
阻塞：内部 order id 不返回；前端不得缓存 token 到 URL/localStorage。

## 11. 数字商品履约

支付事实 → `delivery_entitlement active` → `POST /public/orders/{orderNo}/download-url` → 下载。
阻塞：真实 ClamAV 扫描 BLOCKED；文件安全状态不得自行推断。

## 12. 买家查看订单及履约

`GET /buyer/orders` → `GET /buyer/orders/{orderNo}/fulfillment`。
阻塞：服务履约 `BLOCKED_MIGRATION_0043`；数字权益/桥/退款事实可读。

## 13. 商户查看和管理订单

`GET /orders` → `GET /orders/{orderNo}` → 履约/售后入口。
阻塞：商户显式“完成履约”动作未在 Phase24 重跑。

## 14. 退款申请及处理

`POST /buyer/orders/{orderNo}/refund-requests` → 平台审核 → 状态推进。
阻塞：Phase24 E2E 返回 422 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING`；不得放宽冻结证据。

## 15. 团队邀请和权限管理

`POST /auth/register`（被邀请人）→ `POST /merchant/team/invitations` → `GET /merchant/team/invitations` → `POST /merchant/team/invitations/accept` → `GET /merchant/team/members`。
阻塞：真实邮件未发送；token 仅隔离模拟；角色变更/移除未 E2E。

## 16. 平台商户管理

`POST /platform/auth/login` → `GET /platform/merchants` → `GET /platform/merchants/{id}` → 状态/审核操作。
阻塞：真实 KYC/KYB 与 Provider onboarding 未授权。

## 17. Ops Ticket 处理

`POST /merchant/ops/tickets` → `GET /platform/ops/tickets?limit=20` → 分配/状态/备注。
阻塞：Phase24 只有创建/列表；重启读取空数组；完整状态机未 E2E。

## 18. Dispute 处理

`POST /buyer/ops/disputes`（需 CSRF）→ `GET /platform/ops/disputes?limit=20` → 证据关联/决策。
阻塞：完整状态机与审计未 E2E；不得绕过退款冻结语义。

## 19. 财务观察、审批与 Period Lock

`POST /merchant/finance/approval-requests` → `POST /platform/finance/approvals/{id}/decide` → `GET /platform/finance/approvals/{id}` → `POST /platform/finance/periods/{period}/lock` → `GET /platform/finance/periods/{period}`。
阻塞：并发审批、解锁、锁定后写入限制未完整验证；无 Ledger 写入。

## 20. W3 模板导入、编辑和发布

`GET /website/templates/gallery` → `GET /website/templates/{id}` → 导入到网站 → 编辑 → 发布 → 公开访问。
阻塞：Phase24 只验证 gallery/detail/public；导入/编辑为 Phase23 继承。

## 21. ClamAV 文件安全

上传 → 入队 → Worker 消费 → ClamAV 扫描 → 结果持久化 → 文件状态更新。
阻塞：`BLOCKED_EXTERNAL`，无真实扫描环境，不得用 Mock 冒充。

## 3. 业务状态机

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

## 4. 结论

```text
WORKFLOW_INVENTORY: SOURCE_EXTRACTED + PHASE24_ISOLATED_EVIDENCE
RUNTIME_E2E_RERUN: NOT_PERFORMED
REFUND_CHAIN: BLOCKED_BY_FROZEN_EVIDENCE
SERVICE_FULFILLMENT: BLOCKED_MIGRATION_0043
BUYER_MASTER_ID: PARTIAL_401
COMMERCIAL_RELEASE: NOT_READY
```
