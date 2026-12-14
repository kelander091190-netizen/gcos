# 15A — MVP-05 S2 Cart Migration 最终设计（DESIGN ONLY / 未执行）

- 任务：`GCOS-MVP05-S2-PERSISTENCE-AND-QUOTE-INTEGRITY-001`
- 性质：**PostgreSQL 持久化设计（DESIGN ONLY）**
- 状态：**未创建 .sql 文件、未执行 SQL/Migration、未连接任何数据库、未修改 0013 及 0001–0012**
- 前置：14A_MVP05_S2_CART_MIGRATION_DESIGN.md（草案）；本文件为其最终化版本
- 工作区：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`

---

## 0. 边界声明（强制）

本文件只是设计交付物，供创始人授权前审阅：

- 没有创建 `infrastructure/db/0014_cart.sql`、`0014_cart.down.sql` 或任何 `.sql` 文件。
- 没有执行任何 `CREATE TABLE / ALTER / CREATE POLICY / GRANT`。
- 没有连接生产库、测试库或本地库；没有读取任何数据库运行态数据。
- 没有修改 `0013_quote_fee.sql`、`0013_quote_fee.down.sql`、`0013_quote_access_write.patch.sql`、`0013_quote_access_write.patch.down.sql` 或 0001–0012。
- 没有调整 RLS 策略、数据库角色、权限、owner 或平台域。
- 没有新增币种、没有开启 Fee Policy、没有写 FeeLine、没有创建订单、没有启动支付。
- 没有绕过 RLS；没有创建 SECURITY DEFINER 购物车门面（本轮无授权）。
- **内存适配器仍是当前唯一绑定实现，不是生产持久化实现。**

## 1. 核验依据（当前磁盘实际文件）

| 事实 | 来源 |
|---|---|
| `quote(id,tenant_id,status,request_hash,expires_at,product_id,product_amount_snapshot,pricing_currency)` | `infrastructure/db/0013_quote_fee.sql:97-160` |
| 金额 BIGINT + `<= 9007199254740991`（MAX_SAFE_INTEGER）CHECK | 同上 `:104-118`；`0004_product.sql:37-39` |
| `store(id,tenant_id)` 唯一约束 `store_id_tenant_uq` | `0004_product.sql:18-26` |
| product 复合 FK `(store_id,tenant_id)`、`(id,tenant_id)` 唯一 | `0004_product.sql:28-55` |
| 租户函数 `gcos_tenant_id()` = `NULLIF(current_setting('app.tenant_id',true),'')::character(26)` | `0001_auth_tenant.sql:82-85` |
| RLS 范式 `ENABLE + FORCE + POLICY tenant_id = gcos_tenant_id()` | `0001_auth_tenant.sql:99-119`、`0013_quote_fee.sql:155-160` |
| 事务上下文 `withTenant`：`BEGIN` + `set_config(...,true)` + `COMMIT/ROLLBACK` | `apps/api/src/db/database.module.ts:52-75` |
| Cart 领域状态/版本/金额上限 | `apps/api/src/cart/cart.domain.ts:29-43,146-158` |
| 14A 草案表结构 | `docs/recovery/post-zip-history/14A_MVP05_S2_CART_MIGRATION_DESIGN.md` |

## 2. 沿用（不得重新设计）的冻结决策

1. 全局多租户：tenant 只来自 `SessionGuard` → `withTenant` → `gcos_tenant_id()`，客户端字段永不携带 tenant_id。
2. 交易关系直接；单商户购物车：`(tenant_id, store_id)` 锚定。
3. Quote TTL = 30 分钟（`0013` 的 `quote_ttl_chk` / `expires_at`），Cart 层不重算。
4. 金额精度：BIGINT 整数 minor unit，上限 `9007199254740991`，禁止浮点。
5. Buyer Fee / Merchant Commission 双费用与 FeeLine 不进入 Cart 表；FeeLines 默认 DISABLED。
6. 不允许商户资金进入平台托管余额；不允许二清；Mock 支付；真实 Provider 关闭。
7. 不修改已冻结的 0013；不改错误码；不绕过 RLS。

## 3. 最终表结构（草案，未落地）

### 3.1 `public.cart`

```sql
-- FUTURE / DESIGN ONLY — NOT EXECUTED — 0014_cart（需创始人独立授权）
CREATE TABLE IF NOT EXISTS public.cart (
  id          CHAR(26)    PRIMARY KEY,
  tenant_id   CHAR(26)    NOT NULL,
  store_id    CHAR(26)    NOT NULL,
  buyer_ref   TEXT        NOT NULL,
  quote_id    CHAR(26)    NOT NULL,
  status      TEXT        NOT NULL DEFAULT 'active'
              CHECK (status IN ('active','checked_out','cancelled')),
  version     BIGINT      NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT cart_id_tenant_uq UNIQUE (id, tenant_id),
  CONSTRAINT cart_store_tenant_fk FOREIGN KEY (store_id, tenant_id)
    REFERENCES public.store(id, tenant_id),
  CONSTRAINT cart_quote_tenant_fk FOREIGN KEY (quote_id, tenant_id)
    REFERENCES public.quote(id, tenant_id)
);
-- 单商户幂等：同一 tenant+store+buyer 仅允许一个 active cart。
CREATE UNIQUE INDEX IF NOT EXISTS cart_active_buyer_uq
  ON public.cart (tenant_id, store_id, buyer_ref) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS cart_lookup_idx
  ON public.cart (tenant_id, id);

