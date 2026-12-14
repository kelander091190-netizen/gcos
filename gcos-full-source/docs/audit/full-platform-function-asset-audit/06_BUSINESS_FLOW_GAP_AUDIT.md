# 06 八条业务链路断点审计

本节逐条核对任务书指定的八条链路。判定原则：链路只有在**每个节点都有真实源码、API/存储、测试或运行证据且无未授权依赖**时才可标记闭合；任一节点为 Mock/NOOP/memory/未授权，整条链路只能标记 PARTIAL 或 BLOCKED。

## 链路 1：商户开店

目标：商户注册 → 账户认证 → 商户主体 → 商户权限 → 创建品牌网站 → 配置商品 → 发布网站。

| 节点 | 当前实现 | 存储/API | 证据 | 断点 |
|---|---|---|---|---|
| 商户注册 | `auth.controller.ts POST /auth/register`，单事务建 user/tenant/membership/session | PG 0001；`SessionGuard` | AUTH-001；Phase 1+19 | 邮箱验证真实投递未接 |
| 账户认证 | 登录/登出/me、rate-limit、MFA、step-up、recovery | app_session/mfa_*/email_verification_token；0030/0034/0041 | AUTH-002～008；P17/P18 | 生产 MFA enforce 未授权；refresh 轮换/闲置超时未闭合 |
| 商户主体 | merchant_profile、onboarding、identity_entity/person/kyb_submission | 0026/0028/0030；`/merchant/*`、`/platform/merchant-reviews` | ONB-001～003 | 真实 KYC/KYB Provider 未接，仅内部模拟 |
| 商户权限 | membership、merchant role permission bits、Phase 13 RBAC | 0001/0037；`MerchantRoleGuard` | TEN-003/004 | 团队邀请/成员自助 M-12 未接 |
| 创建品牌网站 | store + website + page CRUD | 0002/0011；`/store`、`/website/*` | STORE-001/004 | — |
| 配置商品 | product CRUD、文件关联、类别字段 | 0004；`/products/*` | CAT-001～005 | 深层授权与委托体验有限 |
| 发布网站 | publish/unpublish/rollback、public website index | 0011/0012；`/website/*/publish` | STORE-005 | W3 模板中心 API 未接、完整 tab-order 未覆盖 |

**判定：PARTIAL。** 工程路径存在，但真实身份核验、团队自助、生产 MFA 与 W3 高级交互未闭合。

## 链路 2：商品交易

目标：公开商品 → 商品详情 → Cart → Quote → Checkout → Payment → Order。

| 节点 | 当前实现 | 存储/API | 证据 | 断点 |
|---|---|---|---|---|
| 公开商品 | `/public/stores/:slug`、`/public/websites/:slug` | public index ACL 0012/0014a | BUY-001；Phase 19A | 公开 DTO 未暴露真实 store.slug |
| 商品详情 | `/s/[slug]/products/[id]` | product 表 | CAT/BUY | B-01 购买入口曾因死链风险完全回退 |
| Cart | 单商户 cart/cart_item，buyer-scoped cart | 0014/0014a/0042；`/carts/*`、`/buyer/carts/*` | BUY-003；Cart T1–T12 | B-05 跨设备购物车会话恢复未实现 |
| Quote | quote/quote_line/fee_line、requestHash v2 | 0013/0018；`/quotes/*` | BUY-004/FEE-001～005 | — |
| Checkout | checkout_attempt、buyer claim/trust anchor | 0016–0022；`/buyer/checkout` | BUY-006～008 | — |
| Payment | PAY-SM 冻结状态机、Mock Provider、payment intake | 0023；`/internal/payment-events/*` | PAY-001～005/012 | 真实 Provider/Webhook 验签/资金未授权 |
| Order | order/order_item/order_settlement_evidence_binding | 0006/0021/0022；`/order/*` | ORD-001～004 | 真实支付确认前不能进入真实履约 |

**判定：PARTIAL。** 内部冻结链路完整；公开站到商品的真实购买入口 B-01 与真实支付是主要断点。

## 链路 3：数字商品交付

目标：支付确认 → 订单 → 数字商品履约 → 下载权限 → 下载状态 → 履约完成。

| 节点 | 当前实现 | 存储/API | 证据 | 断点 |
|---|---|---|---|---|
| 支付确认 | PAY-SM `PROVIDER_SUCCEEDED` → 订单履约桥接 | 0021/0023 | ORD-006；PAY-004 | 仅 Mock/内部事件 |
| 订单 | order + order_settlement_evidence_binding | 0006/0024 | ORD-001/002 | — |
| 数字履约 | delivery_entitlement、entitlement revoke task | 0006/0025 | ORD-006；FILE-001～007 | 真实 Provider 成功后才具备真实履约条件 |
| 下载权限 | file download-url + entitlement 校验 | 0003/0005；`/files/:id/download-url` | FILE-004 | — |
| 下载状态 | scan_result、file_object 状态 | 0003/0005 | FILE-003/005 | 外部 ClamAV Worker 未验证 |
| 履约完成 | order fulfillment state | 0021 | ORD-006 | buyer 权威履约视图 B-03 缺 API |

**判定：PARTIAL。** 内部权益/下载路径闭合，真实资金确认与 buyer 状态读面未闭合。

## 链路 4：数字服务交付

目标：支付确认 → 订单 → 服务履约 → 服务完成 → 履约状态。

