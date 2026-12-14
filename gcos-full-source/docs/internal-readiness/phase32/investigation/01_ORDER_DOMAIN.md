# Phase32 订单交易域源码事实基线（只读调查）

> 调查日期：2026-12-13。调查员：inv-order。范围：`apps/api/src/{order,cart,quote,order-binding,buyer}` + 相关 `infrastructure/db/*.sql`。
> 本报告仅陈述源码/schema 中可验证事实，未连接数据库、未运行迁移、未修改任何源码。查不到的一律标注 `NOT_FOUND`。

---

## 0. 全局基础设施（事务与租户上下文是所有模块的共同底座）

- `apps/api/src/db/database.module.ts:56` `withTenant(pool, params, fn)`：连接 `pool.connect()` → `BEGIN`（:69）→ `set_config('app.tenant_id', tenantId, true)` / `app.user_id`（:71-75，`true`=事务局部，等同 SET LOCAL）→ 执行 fn → `COMMIT`（:77）；异常 `ROLLBACK`（:80），`finally` 释放连接。**所有业务写路径都依赖它获得单事务边界**。
- `apps/api/src/db/database.module.ts:93` `withAuthenticatedTenant()`：商户路径专用，principal 必须来自 SessionGuard，校验 ULID。
- `infrastructure/db/0001_auth_tenant.sql:82` `gcos_tenant_id()` = `NULLIF(current_setting('app.tenant_id',true),'')::char(26)`。这是 quote/cart/checkout_attempt 等 RLS 策略的租户取值函数；0006 系老表策略直接内联 `current_setting('app.tenant_id',true)`。
- 事实：**withTenant 内多条 SQL = 单 BEGIN/COMMIT 原子事务**；这就是订单创建"单事务"结论的依据。

---

## 1. `apps/api/src/order/`（订单与交付，legacy/mock + public 路径）

### 1.1 `order.service.ts`（950 行）
- 类：`OrderService`（:99），构造注入 `DATABASE_POOL`、S3_CLIENT、S3_BUCKET。
- 关键函数（行号）：
  - `derivePaymentStatus(status)`(:59) → **直接 `return status`**（投影，无独立支付状态）。
  - `newOrderNo()`(:76) → `GC-${YYYYMMDD}-${randomBytes(6).hex.toUpperCase().slice(0,8)}`；正则 `^GC-\d{8}-[A-Z0-9]{8}$`（`ORDER_NO_RE`:33）。
  - `createOrder(dto)`(:271)、`resolveAccess()`(:456,private)、`mockPay()`(:482)、`ensureEntitlement()`(:542,private)、`cancelBuyerOrder()`(:587)、`getBuyerOrder()`(:637)、`buyerView()`(:644,private)、`getBuyerDownload()`(:715)、`buildOrderWhere()`(:789)、`listMerchantOrders()`(:827)、`listMerchantOrdersPage()`(:854)、`getMerchantOrder()`(:897)、`merchantView()`(:924)。
- 公共店铺/商品：`getPublicStore()`(:108)、`listPublicProducts()`(:151)、`getPublicProduct()`(:218)，均先查非 RLS 的 `public_store_index`（:112/:156/:220）+ `gcos_tenant_is_active()`（:121/:165/:229），再进 `withTenant` 读 `store`/`product`（带 `PUBLIC_CATEGORY_JOIN`，:51-53，仅 allowed/restricted 可见）。

### 1.2 API 路由与 DTO
| 方法 | 路径 | Controller | DTO |
|---|---|---|---|
| GET | `/orders` | `OrderController.list` (order.controller.ts:25) | 查询参数/ MerchantOrderListQueryDto |
| GET | `/orders/page` | `.listPage`(:52) | 同上（含 page/pageSize）|
| GET | `/orders/:orderNo` | `.get`(:78) | — |
| GET | `/public/stores/:slug` | `PublicOrderController.store`(public-order.controller.ts:23) | — |
| GET | `/public/stores/:slug/products` | `.products`(:32) | — |
| GET | `/public/stores/:slug/products/:id` | `.product`(:43) | — |
| POST | `/public/orders` | `.create`(:57) | `CreateOrderDto`(order.dto.ts:12) |
| POST | `/public/orders/:orderNo/pay` | `.pay`(:71) | `MockPayDto`(:33) |
| POST | `/public/orders/:orderNo/cancel` | `.cancel`(:88) | `BuyerOrderQueryDto`(:41) |
| POST | `/public/orders/:orderNo/query` | `.query`(:109) | `BuyerOrderQueryDto` |
| POST | `/public/orders/:orderNo/download-url` | `.downloadUrl`(:130) | `BuyerOrderQueryDto` |