ALTER TABLE public.cart ENABLE  ROW LEVEL SECURITY;
ALTER TABLE public.cart FORCE   ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cart_isolation ON public.cart;
CREATE POLICY cart_isolation ON public.cart
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cart TO gcos_app;
```

### 3.2 `public.cart_item`

```sql
-- FUTURE / DESIGN ONLY — NOT EXECUTED
CREATE TABLE IF NOT EXISTS public.cart_item (
  id                   CHAR(26)    PRIMARY KEY,
  tenant_id            CHAR(26)    NOT NULL,
  cart_id              CHAR(26)    NOT NULL,
  product_id           CHAR(26)    NOT NULL,
  store_id             CHAR(26)    NOT NULL,
  quantity             INTEGER     NOT NULL CHECK (quantity BETWEEN 1 AND 99),
  unit_amount_minor    BIGINT      NOT NULL
                       CHECK (unit_amount_minor >= 0
                              AND unit_amount_minor <= 9007199254740991),
  pricing_currency     CHAR(3)     NOT NULL CHECK (pricing_currency ~ '^[A-Z]{3}$'),
  name_snapshot        TEXT        NOT NULL,
  description_snapshot TEXT,
  version              BIGINT      NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT cart_item_id_tenant_uq UNIQUE (id, tenant_id),
  CONSTRAINT cart_item_cart_product_uq UNIQUE (cart_id, product_id),
  CONSTRAINT cart_item_cart_product_tenant_uq UNIQUE (cart_id, product_id, tenant_id),
  CONSTRAINT cart_item_cart_tenant_fk FOREIGN KEY (cart_id, tenant_id)
    REFERENCES public.cart(id, tenant_id),
  CONSTRAINT cart_item_product_tenant_fk FOREIGN KEY (product_id, tenant_id)
    REFERENCES public.product(id, tenant_id),
  CONSTRAINT cart_item_store_tenant_fk FOREIGN KEY (store_id, tenant_id)
    REFERENCES public.store(id, tenant_id)
);
CREATE INDEX IF NOT EXISTS cart_item_cart_idx
  ON public.cart_item (tenant_id, cart_id);

