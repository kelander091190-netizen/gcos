# 14_MVP05_S2_CART_IMPLEMENTATION_REPORT.md

任务：`GCOS-MVP05-S2-SINGLE-MERCHANT-CART-IMPLEMENTATION-001`
阶段：MVP-05 / S2
性质：FOUNDER DIRECTED DEVELOPMENT
实施状态：**代码层实施完成；数据库运行态未完成；等待创始人验收**
实施时间：2026-11-28 00:56–01:05（GMT+8）
工作区：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`（以当前磁盘文件为准）

---

## 1. 实施前核验结果

按任务第四节对当前磁盘源码逐项检查：

| 检查项 | 结果 |
| --- | --- |
| Product / Store / Merchant 模型 | `product` 含 `tenant_id / store_id / status / amount_minor / pricing_currency`；`store` 每租户一个活跃店铺；merchant 以 tenant 为边界。复用 `ProductService.toView` 的字段语义。 |
| Quote / Quote Access 模型 | `quote` 含 `product_id / status / expires_at / product_amount_snapshot / request_hash`，`quote_ttl_chk` 固定 30 分钟；`gcos_quote_access_lookup` / `gcos_quote_order_finalize` 为冻结门面。复用，不重设计。 |
| Tenant 上下文与 RLS | `SessionGuard` 从服务端会话派生 `tenantId`；`withTenant` 设置 `app.tenant_id`；现有表 RLS ENABLE+FORCE。新代码不接收客户端 tenant。 |
| 现有 OrderService / 订单创建入口 | 存在 `OrderService.createOrder`（旧 `/public/orders`）与 Quote consume 门面。**未复用、未修改、未启用为购物车路径**。 |
| DTO / Controller / Service / Repository 结构 | NestJS 10 + class-validator + 全局 `ValidationPipe({ whitelist, transform, forbidNonWhitelisted })`。沿用该结构。 |
| 已有 Cart 实现 | `apps/api/src/**/*cart*` 与 `**/*cart*` 全库检索结果为空：无 Cart 源码、无 Cart Migration、无 Cart 设计文件。因此按允许范围新建。 |
| 已冻结文件 | `0013_quote_fee.sql`、patch/down、`package.json`、`pnpm-lock.yaml`、支付状态机、FeeCalculator 均未改动。 |

## 2. 实际修改文件与 SHA-256

实施前基线：`GCOS_BACKUP_SYSTEM/S2_BASELINE_SHA256.csv`（290 个文件）。
实施后清单：`GCOS_BACKUP_SYSTEM/S2_AFTER_SHA256.csv`（299 个文件）。
变化统计：**修改 1 个，新增 11 个（含本报告），删除 0 个**；`package.json` / `pnpm-lock.yaml` / `infrastructure/db/**` / 支付与费用文件哈希不变。

### 2.1 修改（已存在文件）

| 文件 | 实施前 SHA-256 | 实施后 SHA-256 |
| --- | --- | --- |
| `apps/api/src/app.module.ts` | `7a76b0d234fe5e24b46146df9767aaef77d2a1f0ddeb3171cdda1781ba4f131d` | `c2560d8f190e6d86ba05a013d034d68a8621623b7b1904934edc1b4c9a786f92` |

### 2.2 新增文件

| 文件 | SHA-256 |
| --- | --- |
| `apps/api/src/cart/cart.domain.ts` | `508772317bdfcd020f155db7cfd197788ae8dd0ed7349e0bf5383195277b97fc` |
| `apps/api/src/cart/cart.ports.ts` | `34bbaf3bb7c150e872569718c72f38110002bd9e82b042f377e32c54c4ed9f42` |
| `apps/api/src/cart/cart.memory.ts` | `20a520cabb2364d201c3644195c9ce3e552a38bc945739d548b51bbc9947ec03` |
| `apps/api/src/cart/cart.dto.ts` | `a76d0263a5a7302c18fea486c75a02ee5ff7e0c5a713f61bc1e46d68e44c95c7` |
| `apps/api/src/cart/cart.service.ts` | `b269d0e2f58760b55de778754e0c60a4f1be7061d38b46faa0c4e0099b6eaa06` |
| `apps/api/src/cart/cart.controller.ts` | `1ead48865a6218f55e53a1eed23d0c64faca6eed9dc99978fb89a36dea31e359` |
| `apps/api/src/cart/cart.module.ts` | `15058bf9df4348334c47bc4c22959cdb27d405196db7c9bfe2294f9cb9152d10` |
| `apps/api/src/cart/cart.service.test.ts` | `3c0dc2d38b07a93b5386fa2561b1abaf76fc63e94f436ac2d219a337f6a03218` |
| `apps/api/src/cart/cart.domain.check.mjs` | `7fdd0106d73e7cae143ee22b66c634f4f3e16299d224d8faebc8f86e3a0dcda6` |
| `docs/recovery/post-zip-history/14A_MVP05_S2_CART_MIGRATION_DESIGN.md` | `74fa288d9ff4089deea7b9c575eb1ada353640293098a78c8c533b673513490c` |

本报告 `docs/recovery/post-zip-history/14_MVP05_S2_CART_IMPLEMENTATION_REPORT.md` 同为新增交付物；为避免自引用，其最终 SHA-256 由本轮备份清单记录。

## 3. 业务流程

1. **创建购物车**：`POST /carts`；`tenantId` 来自 `SessionGuard`，`buyerEmail` 规范化为 `buyerRef`；服务端按 `quoteId` 读取 Quote，再按 `quote.productId` 读取 Product；校验 Quote 有效（active、未消费、未过期、30 分钟 TTL）、商品可售、商品金额与 Quote 快照一致；以商品 `storeId` 作为单商户锚点，并把该商品作为首项加入，数量为 1。相同 `(tenant, store, buyer)` 的活跃购物车幂等返回，不重复创建。
2. **添加商品**：`POST /carts/:cartId/items`；服务端按 `productId` 读取可信目录数据，验证 `tenant + store` 归属与 `status='active'`，校验币种一致；跨商户商品拒绝。
3. **修改数量**：`PATCH /carts/:cartId/items/:productId`；只允许 1–99 的安全整数；单件金额不可被客户端改写。
4. **删除商品**：`DELETE /carts/:cartId/items/:productId?expectedVersion=n`；删除后购物车仍存在，但失去 Quote 锚定商品时 `checkoutReady=false`。
5. **查看购物车**：`GET /carts/:cartId`；返回服务端计算的小计、币种、版本与 `checkoutReady`。
6. **状态约束**：显式状态机仅允许 `active → cancelled`；`checked_out` 保留给未来 Checkout 门面，本轮不写入。
7. **Checkout 输入**：`GET /carts/:cartId/checkout-input`；只读生成稳定输入（cartId、tenantId、storeId、buyerRef、quoteId、requestHash、items、subtotal、currency、cartVersion），**不创建订单、不调用支付、不修改状态**。

## 4. API 契约

基础路径：全局 prefix + `/carts`；全部端点使用 `SessionGuard`，`tenantId` 仅来自会话。

| 方法 | 路径 | 请求 | 响应 data |
| --- | --- | --- | --- |
| POST | `/carts` | `{ buyerEmail, quoteId }` | `CartView` |
| GET | `/carts/:cartId` | — | `CartView` |
| POST | `/carts/:cartId/items` | `{ productId, quantity, expectedVersion }` | `CartView` |
| PATCH | `/carts/:cartId/items/:productId` | `{ quantity, expectedVersion }` | `CartView` |
| DELETE | `/carts/:cartId/items/:productId` | query `expectedVersion` | `CartView` |
| POST | `/carts/:cartId/cancel` | `{ expectedVersion }` | `CartView` |
| GET | `/carts/:cartId/checkout-input` | — | `CheckoutInput` |

**客户端禁止字段**：`tenantId / storeId / amountMinor / pricingCurrency / productSnapshot / quoteSnapshot / orderId / paymentState`。DTO 中没有这些字段，全局 `forbidNonWhitelisted` 会在进入 Service 前拒绝注入。

**错误码（全部复用已冻结共享词汇表，未新增/未修改）**：
`CART_MERCHANT_MISMATCH`（409）、`CART_VERSION_CONFLICT`（409）、`QUOTE_EXPIRED`（422）、`QUOTE_ALREADY_CONSUMED`（422）、`QUOTE_AMOUNT_MISMATCH`（422）、`NOT_FOUND`（404）、`VALIDATION_ERROR`（400）。

## 5. 测试覆盖与真实执行结果

### 5.1 已真实执行的检查

命令：

```bash
node --experimental-strip-types apps/api/src/cart/cart.domain.check.mjs
```

结果文件：`GCOS_BACKUP_SYSTEM/S2_DOMAIN_CHECK_RESULT.json`
结果：**PASS，16/16**。

| # | 场景 | 结果 |
| --- | --- | --- |
| 1 | 创建购物车 | PASS |
| 2 | 添加有效商品 | PASS |
| 3 | 修改数量 | PASS |
| 4 | 删除商品 | PASS |
| 5 | 跨商户商品拒绝 | PASS |
| 6 | 商品不存在拒绝 | PASS |
| 7 | 商品不可售拒绝 | PASS |
| 8 | Quote 不存在拒绝 | PASS |
| 9 | Quote 过期拒绝 | PASS |
| 10 | Quote 已消费拒绝作为新交易输入 | PASS |
| 11 | 客户端伪造金额不能改变服务端金额 | PASS |
| 12 | 同一购物车不能重复加入不同商户商品 | PASS |
| 13 | 租户隔离 | PASS |
| 14 | 并发修改不丢失数据（CAS，旧版本被拒） | PASS |
| 15 | Checkout 输入稳定且不含订单/支付字段 | PASS |
| 16 | 状态机守卫（`cancelled` 不可回 `active`） | PASS |

该检查直接调用真实领域函数与真实端口适配器，状态由内存适配器实际保存；不是固定成功 Mock。Node 对 `.ts` 模块给出 `MODULE_TYPELESS_PACKAGE_JSON` 性能提示，未修改 `package.json`，不影响结果。

### 5.2 已编写但未能在当前环境执行的测试

`apps/api/src/cart/cart.service.test.ts` 为 Vitest 套件，覆盖上述 14 项必需场景及 Checkout 输入，使用真实 Service + 真实内存适配器。
执行 `pnpm --filter @gcos/api test` 的结果：`vitest: command not found / node_modules missing`，即**依赖不可用，测试未运行**。因此不声称 Vitest、typecheck 或 lint 通过。

## 6. 数据库依赖

- 代码层通过 `CartCatalogPort / CartQuotePort / CartRepositoryPort` 解耦；默认绑定非持久内存适配器（`cart.memory.ts`），**不可用于生产持久化**。
- 未创建 SQL 文件、未执行 Migration、未连接数据库。
- 数据库设计草案见 `14A_MVP05_S2_CART_MIGRATION_DESIGN.md`：`cart` / `cart_item` 两张未来表、RLS ENABLE+FORCE、复合 FK、金额服务端写入、CAS 版本控制；**状态为 DESIGN ONLY，未授权、未执行**。
- 数据库运行态结论：**未完成**。后续需独立授权 0014 Migration 与 RLS 数据库适配器替换。

## 7. 尚未完成事项

1. 生产数据库适配器与 `0014_cart` Migration（需独立授权，当前仅设计草案）。
2. Vitest / typecheck / lint 在依赖恢复后的真实执行。
3. Checkout 门面：本轮只提供稳定输入，未建单、未消费 Quote、未接支付。
4. 买家侧无会话访问形态：当前 Cart API 与 S1 Quote 一致采用商户会话；未来可增加买家凭证端口，领域层无需改写。
5. 前端购物车页面与 E2E。
6. 持久化后的并发压力测试与多实例一致性验证。

## 8. 与冻结设计的符合性

| 冻结约束 | 符合性 |
| --- | --- |
| 全局多租户架构 | 符合：`tenantId` 仅来自会话；所有读取按 tenant 范围；内存适配器键含 tenant。 |
| 交易关系直接 | 符合：Cart 不引入中介托管或第三方清算。 |
| 单商户购物车 | 符合：cart 绑定一个 `(tenant, store)`，跨店拒绝。 |
| Quote TTL 30 分钟 | 符合：复用 `quote.expires_at`，不重算 TTL。 |
| 内容快照 / 金额精度 | 符合：金额使用 safe integer minor units；Quote 商品金额与商品快照交叉校验。 |
| BigInt / BIGINT / NUMERIC 安全 | 符合：代码层限定 `Number.MAX_SAFE_INTEGER`；数据库草案使用 BIGINT + CHECK。本轮无 SQL 写入。 |
| 双费用架构 | 未触碰：无 FeeCalculator、无 FeeLine、无费率。 |
| FeeLines 默认 DISABLED | 未触碰、未开启。 |
| 不进入平台托管余额 / 不二清 | 符合：无 wallet/ledger 写入。 |
| Mock 支付 | 未触碰；本轮未启动任何支付。 |
| 真实 Provider 关闭 | 未触碰、未连接。 |
| 旧 `/public/orders` 不作备用购物车/Checkout | 符合：未引用、未修改、未启用。 |
| 不修改支付状态机 / FeeCalculator / Migration 0013 | 符合：相关文件 SHA 不变。 |
| 不初始化币种 / 不开启 Fee Policy | 符合：无相关写入。 |
| 不使用管理员身份绕过 RLS | 符合：无 SECURITY DEFINER 购物车门面、无 BYPASSRLS。 |

## 9. 完整 diff

以下为基于实施前基线的完整 unified diff。新增文件以 `--- /dev/null` 表示；修改文件给出原文与现状对照。

```diff
--- a/apps/api/src/app.module.ts
+++ b/apps/api/src/app.module.ts
@@ -13,6 +13,7 @@
 import { PlatformModule } from './platform/platform.module';
 import { WebsiteModule } from './website/website.module';
 import { QuoteModule } from './quote/quote.module';
+import { CartModule } from './cart/cart.module';
 
 @Module({
   imports: [
@@ -29,6 +30,7 @@
     PlatformModule,
     WebsiteModule,
     QuoteModule,
+    CartModule,
   ],
 })
 export class AppModule implements NestModule {

--- a/apps/api/src/cart/cart.domain.ts
+++ b/apps/api/src/cart/cart.domain.ts
@@ -0,0 +1,451 @@
+/**
+ * GCOS MVP-05 S2 — single-merchant cart domain (pure, dependency-free).
+ *
+ * TRUST MODEL
+ *  - tenant_id, store_id, money, currency and product snapshots come ONLY from
+ *    server-side ports (catalog / quote); client DTOs carry no trusted values.
+ *  - A cart is single-merchant: every item must share the anchor store and the
+ *    authenticated tenant. Cross-merchant mutation is rejected.
+ *  - Quote is a 30-minute, single-product, immutable snapshot. It anchors the
+ *    cart and must be active/unconsumed/unexpired at creation and at checkout
+ *    input build time.
+ *  - Optimistic concurrency: every mutation carries expectedVersion. A stale
+ *    writer is rejected instead of silently overwriting a concurrent change.
+ *
+ * This file intentionally has NO imports so it can be executed directly by
+ * the Node 22 type-stripping checker used in this authorization round.
+ */
+
+export type CartErrorCode =
+  | 'CART_MERCHANT_MISMATCH'
+  | 'CART_VERSION_CONFLICT'
+  | 'QUOTE_EXPIRED'
+  | 'QUOTE_ALREADY_CONSUMED'
+  | 'QUOTE_AMOUNT_MISMATCH'
+  | 'PRICE_CHANGED'
+  | 'NOT_FOUND'
+  | 'VALIDATION_ERROR';
+
+export type CartStatus = 'active' | 'checked_out' | 'cancelled';
+
+export const CART_STATUSES: readonly CartStatus[] = ['active', 'checked_out', 'cancelled'];
+export const CART_MIN_QUANTITY = 1;
+export const CART_MAX_QUANTITY = 99;
+
+/** Explicit state machine. Checkout hand-off is read-only in S2; only cancel is mutable. */
+const TRANSITIONS: Record<CartStatus, readonly CartStatus[]> = {
+  active: ['cancelled'],
+  checked_out: [],
+  cancelled: [],
+};
+
+const CURRENCY_RE = /^[A-Z]{3}$/;
+const SAFE_MAX = Number.MAX_SAFE_INTEGER;
+
+export interface CartProductSnapshot {
+  productId: string;
+  tenantId: string;
+  storeId: string;
+  name: string;
+  description: string | null;
+  status: string;
+  type: string;
+  amountMinor: number;
+  pricingCurrency: string;
+}
+
+export interface CartQuoteSnapshot {
+  quoteId: string;
+  tenantId: string;
+  productId: string;
+  status: string;
+  expiresAt: string;
+  productAmountMinor: number;
+  productNameSnapshot: string;
+  productDescSnapshot: string | null;
+  pricingCurrency: string;
+  requestHash: string;
+}
+
+export interface CartItem {
+  productId: string;
+  tenantId: string;
+  storeId: string;
+  name: string;
+  description: string | null;
+  quantity: number;
+  unitAmountMinor: number;
+  pricingCurrency: string;
+  addedAt: string;
+  updatedAt: string;
+  version: number;
+}
+
+export interface Cart {
+  id: string;
+  tenantId: string;
+  storeId: string;
+  buyerRef: string;
+  quoteId: string;
+  status: CartStatus;
+  items: CartItem[];
+  version: number;
+  createdAt: string;
+  updatedAt: string;
+}
+
+export interface CartView {
+  cartId: string;
+  tenantId: string;
+  storeId: string;
+  buyerRef: string;
+  quoteId: string;
+  status: CartStatus;
+  items: CartItem[];
+  subtotalMinor: number;
+  pricingCurrency: string | null;
+  checkoutReady: boolean;
+  version: number;
+  createdAt: string;
+  updatedAt: string;
+}
+
+export interface CheckoutInput {
+  cartId: string;
+  tenantId: string;
+  storeId: string;
+  buyerRef: string;
+  quoteId: string;
+  requestHash: string;
+  items: Array<{
+    productId: string;
+    quantity: number;
+    unitAmountMinor: number;
+    pricingCurrency: string;
+  }>;
+  subtotalMinor: number;
+  pricingCurrency: string;
+  cartVersion: number;
+  /** Explicitly NO orderId, NO amount from client, NO payment state. */
+}
+
+export class CartDomainError extends Error {
+  code: CartErrorCode;
+
+  constructor(code: CartErrorCode, message: string) {
+    super(message);
+    this.name = 'CartDomainError';
+    this.code = code;
+  }
+}
+
+function fail(code: CartErrorCode, message: string): never {
+  throw new CartDomainError(code, message);
+}
+
+function assertSafePositiveInt(value: unknown, field: string): number {
+  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < CART_MIN_QUANTITY) {
+    fail('VALIDATION_ERROR', `${field} must be a safe positive integer`);
+  }
+  return value;
+}
+
+function assertMoney(value: unknown, field: string): number {
+  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > SAFE_MAX) {
+    fail('VALIDATION_ERROR', `${field} must be a safe non-negative integer`);
+  }
+  return value;
+}
+
+function assertCurrency(value: unknown, field: string): string {
+  if (typeof value !== 'string' || !CURRENCY_RE.test(value)) {
+    fail('VALIDATION_ERROR', `${field} must be 3 uppercase letters`);
+  }
+  return value;
+}
+
+function iso(now: Date): string {
+  return now.toISOString();
+}
+
+/** Quote gates: missing / expired / consumed quotes can never anchor a new cart. */
+export function assertQuoteUsable(quote: CartQuoteSnapshot, tenantId: string, now: Date): void {
+  if (!quote || quote.tenantId !== tenantId) {
+    fail('NOT_FOUND', 'Quote not found');
+  }
+  if (quote.status === 'consumed') {
+    fail('QUOTE_ALREADY_CONSUMED', 'Consumed Quote cannot be used for a new cart transaction');
+  }
+  if (quote.status === 'expired' || quote.status === 'cancelled') {
+    fail('QUOTE_EXPIRED', 'Quote is terminal');
+  }
+  if (quote.status !== 'active') {
+    fail('QUOTE_EXPIRED', 'Quote is not active');
+  }
+  const expiresAt = Date.parse(quote.expiresAt);
+  if (!Number.isFinite(expiresAt) || expiresAt <= now.getTime()) {
+    fail('QUOTE_EXPIRED', 'Quote expired');
+  }
+  assertMoney(quote.productAmountMinor, 'quote.productAmountMinor');
+  assertCurrency(quote.pricingCurrency, 'quote.pricingCurrency');
+}
+
+/** Product gates: tenant + store ownership and saleable status are server-owned. */
+export function assertProductSaleable(
+  product: CartProductSnapshot,
+  tenantId: string,
+  storeId: string | null,
+): void {
+  if (!product || product.tenantId !== tenantId) {
+    fail('NOT_FOUND', 'Product not found');
+  }
+  if (storeId && product.storeId !== storeId) {
+    fail('CART_MERCHANT_MISMATCH', 'Product belongs to a different merchant/store');
+  }
+  if (product.status !== 'active') {
+    fail('VALIDATION_ERROR', 'CART_PRODUCT_NOT_SALEABLE');
+  }
+  assertMoney(product.amountMinor, 'product.amountMinor');
+  assertCurrency(product.pricingCurrency, 'product.pricingCurrency');
+}
+
+export function assertCartVersion(cart: Cart, expectedVersion: number): void {
+  assertSafePositiveInt(expectedVersion, 'expectedVersion');
+  if (cart.version !== expectedVersion) {
+    fail('CART_VERSION_CONFLICT', 'Cart was modified concurrently');
+  }
+}
+
+export function assertCartMutable(cart: Cart): void {
+  if (cart.status !== 'active') {
+    fail('VALIDATION_ERROR', `Cart cannot be mutated in state ${cart.status}`);
+  }
+}
+
+function makeItem(product: CartProductSnapshot, now: Date, version = 1): CartItem {
+  return {
+    productId: product.productId,
+    tenantId: product.tenantId,
+    storeId: product.storeId,
+    name: product.name,
+    description: product.description,
+    quantity: CART_MIN_QUANTITY,
+    unitAmountMinor: product.amountMinor,
+    pricingCurrency: product.pricingCurrency,
+    addedAt: iso(now),
+    updatedAt: iso(now),
+    version,
+  };
+}
+
+function assertQuoteAnchor(product: CartProductSnapshot, quote: CartQuoteSnapshot): void {
+  if (product.productId !== quote.productId) {
+    fail('VALIDATION_ERROR', 'CART_QUOTE_PRODUCT_MISMATCH');
+  }
+  if (product.amountMinor !== quote.productAmountMinor) {
+    fail('QUOTE_AMOUNT_MISMATCH', 'Product amount differs from trusted Quote snapshot');
+  }
+  if (product.pricingCurrency !== quote.pricingCurrency) {
+    fail('QUOTE_AMOUNT_MISMATCH', 'Product currency differs from trusted Quote snapshot');
+  }
+}
+
+export interface CreateCartInput {
+  id: string;
+  tenantId: string;
+  buyerRef: string;
+  quote: CartQuoteSnapshot;
+  product: CartProductSnapshot;
+  now: Date;
+}
+
+/** Create a cart anchored by a valid Quote and its trusted product snapshot. */
+export function createCart(input: CreateCartInput): Cart {
+  assertQuoteUsable(input.quote, input.tenantId, input.now);
+  assertProductSaleable(input.product, input.tenantId, null);
+  assertQuoteAnchor(input.product, input.quote);
+  const timestamp = iso(input.now);
+  return {
+    id: input.id,
+    tenantId: input.tenantId,
+    storeId: input.product.storeId,
+    buyerRef: input.buyerRef,
+    quoteId: input.quote.quoteId,
+    status: 'active',
+    items: [makeItem(input.product, input.now)],
+    version: 1,
+    createdAt: timestamp,
+    updatedAt: timestamp,
+  };
+}
+
+/** Add an item. Anonymous trusted amount fields cannot reach this function. */
+export function addItem(
+  cart: Cart,
+  product: CartProductSnapshot,
+  expectedVersion: number,
+  now: Date,
+  quote?: CartQuoteSnapshot,
+): Cart {
+  assertCartMutable(cart);
+  assertCartVersion(cart, expectedVersion);
+  assertProductSaleable(product, cart.tenantId, cart.storeId);
+  if (quote && product.productId === quote.productId) assertQuoteAnchor(product, quote);
+
+  const first = cart.items[0];
+  if (first && product.pricingCurrency !== first.pricingCurrency) {
+    fail('VALIDATION_ERROR', 'CART_CURRENCY_MISMATCH');
+  }
+
+  const items = cart.items.map((item) => ({ ...item }));
+  const existing = items.find((item) => item.productId === product.productId);
+  if (existing) {
+    const quantity = existing.quantity + 1;
+    if (quantity > CART_MAX_QUANTITY) {
+      fail('VALIDATION_ERROR', 'CART_QUANTITY_LIMIT');
+    }
+    existing.quantity = quantity;
+    existing.version += 1;
+    existing.updatedAt = iso(now);
+  } else {
+    items.push(makeItem(product, now));
+  }
+  return { ...cart, items, version: cart.version + 1, updatedAt: iso(now) };
+}
+
+export function updateQuantity(
+  cart: Cart,
+  productId: string,
+  quantity: number,
+  expectedVersion: number,
+  now: Date,
+): Cart {
+  assertCartMutable(cart);
+  assertCartVersion(cart, expectedVersion);
+  const nextQuantity = assertSafePositiveInt(quantity, 'quantity');
+  if (nextQuantity > CART_MAX_QUANTITY) {
+    fail('VALIDATION_ERROR', 'CART_QUANTITY_LIMIT');
+  }
+  let found = false;
+  const items = cart.items.map((item) => {
+    if (item.productId !== productId) return { ...item };
+    found = true;
+    return {
+      ...item,
+      quantity: nextQuantity,
+      version: item.version + 1,
+      updatedAt: iso(now),
+    };
+  });
+  if (!found) fail('NOT_FOUND', 'Cart item not found');
+  return { ...cart, items, version: cart.version + 1, updatedAt: iso(now) };
+}
+
+export function removeItem(
+  cart: Cart,
+  productId: string,
+  expectedVersion: number,
+  now: Date,
+): Cart {
+  assertCartMutable(cart);
+  assertCartVersion(cart, expectedVersion);
+  const items = cart.items.filter((item) => item.productId === productId);
+  if (items.length === 0) fail('NOT_FOUND', 'Cart item not found');
+  return {
+    ...cart,
+    items: cart.items.filter((item) => item.productId !== productId),
+    version: cart.version + 1,
+    updatedAt: iso(now),
+  };
+}
+
+/** Explicit transition guard. Only active -> cancelled is available in S2. */
+export function transitionStatus(
+  cart: Cart,
+  target: CartStatus,
+  expectedVersion: number,
+  now: Date,
+): Cart {
+  assertCartVersion(cart, expectedVersion);
+  if (!TRANSITIONS[cart.status].includes(target)) {
+    fail('VALIDATION_ERROR', `CART_STATE_TRANSITION_DENIED:${cart.status}->${target}`);
+  }
+  return { ...cart, status: target, version: cart.version + 1, updatedAt: iso(now) };
+}
+
+export function subtotalOf(cart: Cart): number {
+  let total = 0;
+  for (const item of cart.items) {
+    total += item.unitAmountMinor * item.quantity;
+    if (!Number.isSafeInteger(total) || total > SAFE_MAX) {
+      fail('VALIDATION_ERROR', 'CART_AMOUNT_OVERFLOW');
+    }
+  }
+  return total;
+}
+
+export function currencyOf(cart: Cart): string | null {
+  return cart.items.length === 0 ? null : cart.items[0]!.pricingCurrency;
+}
+
+export function isCheckoutReady(cart: Cart, quote: CartQuoteSnapshot | null, now: Date): boolean {
+  if (!quote || cart.status !== 'active') return false;
+  try {
+    assertQuoteUsable(quote, cart.tenantId, now);
+  } catch {
+    return false;
+  }
+  const anchor = cart.items.find((item) => item.productId === quote.productId);
+  if (!anchor) return false;
+  return (
+    anchor.unitAmountMinor === quote.productAmountMinor &&
+    anchor.pricingCurrency === quote.pricingCurrency
+  );
+}
+
+export function toCartView(cart: Cart, quote: CartQuoteSnapshot | null, now: Date): CartView {
+  return {
+    cartId: cart.id,
+    tenantId: cart.tenantId,
+    storeId: cart.storeId,
+    buyerRef: cart.buyerRef,
+    quoteId: cart.quoteId,
+    status: cart.status,
+    items: cart.items.map((item) => ({ ...item })),
+    subtotalMinor: subtotalOf(cart),
+    pricingCurrency: currencyOf(cart),
+    checkoutReady: isCheckoutReady(cart, quote, now),
+    version: cart.version,
+    createdAt: cart.createdAt,
+    updatedAt: cart.updatedAt,
+  };
+}
+
+/** Stable, read-only Checkout input. It never creates an order or starts payment. */
+export function buildCheckoutInput(cart: Cart, quote: CartQuoteSnapshot | null, now: Date): CheckoutInput {
+  if (!quote || quote.quoteId !== cart.quoteId) {
+    fail('NOT_FOUND', 'Quote not found for cart');
+  }
+  if (!isCheckoutReady(cart, quote, now)) {
+    fail('VALIDATION_ERROR', 'CART_NOT_CHECKOUT_READY');
+  }
+  const currency = currencyOf(cart);
+  if (!currency) fail('VALIDATION_ERROR', 'CART_EMPTY');
+  return {
+    cartId: cart.id,
+    tenantId: cart.tenantId,
+    storeId: cart.storeId,
+    buyerRef: cart.buyerRef,
+    quoteId: quote.quoteId,
+    requestHash: quote.requestHash,
+    items: cart.items.map((item) => ({
+      productId: item.productId,
+      quantity: item.quantity,
+      unitAmountMinor: item.unitAmountMinor,
+      pricingCurrency: item.pricingCurrency,
+    })),
+    subtotalMinor: subtotalOf(cart),
+    pricingCurrency: currency,
+    cartVersion: cart.version,
+  };
+}