商户路由 `SessionGuard`+`MerchantRoleGuard(READ)`，tenant 仅来自 session（`req.auth!.tenantId`，order.controller.ts:33/62/79）；public 路由无 session，靠 slug + 高熵 access token 凭据。所有 public 写端点挂 `RateLimitGuard`。
DTO 定义见 `order.dto.ts`：`CreateOrderDto` 仅 `{storeSlug, productId, buyerEmail}`（:12-30），**无任何金额/币种/状态/租户字段**；`CreatedOrderView.access_token`(:76) 明文只返回一次。

### 1.3 金额计算（是否服务端重算）
- **完全服务端重算，不信任客户端**：`createOrder` 金额取 `product.amount_minor`、`pricing_currency`（:377-383），校验 `Number.isSafeInteger` + 币种正则；DTO 无金额字段，全局 ValidationPipe `forbidNonWhitelisted`。
- 购买前逐级服务端校验：商品属于该 store 且 active/digital（:330-334）、有 digital_file_id（:347）、文件 available/clean/final verified（:356-363）。

### 1.4 状态定义
- `ORDER_STATUS_SET`（:38）= `pending_payment | paid | payment_failed | cancelled`；DB CHECK 同集（0006:93）。
- `delivery_entitlement.status` = `active | revoked`（0006:174）；`BuyerOrderView.refund_eligibility`(:161) = `AUTHORITATIVE_BINDING | LEGACY_NOT_REFUNDABLE | NOT_PAID`。
- `can_download` = `status==='paid' && entitlement_status==='active'`（:684）。

### 1.5 数据库表与关键 SQL（schema 见 `infrastructure/db/0006_orders_delivery.sql`）
- 表：`customer_order`(0006:85，RLS ENABLE+FORCE，`order_no` UNIQUE)、`order_item`(:129，RLS，`order_item_order_uq UNIQUE(order_id)` 每单仅一行)、`delivery_entitlement`(:166，RLS，`order_id UNIQUE` 幂等)、`order_access`(:205，**非 RLS**，`token_hash` PK / `order_no` UNIQUE)、`public_store_index`(:37，非 RLS)。
- `createOrder`(:392-436)：在**一个 withTenant 事务**内顺序 INSERT `customer_order` → `order_item` → `order_access`；`order_access` 存 `hashToken(token)`（:389/:433），明文只回传（:446）。
- `resolveAccess`(:466)：`SELECT tenant_id,order_id FROM order_access WHERE order_no=$1 AND token_hash=$2`（非 RLS 索引解析租户，之后所有读进 withTenant）。
- `mockPay`(:498-537)：`SELECT status ... FOR UPDATE`(:499 行锁) → CAS `UPDATE ... SET status='paid' WHERE status IN ('pending_payment','payment_failed')`(:523-529) → `ensureEntitlement`（`INSERT ... ON CONFLICT(order_id) DO NOTHING`，:565-578）。已 paid 重放走幂等分支(:509-513)。
- `cancelBuyerOrder`(:590-630)：同样 `FOR UPDATE` + CAS `status='pending_payment'→'cancelled'`，重复取消幂等。
- `buyerView`(:649-704)：读 `customer_order LEFT JOIN delivery_entitlement` + `gcos_refund_list_by_tenant($1)`(DEFINER,:672) + `gcos_order_binding_get_v1($1,$2)`(:679)，gcos_app 对 refund_request/guest_order_trust_anchor/order binding 无基表 SELECT 权限。
- `getBuyerDownload`(:718-730)：4 表 JOIN（order/item/entitlement/file_object）+ 文件安全校验 + presign TTL 900s。

### 1.6 测试覆盖（`apps/api/src/order/`）
`order.service.test.ts` 32 例：正常下单快照价格(01)、未发布/非公开/跨店拒绝(02-04)、伪造价格/币种被忽略(05/06)、无文件/感染/未扫文件拒绝(07/08)、mock 支付建 entitlement(09)、重复支付与并发支付幂等(10/11)、未付不可下载(12)、伪造 paid 无效(13)、生产环境禁 mock(14)、下载凭据/跨买家/跨订单/文件安全(15-22)、跨租户隔离(23-25/32)、商户不能改支付态/伪造权益(26/27)、分页与 paymentStatus 过滤(28-31)。
`order-cancel.unit.test.ts` 3 例（凭据校验/幂等取消/拒付已付单）；`order.controller.test.ts` 4 例（session 派生租户、忽略伪造 tenantId、401、分页透传）；`checkout-attempt.test.ts` 10 例（指纹确定性/字段绑定/幂等键校验、PROCEED/REPLAY/CONFLICT/未冻结 pending fail-closed）；`checkout-migrations.static.test.ts` 5 例；`public-catalog-category-filter.test.ts` 5 例。

