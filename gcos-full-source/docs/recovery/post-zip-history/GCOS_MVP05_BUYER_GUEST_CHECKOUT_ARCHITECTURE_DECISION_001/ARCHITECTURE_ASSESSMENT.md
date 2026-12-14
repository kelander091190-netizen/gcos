# 买家与访客结账架构评估（ARCHITECTURE_ASSESSMENT）

| 字段 | 内容 |
|---|---|
| 任务编号 | `GCOS-MVP05-BUYER-GUEST-CHECKOUT-ARCHITECTURE-DECISION-001` |
| 任务性质 | 架构调查 / 方案设计 / Decision Request / ADR 草案（**非实施授权**） |
| 证据基线 | 工作区当前源码 + 冻结 PRD v2.2 + 冻结 DB Migration（0013/0014/16A Q-A） |
| 结论性质 | 现状可证事实 + 差距清单 + 需创始人裁决项；不含任何已实施变更 |
| 生成日期 | 2026-12-01 |

---

## 1. 评估范围与边界

本评估回答一个问题：**在不破坏现有冻结决策与 RLS 安全边界的前提下，能否把当前由 Merchant Session 驱动的 Cart/Quote 链路，扩展为独立于 Merchant Session 的 Buyer / Guest Checkout 身份架构。**

严格遵守任务书边界：

- 只读检查源码、Migration 与冻结 PRD，未修改任何应用源码、配置、冻结文件。
- 未创建或执行任何 Migration，未连接 PostgreSQL / Redis / 支付 Provider。
- 未读取、轮换任何凭证，未执行 T-08 / Credgen / 真实支付。
- 证据层级区分：**冻结原文** > **当前源码静态事实** > **设计推断（待授权）**。

---

## 2. 当前架构的真实身份链

### 2.1 Merchant Session（商户）

```
gcos_session cookie
  → hashToken(token)
  → app_session(token_hash)  [无 RLS，按 token_hash 精确键查]
  → revoked / expired 检查
  → withTenant({ tenantId: session.tenant_id, userId })
      内重查 membership JOIN tenant，要求 tenant.status='active'
  → req.auth = { userId, tenantId, role, sessionId }
```

- 来源：`apps/api/src/auth/session.guard.ts`（cookie 15；AuthContext 17-22；canActivate 49-121）。
- tenant 恒由服务端 session 派生，客户端提交 `tenant_id` 不生效。
- tenant 边界 = SessionGuard 注入 + `withTenant` 的 `SET LOCAL app.tenant_id/user_id` + RLS FORCE 三层。
- 不存在独立的 `TenantGuard` 文件。

### 2.2 Platform Session（平台）

```
gcos_platform_session cookie  [独立 cookie]
  → hashToken
  → gcos_platform_resolve_session(token_hash)  [SECURITY DEFINER]
  → 实时返回 session + role + permission
  → 权限位检查（非客户端 claim）
```

- 来源：`apps/api/src/platform/platform.guard.ts`（cookie 19；canActivate 63-109）。
- 平台跨租户读通过 SECURITY DEFINER 函数，属受信任计算基。

### 2.3 Buyer / Guest（当前实际状态）

**当前不存在独立的 Buyer / Guest Session 身份。** 现有访客能力均由两类「无 RLS 凭证索引表」精确键可达实现：

| 能力 | 凭证 | 索引表 | 解析后行为 |
|---|---|---|---|
| 订单查询/支付/下载 | `order_no` + `access_token` | `order_access`（无 RLS，0006:205-213） | hash 后查 `(order_no, token_hash)` 得 `tenant_id + order_id`，之后所有业务读进入 `withTenant` / RLS |
| Quote 历史读取 | `Authorization: Bearer <token>` | `quote_access`（无 RLS，`gcos_app` 无表权限，仅 facade） | hash → `gcos_quote_access_lookup`，响应 `Cache-Control: no-store` + 去 ETag |

- 公开店铺：`public_store_index`（无 RLS 公共元数据）→ `gcos_tenant_is_active()` → `withTenant` 跑 RLS 业务读。
- PRD v2.2 B1:4100 `[MUST]`：访客下单必须创建**服务器端 Guest Principal**，浏览器仅用 Secure/HttpOnly/SameSite Cookie 保存随机短期凭证，不得写入 localStorage 或 URL；不得仅凭订单号或邮箱认领订单。**当前源码未实现服务器端 Guest Principal。**

