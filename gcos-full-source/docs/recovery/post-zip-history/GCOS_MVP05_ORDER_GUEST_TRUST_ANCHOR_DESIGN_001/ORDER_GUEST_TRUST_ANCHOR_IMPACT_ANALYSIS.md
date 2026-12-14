# Order Guest Principal Trust Anchor Impact Analysis

**任务编号：** `GCOS-MVP05-ORDER-GUEST-TRUST-ANCHOR-DESIGN-001`  
**分析性质：** DESIGN ONLY / 只读源码与文档影响分析  
**本文件状态：** `IMPACT ANALYSIS COMPLETE — NO SOURCE OR MIGRATION CHANGES`  
**日期：** 2026-12-01

---

## 1. 结论

方案 A 的影响范围不属于单一 S1 修复，而是横跨身份、Cart/Quote、Checkout、订单履约、数据库权限和 Migration 账本：

```text
身份层：S1 已提供 buyer_ref，但 DB 对象 0016/0017 未登记未执行。
交易层：Quote 订单必须保留冻结 finalize，只能由外层同事务补写 Trust Anchor。
数据层：新增独立表与至少三个受控函数；不改 0006 / 0013 / 0014。
权限层：新增 DEFINER 函数与 0015 精确 27 函数基线冲突，必须另授权。
阶段层：S2/S3/S4 是前置，S5 是自然落地阶段；当前全部 NOT AUTHORIZED。
```

本任务未修改任何源码、Migration、文档原件或配置；只新建本目录五份设计交付物。

---

## 2. 设计前基线一致性

设计前记录了 17 个关键源码/冻结文件 SHA-256 基线（`I:/.trust_anchor_pre_sha256.txt`），覆盖：

```text
0006 / 0013 / 0013 patch / 0014 / 0014a / 0015 / ledger control
quote.service.ts / order.service.ts / cart.service.ts / cart.postgres.ts
buyer-claim.service.ts / buyer-session.service.ts / buyer.controller.ts
FOUNDER_DECISIONS_FINAL.md
S1_CLAIM_ORDER_TRUST_ANCHOR_DECISION_REQUEST.md
16A_MVP05_S2_QUOTE_BOUNDARY_Q_A_DECISION.md
```

设计完成后复算结果将写入最终交付说明；本分析不声称运行态一致性。

---

## 3. 受影响的真实源码调用链

### 3.1 Quote 路径

| 组件 | 当前事实 | 方案 A 影响 |
|---|---|---|
| `apps/api/src/quote/quote.controller.ts:38-66` | `POST /quotes` 与 `POST /quotes/:id/consume` 均在 Merchant SessionGuard 下 | 需要新增 Buyer Checkout 入口或把 buyer 身份接入 consume 编排 |
| `apps/api/src/quote/quote.service.ts:133-235` | Quote 创建写 quote/quote_access；tenant 来自 `auth.tenantId` | 需保留；不得在 Quote 创建阶段写 Trust Anchor |
| `apps/api/src/quote/quote.service.ts:310-402` | 调用冻结 finalize 的 10 参数 | 不改 finalize 签名；在其成功后同事务写 anchor |
| `infrastructure/db/0013_quote_fee.sql:617-703` | finalize 只写 customer_order 等，不写 order_item/order_access/anchor | 保持字节不变 |
| `apps/api/src/cart/cart.service.ts:226-240` | checkout-input 明确只读，不创建订单 | 可传递 hand-off 数据，但不得替代凭证门禁 |

### 3.2 公共订单路径

| 组件 | 当前事实 | 方案 A 影响 |
|---|---|---|
| `apps/api/src/order/public-order.controller.ts:10-14,43-55` | 无 SessionGuard，注释 buyers are guests | 若要产生可信 anchor，必须新增 Buyer 路由或由决策授权自动签发 Buyer Session |
| `apps/api/src/order/order.service.ts:266-362` | 写 customer_order + order_item + order_access | 同事务追加 anchor create |
| `apps/api/src/order/order.service.ts:398-462` | 支付 CAS + entitlement 幂等写入 | anchor 不改变支付门禁，只提供账户归属查询 |
| `order.dto.ts:13-32` | 无 buyerRef / appUserId | 不得新增客户端 buyerRef；只从 req.buyer 传服务端值 |

### 3.3 Buyer 身份链