---

## 2. `apps/api/src/cart/`（单商户购物车）

### 2.1 文件与类
- `cart.domain.ts`（纯领域，无 import）：`CartStatus`(:30)=`active|checked_out|cancelled`，`CART_STATUSES`(:32)，`TRANSITIONS`(:37) 仅 `active→cancelled`（checkout 交接只读）；数量 1..99(:33-34)。函数：`assertQuoteUsable`(:173)、`assertProductSaleable`(:195)、`assertSameQuoteAnchor`(:234)、`createCart`(:281)、`addItem`(:301)、`updateQuantity`(:334)、`removeItem`(:362)、`transitionStatus`(:381)、`subtotalOf`(:394)、`isCheckoutReady`(:409)、`toCartView`(:424)、`buildCheckoutInput`(:443)。
- `cart.dto.ts`：`CreateCartDto`(:13 `{buyerEmail,quoteId}`)、`AddCartItemDto`(:22 `{productId,quantity,expectedVersion}`)、`UpdateCartItemDto`(:37)、`CancelCartDto`(:48)，**无 tenant/store/金额字段**。
- `cart.ports.ts`：注入 token `CART_CATALOG/CART_QUOTES/CART_REPOSITORY`(:4-6)，三个 Port 接口(:8/:12/:16)。
- `cart.service.ts`：`CartService`(:60)，`create`(:102)、`get`(:138)、`add`(:146)、`setQuantity`(:166)、`remove`(:183)、`cancel`(:200)、`checkoutInput`(:217，**只读交接，不建订单**)。Q-03：同 buyer 已存在 active cart 只能用同一 Quote 复用(`assertSameQuoteAnchor`,:121)，否则 409。
- `cart.controller.ts`：`@Controller('carts')`+SessionGuard(:42-43)；POST `/carts`(:47)、GET `/carts/:cartId`(:57)、POST `/carts/:cartId/items`(:63)、PATCH/DELETE `/carts/:cartId/items/:productId`(:73/:90)、POST `/carts/:cartId/cancel`(:108)、GET `/carts/:cartId/checkout-input`(:118)。

### 2.2 持久化：postgres（生产）vs memory（仅测试）
- `cart.module.ts:17-19`：三个端口全部绑定 `PostgresCartCatalog/PostgresCartQuotes/PostgresCartRepository`；注释明确"in-memory adapters 仅显式构造的单元测试可用"。
- `cart.postgres.ts`：`PostgresCartCatalog.findProduct`(:242，读 product)、`PostgresCartQuotes.findQuote`(:261，读 quote)、`PostgresCartRepository`(:277) `findById`(:280)/`findActiveByBuyer`(:284)/`save`(:302)/`compareAndSave`(:333)。**每个方法各自一个 withTenant 事务**。
- `compareAndSave`(:342-373)：`SELECT ... FOR UPDATE WHERE version=expectedVersion` → `UPDATE ... SET version=$4 ... WHERE version=$5 expectedVersion` → UPSERT cart_item(`ON CONFLICT (cart_id,product_id,tenant_id) DO UPDATE`) → `DELETE ... product_id <> ALL($3)`。**乐观并发 + 行锁**；:349-353 有 2026-12-10 参数绑定缺陷修复注释。
- `cart.memory.ts`：`InMemoryCartCatalog/Quotes/Repository`（:13/:26/:39），Map 实现，注释(:8-12)声明 NON-PERSISTENT、生产前必须替换为 DB 适配器。
- schema（`infrastructure/db/0014_cart.sql`）：`cart`(:47，RLS，status CHECK active/checked_out/cancelled，`cart_active_buyer_uq` 唯一活跃 buyer)、`cart_item`(:82，RLS，quantity 1..99，`UNIQUE(cart_id,product_id[,tenant_id])`)。

### 2.3 金额
`unitAmountMinor` 来自服务端 product snapshot（`assertQuoteAnchor` 校验 product.amount == quote.productAmountMinor，:263）；`subtotalOf`(:394) = Σ unit×qty（BigInt safe 校验）；客户端 DTO 无金额字段。

### 2.4 测试
`cart.service.test.ts`(21)、`cart.postgres.test.ts`(23)、`cart.postgres.integration.test.ts`(10)、`cart.postgres.integration.harness.test.ts`(3)：覆盖乐观并发、跨店拒绝、quote 锚定、`PRICE_CHANGED`、subtotal、DTO 注入拒绝等。`cart.domain.check.mjs` 为独立 checker。

---

## 3. `apps/api/src/quote/`（报价快照与消费）