### 2.4 关键结论

> 当前架构是「Merchant Session 为主 + 两类无状态凭证索引为辅」，**不是** Buyer/Guest 身份架构。Cart 与 Quote 的创建/消费均由 Merchant SessionGuard 驱动（`cart.controller.ts` 类级 `@UseGuards(SessionGuard)`；`quote.controller.ts` 创建/消费/revoke 均 SessionGuard）。

---

## 3. Cart → Quote → Checkout 数据与服务链现状

### 3.1 Cart（单商户、服务端快照）

- 模型：`apps/api/src/cart/cart.domain.ts`。`CartStatus = 'active' | 'checked_out' | 'cancelled'`；Cart 含 `tenantId / storeId / buyerRef / quoteId / version`。
- `buyerRef = dto.buyerEmail.trim().toLowerCase()`（`cart.service.ts`）——即 email 归一化字符串，**不是** Buyer 身份 ID。
- tenant 来源：`auth.tenantId`（Merchant Session），非买家派生。
- 持久化：`cart_active_buyer_uq UNIQUE (tenant_id, store_id, buyer_ref) WHERE status='active'`（0014_cart.sql:70-72），Cart/CartItem `ENABLE + FORCE RLS`（125-137）。
- Q-03 裁决（16A Q-A:36-48）：命中已有 active Cart 时 quoteId 相同返回原 Cart；不同返回 HTTP 409 `CART_QUOTE_CONFLICT`；不静默替换 Quote。

### 3.2 Quote（服务端不可变快照）

- `QUOTE_TTL_MS = 30 * 60 * 1000`（`quote.service.ts`）；冻结 DB `quote_ttl_chk CHECK (expires_at = created_at + interval '30 minutes')`（0013_quote_fee.sql:142）。
- 金额、币种、商品快照、费用政策版本均由服务端生成并持久化，客户端不得提交可信金额。
- 幂等：`quote_idem_uq UNIQUE (tenant_id, idempotency_key)`；同 key 不同内容 → `QUOTE_IDEMPOTENCY_CONFLICT` 409。
- 消费重放语义（DR-004 冲突，见 §5）：`quote.service.ts:222` `if (row.request_hash !== requestHash) throw this.conflict()`；consume 分支 346-351 注释明确“consumed replay 不在此短路，交由 facade 按可信快照 request_hash 返回首订单”。

### 3.3 buildCheckoutInput（只读 hand-off）

- `buildCheckoutInput(cart, quote, now)`（cart.domain.ts:442-469）只产出 `CheckoutInput`，字段含多 `items[{productId, quantity, unitAmountMinor, pricingCurrency}]` 与服务端计算的 `subtotalMinor`；:130 注释明确「Explicitly NO orderId, NO amount from client, NO payment state」。
- `cart.service.ts:226-240` 只 loadCart + findQuote + buildCheckoutInput；`cart.controller.ts:114-118` 仅 `@Get(':cartId/checkout-input')`，**无 POST checkout，无消费者，不创建 Order、不启动支付**。
- 安全边界事实：`isCheckoutReady`（cart.domain.ts:409-422）**只校验锚商品** productId 与 unitAmountMinor/pricingCurrency 是否匹配 quote 快照；**其他 item 的实时价格不校验**。`requestHash = sha256(JSON.stringify({productId, regionCode}))`（quote.service.ts:64-67）**不含 quantity、不含多 item**。

### 3.4 跨 cut 断点（关键差距）

