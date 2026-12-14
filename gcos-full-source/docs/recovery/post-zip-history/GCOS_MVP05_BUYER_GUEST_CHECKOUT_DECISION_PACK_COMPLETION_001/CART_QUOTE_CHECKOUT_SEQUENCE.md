# Cart → Quote → Checkout → Order 端到端时序与状态设计（CART_QUOTE_CHECKOUT_SEQUENCE）

| 字段 | 内容 |
|---|---|
| 任务编号 | `GCOS-MVP05-BUYER-GUEST-CHECKOUT-DECISION-PACK-COMPLETION-001` |
| 文档版本 | `DRAFT-1.0` |
| 生成时间 | `2026-12-01 18:43 +0800` |
| 任务性质 | `DESIGN ONLY / PENDING FOUNDER DECISION` |
| 覆盖差距 | C-1、C-4、C-5、C-7、C-8；关联 C-2、C-6、C-9 |
| 冻结依据 | BUY-003/004/007/008:1813-1919；D2/D3:4178-4200；16A Q-A:25-34 |

---

## 1. 目标链路

```text
Guest Principal
  → Cart（单商户、服务端快照）
  → Quote（不可变、多行、30min 冻结 TTL）
  → Checkout（独立幂等键 + 全 item 校验）
  → Order（customer_order + order_item + order_access）
  → Payment（one intent per order + webhook 幂等）
  → Delivery（数字商品 entitlement / 数字服务 fulfillment）
```

当前源码只实现到只读 `checkout-input`；Checkout POST 消费者、多行落库与履约桥接均为本包设计对象，**未实施**。

---

## 2. 端到端时序

### 2.1 正常路径

```text
1. 访客进入公开店铺
   public_store_index → gcos_tenant_is_active() → withTenant(RLS) 读取公开商品
   若 Buyer Cookie 无效：创建 buyer_session + Set-Cookie

2. POST /buyer/carts
   body: { storeId, items:[{productId,quantity,optionSnapshot?}], buyerEmail? }
   - tenant 从 store 服务端解析，不接收 client tenant_id
   - buyer_ref 从 buyer_session 派生，不使用自报 email
   - cart_active_buyer_uq 幂等
   - 同 quoteId 返回原 Cart；不同 quoteId 返回 409 CART_QUOTE_CONFLICT
   - 每次写入校验商品可售、币种一致、数量与套餐限制

3. 服务端创建 Quote
   - 创建不可变 quote + quote_line 多行快照
   - requestHash v2 覆盖 tenant/store/cartId/cartVersion/items/费用政策/币种
   - expires_at = created_at + 30min（冻结值，D-3 未改前）
   - Cart.quoteId 锚定该 Quote

4. GET /buyer/carts/:id/checkout-input
   - 只读 hand-off
   - 校验所有 item 与 Quote 快照一致，不只校验锚商品
   - 返回服务端金额、币种、行数、quoteId、cartVersion
   - 不返回 orderId，不接受客户端金额，不启动支付

5. POST /buyer/checkout
   headers: Idempotency-Key, X-CSRF-Token
   body: { cartId, quoteId, cartVersion, termsVersion, regionCode? }
   - 校验 Buyer Session / CSRF / 幂等键
   - 校验 Quote 未过期、未撤销、未消费、Tenant 匹配
   - 在单一 DB 事务内：
       a. 调用冻结 gcos_quote_order_finalize（Fail-Closed 门禁）
       b. 写入 order_item 多行
       c. 写入 order_access
       d. 写 checkout_attempt succeeded + 结果摘要
   - 一 Quote 一 Order 由 quote_consumed_order_uq 保证
   - 返回 orderNo / orderId / status / 首次访问 token

6. Payment
   - 一个 Order 一个 Provider Intent；intent key 绑定 checkout idempotency key
   - Webhook 幂等；仅权威成功状态且金额/币种/商户匹配才推进

7. Delivery
   - 数字商品：支付成功后写 delivery_entitlement，按授权下载
   - 数字服务：支付成功后进入 service_fulfillment 最小状态机
```

### 2.2 客户端提交边界