### 3.1 文件与类
- `quote.service.ts`：`QuoteService`(:118)，TTL=30min(:54)、凭据 TTL=30 天(:55)。`computeRequestHash`(:61，**v1**，仅 `{productId,regionCode}` sha256)、`newAccessToken`(:66，randomBytes(32).base64url)、`newOrderNo`(:71)。
  - `createQuote(dto,auth,requestId)`(:134)：单 withTenant 事务；服务端读 product(:148)+approved_currency 白名单(:162)+category gate(:171)+`computeQuoteAmounts`(:175) → INSERT quote `ON CONFLICT(tenant_id,idempotency_key) DO NOTHING`(:188-198) → 同键重放到 :219-235 比对 request_hash → 生成明文 token、只存 hash → `gcos_quote_access_create`(callAccessCreate :507)。
  - `consumeQuote()`(:321)：读持久 quote snapshot(:344) → 校验 active+未过期/terminal(:365-368) → `pAmountMinor=toBigIntAmount(q.product_amount_minor)`(:372) → 调 `gcos_quote_order_finalize(...)`(:383-398，$9=hashToken(token)，$10=q.request_hash 可信快照)。**replay 不短路，全部走 DEFINER finalize**。
  - `getHistory()`(:422)、`revokeAccess()`(:477)、`callAccessRevoke`(:523)。
- `quote.controller.ts`：`@Controller('quotes')`(:34)；POST `/quotes`(:40,SessionGuard,201/200)、POST `/quotes/:quoteId/consume`(:55,SessionGuard,200)、GET `/quotes/:quoteId/history`(:73,Bearer,no-store)、POST `/quotes/:quoteId/access/revoke`(:97)。**A4 `/quotes/:quoteId/access` 未实现**（:30-31）。
- `quote.dto.ts`：`CreateQuoteDto`(:22 `{productId,idempotencyKey,regionCode?}`)、`ConsumeQuoteDto`(:51 `{buyerEmail,requestId,accessToken}`)、`RevokeAccessDto`(:77)。**明确无金额/快照字段**。
- `quote-bearer.ts`：`parseBearerToken`(:32)/`isBearerHeader`(:43)，仅接受 `Authorization: Bearer <20-512 url-safe>`，query token 不接受，失败 401 固定无 token 文案。
- `quote-error.ts`：`mapQuoteError` 按 SQLSTATE+message 映射（22023+QUOTE_IDEMPOTENCY_CONFLICT→409，QUOTE_AMOUNT_MISMATCH→422，P0002→404，42501→403，其它 500）。

### 3.2 quote-snapshot-v2.ts / quote-request-hash-v2.ts（**机制说明**）
- **两者都是 PURE 函数，不碰 DB/时钟/随机数**；`computeRequestHashV2`(:139)、`canonicalJson`(:117，键字典序、整数/小数字符串、无空白)、`buildQuoteSnapshotV2`(:101)。
- `RequestHashV2Input`(:97) 覆盖 `tenantId/storeId/cartId/cartVersion/buyerRef/pricingCurrency/regionCode/items[]/subtotalMinor/feePolicyVersion/taxPolicyVersion/feeLinesHash/termsVersion`，带 `v:2` 版本标记(:195)。
- `buildQuoteSnapshotV2` 从"服务端可信 cart line"重算 `lineAmountMinor=unit×qty`、subtotal(:129-134)，拒绝空车/重复 product/混币种/qty∉[1,99]，输出 quote_line 行 + requestHash。
- **重要事实**：v2 只在 `buyer-checkout.service.ts` 链路被调用（SHA 指纹/价格一致性证据）；`QuoteService.createQuote` 写库用的是 **v1 `computeRequestHash`**（`quote.request_hash` CHAR(64) 列承载任一版本摘要，注释 quote-request-hash-v2.ts:16）。原始 0013 SQL 注释(:42-44) 的 OPEN-2 amount 映射"finalize 原样透传 p_amount_minor"。

