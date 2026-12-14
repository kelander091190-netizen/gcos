# 15B — MVP-05 S2 PostgreSQL Repository 实施方案 + 字段映射 + 测试计划

- 任务：`GCOS-MVP05-S2-PERSISTENCE-AND-QUOTE-INTEGRITY-001`
- 性质：**实施方案（DESIGN ONLY）**
- 状态：**未创建适配器源码、未执行 SQL、未连接数据库、未切换 CartModule 绑定**
- 前置：`15A_MVP05_S2_CART_MIGRATION_FINAL_DESIGN.md`、`cart.ports.ts`、`cart.memory.ts`

---

## 0. 边界声明

本文件是替换内存适配器前的实施蓝图，供创始人授权前审阅：

- 未新增 `PostgresCartRepository` / `PostgresCartCatalog` / `PostgresCartQuotes` 类文件。
- 未修改 `CartModule` 绑定（`cart.module.ts` 仍指向 `InMemory*`）。
- 未修改任何 `cart.*.ts` 业务源码、Quote 源码、SQL、Migration、冻结文件。
- **当前内存适配器仍是唯一实现，不是生产持久化实现。**

## 1. 复用现有机制（不另起炉灶）

| 能力 | 复用对象 |
|---|---|
| DB 连接 | `DATABASE_POOL`（`apps/api/src/db/database.module.ts`） |
| 事务 + 租户上下文 | `withTenant(pool, {tenantId,userId}, fn)` — `BEGIN`/`set_config(...,true)`/`COMMIT`/`ROLLBACK` |
| 租户判定 | `public.gcos_tenant_id()`（0001）；RLS `ENABLE+FORCE` |
| 租户来源 | `SessionGuard.AuthContext.tenantId`（服务端派生，非客户端） |
| 金额安全 | `@gcos/shared`: `toBigIntAmount` / `amountToString` / `assertCurrencyApproved` |
| Quote 门面 | `gcos_quote_access_lookup` / `gcos_quote_order_finalize`（0013，未改） |
| 端口契约 | `CartCatalogPort` / `CartQuotePort` / `CartRepositoryPort`（`cart.ports.ts`） |

## 2. 目标类结构与端口映射

```
CartModule（授权后切换）
  CART_CATALOG     -> PostgresCartCatalog      (implements CartCatalogPort)
  CART_QUOTES      -> PostgresCartQuotes       (implements CartQuotePort)
  CART_REPOSITORY  -> PostgresCartRepository   (implements CartRepositoryPort)
```

- `CartService` 代码无需改动（依赖的是端口符号，非具体类）。
- 内存适配器保留，仅用于测试与本地演示；不得作为生产绑定。

## 3. 各端口 SQL 草案（不执行）

> 所有 SQL 均在 `withTenant` 事务内执行；`$tenant = public.gcos_tenant_id()`；金额用字符串绑定并由 `BigInt()` 转换。

### 3.1 `PostgresCartCatalog.findProduct`

```sql
SELECT id, tenant_id, store_id, name, description, status, type,
       amount_minor, pricing_currency
  FROM public.product
 WHERE id = $1 AND tenant_id = public.gcos_tenant_id() AND deleted_at IS NULL;
```

> 注意：`0004_product.sql` 的 `product` 表**无 `deleted_at` 列**（软删除用 `status/archived_at`）。S1-B `quote.service.ts:150` 的 `deleted_at IS NULL` 是历史遗留；本 Plan 按当前 schema 修正为 `status = 'active'`，并在 port 内由 `assertProductSaleable` 复核。落地前需创始人确认该差异的处理口径（见 15 主报告 U-06）。

### 3.2 `PostgresCartQuotes.findQuote`

```sql
SELECT id, tenant_id, product_id, status, expires_at,
       product_amount_snapshot, product_name_snapshot,
       product_desc_snapshot, product_currency_snapshot AS pricing_currency,
       request_hash
  FROM public.quote
 WHERE id = $1 AND tenant_id = public.gcos_tenant_id();
```

- 返回 `CartQuoteSnapshot`：`productAmountMinor` 由 `product_amount_snapshot` 字符串经 `toBigIntAmount` → 安全 number（校验 `<= MAX_SAFE_INTEGER`，越界 fail-closed）。
- **凭证缺口**：本方法只查 `quote` 快照，不查 `quote_access`；`revoked_at / credential_expires_at` 不在 `CartQuoteSnapshot` 中。如何接入凭证见 §5 与 15 主报告 Q-01/Q-02，需创始人决策，本轮不改。