| 组件 | 当前事实 | 方案 A 影响 |
|---|---|---|
| `buyer.constants.ts:3-4` | `gcos_buyer_session` / `gcos_buyer_csrf` | 下单入口必须挂载 BuyerSessionGuard + CSRF |
| `buyer-session.guard.ts:16-29` | 唯一写 `req.buyer` 的入口；清除 `req.auth` | 订单编排只从 `req.buyer.buyerRef` 取身份 |
| `buyer.ulid.ts:32-35` | buyer_ref 服务端生成 `guest_<ULID>` | 作为 anchor 的权威 buyer_ref |
| `buyer.controller.ts:145-185` | 正式账户只取 `req.auth.userId`，不与 tenant/role 混用 | 扩展到下单入口时保持同一窄桥 |
| `buyer-claim.service.ts:217-450` | 当前 claim 未查订单 anchor | 改为先 lookup anchor，再做限流/发码/绑定 |

---

## 4. 数据模型影响

### 4.1 新增对象（仅设计）

| 对象 | 类型 | 目的 |
|---|---|---|
| `public.guest_order_trust_anchor` | 新表 | 订单与 Guest Principal 的原始归属锚点 |
| `gcos_guest_order_trust_anchor_create` | 新 SECURITY DEFINER 函数 | 同事务写入并校验 anchor |
| `gcos_guest_order_trust_anchor_lookup` | 新 SECURITY DEFINER 函数 | claim 时按服务端 buyer_ref + order_no 精确查找 |
| `gcos_guest_order_trust_anchor_revoke` | 新 SECURITY DEFINER 函数 | D-13 语义的状态撤销，不硬删除 |
| `guest_order_trust_anchor_immutable_guard` | 新普通 trigger 函数 | 禁止绑定字段变更与 DELETE |
| `guest_order_trust_anchor.sql` / `.down.sql` | 新 Migration 文件 | 仅在另行授权后创建/登记/执行 |

### 4.2 不改对象

```text
0006 customer_order / order_item / order_access / delivery_entitlement
0013 quote / quote_access / quote_order_binding / 9 个函数
0013_quote_access_write.patch.sql
0014 cart 表与约束
0014a cart guard fix
0015 角色 / owner / ACL / 27 DEFINER 函数基线
gcos_quote_order_finalize 签名
gcos_quote_access_lookup intent 白名单
```

### 4.3 与既有约束的关系

- `customer_order.order_no` 已有 UNIQUE（`0006:88`），anchor 可安全以 `order_no` 做第二唯一键与 FK。
- `customer_order` 有 `UNIQUE (id, tenant_id)`（`0006:107`），新 FK 应沿用 `REFERENCES customer_order(id, tenant_id)` 的列顺序。
- `buyer_identity_link.buyer_ref` 已 UNIQUE（`0017:15`），保证一个 buyer_ref 最多一个 app_user_id。
- `buyer_identity_link` 无 UPDATE/DELETE GRANT，符合不可变绑定。
- `quote_order_binding` 只绑定 quote 与 order，不绑定 Buyer；不能替代 anchor。
- `order_access` 是 bearer token 索引，不是 Buyer 身份凭证。
- `cart.buyerRef` 是 email 小写，不是 Buyer Principal。

---

## 5. 权限与安全影响

### 5.1 正面影响

```text
订单归属从事后字符串匹配变为创建时服务端写入。
客户端无法伪造 buyer_ref / app_user_id。
明文 email 不复制到新表。
anchor 不可变、不可硬删，符合 D-13。
claim 仍然必须 email-code 验证。
```

### 5.2 新增风险

| 风险 | 说明 | 控制 |
|---|---|---|
| DEFINER 基线冲突 | 新增 3 个 DEFINER 函数使 27 → 30 | 单独授权新安全基线；不改 0015 |
| 精确键域误用 | 非 RLS 表若直接授权 gcos_app 可被伪造 | 无表 DML，仅函数 EXECUTE |
| 租户上下文缺失 | claim 无 `app.tenant_id` | create 校验 app.tenant_id；lookup 从 anchor tenant 设置上下文后读订单 |
| email 误作身份 | `customer_order.buyer_email` 仍来自下单参数 | anchor 以 buyer_ref 为身份，email 仅投递/摘要校验 |
| 历史订单误认领 | 历史订单没有 anchor | 默认不可认领；回填需新裁决 |
| 公开路由无 Buyer Session | legacy 订单无 anchor | 新 Buyer 路由或明确标记 legacy unanchored |