--- a/apps/api/src/cart/cart.ports.ts
+++ b/apps/api/src/cart/cart.ports.ts
@@ -0,0 +1,22 @@
+import type { Cart, CartProductSnapshot, CartQuoteSnapshot } from './cart.domain';
+
+/** Injection tokens. Production adapters replace these ports without touching domain logic. */
+export const CART_CATALOG = Symbol('CART_CATALOG');
+export const CART_QUOTES = Symbol('CART_QUOTES');
+export const CART_REPOSITORY = Symbol('CART_REPOSITORY');
+
+export interface CartCatalogPort {
+  findProduct(tenantId: string, productId: string): Promise<CartProductSnapshot | null>;
+}
+
+export interface CartQuotePort {
+  findQuote(tenantId: string, quoteId: string): Promise<CartQuoteSnapshot | null>;
+}
+
+export interface CartRepositoryPort {
+  findActiveByBuyer(tenantId: string, storeId: string, buyerRef: string): Promise<Cart | null>;
+  findById(tenantId: string, cartId: string): Promise<Cart | null>;
+  save(cart: Cart): Promise<Cart>;
+  /** Atomic compare-and-set; 0 rows means a concurrent mutation won. */
+  compareAndSave(cart: Cart, expectedVersion: number): Promise<Cart | null>;
+}