- `gcos_quote_order_finalize`（0013_quote_access_write.patch.sql:485-502；冻结 0013_quote_fee.sql:681-697 同构）只 `INSERT customer_order`（单商品字段）+ `gcos_quote_order_bind` + `gcos_quote_consume` + 更新 `quote_access.history_readable_until`。
- **它不写 `order_item`，不写 `order_access`，也不写 `delivery_entitlement`。** 且 `gcos_quote_order_bind`（patch:268-295）只校验 product/currency/store/amount，**不要求 order_item 存在**，故 finalize 在无 order_item 时仍可成功。
- 后果：经 Quote 消费路径创建的订单只返回 `consumed_order_id`（ULID），**不返回 order_no**；而 `order.service.ts:369-386 resolveAccess` 必须按 `(order_no, token_hash)` 查 `order_access`，`:511-568 getBuyerDownload` 必须 JOIN `order_item` + `delivery_entitlement`。因此 Quote 生成的订单**无法走** `/public/orders/:orderNo/pay|query|download-url` 链。
- 对照：公共店铺路径（`order.service.ts:325-349`）在同一 `withTenant` 事务写 `customer_order` + `order_item` + `order_access`，mockPay 成功后 `:455-461` 写 `delivery_entitlement`。
- 这是 Cart → Quote → Checkout 链路的**真实断点**：finalize 签名只接受单商品金额，无法表达 Cart 的多行与数量。必须补齐 order_item/order_access/entitlement 或设计新的凭证与交付授权路径，且受 16A Q-A:32 红线约束（不得改门面签名 / intent 白名单）。

---

## 4. RLS 与凭证边界

- 带 `tenant_id` 的业务表（`customer_order` / `order_item` / `delivery_entitlement` / `quote` / `cart` / `cart_item` 等）大多 `ENABLE + FORCE ROW LEVEL SECURITY`。
- `gcos_app` 为 `NOSUPERUSER NOBYPASSRLS`（0001_auth_tenant.sql:11-17）。
- 无 RLS 的凭证/索引表：`app_user`、`app_session`、`public_store_index`、`order_access`、`quote_access`、`platform_session`、`platform_audit_log`、`approved_currency`、`fee_policy_*`。
- `order_access` 有 `GRANT SELECT, INSERT, UPDATE, DELETE ... TO gcos_app`（0006:213）；`quote_access` 则 `gcos_app` 无直接表权限，仅通过 SECURITY DEFINER facade。
- 凭证表的正确角色定位：**精确键可达的信任域，不是 RLS 遗漏**。明文不落库，业务读必须进入 `withTenant` / RLS。

---

## 5. PRD ↔ 冻结 DB / 源码 差距与裁决层级

| # | 冲突项 | PRD v2.2 原文 | 当前冻结 DB / 源码 | 裁决层级 |
|---|---|---|---|---|
| C-1 | Quote TTL | D3:4190 `[DEFAULT]` 15min/委托 72h；DEC-002:4480 建议默认；N:4498 PROPOSED 未签署 | `quote_ttl_chk` 固定 30min（0013:142）；`QUOTE_TTL_MS=30min` | 创始人先裁决 DEC-002；**仅在其明确授权重开 0013 后**才能改，当前不得改 |
| C-2 | Guest 凭证保护强度 | B1:4100 `[MUST]` Guest Principal + 短期凭证；DEC-001:4479 30 天（PROPOSED） | `quote_access` 有 credential_expires/revoked/history 窗口；`order_access` 无过期/撤销/认领字段（0006:205-211） | 需授权设计对称的凭证生命周期；PRD 值仍为 PROPOSED |
| C-3 | 硬删除 | H1:4333 `[MUST]` 订单/支付/账本等禁止硬删除 | `order_access` 等有 `GRANT DELETE`；MED-3 方案 D 已批准「保留 gcos_app 直购链路至 S2」 | 权限面 ≠ 执行面：DML 授权不等于执行硬删除；本设计不新增任何硬删除路径 |
| C-4 | DR-004 重放语义 | 历史 DR-004/DR-018 摘要“同 key 返回首订单 200” | 源码：consumed + 不同 request_hash → 409；consume 分支交 facade 按可信 request_hash 返回首订单 | `01_FOUNDER_DECISIONS.md:86` 明确「三种表述并存，与源码冲突，不裁决」；本设计不裁决，列为待澄清 |
| C-5 | Checkout 幂等键 | BUY-007:1893-1898 `[MUST]` Idempotency-Key、一 Quote 一 Order | Quote 有 `idempotency_key`；Order 侧无 `idempotency_key`；`x-request-id` 非幂等键 | 需设计 Checkout 幂等边界（见 DECISION_REQUEST D-4） |
| C-6 | Guest Principal | B1:4100 `[MUST]` 服务器端 Guest Principal | 当前无；仅 `order_access` / `quote_access` 凭证索引 | 本架构包的核心设计对象（见 BUYER_GUEST_SESSION_DESIGN） |
| C-7 | finalize 履约缺口 | ORD-006:2055-2065 买家可下载交付 | finalize 不写 `order_item` / `order_access` / `delivery_entitlement`；公共店铺路径则三者都写（mockPay 后写 entitlement） | 需授权修复；受 16A Q-A:32 红线约束（不改签名/intent 白名单） |
| C-8 | 多商品/数量校验 | BUY-004 一车一店多商品；D2:4185 每次写入校验价格库存 | `requestHash` 只含 `{productId, regionCode}` 不含数量；`isCheckoutReady` 只校验锚商品，其他 item 实时价不校验；finalize 只接单商品金额 | 需设计多行订单落库与全 item 快照校验（见 D-6） |
| C-9 | buyer_ref 身份 | B1:4100 Guest Principal + 邮箱验证认领 | `buyer_ref = dto.buyerEmail` 自报字符串，不验证邮箱所有权、不与 app_user 关联、不是凭证 | 需定义 Guest Principal 与 buyer_ref 的绑定与认领语义（见 D-1） |