### 3.3 schema（`infrastructure/db/0013_quote_fee.sql` + 0018/0013patch）
- 表 `quote`(0013:97，RLS ENABLE+FORCE，`status CHECK active|consumed|expired|cancelled`，`quote_consumed_order_uq UNIQUE(consumed_order_id)` 一单只被一 quote 消费，`quote_ttl_chk expires_at=created_at+30min`，金额关系 CHECK :136-141)；`quote_order_binding`(:168，RLS，quote↔order 双唯一)；`fee_line`(:191)；`quote_access`(:222，非 RLS，token_hash PK)；`approved_currency`(:85)；`fee_policy_global/region`(:240/:256)。
- `gcos_quote_order_finalize(...)`(0013:618，**唯一对外写入口**，gcos_app 有 EXECUTE:703)：内部 DEFINER 顺序完成 `gcos_quote_access_lookup('CONSUME')`(:634-636，校验 token/吊销/凭据过期/租户) → quote `FOR UPDATE`(:647) → consumed 重放（request_hash 必须相等，:653-667）→ INSERT `customer_order`(:681-686) → `gcos_quote_order_bind`(:688) → `gcos_quote_consume`(:690) → 写 history_readable_until=consumed_at+90d(:694)。bind/consume 内部均有 `FOR UPDATE` + product/currency/store 一致性校验(:472/:530/:493-503/:565-575)。
- `gcos_quote_access_create/revoke` 在 `0013_quote_access_write.patch.sql`(:102/:193) 注册，0015 加固。
- `quote_line` 表见 `0018_quote_line.sql`(:33，RLS，line_no/qty/amount/option_hash CHECK，gcos_app 仅 SELECT+INSERT:125)。

### 3.4 是否服务端快照/一次性消费/过期校验
**是**：报价由服务端 product 重算并落 `quote` 快照（不可变由 `gcos_quote_column_guard` 0013:411 守卫）；消费一次性（status active→consumed + consumed_order_id 唯一 + quote_order_binding + 0019 checkout_attempt quote-success 唯一）；过期双层校验（app `createQuote/consumeQuote` 与 DB `gcos_quote_consume`/finalize 均查 `expires_at`，`quote_ttl_chk` 限 30min）。

### 3.5 测试
`quote.service.test.ts`(68 例：首次 token/重放无 token、金额来自快照、$10=q.request_hash 非 requestId、同键冲突 409、回滚无 orphan、币种白名单、金额不一致 422、consumed replay 必进 facade、一 quote 一单、无效/吊销/过期 token 拒绝、T1-T10 trace-only 语义)；`quote-request-hash-v2.test.ts`(15)、`quote-v2-migrations.static.test.ts`(9)、`quote.controller.test.ts`(11)、`quote-bearer.test.ts`(6)、`quote-error.test.ts`(14)。

---

## 4. `apps/api/src/order-binding/`（E-stage MOCK_ONLY 订单绑定，只读侧）

- `order-binding.domain.ts`：`MOCK_ONLY_FACT_MODE`(:4)、`ORDER_BINDING_POLICY_VERSION=1`(:5)；`mockOrderBindingDigest`(:70) 复刻 PG `json_build_object` 字节布局（`"key" : value`，:48-68）；`assertMockOrderBindingInput`(:75) fail-closed 校验（journalId 必 null、全 ULID、SHA256、amount>0、digest 相等）。
- `order-binding.service.ts`：`OrderBindingService.getAuthoritative(tenantId,orderId)`(:16)：仅当 `factMode==='MOCK_ONLY' && status==='ACTIVE' && journalId===null` 才返回，否则 null。**只读；写路径在同事务 SettlementTransaction，不在此暴露**。
- `postgres-order-binding.repository.ts`：`PostgresOrderBindingRepository.get()`(:75) 在 withTenant 内 `SELECT public.gcos_order_binding_get_v1($1,$2)`(:78)，gcos_app 无基表 DML。
- schema（`0027_mock_order_binding.sql`）：表 `order_settlement_evidence_binding`(:57，RLS ENABLE+FORCE:117，`fact_mode='MOCK_ONLY'`/`status='ACTIVE'`/`journal_id IS NULL` CHECK :82-84，`UNIQUE(tenant_id,order_id)`:81，append-only `gcos_order_binding_reject_mutation`(:156))；`gcos_order_binding_get_v1`(:351) 授权 gcos_app(:712)。**没叫 `order_payment_link` 的表（见问题 C）**。
- 测试：`order-binding.domain.test.ts`（digest 字节一致性、输入校验）。

---

## 5. `apps/api/src/buyer/`（买家侧编排、结算、订单中心、履约）