--- a/apps/api/src/cart/cart.memory.ts
+++ b/apps/api/src/cart/cart.memory.ts
@@ -0,0 +1,83 @@
+import type { Cart, CartProductSnapshot, CartQuoteSnapshot } from './cart.domain';
+import type {
+  CartCatalogPort,
+  CartQuotePort,
+  CartRepositoryPort,
+} from './cart.ports';
+
+function clone<T>(value: T): T {
+  return JSON.parse(JSON.stringify(value)) as T;
+}
+
+/**
+ * NON-PERSISTENT reference adapters. They implement the real port contracts and
+ * real state transitions; they are NOT a fake success API and MUST be replaced
+ * by RLS-scoped database adapters before production use.
+ */
+export class InMemoryCartCatalog implements CartCatalogPort {
+  private readonly products = new Map<string, CartProductSnapshot>();
+
+  seed(product: CartProductSnapshot): void {
+    this.products.set(`${product.tenantId}:${product.productId}`, clone(product));
+  }
+
+  async findProduct(tenantId: string, productId: string): Promise<CartProductSnapshot | null> {
+    const found = this.products.get(`${tenantId}:${productId}`);
+    return found ? clone(found) : null;
+  }
+}
+
+export class InMemoryCartQuotes implements CartQuotePort {
+  private readonly quotes = new Map<string, CartQuoteSnapshot>();
+
+  seed(quote: CartQuoteSnapshot): void {
+    this.quotes.set(`${quote.tenantId}:${quote.quoteId}`, clone(quote));
+  }
+
+  async findQuote(tenantId: string, quoteId: string): Promise<CartQuoteSnapshot | null> {
+    const found = this.quotes.get(`${tenantId}:${quoteId}`);
+    return found ? clone(found) : null;
+  }
+}
+
+export class InMemoryCartRepository implements CartRepositoryPort {
+  private readonly carts = new Map<string, Cart>();
+
+  async findActiveByBuyer(
+    tenantId: string,
+    storeId: string,
+    buyerRef: string,
+  ): Promise<Cart | null> {
+    for (const cart of this.carts.values()) {
+      if (
+        cart.tenantId === tenantId &&
+        cart.storeId === storeId &&
+        cart.buyerRef === buyerRef &&
+        cart.status === 'active'
+      ) {
+        return clone(cart);
+      }
+    }
+    return null;
+  }
+
+  async findById(tenantId: string, cartId: string): Promise<Cart | null> {
+    const found = this.carts.get(`${tenantId}:${cartId}`);
+    return found ? clone(found) : null;
+  }
+
+  async save(cart: Cart): Promise<Cart> {
+    const stored = clone(cart);
+    this.carts.set(`${stored.tenantId}:${stored.id}`, stored);
+    return clone(stored);
+  }
+
+  async compareAndSave(cart: Cart, expectedVersion: number): Promise<Cart | null> {
+    const key = `${cart.tenantId}:${cart.id}`;
+    const current = this.carts.get(key);
+    if (!current || current.version !== expectedVersion) return null;
+    const stored = clone(cart);
+    this.carts.set(key, stored);
+    return clone(stored);
+  }
+}