| 字段 | 是否可信 | 处理 |
|---|---|---|
| `cartId` / `quoteId` | 引用 | 服务端解析并校验归属 |
| `cartVersion` | 乐观锁 | 冲突返回 `CART_VERSION_CONFLICT` |
| `quantity` | 不可信 | 与 Quote 快照逐行匹配；不一致重新报价 |
| `unitAmountMinor` / `amountMinor` | 不可信 | 客户端不得提交；仅服务端 Quote 快照可用 |
| `tenantId` / `storeId` | 不可信 | 服务端从 store/session 派生 |
| `Idempotency-Key` | 可信度依赖绑定 | 必须与 buyer_ref + canonical fingerprint 绑定 |
| `termsVersion` | 需校验 | 必须是已发布且适用于该订单的版本 |

---

## 3. Cart 状态机

```text
[none] ──create（幂等）──▶ active
                              │
                              ├──checkout 成功──▶ checked_out
                              ├──cancel──▶ cancelled
                              └──过期策略──▶ expired/cancelled（D-4 裁决）
```

- 状态枚举沿用当前 `CartStatus = 'active' | 'checked_out' | 'cancelled'`。
- Q-03：
  - active Cart + 同 quoteId → 返回原 Cart，不改版本与快照；
  - active Cart + 不同 quoteId → `409 CART_QUOTE_CONFLICT`；
  - 不静默替换 Quote。
- `cart_version` 冲突 → `CART_VERSION_CONFLICT`；客户端刷新后重新计算。
- PRD DEC-004 匿名 7 天 / 登录 30 天为 `[PROPOSED]`，本包不冻结。

---

## 4. Quote 状态机与 DR-004 不裁决约束

```text
active ──consume 成功──▶ consumed ──重放同 request_hash──▶ 返回首订单
  ├──TTL 到期──▶ expired
  └──cancel──▶ cancelled
```

冻结约束：

- `quote_ttl_chk` 固定 30min；
- Quote 创建后不可修改；
- `quote_idem_uq UNIQUE(tenant_id, idempotency_key)`；
- `quote_consumed_order_uq UNIQUE(consumed_order_id)`；
- 最终消费由 `gcos_quote_order_finalize` Fail-Closed 承担；
- 不改门面签名、intent 白名单，不在 Cart 侧替代凭证校验。

DR-004 冲突处理：

- 历史摘要称“同 key 返回首订单 200”；
- 当前源码：created 幂等路径 `row.request_hash !== requestHash` → 409；consumed 路径交 facade 按可信 `q.request_hash` 返回首订单，不同 request_hash → 409；
- `01_FOUNDER_DECISIONS.md:86` 明确三种表述并存且不裁决；
- 本设计不改变该状态；实施默认以当前源码行为为事实基线，等待 D-10 决定是否澄清。

---

## 5. Checkout 提交契约 `[DESIGN]`

### 5.1 请求

```http
POST /buyer/checkout
Cookie: gcos_buyer_session=<token>
X-CSRF-Token: <csrf>
Idempotency-Key: <client-generated key>
Content-Type: application/json

{
  "cartId": "01J...",
  "quoteId": "01J...",
  "cartVersion": 7,
  "termsVersion": "2026-11-01",
  "regionCode": "US"
}
```

禁止字段：`amountMinor`、`unitAmountMinor`、`feeAmountMinor`、`tenantId`、`status`、`paymentState`、`orderId`。

### 5.2 首次成功响应

```json
{
  "orderNo": "GC-20261201-AB12CD34",
  "orderId": "01J...",
  "status": "pending_payment",
  "amountMinor": 12345,
  "pricingCurrency": "USD",
  "accessToken": "<plaintext once>",
  "accessTokenReturned": true,
  "idempotent": false
}
```

### 5.3 同键重放响应

- 返回同一 `orderNo` / `orderId` / `status` / 金额摘要；
- `accessTokenReturned: false`，不再返回明文 token；
- 若客户端遗失 token，通过 Buyer Session 或已验证认领路径发起独立凭证重签；
- 同 key + 不同 canonical fingerprint → `409 CHECKOUT_IDEMPOTENCY_CONFLICT`；
- 不同 key + 同 Quote 且 Quote 已消费 → 按 DR-004 当前源码行为返回冲突或首订单，不自行裁决。

---

## 6. 事务边界

### 6.1 单次成功事务

