# Phase 24 买家商业闭环报告

任务：`GCOS-PHASE24-COMMERCIAL-CLOSURE-AND-PERSISTENCE-001` · 工作流 A

## 结果

`BUYER_COMMERCE: PARTIAL`

## 已真实闭合的能力

### B-02 公开订单号安全解析

- `apps/api/src/buyer/guest-order-trust-anchor.service.ts` 新增公开安全投影 `ResolvedTrustAnchor` 与 `lookupActive()`，只通过既有 DEFINER 函数 `public.gcos_guest_order_trust_anchor_lookup($1,$2)` 解析 ACTIVE 信任锚点。
- `apps/api/src/buyer/buyer-order-resolver.service.ts` 重写：先由信任锚点取得权威 `orderId` / `tenantId`，再用 `withTenant()` 在 RLS 事务中读取 `public.customer_order`。
- 不信任客户端提供的 `buyerId`、`tenantId`、内部订单 ID；订单号格式与买家 session 邮箱均为 fail-closed 校验。
- 不创建数据库对象，不执行 Migration 0043，不伪造 DEFINER 函数完成状态。
- 运行证据：`E2E_06_buyer_orders=200`、`E2E_07_fulfillment=200`。

### B-03 买家权威履约视图

- `apps/api/src/buyer/buyer-fulfillment.service.ts` 重写为服务端权威视图：信任锚点 + `withTenant()` 实表读取 `customer_order`、`delivery_entitlement`、`order_fulfillment_bridge`。
- 退款事实通过受控 DEFINER reader `public.gcos_refund_list_by_tenant($1)` 读取；不绕过 `gcos_app` 对 `refund_request` 的无直接 SELECT 权限边界。
- 返回 `paymentFactMode`、`entitlements`、`fulfillmentBridgeStatus`、`latestRefundStatus`，前端不再从订单状态推断履约。
- 数字服务履约显式返回 `serviceFulfillmentStatus: BLOCKED_MIGRATION_0043`，空数组不是“已完成”。
- 修复 B-03 运行态 500：改用 DEFINER reader 而非直接读 `refund_request`，`E2E_07_fulfillment=200`。

### B-05 / M-14 身份与购物车

- 跨会话购物车恢复 `E2E_09_cart_recovery=200`。
- 身份链接读取 `E2E_09_identity_links=401`：buyer session 尚未与正式 app user 完成全链绑定，保留为缺口。
- 未放宽“仅凭邮箱字符串相同自动合并身份”的禁止规则；显式 Claim 逻辑保持。

## 定向测试

`apps/api/src/buyer/phase20-buyer-services.test.ts` 覆盖：

- trust anchor + RLS 订单解析。
- 非法订单号 422。
- session 无邮箱 fail-closed。
- B-03 返回服务端 entitlement、bridge、refund facts。
- 信任锚点无法解析时 404。
- B-05 不信任客户端 buyerId、cart id 校验。

修复了测试 fixture 的 `email_digest` 与 `normalizeEmail()` + SHA-256 不一致问题，以及 mock 函数签名导致的 TypeScript tuple 错误。

## 冻结边界

- 未修改 PAY-SM、DR-REF-001～013、`refund.service.ts` 的权威证据规则。
- `E2E_08_refund_request=422 REFUND_AUTHORITATIVE_EVIDENCE_MISSING`：因虚构订单缺少权威 binding/settlement evidence，冻结语义正确拒绝；未为通过 E2E 而放宽。
- Mock 支付与 Mock 退款不得描述为真实资金退回。

## 未闭合

- 退款申请全链（创建 → 审批 → 权益撤销 → 两端同步）未 PASS。
- Buyer Master ID 与正式账户绑定、跨设备身份 Claim 全链未 PASS。
- 数字服务履约仍受 Migration 0043 授权阻塞。

## 证据

- `runtime/P24_E2E_RESULTS.json`、`runtime/P24_E2E_SUMMARY.json`
- `PHASE24_FINAL_GATES.log`
- `docs/internal-readiness/phase23/runtime/P23_BROWSER_E2E_FINAL.json`（Phase23 继承证据）