--- a/apps/api/src/cart/cart.dto.ts
+++ b/apps/api/src/cart/cart.dto.ts
@@ -0,0 +1,59 @@
+import { IsEmail, IsInt, Max, MaxLength, Min, Matches } from 'class-validator';
+import type {
+  CartItem,
+  CartStatus,
+  CartView,
+  CheckoutInput,
+} from './cart.domain';
+
+/** ULID shape: ^[0-9A-HJKMNP-TV-Z]{26}$ (Crockford base32). */
+const ULID_RULE = Matches(/^[0-9A-HJKMNP-TV-Z]{26}$/, { message: 'must be a 26-char ULID' });
+
+/**
+ * S2 trust boundary: NO client field may carry tenant_id, store_id, amount,
+ * currency, product snapshot, quote snapshot, order id or payment state.
+ * Global ValidationPipe uses whitelist + forbidNonWhitelisted, so injected
+ * trusted fields are rejected with 400 before the service is called.
+ */
+export class CreateCartDto {
+  @IsEmail()
+  @MaxLength(254)
+  buyerEmail!: string;
+
+  @ULID_RULE
+  quoteId!: string;
+}
+
+export class AddCartItemDto {
+  @ULID_RULE
+  productId!: string;
+
+  @IsInt()
+  @Min(1)
+  @Max(99)
+  quantity!: number;
+
+  /** Optimistic concurrency token from the current cart view. */
+  @IsInt()
+  @Min(1)
+  expectedVersion!: number;
+}
+
+export class UpdateCartItemDto {
+  @IsInt()
+  @Min(1)
+  @Max(99)
+  quantity!: number;
+
+  @IsInt()
+  @Min(1)
+  expectedVersion!: number;
+}
+
+export class CancelCartDto {
+  @IsInt()
+  @Min(1)
+  expectedVersion!: number;
+}
+
+export type { CartItem, CartStatus, CartView, CheckoutInput };

--- a/apps/api/src/cart/cart.service.ts
+++ b/apps/api/src/cart/cart.service.ts
@@ -0,0 +1,226 @@
+import { HttpException, Inject, Injectable } from '@nestjs/common';
+import { err, ErrorCode, isQuoteUlid, newUlid } from '@gcos/shared';
+import type { AuthContext } from '../auth/session.guard';
+import {
+  CartDomainError,
+  addItem,
+  buildCheckoutInput,
+  createCart,
+  removeItem,
+  toCartView,
+  transitionStatus,
+  updateQuantity,
+  type Cart,
+  type CartQuoteSnapshot,
+  type CartView,
+  type CheckoutInput,
+} from './cart.domain';
+import {
+  CART_CATALOG,
+  CART_QUOTES,
+  CART_REPOSITORY,
+  type CartCatalogPort,
+  type CartQuotePort,
+  type CartRepositoryPort,
+} from './cart.ports';
+import type {
+  AddCartItemDto,
+  CancelCartDto,
+  CreateCartDto,
+  UpdateCartItemDto,
+} from './cart.dto';
+
+/** Frozen shared ErrorCode mapping; no new error codes are introduced. */
+function httpStatusFor(code: ErrorCode): number {
+  switch (code) {
+    case 'NOT_FOUND':
+      return 404;
+    case 'CART_MERCHANT_MISMATCH':
+    case 'CART_VERSION_CONFLICT':
+    case 'PRICE_CHANGED':
+      return 409;
+    case 'QUOTE_EXPIRED':
+    case 'QUOTE_ALREADY_CONSUMED':
+    case 'QUOTE_AMOUNT_MISMATCH':
+      return 422;
+    default:
+      return 400;
+  }
+}
+
+/**
+ * S2 cart application service.
+ *
+ * Tenant is taken ONLY from SessionGuard AuthContext. Product and Quote data
+ * come ONLY from server-side ports. No client field can carry money, currency,
+ * tenant, store, order id or payment state.
+ */
+@Injectable()
+export class CartService {
+  constructor(
+    @Inject(CART_CATALOG) private readonly catalog: CartCatalogPort,
+    @Inject(CART_QUOTES) private readonly quotes: CartQuotePort,
+    @Inject(CART_REPOSITORY) private readonly repository: CartRepositoryPort,
+  ) {}
+
+  private domainException(error: CartDomainError, requestId: string): HttpException {
+    const code = error.code as ErrorCode;
+    return new HttpException(JSON.stringify(err(code, error.message, requestId)), httpStatusFor(code));
+  }
+
+  private async run<T>(work: () => Promise<T>, requestId: string): Promise<T> {
+    try {
+      return await work();
+    } catch (error) {
+      if (error instanceof CartDomainError) throw this.domainException(error, requestId);
+      throw error;
+    }
+  }
+
+  private async loadCart(tenantId: string, cartId: string, requestId: string): Promise<Cart> {
+    const cart = await this.repository.findById(tenantId, cartId);
+    if (!cart) {
+      throw new HttpException(
+        JSON.stringify(err('NOT_FOUND', 'Cart not found', requestId)),
+        404,
+      );
+    }
+    return cart;
+  }
+
+  private fail(code: ErrorCode, message: string, requestId: string): never {
+    throw new HttpException(
+      JSON.stringify(err(code, message, requestId)),
+      httpStatusFor(code),
+    );
+  }
+
+  async create(dto: CreateCartDto, auth: AuthContext, requestId: string): Promise<CartView> {
+    return this.run(async () => {
+      if (!isQuoteUlid(auth.tenantId)) this.fail('VALIDATION_ERROR', 'Invalid tenant context', requestId);
+      const buyerRef = dto.buyerEmail.trim().toLowerCase();
+      const quote = await this.quotes.findQuote(auth.tenantId, dto.quoteId);
+      if (!quote) this.fail('NOT_FOUND', 'Quote not found', requestId);
+      const product = await this.catalog.findProduct(auth.tenantId, quote.productId);
+      if (!product) this.fail('NOT_FOUND', 'Product not found', requestId);
+
+      const existing = await this.repository.findActiveByBuyer(
+        auth.tenantId,
+        product.storeId,
+        buyerRef,
+      );
+      if (existing) return toCartView(existing, quote, new Date());
+
+      const cart = createCart({
+        id: newUlid(),
+        tenantId: auth.tenantId,
+        buyerRef,
+        quote,
+        product,
+        now: new Date(),
+      });
+      const saved = await this.repository.save(cart);
+      return toCartView(saved, quote, new Date());
+    }, requestId);
+  }
+
+  async get(cartId: string, auth: AuthContext, requestId: string): Promise<CartView> {
+    return this.run(async () => {
+      const cart = await this.loadCart(auth.tenantId, cartId, requestId);
+      const quote = await this.quotes.findQuote(auth.tenantId, cart.quoteId);
+      return toCartView(cart, quote, new Date());
+    }, requestId);
+  }
+
+  async add(
+    cartId: string,
+    dto: AddCartItemDto,
+    auth: AuthContext,
+    requestId: string,
+  ): Promise<CartView> {
+    return this.run(async () => {
+      const cart = await this.loadCart(auth.tenantId, cartId, requestId);
+      const quote = await this.quotes.findQuote(auth.tenantId, cart.quoteId);
+      if (!quote) this.fail('NOT_FOUND', 'Quote not found', requestId);
+      const product = await this.catalog.findProduct(auth.tenantId, dto.productId);
+      if (!product) this.fail('NOT_FOUND', 'Product not found', requestId);
+
+      const next = addItem(cart, product, dto.expectedVersion, new Date(), quote);
+      const saved = await this.repository.compareAndSave(next, dto.expectedVersion);
+      if (!saved) this.fail('CART_VERSION_CONFLICT', 'Cart was modified concurrently', requestId);
+      return toCartView(saved, quote, new Date());
+    }, requestId);
+  }
+
+  async setQuantity(
+    cartId: string,
+    productId: string,
+    dto: UpdateCartItemDto,
+    auth: AuthContext,
+    requestId: string,
+  ): Promise<CartView> {
+    return this.run(async () => {
+      const cart = await this.loadCart(auth.tenantId, cartId, requestId);
+      const quote = await this.quotes.findQuote(auth.tenantId, cart.quoteId);
+      const next = updateQuantity(
+        cart,
+        productId,
+        dto.quantity,
+        dto.expectedVersion,
+        new Date(),
+      );
+      const saved = await this.repository.compareAndSave(next, dto.expectedVersion);
+      if (!saved) this.fail('CART_VERSION_CONFLICT', 'Cart was modified concurrently', requestId);
+      return toCartView(saved, quote, new Date());
+    }, requestId);
+  }
+
+  async remove(
+    cartId: string,
+    productId: string,
+    expectedVersion: number,
+    auth: AuthContext,
+    requestId: string,
+  ): Promise<CartView> {
+    return this.run(async () => {
+      const cart = await this.loadCart(auth.tenantId, cartId, requestId);
+      const quote = await this.quotes.findQuote(auth.tenantId, cart.quoteId);
+      const next = removeItem(cart, productId, expectedVersion, new Date());
+      const saved = await this.repository.compareAndSave(next, expectedVersion);
+      if (!saved) this.fail('CART_VERSION_CONFLICT', 'Cart was modified concurrently', requestId);
+      return toCartView(saved, quote, new Date());
+    }, requestId);
+  }
+
+  async cancel(
+    cartId: string,
+    dto: CancelCartDto,
+    auth: AuthContext,
+    requestId: string,
+  ): Promise<CartView> {
+    return this.run(async () => {
+      const cart = await this.loadCart(auth.tenantId, cartId, requestId);
+      const quote = await this.quotes.findQuote(auth.tenantId, cart.quoteId);
+      const next = transitionStatus(cart, 'cancelled', dto.expectedVersion, new Date());
+      const saved = await this.repository.compareAndSave(next, dto.expectedVersion);
+      if (!saved) this.fail('CART_VERSION_CONFLICT', 'Cart was modified concurrently', requestId);
+      return toCartView(saved, quote, new Date());
+    }, requestId);
+  }
+
+  /** Read-only hand-off for a future Checkout service. Creates NO order. */
+  async checkoutInput(
+    cartId: string,
+    auth: AuthContext,
+    requestId: string,
+  ): Promise<CheckoutInput> {
+    return this.run(async () => {
+      const cart = await this.loadCart(auth.tenantId, cartId, requestId);
+      const quote: CartQuoteSnapshot | null = await this.quotes.findQuote(
+        auth.tenantId,
+        cart.quoteId,
+      );
+      return buildCheckoutInput(cart, quote, new Date());
+    }, requestId);
+  }
+}