### 5.1 `buyer-checkout.service.ts`（D-7 生产下单主链，830 行）
- 类 `BuyerCheckoutService`(:134)，注入 DATABASE_POOL + `GuestOrderTrustAnchorService`。
- `checkout(input)`(:140)：
  1. 校验 quoteId/cartId/ULID/cartVersion/termsVersion/region(:141-159)；`hashToken(accessToken)`(:161)。
  2. 池上直接调 `gcos_quote_access_lookup(...,'CONSUME')`(:164-168) 解析 tenant（DEFINER）。
  3. 进 **一个 withTenant 事务**(:179)：读 buyer_session 邮箱(:180-190) → `loadAttempt`(:192/:543，按 `(tenant,buyer_ref,idempotency_key)` 查 checkout_attempt) → `decideCheckoutAttempt(...,{},Date.now())`(:195，**pending timeout 不冻结，auto-resume 禁用**) → 各 REPLAY/CONFLICT 分支(:214-234) → 按 quote 查已 succeeded attempt 做二次防重(:239-266) → INSERT checkout_attempt(status='pending', expires_at=NULL)(:270-285)。
  4. 读 quote(:287) + 过期/金额快照校验(:297-308) → `loadCart`(:310/:645，校验 cart.quote_id 与 cartVersion 匹配) → `loadTrustedLines`(:311/:686，cart_item JOIN product 服务端重算价格，校验 quote product 在车内、store/币种一致、`PRICE_CHANGED`、文件安全) → `buildSnapshot`(:312/:725，v2)。
  5. 若已有 quote_line 则逐行比对，否则 INSERT quote_line(:313-369)。
  6. 生成 orderId/orderNo/accessToken hash(:371-377) → **`gcos_quote_order_finalize(...)`**(:379-397，金额取 `quote.product_amount_minor` 可信快照)。
  7. 若返回 `consumed_order_id != orderId`（重放）只读既有 order_no；否则 `writeOrderItems`(:416/:772，逐行 INSERT order_item) + INSERT order_access(:417-421) + `anchors.createInTransaction`(:422,trust anchor) + INSERT `order_fulfillment_bridge`(`pending`,:433-447)。
  8. 计算 `resultDigest=sha256(canonicalJson{orderId,orderNo,status:'pending_payment',amountMinor,pricingCurrency,requestHashV2,checkoutAttemptId})`(:450-460) → UPDATE checkout_attempt status='succeeded' 写 order_id/order_no/result_digest(:461-467) → 返回 `BuyerCheckoutView`(:469-481，`paymentIntentId = attemptId` 本地身份、`accessToken` 仅非重放返回)。
  - `paymentIntentId` 是**本地 checkout attempt id**，注释:38 明确"never a Provider id"。
  - catch(:483-495)：`checkout_attempt_quote_success_uq` 唯一冲突(23505, `isQuoteAttemptUniqueViolation`:118)→ 新事务 `replayByQuote`(:498) 读已提交结果，不重发 token。
- API：POST `/buyer/checkout`（buyer.controller.ts:111），BuyerSessionGuard+BuyerCsrfGuard+RateLimitGuard；凭据 `Authorization: Bearer`，幂等键仅 `Idempotency-Key`（:126 assertIdempotencyKey），DTO `BuyerCheckoutDto`(buyer.dto.ts:47 `{cartId,quoteId,cartVersion,termsVersion,regionCode}`，无金额字段)。
- 测试：`buyer-checkout.runtime.integration.test.ts` 4 例（一 quote 一单+重放不发凭据、改 cartVersion 冲突、pending fail-closed、并发不同 key 归一单）。

### 5.2 `buyer-order-center.service.ts` / `buyer-order-resolver.service.ts` / `buyer-fulfillment.service.ts` / `buyer-cart-orchestration.service.ts`
- `BuyerOrderCenterService.list()`(:21)：从 buyer_session 取 email → `gcos_buyer_order_list(buyerRef,emailDigest)`(:33,0029:12 DEFINER)；路由 GET `/buyer/orders`(buyer-order-center.controller.ts:13)。
- `BuyerOrderResolverService.resolveOwnedOrder()`(:59)：orders_no 正则校验(:60) → session email(:63) → `anchors.lookupActive`(:72) → withTenant 内读 `customer_order`(id+tenant+order_no 三条件,:75-79)。信任来自 ACTIVE trust anchor，非客户端 tenant/orderId。
- `BuyerFulfillmentService.get()`(:77)：同 trust anchor 鉴权 → withTenant 内读 `customer_order.status/is_mock_payment`(:93)、`delivery_entitlement`(:100)、`order_fulfillment_bridge.status`(:107)、`gcos_refund_list_by_tenant`(:116)；**`serviceFulfillmentStatus` 恒为 `'BLOCKED_MIGRATION_0043'`、`serviceFulfillment:[]`**（:139-140，注释:66-68 说明 0043 未授权/执行）。路由 GET `/buyer/orders/:orderNo/fulfillment`(buyer-fulfillment.controller.ts:16)。
- `BuyerCartOrchestrationService.prepare()`(:44)：解析 public store（slug + gcos_tenant_is_active,:133-150）→ session email 匹配(:152) → 校验 product 属于该 store(:167) → 组装 AuthContext(role:'buyer',:58) → `quotes.createQuote`(:65,同键重放因无 token 抛 CHECKOUT_IDEMPOTENCY_CONFLICT :78) → `carts.create`(:85) → INSERT `buyer_cart_access(cart_id,tenant_id,buyer_session_id)`(:93-101，guest session 无租户，需锚定) → `carts.checkoutInput`(:102) → 一致性核对(:104-113) → 返回含 accessToken/amounts/termsVersion 的 prepare view(:115-130)。**不建订单/支付**。
- `GuestOrderTrustAnchorService`：`emailDigest`(:36)、`lookupActive`(:47，`gcos_guest_order_trust_anchor_lookup`:54)、`createInTransaction`(:97，`gcos_guest_order_trust_anchor_create`:112)。
- 相关 schema：`0020_guest_order_trust_anchor.sql`（表:51，`anchor_state ACTIVE|REVOKED`:80，`UNIQUE(order_id,order_no,tenant_id)`:92）；`0021_order_fulfillment_bridge.sql`（表:16，`status CHECK pending|ready|fulfilled`:25）；`0042_phase17_buyer_cart_access.sql`（buyer_cart_access）；`buyer_order_list` 见 0029。
- 测试：`phase20-buyer-services.test.ts`（resolver/fulfillment/order-center 锚点解析、非法 orderNo、无 email、服务履约 BLOCKED、不信任 client buyerId）；`buyer-cart-orchestration.test.ts`（DTO 注入拒绝、session/CSRF、跨店商品、token 只发一次）。