ALTER TABLE public.cart_item ENABLE  ROW LEVEL SECURITY;
ALTER TABLE public.cart_item FORCE   ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cart_item_isolation ON public.cart_item;
CREATE POLICY cart_item_isolation ON public.cart_item
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cart_item TO gcos_app;
```

### 3.3 与 14A 草案的差异（最终化点）

| 项 | 14A 草案 | 最终设计 | 理由 |
|---|---|---|---|
| `cart_item.store_id` | 无 | 新增 + 复合 FK `(store_id,tenant_id)` | DB 层纵深防御跨商户混入 |
| `cart_item.tenant_id REFERENCES tenant(id)` | 有 | 保留 NOT NULL，去掉直接单列 FK（统一用复合 FK） | 与 `0004` product 风格一致 |
| `cart_item_cart_product_tenant_uq` | 无 | 新增 `(cart_id,product_id,tenant_id)` 唯一 | 与 id+tenant 唯一配合，防止跨租户 product_id 撞车 |
| `cart_lookup_idx` / `cart_item_cart_idx` | 无 | 新增 | 按 tenant 的常规访问路径 |
| 状态转换 guard trigger | 未定义 | **建议**（见 §7，需授权） | 防止 DB 层 `cancelled → active` 回退 |
| updated_at trigger | 未定义 | **建议**（见 §7，需授权） | 保证服务端时间戳，避免客户端注入 |

> 所有 GRANT 均为行级安全下的最小 DML；`gcos_app` 保持 `NOSUPERUSER NOBYPASSRLS`（沿用 0001/0013），不授予 BYPASSRLS、不授予门面 EXECUTE（本轮不建门面）。

## 4. 复合约束与租户隔离

- `cart`：`UNIQUE(id,tenant_id)` + `FK(store_id,tenant_id)` + `FK(quote_id,tenant_id)`；`cart_item`：`UNIQUE(id,tenant_id)` + `FK(cart_id,tenant_id)` + `FK(product_id,tenant_id)` + `FK(store_id,tenant_id)`。
- 两表 `ENABLE + FORCE ROW LEVEL SECURITY`，策略 `tenant_id = gcos_tenant_id()`；`USING` 管读，`WITH CHECK` 管写。
- 幂等唯一索引 `cart_active_buyer_uq (tenant_id,store_id,buyer_ref) WHERE status='active'`：
  - 多实例并发创建同一 buyer+store 的 active cart 时，第二个事务在 `INSERT` 处被唯一索引阻塞并报错，`withTenant` 回滚，不会生成两个 active cart。
  - **注意**：该幂等键**不含 quote_id**；不同 Quote 的错误复用问题必须在应用层处理（见 §8 与 15 主报告 Q-04），本设计不在 DB 幂等键中加入 quote_id（否则违背"一个 buyer 在一个 store 只有一个 active cart"的单商户语义）。

## 5. 金额服务端写入（trusted amount）

- `cart_item.unit_amount_minor` / `pricing_currency` / `name_snapshot` / `description_snapshot` **只允许由服务端**从 `product` 与 `quote` 快照写入：
  - 创建时：`product.amount_minor` 必须等于 `quote.product_amount_snapshot`，`product.pricing_currency == quote.pricing_currency`（应用层 `assertQuoteAnchor` 强制，见 `cart.domain.ts:241-251`）。
  - 加购时：服务端按 `product_id` 查 `product` 快照写入；不允许任何客户端金额字段。
- API DTO 无 `amount / currency / tenant_id / store_id / order_id / payment_state`；全局 `ValidationPipe` 用 `whitelist + forbidNonWhitelisted`（`cart.dto.ts:12-17`）。
- DB CHECK 将金额限制在 `[0, 9007199254740991]`，与 `quote`/`product` 一致；超过则 fail-closed（不静默截断）。
- **精度边界**：`cart.domain.ts` 用 JS `number`（`MAX_SAFE_INTEGER`），DB 用 BIGINT 字符串；Repository 必须在 port 边界用 `BigInt()`/`amountToString()` 显式转换并校验上界，禁止直接 `Number(row.amount)` 越过安全整数。

## 6. 乐观并发控制（CAS）

- 每个写操作携带 `expectedVersion`（来自 CartView.version）。
- 单事务 CAS 更新草案（**不执行**）：

```sql
-- FUTURE / DESIGN ONLY — 更新 cart 头 + 版本
UPDATE public.cart
   SET status = $3, version = version + 1, updated_at = now()
 WHERE id = $1 AND tenant_id = public.gcos_tenant_id() AND version = $2