### 3.3 `PostgresCartRepository`

| 方法 | SQL 草案 | 事务/语义 |
|---|---|---|
| `findById` | `SELECT ... FROM cart WHERE id=$1 AND tenant_id=gcos_tenant_id()` + 子查询取 `cart_item`（按 tenant+cart_id） | 只读 |
| `findActiveByBuyer` | `SELECT ... FROM cart WHERE tenant_id=gcos_tenant_id() AND store_id=$2 AND buyer_ref=$3 AND status='active' LIMIT 1` | 只读；幂等键不含 quote_id |
| `save` | `INSERT INTO cart(...)` + `INSERT INTO cart_item(...)` | 单事务；unique violation → 幂等/冲突处理 |
| `compareAndSave` | `BEGIN` → `SELECT ... FOR UPDATE` cart → `UPDATE cart SET version=version+1 WHERE version=$expected` → item 增删改 → `COMMIT`；0 行 → 返回 null | 单事务 CAS；`withTenant` 自动 ROLLBACK |

- 组装 `Cart`：`version/quantity` 为 number，金额字段经安全转换成 number（上界校验）。
- 拆分 `cart_item`：`item.id` 由服务端 `newUlid()` 生成，不由客户端提供。

## 4. API ↔ 数据库字段映射

### 4.1 Cart 头

| API / 领域字段（`Cart` / `CartView`） | DB 列（`public.cart`） | 转换 |
|---|---|---|
| `id` / `cartId` | `id` CHAR(26) | ULID 直传 |
| `tenantId` | `tenant_id` CHAR(26) | 服务端 `gcos_tenant_id()`；不来自 DTO |
| `storeId` | `store_id` CHAR(26) | 来自 product 快照；复合 FK |
| `buyerRef` | `buyer_ref` TEXT | `buyerEmail.trim().toLowerCase()` |
| `quoteId` | `quote_id` CHAR(26) | ULID；复合 FK |
| `status` | `status` TEXT | 枚举 CHECK |
| `version` | `version` BIGINT | number ↔ string(BigInt) |
| `createdAt` / `updatedAt` | `created_at` / `updated_at` TIMESTAMPTZ | `toISOString()` ↔ Date |

### 4.2 Cart Item

| API / 领域字段（`CartItem`） | DB 列（`public.cart_item`） | 转换 |
|---|---|---|
| （领域无 id，持久化新增） | `id` CHAR(26) | 服务端生成 `newUlid()` |
| `tenantId` | `tenant_id` | RLS + 复合 FK |
| （由 cart 头提供） | `cart_id` | 复合 FK |
| `productId` | `product_id` | 复合 FK |
| `storeId` | `store_id` | 复合 FK（15A 新增） |
| `quantity` | `quantity` INTEGER | 1–99 CHECK |
| `unitAmountMinor` | `unit_amount_minor` BIGINT | `BigInt ↔ number`，上界 `9007199254740991` |
| `pricingCurrency` | `pricing_currency` CHAR(3) | `^[A-Z]{3}$` |
| `name` | `name_snapshot` TEXT | 服务端快照 |
| `description` | `description_snapshot` TEXT | 服务端快照 |
| `version` | `version` BIGINT | number ↔ string |
| `addedAt` / `updatedAt` | `created_at` / `updated_at` | ISO ↔ Date |

### 4.3 Checkout 输入（只读 hand-off）

`buildCheckoutInput`（`cart.domain.ts:425-451`）产出 `cartId/tenantId/storeId/buyerRef/quoteId/requestHash/items[]/subtotalMinor/pricingCurrency/cartVersion`，全部来自 cart + quote 快照；`requestHash` 映射 `quote.request_hash`。**本阶段不写订单表、不调用 finalize**；Checkout 消费是后续独立授权阶段。

## 5. Quote 凭证接入方案（需创始人决策，本轮不改）

### 5.1 现状问题

- `POST /carts` DTO 只有 `buyerEmail + quoteId`（`cart.dto.ts:18-25`），**无 accessToken / 凭证字段**。
- `CartQuotePort.findQuote` 只按 tenant+quoteId 读快照，不校验访问凭证（`cart.ports.ts:12-14`、`cart.memory.ts:30-41`）。
- 因此：只要知道（可猜测/枚举）某个同租户 Quote 的 ULID，就能建 cart —— 违背"不允许仅凭可猜测的 Quote ID 绕过访问凭证"（任务 §2.3）。