| 节点 | 当前实现 | 存储/API | 证据 | 断点 |
|---|---|---|---|---|
| 支付确认 | 同链路 3 | 0021/0023 | ORD-005 | Mock 范围 |
| 订单 | 订单履约桥接 | 0006/0021 | ORD-001/005 | — |
| 服务履约 | `fulfillment.service-profiles/orders/events` | FulfillmentModule，主要内存仓储 | ORD-005 | PG Migration 与切流未授权 |
| 服务完成 | 阶段事件/status | 源码+测试 | ORD-005 | 完整里程碑 P0.5 降级，运行态未验证 |
| 履约状态 | 商户 fulfillment 页面 | `/merchant/fulfillment/*` | Phase 19 E2E | B-03 buyer 权威视图缺失 |

**判定：PARTIAL。** 服务履约 remains internal/memory-first，不能视为商业闭环。

## 链路 5：退款

目标：退款申请 → 权限验证 → 平台审批 → 退款执行 → 权益撤销 → 审计记录。

| 节点 | 当前实现 | 存储/API | 证据 | 断点 |
|---|---|---|---|---|
| 退款申请 | buyer refund request、merchant refund entry | 0025；`/buyer/refund-requests`、`/merchant/refunds` | ORD-009 | B-02：前端需 internal orderId(ULID)，订单只暴露 GC-... |
| 权限验证 | SessionGuard/tenant/refund evidence identity | 0025；服务端校验 | P17 退款 tenant 校验 | — |
| 平台审批 | platform refund approval + step-up | 0025；`/platform/refunds/*` | R1/R2、P18 | — |
| 退款执行 | internal refund state machine + mock adapter | 0025；refund service | PAY-008 | 真实 Provider 退款未授权 |
| 权益撤销 | entitlement revocation task/adapter | 0025 | FIN/ORD | 真实资金冲回未闭合 |
| 审计记录 | refund_audit_log + financial reversal state | 0024/0025 | FIN-001/002、FEE-006 | — |

**判定：PARTIAL。** 内部退款生命周期完整；真实资金退款、B-02 入口与 Provider 状态回查未闭合。

## 链路 6：资金与结算观察

目标：Payment 状态 → Ledger → Provider 资金事实 → 结算资格 → Creator Payout Center 状态展示。

| 节点 | 当前实现 | 存储/API | 证据 | 断点 |
|---|---|---|---|---|
| Payment 状态 | PAY-SM 冻结，状态与订单分离 | 0023 | PAY-001/004/005 | — |
| Ledger | append-only journal/financial_event/idempotency | 0024 | FIN-001/002 | observation-only，不等于真实到账 |
| Provider 资金事实 | capability matrix + transaction binding fields | 0036 | PAY-010/ADM-004 | 十项 PENDING_PROVIDER_CONFIRMATION |
| 结算资格 | settlement eligibility policy + application | 0037/0038 | Settlement module | 基于内部事实，不接 Provider settlement |
| Payout Center | `/dashboard/settlement`、`/dashboard/reports` | 0038 snapshots | Phase 13 | 状态展示为可观察/未开放，不显示余额或提现 |

**判定：PARTIAL。** 资金语义边界正确，真实 Provider 权威事实与结算未闭合。

## 链路 7：平台运营

目标：商户管理 → 订单运营 → 退款 → 风险 → 审计 → Ops Ticket / Dispute。

| 节点 | 当前实现 | 存储/API | 证据 | 断点 |
|---|---|---|---|---|
| 商户管理 | platform merchants/stores/reviews | 0007–0010/0026 | ADM-002 | KYB 桥接不完整 |
| 订单运营 | platform orders page/query | 0006/0029 | ADM-005 | 真实支付口径仍 Mock |
| 退款 | platform refund approval | 0025 | PAY-008 | 真实退款阻断 |
| 风险 | platform risk read page + ops queues | 0026/0031/0032 | SEC-007 | 无独立风险规则/评分引擎 |
| 审计 | platform_audit_log + audit page | 0007/0026 | ADM-007 | 服务端条件查询不足，当前前端对最多 200 条过滤 |
| Ops Ticket | ticket state machine + 三端 API | 0031/0032 | SUP-001/002 | 默认 memory；SLA 自动升级不完整 |
| Dispute | dispute state machine + order binding | 0026/0031 | ORD-010/PAY-009 | 真实 Provider dispute 未接 |

**判定：PARTIAL。** 运营读面与内部工单存在，治理闭环与持久化切流不足。

## 链路 8：通知

目标：业务事件 → Outbox → 队列 → 通知处理 → 发送结果 → 重试与审计。

| 节点 | 当前实现 | 存储/API | 证据 | 断点 |
|---|---|---|---|---|
| 业务事件 | ops notification enqueue | memory/PG mode | NOT-001 | — |
| Outbox | `postgres-outbox-writer.ts`、ops_outbox_entry | 0031；API→PG claim | Phase 8/14 | 默认模式需显式切流 |
| 队列 | Worker claim/fencing/dead-letter/restart recovery | apps/worker + PG relay | Phase 8 | — |
| 通知处理 | NOOP sink | `noop-notification.sink.ts` | NOT-001 | 无真实邮件/短信 |
| 发送结果 | 本地处理状态，不外发 | ops_notification、outbox status | Phase 19 P-10 | 不得写为真实送达 |
| 重试与审计 | retryOutbox/relayOutbox、ops_audit_entry | 0031/0032 | NOT-002 | 真实渠道送达日志缺失 |

**判定：PARTIAL / NOOP delivery。** 队列与审计内部闭环，真实外发未实现且未授权。

## 汇总

```text
BUSINESS_FLOW_FULLY_CLOSED: 0/8
BUSINESS_FLOW_PARTIAL: 8/8
BLOCKED_BY_REAL_PROVIDER: flows 2,3,5,6,7
BLOCKED_BY_MEMORY_OR_CUTOVER: flows 1,4,7,8
BLOCKED_BY_NEW_API: flows 1,2,3,4,5
BLOCKED_BY_NOOP_DELIVERY: flow 8
```