---

## 6. 问题 A–E 逐条回答（证据）

### A. 订单创建是否单事务？订单号/幂等？防重复？
- **Legacy `POST /public/orders`（OrderService.createOrder:271）**：`customer_order + order_item + order_access` 三条 INSERT 在同一个 `withTenant`（:318-449 = BEGIN…COMMIT，**单事务**）。订单号 `newOrderNo()`(:76) = `GC-UTC日期-8位随机十六进制大写`（6 随机字节→12 hex 截 8）。**无显式业务幂等键**；防重复仅靠 DB 唯一约束 `customer_order.order_no UNIQUE`(0006:88) 与 `order_access.order_no UNIQUE`(:207)/`token_hash PK`；随机碰撞 improbable，同请求重试会生成新 order_no → **可能产生重复订单**（`POST /public/orders` 无 idempotency 字段）。付款/取消在各自单事务内 `FOR UPDATE`+CAS 幂等。
- **Buyer D-7 `POST /buyer/checkout`（BuyerCheckoutService.checkout:140）**：更强的单事务——checkout_attempt + quote_line + finalize(内部建 customer_order) + order_item + order_access + trust anchor + fulfillment bridge + attempt succeeded 全在一个 withTenant(:179-482)。**幂等键=(buyer_ref, idempotency_key)（0019 `checkout_attempt_scope_uq`:44）+ 指纹 SHA256（checkout-fingerprint.ts:51）+ 一 quote 一成功（0019 `checkout_attempt_quote_success_uq`:64/66）+ finalize 的 `quote_consumed_order_uq`**；同一 key 重放返回首单不重发 token(:214/:498)。订单号同格式（:108）。

### B. Quote 是否服务端快照/一次性消费/过期校验？quote-snapshot-v2 机制？
- **是**（详见 §3.4）：服务端重算落不可变 `quote` 快照（0013 gcos_quote_column_guard:411）；一次性消费由 status 机 + consumed_order_id 唯一 + quote_order_binding + checkout_attempt quote-success 唯一 + `gcos_quote_order_finalize` DEFINER 唯一写入口保证；过期双层校验（30min TTL，app + DB）。
- **quote-snapshot-v2 机制**：`buildQuoteSnapshotV2`(:101) 把服务端可信 cart line 重算为 quote_line 行、lineAmount/subtotal（BigInt，fail-closed），`computeRequestHashV2`(:139) 对带 `v:2` 的规范化对象做 sha256（键字典序/整数 minor/行按 lineNo 排序）；**纯函数、仅在 buyer-checkout 用于请求指纹与价格一致性证据**，QuoteService 写库仍用 v1 hash。