RETURNING id, version;
-- 0 行 => CART_VERSION_CONFLICT（409），绝不覆盖较新版本
```

- 商品级变更（改数量/删除/加购）需在**同一事务**内先 `SELECT ... FOR UPDATE` 购物车行（或依赖头版本 CAS），再对 `cart_item` 做带 `version` 条件的更新，保证头/行版本一致。
- 删除商品：`DELETE FROM cart_item WHERE cart_id=$1 AND product_id=$2 AND tenant_id=gcos_tenant_id() AND version=$3`，0 行 → 409。
- CAS 与 RLS 双重条件：`tenant_id = gcos_tenant_id()` 显式写入 WHERE，避免只依赖策略造成跨租户误判。

## 7. 状态约束与事务边界

- 状态集：`active / checked_out / cancelled`；`checked_out` 仅保留给未来 Checkout 门面，S2 不写入。
- 转换规则（应用层 `TRANSITIONS`，`cart.domain.ts:36-40`）：`active → cancelled`；`checked_out`、`cancelled` 为终态。
- 建议（需授权）DB guard trigger：阻止 `cancelled → active` 与终态回退，并对 `checked_out` 的写入要求合法来源；本轮不创建。
- 建议（需授权）`updated_at` BEFORE UPDATE trigger：服务端统一时间戳。
- 事务边界：
  - **创建**：一个 `withTenant` 事务内 `INSERT cart` + `INSERT cart_item(s)`；任一失败整体回滚（unique violation 也回滚）。
  - **加购/改量/删除/取消**：一个 `withTenant` 事务内 `FOR UPDATE` + CAS 更新头/行；0 行 → 回滚并抛 409。
  - **读取 / checkout-input**：只读事务（`withTenant` 内 SELECT），不写状态；checkout-input 不创建订单。
- `SET LOCAL` 随事务提交/回滚自动失效（`database.module.ts:48-50`），连接池复用不会泄漏 tenant 上下文。

## 8. 幂等创建与不同 Quote 复用（需应用层决策）

现状（`cart.service.ts:107-112`）：`findActiveByBuyer(tenant,store,buyer)` 命中即返回 `toCartView(existing, quote, now)`，**命中条件不含 quote_id**，且 view 用新 `quote` 计算 `checkoutReady`，而 cart 的 `quoteId` 仍是旧值。

持久化后该问题不会自动消失，反而因 DB 唯一索引固定了"一个 active cart"语义而更明确。建议二选一（**需创始人裁决**）：

- **方案 A（推荐，最小改动）**：命中 existing 时校验 `existing.quoteId === dto.quoteId`；相同 → 返回原 cart（幂等）；不同 → 返回 `QUOTE_IDEMPOTENCY_CONFLICT`（409）或 `VALIDATION_ERROR`，不得用新 Quote 覆盖/污染视图。
- **方案 B**：允许同一 buyer+store 多个 Quote 各自成 cart —— 违背单商户"一个 active cart"语义，需要修改唯一索引与产品决策，**不建议**。

DB 层保持 `cart_active_buyer_uq` 不变；应用层承担 quote 一致性校验。

## 9. 多实例一致性

- 不使用任何进程内 Map / 单例状态作为真值；所有读写走 `DATABASE_POOL` + `withTenant`。
- 并发冲突由 DB 唯一索引（`cart_active_buyer_uq`）与版本 CAS 裁决，与实例数量无关。
- `FOR UPDATE` 行锁保证同一 cart 的串行化修改；不同 cart 互不阻塞。
- 事务失败（含 unique violation）必须整体 ROLLBACK，由 `withTenant` 统一处理。

## 10. 明确排除

- 不写 `approved_currency` / `fee_policy_*` / `fee_line` / `gcos_fee_line_build`。
- 不写 `customer_order` / `order_item` / `order_access` / `payment` / `ledger` / `wallet`。
- 不改 `0013` 任何函数、触发器、权限、owner、search_path 设置。
- 不新增 Quote 凭证入口；不修改 `gcos_quote_access_lookup` / `gcos_quote_order_finalize` 的 intent 白名单或签名。
- 不授予管理员身份 / BYPASSRLS；不创建 SECURITY DEFINER 购物车门面。

## 11. 启用前置条件（全部尚未完成）

1. 创始人独立授权 `0014_cart` Migration（up + down）与 `CartModule` 端口切换。
2. 修复 15 主报告列出的 Quote 凭证缺口（Q-01/Q-02，需产品决策）。
3. 确认 `product` 含 `status/amount_minor/pricing_currency/store_id`（0004 已具备）。
4. 确认 `gcos_tenant_id()` 可用、`gcos_app` 无 BYPASSRLS（0001/0013 设计已具备，运行态未验证）。
5. 以 DB 适配器替换 `InMemoryCartCatalog/Quotes/Repository`；保留内存适配器仅用于测试。
6. 按 15B 测试计划执行 DB 集成测试（需授权连库）。

**数据库运行态结论：未完成。本轮不存在任何已执行的 Cart SQL/Migration，不存在任何数据库写入。**