---

## 6. 设计原则校验（任务书 §四）

| 原则 | 当前状态 | 本设计是否满足 |
|---|---|---|
| 不要求买家先注册 | 公开店铺 + token 访问已存在，Guest Principal 缺失 | 是（新增 Guest Principal，不强制注册） |
| Buyer/Guest 身份独立于 Merchant Session | 当前 Cart/Quote 绑 Merchant Session | 是（设计独立 cookie + 凭证域） |
| 买家只能访问自己的 Cart/Quote/订单 | 靠 token 精确键 + RLS | 是（身份绑定 + 凭证不跨买家） |
| 商户只能访问授权 Tenant | SessionGuard + withTenant + RLS | 是（不改动） |
| 客户端不得提交可信价格/费用/Tenant | 已在服务端快照 | 是（强化，不削弱） |
| Quote 服务端快照 + 有效期 | 已实现（30min） | 是（TTL 待裁决，不改冻结值） |
| Checkout 业务幂等 | Order 侧无幂等键 | 是（设计幂等边界，待授权） |
| 不破坏冻结决策与 RLS | — | 是（所有改动需显式授权） |
| 兼容数字商品/服务 | 数字商品主线 | 是 |

---

## 7. 总体裁决建议

**架构可行性：可设计，但当前不具备实施条件。**

1. Buyer/Guest 独立身份架构在冻结约束下**可以设计**，且不必然要求修改 0013 / 0014 冻结 SQL（红线：16A Q-A:32）。
2. 存在 **9 项差距（C-1～C-9）**，其中 C-7 为跨 cut 断点（finalize 不写 order_item / order_access / delivery_entitlement），必须由创始人逐项裁决后才能进入实施。
3. 当前 E13 / Cart PG 集成 / 真实 Redis / 真实支付均 `NOT RUN`，真实运行态验证缺失，商业发布 `BLOCKED`。
4. 本包交付后立即停止，**等待创始人批准架构方案与后续实施授权**。

---

## 8. 证据索引

- 冻结 PRD：`GCOS_Core_Product_Production_PRD_v2.2.md`（B1:4100；BUY-002:1803；BUY-004~010:1775-1955；D2:4180-4192；D3:4190；H1:4333；G2:4292-4300；N:4498；DEC:4475-4486）。
- 冻结决策：`docs/recovery/post-zip-history/01_FOUNDER_DECISIONS.md`（OPEN-4/MED-3:20-24；DR-004 冲突:86）。
- 冻结裁决：`16A_MVP05_S2_QUOTE_BOUNDARY_Q_A_DECISION.md`（Q-A 凭证边界:25-34；Q-03:36-48；红线:32）。
- 冻结 DB：`infrastructure/db/0001_auth_tenant.sql`、`0006_orders_delivery.sql`、`0013_quote_fee.sql`、`0013_quote_access_write.patch.sql`、`0014_cart.sql`。
- 当前源码：`apps/api/src/{auth/session.guard.ts,platform/platform.guard.ts,cart/*,quote/*,order/*,common/*}`。