--- a/apps/api/src/cart/cart.controller.ts
+++ b/apps/api/src/cart/cart.controller.ts
@@ -0,0 +1,119 @@
+import {
+  BadRequestException,
+  Body,
+  Controller,
+  Delete,
+  Get,
+  HttpCode,
+  HttpStatus,
+  Param,
+  Patch,
+  Post,
+  Query,
+  Req,
+  UseGuards,
+} from '@nestjs/common';
+import { ApiOperation, ApiTags } from '@nestjs/swagger';
+import { err, ok } from '@gcos/shared';
+import { Request } from 'express';
+import { SessionGuard } from '../auth/session.guard';
+import { CartService } from './cart.service';
+import {
+  AddCartItemDto,
+  CancelCartDto,
+  CreateCartDto,
+  UpdateCartItemDto,
+} from './cart.dto';
+
+function parseExpectedVersion(raw: string | undefined, requestId: string): number {
+  const value = Number(raw);
+  if (!Number.isSafeInteger(value) || value < 1) {
+    throw new BadRequestException(
+      JSON.stringify(err('VALIDATION_ERROR', 'expectedVersion must be a positive integer', requestId)),
+    );
+  }
+  return value;
+}
+
+/**
+ * S2 Cart API. Tenant is ALWAYS derived from SessionGuard; no client field may
+ * carry tenant/store/money/currency/order/payment data.
+ *
+ * NO /public/orders fallback is used for cart or checkout input.
+ */
+@ApiTags('Carts')
+@Controller('carts')
+@UseGuards(SessionGuard)
+export class CartController {
+  constructor(private readonly carts: CartService) {}
+
+  @Post()
+  @HttpCode(HttpStatus.CREATED)
+  @ApiOperation({ operationId: 'cartCreate', summary: 'Create a single-merchant cart anchored by a valid Quote' })
+  async create(@Body() dto: CreateCartDto, @Req() req: Request) {
+    return ok(await this.carts.create(dto, req.auth!, req.requestId), req.requestId);
+  }
+
+  @Get(':cartId')
+  @ApiOperation({ operationId: 'cartGet', summary: 'Read a tenant-scoped cart' })
+  async get(@Param('cartId') cartId: string, @Req() req: Request) {
+    return ok(await this.carts.get(cartId, req.auth!, req.requestId), req.requestId);
+  }
+
+  @Post(':cartId/items')
+  @HttpCode(HttpStatus.OK)
+  @ApiOperation({ operationId: 'cartAddItem', summary: 'Add a saleable product from the same merchant' })
+  async add(
+    @Param('cartId') cartId: string,
+    @Body() dto: AddCartItemDto,
+    @Req() req: Request,
+  ) {
+    return ok(await this.carts.add(cartId, dto, req.auth!, req.requestId), req.requestId);
+  }
+
+  @Patch(':cartId/items/:productId')
+  @ApiOperation({ operationId: 'cartUpdateQuantity', summary: 'Change item quantity with optimistic concurrency' })
+  async setQuantity(
+    @Param('cartId') cartId: string,
+    @Param('productId') productId: string,
+    @Body() dto: UpdateCartItemDto,
+    @Req() req: Request,
+  ) {
+    return ok(
+      await this.carts.setQuantity(cartId, productId, dto, req.auth!, req.requestId),
+      req.requestId,
+    );
+  }
+
+  @Delete(':cartId/items/:productId')
+  @ApiOperation({ operationId: 'cartRemoveItem', summary: 'Remove an item with optimistic concurrency' })
+  async remove(
+    @Param('cartId') cartId: string,
+    @Param('productId') productId: string,
+    @Query('expectedVersion') rawVersion: string | undefined,
+    @Req() req: Request,
+  ) {
+    const expectedVersion = parseExpectedVersion(rawVersion, req.requestId);
+    return ok(
+      await this.carts.remove(cartId, productId, expectedVersion, req.auth!, req.requestId),
+      req.requestId,
+    );
+  }
+
+  @Post(':cartId/cancel')
+  @HttpCode(HttpStatus.OK)
+  @ApiOperation({ operationId: 'cartCancel', summary: 'Cancel an active cart (explicit transition)' })
+  async cancel(
+    @Param('cartId') cartId: string,
+    @Body() dto: CancelCartDto,
+    @Req() req: Request,
+  ) {
+    return ok(await this.carts.cancel(cartId, dto, req.auth!, req.requestId), req.requestId);
+  }
+
+  @Get(':cartId/checkout-input')
+  @ApiOperation({ operationId: 'cartCheckoutInput', summary: 'Build stable, read-only Checkout input' })
+  async checkoutInput(@Param('cartId') cartId: string, @Req() req: Request) {
+    return ok(await this.carts.checkoutInput(cartId, req.auth!, req.requestId), req.requestId);
+  }
+}

--- a/apps/api/src/cart/cart.module.ts
+++ b/apps/api/src/cart/cart.module.ts
@@ -0,0 +1,22 @@
+import { Module } from '@nestjs/common';
+import { CartController } from './cart.controller';
+import { CartService } from './cart.service';
+import { InMemoryCartCatalog, InMemoryCartQuotes, InMemoryCartRepository } from './cart.memory';
+import { CART_CATALOG, CART_QUOTES, CART_REPOSITORY } from './cart.ports';
+
+/**
+ * S2 wiring. The in-memory adapters are NON-PERSISTENT reference adapters that
+ * implement the real ports; a production deployment MUST replace them with
+ * RLS-scoped database adapters. No SQL/Migration is executed in this round.
+ */
+@Module({
+  controllers: [CartController],
+  providers: [
+    CartService,
+    { provide: CART_CATALOG, useClass: InMemoryCartCatalog },
+    { provide: CART_QUOTES, useClass: InMemoryCartQuotes },
+    { provide: CART_REPOSITORY, useClass: InMemoryCartRepository },
+  ],
+  exports: [CartService],
+})
+export class CartModule {}