---

## 6. API 与 DTO 影响（未来实施）

### 6.1 推荐新增

```text
POST /buyer/checkout/quote
POST /buyer/orders
```

Guard 组合：

```text
BuyerSessionGuard → BuyerCsrfGuard → RateLimitGuard
```

如需正式账户绑定：

```text
追加 SessionGuard，但只读取 req.auth.userId，并要求
req.buyer.appUserId === req.auth.userId
```

### 6.2 禁止新增的客户端字段

```text
buyerRef
appUserId
tenantId
anchorId
orderId / orderNo（由服务端生成）
emailDigest
```

客户端仍可提供 `buyerEmail` 作为联系方式，但不能成为身份。

### 6.3 DTO/类型影响

| 文件 | 未来影响 |
|---|---|
| `packages/shared/src/quote-types.ts` | 若新增 checkout result，应扩展而不改 finalize 类型 |
| `apps/api/src/buyer/buyer.types.ts` | 可能增加 `emailVerifiedAt` 只读字段用于 anchor |
| `apps/api/src/order/order.dto.ts` | 新增 Buyer 下单响应只返回订单号/凭证，不返回 anchor 细节 |
| `apps/api/src/buyer/buyer.dto.ts` | claim 请求仍只含 email + orderNo；buyerRef 不进入 DTO |

---

## 7. 测试影响

见 `ORDER_GUEST_TRUST_ANCHOR_TEST_STRATEGY.md`。总体变化：

```text
新增：anchor service 单测、受控函数离线桩测、Nest HTTP 接线测试
新增：真实 PostgreSQL 结构/ACL/函数/并发/回滚验收（未来）
修改：buyer-claim 测试从“无订单校验”改为“anchor lookup 前置”
不修改：冻结 finalize 的既有测试断言
```

当前证据等级仍为：

```text
RUNTIME-DB: NOT RUN
RUNTIME-REDIS: NOT RUN
RUNTIME-HTTP FOR NEW ROUTES: NOT EXIST
REAL EMAIL / PAYMENT: NOT RUN
```

---

## 8. 运维与发布影响

```text
1. 0016/0017 必须先有合法登记/执行授权，否则 Buyer Session 运行态不存在。
2. 新 anchor Migration 必须登记 SHA、step_order、DOWN 反向编号；不得改冻结账本文件。
3. 0015 安全验收中的 DEFINER 集合必须由创始人授权更新。
4. 生产部署需新增 RATE_LIMIT_KEY_SECRET 等既有 fail-closed 配置；本设计不读取秘密。
5. 旧公开订单与新 Buyer 订单必须可区分；否则运营无法解释为何部分订单可认领。
6. 真实支付 Provider 未接入，付款/权益仍 fail closed。
```

---

## 9. 需要单独授权的变更清单

| 编号 | 变更 | 当前状态 |
|---|---|---|
| A-01 | 新增 `guest_order_trust_anchor` Migration 并执行 | NOT AUTHORIZED |
| A-02 | 新增 3 个 SECURITY DEFINER 函数 + 更新安全基线 | NOT AUTHORIZED |
| A-03 | S2 Buyer Cart/Quote 路由接线 | NOT AUTHORIZED |
| A-04 | S3 quote_line / requestHash v2 | NOT AUTHORIZED |
| A-05 | S4 checkout_attempt 与 pending 超时数值冻结 | NOT AUTHORIZED |
| A-06 | S5 finalize 外层同事务写 anchor/order_item/access/bridge | NOT AUTHORIZED |
| A-07 | 修改 public order 路由或定义 legacy unanchored | DECISION REQUIRED |
| A-08 | 0016/0017 登记与执行 | NOT AUTHORIZED |
| A-09 | buyer-claim 改为查询 anchor 后才能发码 | NOT AUTHORIZED |
| A-10 | 真实 PostgreSQL / Redis / HTTP 验收 | NOT AUTHORIZED |

---

## 10. 最终判定

```text
DESIGN IMPACT SCOPE: CROSS-PHASE (S1 + S2 + S3 + S4 + S5)
FROZEN FILE IMPACT: NONE
SOURCE IMPACT: DESIGN ONLY
DATABASE RUNTIME IMPACT: NONE IN THIS TASK
IMPLEMENTATION READINESS: BLOCKED PENDING FOUNDER AUTHORIZATION
```

本分析完成后停止，等待创始人审查与实施授权。