### 5.2 两个候选方案

- **方案 Q-A（推荐，不改冻结 SQL）**：把 Quote 凭证校验前移到 Checkout 消费阶段（`gcos_quote_order_finalize` 已内建 `gcos_quote_access_lookup(...,'CONSUME')`，校验 token/revocation/credential-expiry/tenant，见 0013 `:634-644`）。Cart 阶段只保证"Quote 处于 active/未过期/未消费"的**快照级**校验，并明确文档化"Cart 不是凭证门禁"。优点：不触碰 S1-B 冻结决策；缺点：建 cart 时不能识别已撤销凭证。
- **方案 Q-B（需新增intent/门面，改动冻结设计）**：新增 `CART_ANCHOR` intent 或新门面，在建 cart 时凭明文 token 调 `gcos_quote_access_lookup` 校验。这会修改 0013 的 intent 白名单（`:357` `NOT IN ('CONSUME','HISTORY_READ')`），属于"擅自更改 Quote 凭证规则"，**本任务禁止**；须创始人另行授权并出独立 Decision Request。

### 5.3 本轮结论

采用"不改代码 + 如实上报"：把 Q-01/Q-02 列为未解决 P0 问题，交由创始人裁决 Q-A 或 Q-B。在裁决前，不得把 Cart 描述为"凭证安全"或"生产可用"。

## 6. 测试计划

### 6.1 已完成（S2 代码层，非数据库）

- `node --experimental-strip-types apps/api/src/cart/cart.domain.check.mjs`：**16/16 PASS**，覆盖 14 项必需场景 + Checkout 输入 + 状态机守卫。
- `cart.service.test.ts` 已编写但 Vitest 因依赖缺失未运行（`BLOCKED`）。

### 6.2 待授权后执行（DB 集成测试）

| # | 用例 | 期望 | 依赖 |
|---|---|---|---|
| T1 | `withTenant` 下创建 cart+items，跨租户读不到 | 租户隔离 | 0014 已执行 |
| T2 | 同 tenant+store+buyer 并发创建（2 事务） | 唯一索引阻止第二个 active cart | T1 |
| T3 | 两个 client 同 cart、同 expectedVersion 并发改量 | 一个成功、一个 0 行 → CART_VERSION_CONFLICT | T1 |
| T4 | 加购不同 store 商品 | 应用层拒绝 + FK 纵深防御 | T1 |
| T5 | `unit_amount_minor` 越界 / 客户端注入金额 | CHECK fail-closed / DTO 400 | T1 |
| T6 | consumed/expired/cancelled Quote 建 cart | 拒绝（QUOTE_ALREADY_CONSUMED / QUOTE_EXPIRED） | T1 |
| T7 | 已撤销凭证建 cart（Q-A 下） | 明确为"未在 Cart 拦截"，在 Checkout finalize 拦截 | 创始人裁决 |
| T8 | `cancelled → active` 转换 | guard trigger 拒绝 | 15A §7 trigger 授权 |
| T9 | `updated_at` 由服务端写入 | trigger 生效，客户端值被覆盖 | 同上 |
| T10 | checkout-input 只读 | 不产生任何 order/payment 行 | T1 |
| T11 | RLS FORCE 验证（`gcos_app` 无 BYPASSRLS） | 跨租户 UPDATE/DELETE 0 行 | 0001/0013 运行态 |
| T12 | 金额 BIGINT > 2^53 快照 | port 边界 fail-closed，不截断 | T1 |

### 6.3 测试边界

- 本轮**未执行** T1–T12；无数据库运行态验证。
- 不得把 Fake Pool / 内存适配器测试报告为 PostgreSQL 集成验证 PASS。
- 依赖安装失败（vitest/tsc 不可用）时如实标注 BLOCKED，不谎报 PASS。

## 7. 交付边界总结

- 本文件为设计与测试蓝图；未产生任何可运行的持久化代码。
- 数据库运行态：**未完成**。
- 下一步（待授权）：① 创始人裁决 Q-01/Q-02；② 授权 0014 Migration + down；③ 授权适配器切换与连库测试。