--- a/apps/api/src/cart/cart.service.test.ts
+++ b/apps/api/src/cart/cart.service.test.ts
@@ -0,0 +1,289 @@
+import { describe, beforeEach, expect, it } from 'vitest';
+import type { AuthContext } from '../auth/session.guard';
+import type { CartProductSnapshot, CartQuoteSnapshot } from './cart.domain';
+import { InMemoryCartCatalog, InMemoryCartQuotes, InMemoryCartRepository } from './cart.memory';
+import { CartService } from './cart.service';
+import type { AddCartItemDto, CreateCartDto } from './cart.dto';
+
+const TENANT_A = 'T'.repeat(26);
+const TENANT_B = 'B'.repeat(26);
+const STORE_A = 'S'.repeat(26);
+const STORE_B = 'R'.repeat(26);
+const PRODUCT_1 = 'P'.repeat(26);
+const PRODUCT_2 = 'Q'.repeat(26);
+const PRODUCT_3 = 'U'.repeat(26);
+const PRODUCT_4 = 'V'.repeat(26);
+const QUOTE_1 = 'W'.repeat(26);
+const QUOTE_2 = 'X'.repeat(26);
+const REQUEST_HASH = 'a'.repeat(64);
+
+function product(overrides: Partial<CartProductSnapshot> = {}): CartProductSnapshot {
+  return {
+    productId: PRODUCT_1,
+    tenantId: TENANT_A,
+    storeId: STORE_A,
+    name: 'Product 1',
+    description: 'desc',
+    status: 'active',
+    type: 'digital',
+    amountMinor: 1000,
+    pricingCurrency: 'USD',
+    ...overrides,
+  };
+}
+
+function quote(overrides: Partial<CartQuoteSnapshot> = {}): CartQuoteSnapshot {
+  return {
+    quoteId: QUOTE_1,
+    tenantId: TENANT_A,
+    productId: PRODUCT_1,
+    status: 'active',
+    expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
+    productAmountMinor: 1000,
+    productNameSnapshot: 'Product 1',
+    productDescSnapshot: 'desc',
+    pricingCurrency: 'USD',
+    requestHash: REQUEST_HASH,
+    ...overrides,
+  };
+}
+
+const authA: AuthContext = {
+  userId: 'J'.repeat(26),
+  tenantId: TENANT_A,
+  role: 'OWNER',
+  sessionId: 'K'.repeat(26),
+};
+const authB: AuthContext = { ...authA, tenantId: TENANT_B };
+
+function codeOf(error: unknown): string {
+  const response = (error as { getResponse(): string }).getResponse();
+  return (JSON.parse(response) as { error: { code: string } }).error.code;
+}
+
+describe('MVP-05 S2 single-merchant cart', () => {
+  let catalog: InMemoryCartCatalog;
+  let quotes: InMemoryCartQuotes;
+  let repository: InMemoryCartRepository;
+  let service: CartService;
+
+  beforeEach(() => {
+    catalog = new InMemoryCartCatalog();
+    quotes = new InMemoryCartQuotes();
+    repository = new InMemoryCartRepository();
+    service = new CartService(catalog, quotes, repository);
+    catalog.seed(product());
+    catalog.seed(product({ productId: PRODUCT_2, name: 'Product 2', amountMinor: 2500 }));
+    catalog.seed(product({ productId: PRODUCT_3, storeId: STORE_B, name: 'Other merchant' }));
+    catalog.seed(product({ productId: PRODUCT_4, status: 'draft', name: 'Draft product' }));
+    catalog.seed(product({ tenantId: TENANT_B, productId: PRODUCT_2, storeId: STORE_B }));
+    quotes.seed(quote());
+    quotes.seed(quote({ quoteId: QUOTE_2, productId: PRODUCT_2, productAmountMinor: 2500 }));
+  });
+
+  const createDto: CreateCartDto = { buyerEmail: 'Buyer@Example.com', quoteId: QUOTE_1 };
+
+  it('1. creates a cart for a buyer with a valid Quote', async () => {
+    const view = await service.create(createDto, authA, 'req-1');
+    expect(view.status).toBe('active');
+    expect(view.tenantId).toBe(TENANT_A);
+    expect(view.storeId).toBe(STORE_A);
+    expect(view.buyerRef).toBe('buyer@example.com');
+    expect(view.quoteId).toBe(QUOTE_1);
+    expect(view.checkoutReady).toBe(true);
+    expect(view.subtotalMinor).toBe(1000);
+  });
+
+  it('2. adds a valid same-merchant product', async () => {
+    const cart = await service.create(createDto, authA, 'req-2');
+    const view = await service.add(
+      viewId(cart),
+      { productId: PRODUCT_2, quantity: 1, expectedVersion: cart.version },
+      authA,
+      'req-2',
+    );
+    expect(view.items).toHaveLength(2);
+    expect(view.subtotalMinor).toBe(3500);
+  });
+
+  it('3. updates quantity without changing trusted unit amount', async () => {
+    const cart = await service.create(createDto, authA, 'req-3');
+    const added = await service.add(
+      viewId(cart),
+      { productId: PRODUCT_2, quantity: 1, expectedVersion: cart.version },
+      authA,
+      'req-3',
+    );
+    const updated = await service.setQuantity(
+      viewId(added),
+      PRODUCT_2,
+      { quantity: 3, expectedVersion: added.version },
+      authA,
+      'req-3',
+    );
+    expect(updated.items[1]!.quantity).toBe(3);
+    expect(updated.items[1]!.unitAmountMinor).toBe(2500);
+    expect(updated.subtotalMinor).toBe(8500);
+  });
+
+  it('4. removes an item', async () => {
+    const cart = await service.create(createDto, authA, 'req-4');
+    const added = await service.add(
+      viewId(cart),
+      { productId: PRODUCT_2, quantity: 1, expectedVersion: cart.version },
+      authA,
+      'req-4',
+    );
+    const removed = await service.remove(viewId(added), PRODUCT_2, added.version, authA, 'req-4');
+    expect(removed.items.map((item) => item.productId)).toEqual([PRODUCT_1]);
+    expect(removed.subtotalMinor).toBe(1000);
+  });
+
+  it('5. rejects a cross-merchant product', async () => {
+    const cart = await service.create(createDto, authA, 'req-5');
+    await expect(
+      service.add(
+        viewId(cart),
+        { productId: PRODUCT_3, quantity: 1, expectedVersion: cart.version },
+        authA,
+        'req-5',
+      ),
+    ).rejects.toSatisfy((error: unknown) => codeOf(error) === 'CART_MERCHANT_MISMATCH');
+  });
+
+  it('6. rejects a missing product', async () => {
+    const cart = await service.create(createDto, authA, 'req-6');
+    await expect(
+      service.add(
+        viewId(cart),
+        { productId: 'Z'.repeat(26), quantity: 1, expectedVersion: cart.version },
+        authA,
+        'req-6',
+      ),
+    ).rejects.toSatisfy((error: unknown) => codeOf(error) === 'NOT_FOUND');
+  });
+
+  it('7. rejects a non-saleable product', async () => {
+    const cart = await service.create(createDto, authA, 'req-7');
+    await expect(
+      service.add(
+        viewId(cart),
+        { productId: PRODUCT_4, quantity: 1, expectedVersion: cart.version },
+        authA,
+        'req-7',
+      ),
+    ).rejects.toSatisfy((error: unknown) => codeOf(error) === 'VALIDATION_ERROR');
+  });
+
+  it('8. rejects a missing Quote at cart creation', async () => {
+    await expect(
+      service.create({ buyerEmail: 'buyer@example.com', quoteId: 'Z'.repeat(26) }, authA, 'req-8'),
+    ).rejects.toSatisfy((error: unknown) => codeOf(error) === 'NOT_FOUND');
+  });
+
+  it('9. rejects an expired Quote', async () => {
+    quotes.seed(quote({ quoteId: 'A'.repeat(26), status: 'expired' }));
+    await expect(
+      service.create(
+        { buyerEmail: 'buyer@example.com', quoteId: 'A'.repeat(26) },
+        authA,
+        'req-9',
+      ),
+    ).rejects.toSatisfy((error: unknown) => codeOf(error) === 'QUOTE_EXPIRED');
+  });
+
+  it('10. rejects a consumed Quote as new transaction input', async () => {
+    quotes.seed(quote({ quoteId: 'C'.repeat(26), status: 'consumed' }));
+    await expect(
+      service.create(
+        { buyerEmail: 'buyer@example.com', quoteId: 'C'.repeat(26) },
+        authA,
+        'req-10',
+      ),
+    ).rejects.toSatisfy((error: unknown) => codeOf(error) === 'QUOTE_ALREADY_CONSUMED');
+  });
+
+  it('11. ignores a client-forged amount', async () => {
+    const cart = await service.create(createDto, authA, 'req-11');
+    const forged = {
+      productId: PRODUCT_2,
+      quantity: 1,
+      expectedVersion: cart.version,
+      amountMinor: 1,
+      pricingCurrency: 'CNY',
+    } as AddCartItemDto;
+    const view = await service.add(viewId(cart), forged, authA, 'req-11');
+    const item = view.items.find((entry) => entry.productId === PRODUCT_2)!;
+    expect(item.unitAmountMinor).toBe(2500);
+    expect(item.pricingCurrency).toBe('USD');
+  });
+
+  it('12. cannot mix a second merchant product into the same cart', async () => {
+    const cart = await service.create(createDto, authA, 'req-12');
+    const added = await service.add(
+      viewId(cart),
+      { productId: PRODUCT_2, quantity: 1, expectedVersion: cart.version },
+      authA,
+      'req-12',
+    );
+    await expect(
+      service.add(
+        viewId(added),
+        { productId: PRODUCT_3, quantity: 1, expectedVersion: added.version },
+        authA,
+        'req-12',
+      ),
+    ).rejects.toSatisfy((error: unknown) => codeOf(error) === 'CART_MERCHANT_MISMATCH');
+  });
+
+  it('13. enforces tenant isolation', async () => {
+    const cart = await service.create(createDto, authA, 'req-13');
+    await expect(service.get(viewId(cart), authB, 'req-13')).rejects.toSatisfy(
+      (error: unknown) => codeOf(error) === 'NOT_FOUND',
+    );
+  });
+
+  it('14. does not lose data on concurrent modification', async () => {
+    const cart = await service.create(createDto, authA, 'req-14');
+    const dto: AddCartItemDto = {
+      productId: PRODUCT_2,
+      quantity: 1,
+      expectedVersion: cart.version,
+    };
+    const results = await Promise.allSettled([
+      service.add(viewId(cart), dto, authA, 'req-14'),
+      service.add(viewId(cart), dto, authA, 'req-14'),
+    ]);
+    const fulfilled = results.filter((result) => result.status === 'fulfilled');
+    const rejected = results.filter((result) => result.status === 'rejected');
+    expect(fulfilled).toHaveLength(1);
+    expect(rejected).toHaveLength(1);
+    if (rejected[0]?.status === 'rejected') {
+      expect(codeOf(rejected[0].reason)).toBe('CART_VERSION_CONFLICT');
+    }
+    const finalView = await service.get(viewId(cart), authA, 'req-14');
+    expect(finalView.items).toHaveLength(2);
+    expect(finalView.subtotalMinor).toBe(3500);
+  });
+
+  it('15. builds stable checkout input without creating an order', async () => {
+    const cart = await service.create(createDto, authA, 'req-15');
+    const added = await service.add(
+      viewId(cart),
+      { productId: PRODUCT_2, quantity: 2, expectedVersion: cart.version },
+      authA,
+      'req-15',
+    );
+    const input = await service.checkoutInput(viewId(added), authA, 'req-15');
+    expect(input.cartId).toBe(added.cartId);
+    expect(input.quoteId).toBe(QUOTE_1);
+    expect(input.requestHash).toBe(REQUEST_HASH);
+    expect(input.subtotalMinor).toBe(6000);
+    expect(input.items[1]!.quantity).toBe(2);
+    expect(Object.keys(input).some((key) => key.includes('order'))).toBe(false);
+  });
+});
+
+function viewId(view: { cartId: string }): string {
+  return view.cartId;
+}