```text
BEGIN
  SET LOCAL app.tenant_id / app.user_id
  lock checkout_attempt (by unique buyer_ref+key)
  verify quote/cart/snapshot/fingerprint
  CALL gcos_quote_order_finalize(...)       -- 冻结 Fail-Closed 门禁
  INSERT order_item[]                        -- 多行，来自 quote_line
  INSERT order_access                        -- token_hash，明文只返回一次
  UPDATE checkout_attempt → succeeded
COMMIT
```

要求：

- finalize、order_item、order_access、attempt 成功状态在同一 DB 事务；
- 任一步失败整事务回滚，包括 Quote consume；
- entitlement 不在下单事务写，只在支付权威成功后写；
- 不在 Cart 侧做替代凭证校验。

### 6.2 为什么外层补写不违反 16A Q-A:32

- 冻结门面仍负责 token 有效性、撤销、期限、租户、消费状态、主金额与首订单重放；
- 外层只负责冻结门面签名无法表达的多行 order_item、order_access 与幂等记录；
- 不修改 0013、不修改门面签名或 intent 白名单、不新增 Cart 侧凭证门禁；
- 需在 D-7 中明确授权边界；若创始人认为外层补写仍触碰红线，则应裁决为 B 方案（书面豁免后扩展门面）。

---

## 7. 异常与失败矩阵

| 场景 | 检测点 | 响应 | 数据影响 |
|---|---|---|---|
| Buyer Session 无效 | Guard | 401 + 清 Cookie | 无写 |
| CSRF 校验失败 | 中间件 | 403 | 无写 |
| Cart 不存在/不属于 buyer | Cart 服务 | 404 | 无写 |
| cartVersion 冲突 | 乐观锁 | 409 `CART_VERSION_CONFLICT` | 无写 |
| Quote 过期 | Quote/Cart 校验 + facade | 422/409 + 重新报价入口 | 无写 |
| Quote 已撤销/租户不匹配 | facade | Fail-Closed 拒绝 | 无写 |
| 多 item 快照不一致 | Checkout 校验 | 422 + 重新报价入口 | 无写 |
| idempotency key 不同指纹 | attempt 表 | 409 `CHECKOUT_IDEMPOTENCY_CONFLICT` | 无写 |
| finalize 成功但 order_item 失败 | DB 事务 | 整体回滚 | 无半订单 |
| 提交 Commit 成功但响应失败 | 客户端重试 | 同 key 返回首订单结果 | 无重复订单 |
| 支付 Provider 成功但 webhook 丢失 | 对账/补偿 | 查询 Provider 权威状态后补状态 | 不重复发货 |
| 商品支付中下架 | webhook/补偿 | 不取消已成功付款，转人工/补偿 | 不静默改价 |
| 商户暂停 | 店铺门禁 | 新下单拒绝；已付款下载不受影响 | 保持历史订单 |

---

## 8. 与支付、交付、资金域的衔接

| 阶段 | 本设计责任 | 后续域责任 |
|---|---|---|
| Order 创建 | 生成订单与访问凭证；状态 `pending_payment` | 不写退款/账本 |
| Payment | 一单一 Intent；webhook 幂等；金额/币种/商户匹配 | Provider 状态为权威 |
| Delivery | 支付成功后再释放；数字商品/服务分流 | 争议冻结可禁止下载 |
| Refund | 发支付终局事件 | 由退款政策状态机处理 |
| Ledger | 发费用/退款事件 | 独立分录与对账 |
| Dispute | 发争议事件 | 独立状态，不等同退款 |
| Settlement | 发订单完成事件 | Provider 结算文件对账 |

---

## 9. 验证要求（未来实施阶段）

- 正常路径、重放路径、并发路径测试；
- 同 key 不同 body、不同 key 同 Quote、过期 Quote、撤销凭证、跨租户、跨买家测试；
- 全 item 金额/数量/币种篡改测试；
- Commit 后响应丢失的故障注入；
- 支付 webhook 重复、乱序、金额不匹配测试；
- 数字商品/数字服务分流测试；
- 真实 PG/Redis/Payment 测试当前 `NOT RUN`。

---

## 10. 待裁决项

对应 `DECISION_REQUEST.md` 的 D-1、D-3、D-4、D-5、D-6、D-7、D-10、D-11、D-12。

---

## 11. 停止声明

本文件仅为时序与状态设计。未实现 Checkout POST，未创建 order，未启动支付。等待创始人裁决与实施授权。
