# Cart → Quote → Checkout 状态与幂等边界（CART_QUOTE_CHECKOUT_SEQUENCE）

| 字段 | 内容 |
|---|---|
| 任务编号 | `GCOS-MVP05-BUYER-GUEST-CHECKOUT-ARCHITECTURE-DECISION-001` |
| 性质 | 状态机与时序设计（**未实施**） |
| 冻结依据 | BUY-004/007/008:1775-1955；D2/D3:4180-4192；16A Q-A:36-48 |

---

## 1. 端到端时序（目标架构，[DESIGN]）

```
[Guest] 浏览公开店铺 (public_store_index → gcos_tenant_is_active → withTenant RLS 读)
   │
   ├─(1) 建立 Buyer/Guest Session → Set-Cookie gcos_buyer_session
   │
   ├─(2) POST /buyer/carts { storeId, items, buyerEmail? }
   │       → tenant 由 store 服务端解析，buyer_ref 服务端派生
   │       → cart_active_buyer_uq 幂等；同 quote 返回原 Cart
   │
   ├─(3) 服务端创建 Quote（不可变快照，30min TTL，金额全服务端）
   │       → Cart.quoteId 锚定；quote_idem_uq 幂等
   │
   ├─(4) GET /buyer/carts/:id/checkout-input  [只读 hand-off]
   │       → buildCheckoutInput：多 item + 服务端 subtotal，无 orderId/金额来自客户端/支付态
   │
   ├─(5) Checkout（POST，[DESIGN] 新增消费者）
   │       → Idempotency-Key 业务幂等（PRD BUY-007）
   │       → gcos_quote_order_finalize Fail-Closed 门禁（token/revoked/TTL/tenant/状态/金额）
   │       → 单事务：customer_order + order_item + order_access + entitlement(付款后) + quote consume
   │
   └─(6) 订单查询/支付/下载 → /public/orders/:orderNo/* （order_access 精确键 → withTenant/RLS）
```

> 当前源码实际只实现 (1 部分)~(4)；(5)(6) 存在 §4 描述的断点。

---

## 2. Cart 状态机

```
                create (幂等)
   [none] ──────────────────────▶ active
                                    │
              checkout 成功 ◀────────┤
                  │                  │ cancel / TTL
                  ▼                  ▼
             checked_out         cancelled
```

- 状态：`active | checked_out | cancelled`（cart.domain.ts）。
- Q-03 幂等（16A Q-A:44-48）：
  - 命中 active Cart 且 `quoteId` 相同 → 返回原 Cart，不改版本/金额/快照。
  - `quoteId` 不同 → HTTP 409 `CART_QUOTE_CONFLICT`（API-local 扩展，不改冻结契约）。
- 乐观锁：`cart_version` 冲突 → `CART_VERSION_CONFLICT`（PRD D2:4191）。
- 过期：匿名 7 天 / 登录 30 天 `[PROPOSED]`（D2:4188；DEC-004:4482），需裁决。

---

## 3. Quote 状态机（冻结语义）

```
  active ──consume(成功)──▶ consumed ──重放(同 request_hash)──▶ 返回首订单
    │
    ├──TTL 到期──▶ expired
    └──cancel────▶ cancelled
```

约束（冻结，不可改）：

- `quote_ttl_chk`：expires_at = created_at + 30min（0013:142）。
- 列守卫：禁止状态回退到 active；DELETE 抛 `QUOTE_IMMUTABLE`（commerce-scout 核验）。
- `quote_idem_uq UNIQUE(tenant_id, idempotency_key)`；同 key 不同内容 409。
- `quote_consumed_order_uq UNIQUE(consumed_order_id)`（一 Quote 一 Order）。
- 重放语义（DR-004 冲突，本包不裁决）：consumed + 相同可信 `request_hash` → facade 返回首订单，HTTP 200；consumed + 不同 request_hash → 409（quote.service.ts:222）。

---

## 4. Checkout 幂等边界（核心差距与设计）

### 4.1 当前缺口

- PRD BUY-007:1893-1898 `[MUST]`：Create Order 接口必须支持 `Idempotency-Key`，同一买家+同一 key+同一请求返回同一结果；一个 Quote 默认只能成功转成一个 Order。
- 当前：`Quote.idempotency_key` 是 **Quote 创建**幂等键，不是 **Order 创建**幂等键；`x-request-id` 是 trace id，非业务幂等键；Order 侧无 `idempotency_key` 列。
- 当前 Quote 的 `requestHash = sha256(JSON.stringify({productId, regionCode}))`，**不含数量与多商品**；Cart 有多行，finalize 只接单商品金额 → 无法表达整车。

### 4.2 设计边界 [DESIGN]

1. **幂等键归属**：Checkout 引入 `checkout_idempotency_key`，与 Quote 创建幂等键分离，作用域 `(buyer_ref, key)`；存储指纹（请求快照 hash）以识别“同 key 不同内容”→ 409。
2. **一 Quote 一 Order**：沿用 `quote_consumed_order_uq` 强约束；重放返回首订单，不创建新订单。
3. **事务边界**：Order 创建 + order_item 多行 + order_access + quote consume + bind 必须在**同一 `withTenant` 事务**内；entitlement 在 mockPay/真实支付成功后写（对齐公共店铺路径 order.service.ts:455-461）。
4. **金额来源**：全部来自服务端 Quote 快照，客户端只提交 quoteId + items 的 productId/quantity（不提交金额）。
5. **校验强化**：全 item 的 unitAmountMinor/pricingCurrency 都需与服务端快照匹配（修正 `isCheckoutReady` 只校验锚商品，差距 C-8）。
6. **不重开冻结语义**：最终门禁仍由 `gcos_quote_order_finalize` 承担；不改门面签名/intent 白名单（16A Q-A:32）。若 finalize 无法承载多商品，走**新增** definer 函数或在其外层补 order_item，需独立授权。

---

## 5. 异常与过期处理（PRD BUY-008）

| 场景 | 处理 |
|---|---|
| Quote 过期 | 返回可理解错误 + 重新报价入口；不静默改价 |
| 价格/费用变更 | 作废旧 Quote，服务端创建新 Quote，客户端重新确认 |
| 商户暂停 | 公开店铺/下单被拦（`gcos_tenant_is_active`）；已付款 buyer 下载不受影响 |
| 商品下架/不可售 | Checkout 前重新校验可售；支付中下架不取消 Provider 已成功付款，转补偿 |
| finalize 失败 | Fail-Closed：撤销/过期/租户不匹配/已消费/快照不匹配均拒绝，不降级成功 |

---

## 6. 与现有订单双路径的兼容

| 路径 | 写入 | 凭证 | 状态 |
|---|---|---|---|
| 公共店铺直接下单（order.service.ts:325-349） | customer_order + order_item + order_access + (付款后 entitlement) | order_access `(order_no, token_hash)` | 已实现 |
| Quote 消费下单（finalize） | 仅 customer_order（单商品） | 只返回 order_id，无 order_no/access | **断点 C-7**，待修复 |
| Buyer/Guest Checkout [DESIGN] | 目标：合并两路径，补齐 order_item/access/entitlement | buyer_session + order_access 双凭证 | 待授权 |

---

## 7. 停止声明

本文件为状态机与时序设计，Checkout POST 消费者、checkout_idempotency_key、order_item 落库均为待授权设计，未实施。完成后停止，等待创始人裁决与实施授权。