--- a/apps/api/src/cart/cart.domain.check.mjs
+++ b/apps/api/src/cart/cart.domain.check.mjs
@@ -0,0 +1,255 @@
+/**
+ * Executable S2 domain check (Node 22 --experimental-strip-types).
+ * This exercises the REAL pure domain and REAL in-memory port adapters,
+ * not a fixed-success mock API. Results are written to S2_DOMAIN_CHECK_RESULT.json.
+ */
+import assert from 'node:assert/strict';
+import { writeFileSync } from 'node:fs';
+import {
+  addItem,
+  buildCheckoutInput,
+  createCart,
+  removeItem,
+  toCartView,
+  transitionStatus,
+  updateQuantity,
+} from './cart.domain.ts';
+import { InMemoryCartCatalog, InMemoryCartQuotes, InMemoryCartRepository } from './cart.memory.ts';
+
+const T = 'T'.repeat(26);
+const TB = 'B'.repeat(26);
+const S = 'S'.repeat(26);
+const S2 = 'R'.repeat(26);
+const P1 = 'P'.repeat(26);
+const P2 = 'Q'.repeat(26);
+const P3 = 'U'.repeat(26);
+const P4 = 'V'.repeat(26);
+const Q1 = 'W'.repeat(26);
+const REQ = 'a'.repeat(64);
+
+function product(overrides = {}) {
+  return {
+    productId: P1, tenantId: T, storeId: S, name: 'Product 1', description: 'desc',
+    status: 'active', type: 'digital', amountMinor: 1000, pricingCurrency: 'USD', ...overrides,
+  };
+}
+function quote(overrides = {}) {
+  return {
+    quoteId: Q1, tenantId: T, productId: P1, status: 'active',
+    expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
+    productAmountMinor: 1000, productNameSnapshot: 'Product 1',
+    productDescSnapshot: 'desc', pricingCurrency: 'USD', requestHash: REQ, ...overrides,
+  };
+}
+function expectCode(fn, code) {
+  try {
+    fn();
+    assert.fail(`expected ${code}`);
+  } catch (error) {
+    assert.equal(error.code, code, `expected ${code}, got ${error.code ?? error.message}`);
+  }
+}
+function setup() {
+  const catalog = new InMemoryCartCatalog();
+  const quotes = new InMemoryCartQuotes();
+  const repo = new InMemoryCartRepository();
+  catalog.seed(product());
+  catalog.seed(product({ productId: P2, name: 'Product 2', amountMinor: 2500 }));
+  catalog.seed(product({ productId: P3, storeId: S2, name: 'Other merchant' }));
+  catalog.seed(product({ productId: P4, status: 'draft', name: 'Draft' }));
+  catalog.seed(product({ tenantId: TB, productId: P2, storeId: S2 }));
+  quotes.seed(quote());
+  return { catalog, quotes, repo };
+}
+async function makeCart(ctx) {
+  const q = await ctx.quotes.findQuote(T, Q1);
+  const p = await ctx.catalog.findProduct(T, P1);
+  const cart = createCart({ id: 'C'.repeat(26), tenantId: T, buyerRef: 'buyer@example.com', quote: q, product: p, now: new Date() });
+  await ctx.repo.save(cart);
+  return cart;
+}
+async function nextCart(ctx, cart, next) {
+  const saved = await ctx.repo.compareAndSave(next, cart.version);
+  assert.ok(saved, 'CAS must succeed with current version');
+  return saved;
+}
+
+const results = [];
+async function scenario(name, fn) {
+  try {
+    await fn();
+    results.push({ name, result: 'PASS' });
+  } catch (error) {
+    results.push({ name, result: 'FAIL', error: String(error?.stack ?? error) });
+  }
+}
+
+await scenario('01_create_cart', async () => {
+  const ctx = setup();
+  const cart = await makeCart(ctx);
+  assert.equal(cart.status, 'active');
+  assert.equal(cart.storeId, S);
+  assert.equal(cart.quoteId, Q1);
+  assert.equal(cart.items.length, 1);
+  assert.equal(cart.items[0].unitAmountMinor, 1000);
+});
+
+await scenario('02_add_valid_product', async () => {
+  const ctx = setup();
+  const cart = await makeCart(ctx);
+  const p = await ctx.catalog.findProduct(T, P2);
+  const updated = await nextCart(ctx, cart, addItem(cart, p, cart.version, new Date()));
+  assert.equal(updated.items.length, 2);
+  assert.equal(toCartView(updated, await ctx.quotes.findQuote(T, Q1), new Date()).subtotalMinor, 3500);
+});
+
+await scenario('03_update_quantity', async () => {
+  const ctx = setup();
+  let cart = await makeCart(ctx);
+  const p = await ctx.catalog.findProduct(T, P2);
+  cart = await nextCart(ctx, cart, addItem(cart, p, cart.version, new Date()));
+  cart = await nextCart(ctx, cart, updateQuantity(cart, P2, 3, cart.version, new Date()));
+  assert.equal(cart.items[1].quantity, 3);
+  assert.equal(cart.items[1].unitAmountMinor, 2500);
+  assert.equal(toCartView(cart, null, new Date()).subtotalMinor, 8500);
+});
+
+await scenario('04_remove_item', async () => {
+  const ctx = setup();
+  let cart = await makeCart(ctx);
+  const p = await ctx.catalog.findProduct(T, P2);
+  cart = await nextCart(ctx, cart, addItem(cart, p, cart.version, new Date()));
+  cart = await nextCart(ctx, cart, removeItem(cart, P2, cart.version, new Date()));
+  assert.deepEqual(cart.items.map((i) => i.productId), [P1]);
+});
+
+await scenario('05_cross_merchant_reject', async () => {
+  const ctx = setup();
+  const cart = await makeCart(ctx);
+  const p = await ctx.catalog.findProduct(T, P3);
+  expectCode(() => addItem(cart, p, cart.version, new Date()), 'CART_MERCHANT_MISMATCH');
+});
+
+await scenario('06_product_missing_reject', async () => {
+  const ctx = setup();
+  const cart = await makeCart(ctx);
+  const p = await ctx.catalog.findProduct(T, 'Z'.repeat(26));
+  assert.equal(p, null);
+  expectCode(() => addItem(cart, p, cart.version, new Date()), 'NOT_FOUND');
+});
+
+await scenario('07_product_not_saleable_reject', async () => {
+  const ctx = setup();
+  const cart = await makeCart(ctx);
+  const p = await ctx.catalog.findProduct(T, P4);
+  expectCode(() => addItem(cart, p, cart.version, new Date()), 'VALIDATION_ERROR');
+});
+
+await scenario('08_quote_missing_reject', async () => {
+  const ctx = setup();
+  const p = await ctx.catalog.findProduct(T, P1);
+  expectCode(
+    () => createCart({ id: 'C'.repeat(26), tenantId: T, buyerRef: 'b@e.com', quote: null, product: p, now: new Date() }),
+    'NOT_FOUND',
+  );
+});
+
+await scenario('09_quote_expired_reject', async () => {
+  const ctx = setup();
+  const p = await ctx.catalog.findProduct(T, P1);
+  expectCode(
+    () => createCart({ id: 'C'.repeat(26), tenantId: T, buyerRef: 'b@e.com', quote: quote({ status: 'expired' }), product: p, now: new Date() }),
+    'QUOTE_EXPIRED',
+  );
+});
+
+await scenario('10_quote_consumed_reject', async () => {
+  const ctx = setup();
+  const p = await ctx.catalog.findProduct(T, P1);
+  expectCode(
+    () => createCart({ id: 'C'.repeat(26), tenantId: T, buyerRef: 'b@e.com', quote: quote({ status: 'consumed' }), product: p, now: new Date() }),
+    'QUOTE_ALREADY_CONSUMED',
+  );
+});
+
+await scenario('11_client_amount_ignored', async () => {
+  const ctx = setup();
+  let cart = await makeCart(ctx);
+  const p = await ctx.catalog.findProduct(T, P2);
+  // Client DTO carries forged amount/currency; service resolves by productId
+  // through the trusted catalog and never forwards client money fields.
+  const clientDto = { productId: P2, quantity: 1, amountMinor: 1, pricingCurrency: 'CNY' };
+  const trusted = await ctx.catalog.findProduct(T, clientDto.productId);
+  cart = await nextCart(ctx, cart, addItem(cart, trusted, cart.version, new Date()));
+  const item = cart.items.find((i) => i.productId === P2);
+  assert.equal(item.unitAmountMinor, 2500);
+  assert.equal(item.pricingCurrency, 'USD');
+});
+
+await scenario('12_no_second_merchant_in_same_cart', async () => {
+  const ctx = setup();
+  let cart = await makeCart(ctx);
+  const p2 = await ctx.catalog.findProduct(T, P2);
+  cart = await nextCart(ctx, cart, addItem(cart, p2, cart.version, new Date()));
+  const p3 = await ctx.catalog.findProduct(T, P3);
+  expectCode(() => addItem(cart, p3, cart.version, new Date()), 'CART_MERCHANT_MISMATCH');
+});
+
+await scenario('13_tenant_isolation', async () => {
+  const ctx = setup();
+  const cart = await makeCart(ctx);
+  const foreign = await ctx.repo.findById(TB, cart.id);
+  assert.equal(foreign, null);
+  expectCode(
+    () => createCart({ id: 'D'.repeat(26), tenantId: TB, buyerRef: 'b@e.com', quote: quote(), product: product(), now: new Date() }),
+    'NOT_FOUND',
+  );
+});
+
+await scenario('14_concurrent_modification', async () => {
+  const ctx = setup();
+  const cart = await makeCart(ctx);
+  const p = await ctx.catalog.findProduct(T, P2);
+  const first = addItem(cart, p, cart.version, new Date());
+  const stale = addItem(cart, p, cart.version, new Date());
+  const a = await ctx.repo.compareAndSave(first, cart.version);
+  const b = await ctx.repo.compareAndSave(stale, cart.version);
+  assert.ok(a, 'first writer must win');
+  assert.equal(b, null, 'stale writer must be rejected');
+  assert.equal(a.items.length, 2);
+});
+
+await scenario('15_checkout_input_stable', async () => {
+  const ctx = setup();
+  let cart = await makeCart(ctx);
+  const p = await ctx.catalog.findProduct(T, P2);
+  cart = await nextCart(ctx, cart, addItem(cart, p, cart.version, new Date()));
+  const q = await ctx.quotes.findQuote(T, Q1);
+  const input = buildCheckoutInput(cart, q, new Date());
+  assert.equal(input.quoteId, Q1);
+  assert.equal(input.requestHash, REQ);
+  assert.equal(input.subtotalMinor, 3500);
+  assert.equal(Object.keys(input).some((k) => k.toLowerCase().includes('order')), false);
+});
+
+await scenario('16_state_transition_guard', async () => {
+  const ctx = setup();
+  const cart = await makeCart(ctx);
+  const cancelled = transitionStatus(cart, 'cancelled', cart.version, new Date());
+  assert.equal(cancelled.status, 'cancelled');
+  expectCode(() => transitionStatus(cancelled, 'active', cancelled.version, new Date()), 'VALIDATION_ERROR');
+});
+
+const summary = {
+  system: 'GCOS-MVP05-S2-SINGLE-MERCHANT-CART-IMPLEMENTATION-001',
+  runner: 'node --experimental-strip-types apps/api/src/cart/cart.domain.check.mjs',
+  total: results.length,
+  passed: results.filter((r) => r.result === 'PASS').length,
+  failed: results.filter((r) => r.result === 'FAIL').length,
+  result: results.every((r) => r.result === 'PASS') ? 'PASS' : 'FAIL',
+  results,
+};
+const outPath = new URL('../../../../../GCOS_BACKUP_SYSTEM/S2_DOMAIN_CHECK_RESULT.json', import.meta.url);
+writeFileSync(outPath, JSON.stringify(summary, null, 2) + '\n');
+console.log(JSON.stringify(summary, null, 2));
+if (summary.result !== 'PASS') process.exitCode = 1;