### C. Order 与 PaymentIntent 关联现状？order_payment_link？payment_status 投影还是权威？derivePaymentStatus 为何直接 return status？
- **不存在 `order_payment_link` 或任何 order↔payment 链接表**（对 `infrastructure/db/*.sql` 与 order/payment-intake 源码 grep `order_payment_link|order_payment|payment_link`：`NOT_FOUND`；`customer_order` 无 `payment_intent_id` 列）。
- 现有"关联"路径：BuyerCheckoutService 把 **checkout_attempt.id 当作本地 `paymentIntentId`（attemptId）**返回（:38/:472）；`payment-intake/integration/order-settlement.adapter.ts:29-34` 以 `paymentIntentId`=`checkout_attempt.id`、`status='succeeded'`、`order_no` 查 `checkout_attempt` 得到 `order_id`（`order-expected-evidence.provider.ts:32-41` 同），再 `FOR UPDATE` customer_order 做 CAS 置 paid + entitlement + `order_fulfillment_bridge.status='fulfilled'`（:38-76）。即 **Order↔支付意图通过 checkout_attempt 桥接**。
- `payment_status` 是**纯投影**：`derivePaymentStatus(status){return status}`（order.service.ts:59-61）被 `merchantView`(:943) 调用；DTO 注释(order.dto.ts:85-88) 明确"无独立 payment 记录表/列，payment_status 是 status 的展示派生，不得向商户伪造支付交易"。**支付权威事实在支付域（payment_state/payment_event_inbox，0023），订单权威支付状态就是 customer_order.status 单列**（`is_mock_payment` 仅标记 mock）。`buildOrderWhere`(:809-814) 把 paymentStatus 过滤映射到 status 且经 ORDER_STATUS_SET 白名单防注入。

### D. 商品归属/Store 归属/跨租户校验？withTenant / gcos_tenant_id？
- 商户路径：tenant 只从 `SessionGuard` 的 `req.auth.tenantId`（order.controller.ts:33/62/79、cart/quote 同），经 `withAuthenticatedTenant`/`withTenant` 绑定 `app.tenant_id`(SET LOCAL)；RLS 策略用 `tenant_id = gcos_tenant_id()`（quote/cart/checkout_attempt/quote_line/bridge/binding）或内联 `current_setting('app.tenant_id',true)`（0006 订单系）。
- 买家路径：public store slug 经非 RLS `public_store_index` 解析 tenant（order.service.ts:295、buyer-cart-orchestration:134），buyer 凭据经 DEFINER `order_access` 查询（resolveAccess:466）/ quote `gcos_quote_access_lookup` / trust anchor `gcos_guest_order_trust_anchor_lookup` 解析 tenant，**解析后所有业务读写进 withTenant**。
- 商品归属：`createOrder` 校验 `product.id AND tenant_id AND store_id AND status='active' AND type='digital'`(:330-334)；cart `assertProductSaleable` 校验 product.tenantId==cart.tenantId 且 storeId 一致(:195-211)；checkout `loadTrustedLines` 校验每 cart_item 的 store==cart.store、币种==quote.币种(:697-706)；finalize 内部 `gcos_quote_order_bind/consume` 再校验 product/currency/store 一致（0013:493-503/565-575）。跨租户伪造被 DTO 白名单 + RLS + 显式 tenant 谓词三重拒绝。

### E. 内存 vs Postgres 持久化？
- **Postgres 持久化（生产）**：OrderService 全部、QuoteService 全部、Cart 生产适配器（cart.module.ts 绑定 Postgres*）、BuyerCheckoutService、BuyerOrderCenter/Resolver/Fulfillment/Orchestration、OrderBindingRepository、GuestAnchor、SettlementAdapter。
- **Memory**：仅 `cart.memory.ts`（InMemoryCartCatalog/Quotes/Repository），仅供显式构造的单元测试，生产 module 不注入。
- **纯函数（无持久化）**：`checkout-attempt.ts`、`checkout-fingerprint.ts`、`quote-snapshot-v2.ts`、`quote-request-hash-v2.ts`、`quote-bearer.ts`、`cart.domain.ts`、`order-binding.domain.ts`。
- **未启用/阻塞**：service-order 履约视图 `BLOCKED_MIGRATION_0043`（buyer-fulfillment.service.ts:140）；0019 checkout_attempt、0018 quote_line SQL 头部声明"FILE CREATION + STATIC REVIEW ONLY / NOT EXECUTED"（0019:3-4），但**代码中已在使用这些表**，实际部署状态以运行库迁移账本为准（本调查未连库，标注为待核）。real payment / Airwallex 未授权（0006:9-10）。

---

## 7. 关键风险/缺口（供 Phase32 设计）
1. `POST /public/orders` 无业务幂等键，重复请求可能生成多单（§A）；buyer/checkout 链已有完整幂等。
2. `payment_status` 与 `status` 同列；引入真实支付状态需新列/新表并重写 `derivePaymentStatus` 与 `buildOrderWhere`（§C）。
3. 订单↔支付意图仅靠 checkout_attempt 约定（attemptId==paymentIntentId），无显式链接表；0019/0018 迁移"是否已在库执行"需运行库证据确认。
4. `checkout_attempt` pending timeout 未冻结，pending 一律 fail-closed 需人工恢复（checkout-attempt.ts:100-120）；Phase32 若开启 auto-resume 需先补冻结决策。
5. 服务型履约（serviceFulfillment）明确 BLOCKED，勿在 UI/接口伪造。