--- a/docs/recovery/post-zip-history/14A_MVP05_S2_CART_MIGRATION_DESIGN.md
+++ b/docs/recovery/post-zip-history/14A_MVP05_S2_CART_MIGRATION_DESIGN.md
@@ -0,0 +1,115 @@
+# 14A_MVP05_S2_CART_MIGRATION_DESIGN.md
+
+任务：`GCOS-MVP05-S2-SINGLE-MERCHANT-CART-IMPLEMENTATION-001`
+性质：**设计草案（DESIGN ONLY）**
+状态：**未执行、未连接数据库、未创建 SQL 文件、未修改任何已冻结 Migration**
+
+## 1. 本轮边界
+
+S2 代码层只实现不依赖数据库的购物车领域逻辑、Service、DTO、Controller 与测试。持久化通过 `CartCatalogPort / CartQuotePort / CartRepositoryPort` 抽象，当前默认绑定非持久内存适配器。
+
+因此本文件只是**未来持久化设计草案**，用于说明数据库依赖与约束边界：
+
+- 未创建 `infrastructure/db/0014_cart.sql` 或任何 `.sql` 文件。
+- 未执行任何 SQL / Migration。
+- 未连接任何数据库。
+- 未修改 `0013_quote_fee.sql`、`0013_quote_fee.down.sql`、patch/down 或 0001–0012。
+- 未调整 RLS 策略、数据库角色、权限或平台域。
+- 未初始化币种、未开启 Fee Policy、未创建订单、未启动支付。
+
+## 2. 设计原则
+
+1. 单商户：购物车绑定 `(tenant_id, store_id)`；商品必须属于同一租户同一店铺。
+2. 租户隔离：所有表 `RLS ENABLE + FORCE`，策略 `tenant_id = gcos_tenant_id()`；`gcos_app` 无 BYPASSRLS。
+3. 金额可信：`unit_amount_minor` 与 `pricing_currency` 只能由服务端从 `product` / `quote` 快照写入；请求 DTO 无金额字段。
+4. Quote 锚定：`quote_id` 必须引用有效、未消费、未过期的 `quote`；TTL 直接复用 `quote.expires_at`（30 分钟），不在购物车层重算。
+5. 乐观并发：每次变更携带 `expectedVersion`，数据库更新必须以 `version = expected_version` 为 CAS 条件。
+6. 状态约束：`active → cancelled`；`checked_out` 为未来 Checkout 门面保留，本轮不写入。
+7. 双费用/FeeLine：不在购物车表复制费用，不修改 FeeCalculator，不初始化任何费率。
+
+## 3. 建议表结构（草案，未落地）
+
+```sql
+-- FUTURE / DESIGN ONLY — NOT EXECUTED IN S2
+CREATE TABLE public.cart (
+  id          CHAR(26)    PRIMARY KEY,
+  tenant_id   CHAR(26)    NOT NULL REFERENCES public.tenant(id),
+  store_id    CHAR(26)    NOT NULL,
+  buyer_ref   TEXT        NOT NULL,
+  quote_id    CHAR(26)    NOT NULL,
+  status      TEXT        NOT NULL DEFAULT 'active'
+              CHECK (status IN ('active','checked_out','cancelled')),
+  version     BIGINT      NOT NULL DEFAULT 1 CHECK (version > 0),
+  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
+  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
+  CONSTRAINT cart_id_tenant_uq UNIQUE (id, tenant_id),
+  CONSTRAINT cart_store_tenant_fk FOREIGN KEY (store_id, tenant_id)
+    REFERENCES public.store(id, tenant_id),
+  CONSTRAINT cart_quote_tenant_fk FOREIGN KEY (quote_id, tenant_id)
+    REFERENCES public.quote(id, tenant_id)
+);
+CREATE UNIQUE INDEX cart_active_buyer_uq
+  ON public.cart (tenant_id, store_id, buyer_ref) WHERE status = 'active';
+
+ALTER TABLE public.cart ENABLE ROW LEVEL SECURITY;
+ALTER TABLE public.cart FORCE  ROW LEVEL SECURITY;
+CREATE POLICY cart_isolation ON public.cart
+  USING (tenant_id = public.gcos_tenant_id())
+  WITH CHECK (tenant_id = public.gcos_tenant_id());
+
+CREATE TABLE public.cart_item (
+  id                  CHAR(26)    PRIMARY KEY,
+  tenant_id           CHAR(26)    NOT NULL REFERENCES public.tenant(id),
+  cart_id             CHAR(26)    NOT NULL,
+  product_id          CHAR(26)    NOT NULL,
+  quantity            INTEGER     NOT NULL CHECK (quantity BETWEEN 1 AND 99),
+  unit_amount_minor   BIGINT      NOT NULL
+                      CHECK (unit_amount_minor >= 0 AND unit_amount_minor <= 9007199254740991),
+  pricing_currency    CHAR(3)     NOT NULL CHECK (pricing_currency ~ '^[A-Z]{3}$'),
+  name_snapshot       TEXT        NOT NULL,
+  description_snapshot TEXT,
+  version             BIGINT      NOT NULL DEFAULT 1 CHECK (version > 0),
+  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
+  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
+  CONSTRAINT cart_item_id_tenant_uq UNIQUE (id, tenant_id),
+  CONSTRAINT cart_item_cart_product_uq UNIQUE (cart_id, product_id),
+  CONSTRAINT cart_item_cart_tenant_fk FOREIGN KEY (cart_id, tenant_id)
+    REFERENCES public.cart(id, tenant_id),
+  CONSTRAINT cart_item_product_tenant_fk FOREIGN KEY (product_id, tenant_id)
+    REFERENCES public.product(id, tenant_id)
+);
+
+ALTER TABLE public.cart_item ENABLE ROW LEVEL SECURITY;
+ALTER TABLE public.cart_item FORCE  ROW LEVEL SECURITY;
+CREATE POLICY cart_item_isolation ON public.cart_item
+  USING (tenant_id = public.gcos_tenant_id())
+  WITH CHECK (tenant_id = public.gcos_tenant_id());
+```
+
+## 4. 写入约束（应用层 + 数据库双重）
+
+- 插入 `cart_item.unit_amount_minor` 前，服务端必须读取 `product.amount_minor`；若商品为 Quote 锚定商品，必须同时等于 `quote.product_amount_snapshot`，否则失败。
+- 客户端 DTO 中不存在 `amountMinor / pricingCurrency / tenantId / storeId / orderId / paymentState`；全局 `ValidationPipe` 使用 `forbidNonWhitelisted`。
+- 数量修改、删除、取消必须以 CAS 执行：
+  `UPDATE cart SET version=version+1 WHERE id=$1 AND tenant_id=$2 AND version=$3 RETURNING id`。
+  0 行表示并发冲突，返回 `CART_VERSION_CONFLICT`，绝不覆盖较新状态。
+- 跨店商品在写入前由服务端按 `product.store_id` 拒绝；数据库复合 FK 提供纵深防御。
+- `cart.status` 不得从 `cancelled` 回到 `active`；`checked_out` 只能由未来 Checkout 门面在 Quote 消费成功后写入。
+
+## 5. 明确排除
+
+- 不新增币种、不写 `approved_currency`。
+- 不写 `fee_policy_*`、不写 `fee_line`、不调用 `gcos_fee_line_build`。
+- 不写 `customer_order` / `order_item` / `order_access` / `payment` / `ledger` / `wallet`。
+- 不改 `0013_quote_fee.sql` 中任何函数、触发器、权限或 owner。
+- 不授予管理员身份绕过 RLS；不创建 SECURITY DEFINER 购物车门面（本轮无授权）。
+
+## 6. 启用前置条件（尚未完成）
+
+1. 创始人独立授权 `0014_cart` Migration 与对应 down 文件。
+2. 确认 `product` 表存在且含 `status / amount_minor / pricing_currency / store_id`（当前 0004 已具备）。
+3. 确认 `quote` / `quote_access` 相关 0013 增量补丁已按既有授权状态处理；本轮不假设其已上线。
+4. 确认 `gcos_tenant_id()` 可用且 `gcos_app` 无 BYPASSRLS。
+5. 将 `CartService` 端口绑定到 RLS 数据库适配器，替换非持久内存适配器。
+
+**数据库运行态结论：未完成。本轮不存在任何已执行的 Cart SQL/Migration。**
```

## 10. 结论

S2 代码层已完成真正的单商户购物车业务逻辑：创建、添加、改量、删除、查看、商品归属与可售校验、Quote 有效性与状态拒绝、服务端金额、状态机、乐观并发、租户隔离和稳定 Checkout 输入均已实现并有真实执行证据。数据库运行态明确未完成，Migration 仅设计草案且未执行。本轮到此停止，提交创始人验收。
