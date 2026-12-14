# 14A_MVP05_S2_CART_MIGRATION_DESIGN.md

任务：`GCOS-MVP05-S2-SINGLE-MERCHANT-CART-IMPLEMENTATION-001`
性质：**设计草案（DESIGN ONLY）**
状态：**未执行、未连接数据库、未创建 SQL 文件、未修改任何已冻结 Migration**

## 1. 本轮边界

S2 代码层只实现不依赖数据库的购物车领域逻辑、Service、DTO、Controller 与测试。持久化通过 `CartCatalogPort / CartQuotePort / CartRepositoryPort` 抽象，当前默认绑定非持久内存适配器。

因此本文件只是**未来持久化设计草案**，用于说明数据库依赖与约束边界：

- 未创建 `infrastructure/db/0014_cart.sql` 或任何 `.sql` 文件。
- 未执行任何 SQL / Migration。
- 未连接任何数据库。
- 未修改 `0013_quote_fee.sql`、`0013_quote_fee.down.sql`、patch/down 或 0001–0012。
- 未调整 RLS 策略、数据库角色、权限或平台域。
- 未初始化币种、未开启 Fee Policy、未创建订单、未启动支付。

## 2. 设计原则

1. 单商户：购物车绑定 `(tenant_id, store_id)`；商品必须属于同一租户同一店铺。
2. 租户隔离：所有表 `RLS ENABLE + FORCE`，策略 `tenant_id = gcos_tenant_id()`；`gcos_app` 无 BYPASSRLS。
3. 金额可信：`unit_amount_minor` 与 `pricing_currency` 只能由服务端从 `product` / `quote` 快照写入；请求 DTO 无金额字段。
4. Quote 锚定：`quote_id` 必须引用有效、未消费、未过期的 `quote`；TTL 直接复用 `quote.expires_at`（30 分钟），不在购物车层重算。
5. 乐观并发：每次变更携带 `expectedVersion`，数据库更新必须以 `version = expected_version` 为 CAS 条件。
6. 状态约束：`active → cancelled`；`checked_out` 为未来 Checkout 门面保留，本轮不写入。
7. 双费用/FeeLine：不在购物车表复制费用，不修改 FeeCalculator，不初始化任何费率。

## 3. 建议表结构（草案，未落地）

```sql
-- FUTURE / DESIGN ONLY — NOT EXECUTED IN S2
CREATE TABLE public.cart (
  id          CHAR(26)    PRIMARY KEY,
  tenant_id   CHAR(26)    NOT NULL REFERENCES public.tenant(id),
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
CREATE UNIQUE INDEX cart_active_buyer_uq
  ON public.cart (tenant_id, store_id, buyer_ref) WHERE status = 'active';

ALTER TABLE public.cart ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cart FORCE  ROW LEVEL SECURITY;
CREATE POLICY cart_isolation ON public.cart
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());

CREATE TABLE public.cart_item (
  id                  CHAR(26)    PRIMARY KEY,
  tenant_id           CHAR(26)    NOT NULL REFERENCES public.tenant(id),
  cart_id             CHAR(26)    NOT NULL,
  product_id          CHAR(26)    NOT NULL,
  quantity            INTEGER     NOT NULL CHECK (quantity BETWEEN 1 AND 99),
  unit_amount_minor   BIGINT      NOT NULL
                      CHECK (unit_amount_minor >= 0 AND unit_amount_minor <= 9007199254740991),
  pricing_currency    CHAR(3)     NOT NULL CHECK (pricing_currency ~ '^[A-Z]{3}$'),
  name_snapshot       TEXT        NOT NULL,
  description_snapshot TEXT,
  version             BIGINT      NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT cart_item_id_tenant_uq UNIQUE (id, tenant_id),
  CONSTRAINT cart_item_cart_product_uq UNIQUE (cart_id, product_id),
  CONSTRAINT cart_item_cart_tenant_fk FOREIGN KEY (cart_id, tenant_id)
    REFERENCES public.cart(id, tenant_id),
  CONSTRAINT cart_item_product_tenant_fk FOREIGN KEY (product_id, tenant_id)
    REFERENCES public.product(id, tenant_id)
);

ALTER TABLE public.cart_item ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cart_item FORCE  ROW LEVEL SECURITY;
CREATE POLICY cart_item_isolation ON public.cart_item
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());
```

## 4. 写入约束（应用层 + 数据库双重）

- 插入 `cart_item.unit_amount_minor` 前，服务端必须读取 `product.amount_minor`；若商品为 Quote 锚定商品，必须同时等于 `quote.product_amount_snapshot`，否则失败。
- 客户端 DTO 中不存在 `amountMinor / pricingCurrency / tenantId / storeId / orderId / paymentState`；全局 `ValidationPipe` 使用 `forbidNonWhitelisted`。
- 数量修改、删除、取消必须以 CAS 执行：
  `UPDATE cart SET version=version+1 WHERE id=$1 AND tenant_id=$2 AND version=$3 RETURNING id`。
  0 行表示并发冲突，返回 `CART_VERSION_CONFLICT`，绝不覆盖较新状态。
- 跨店商品在写入前由服务端按 `product.store_id` 拒绝；数据库复合 FK 提供纵深防御。
- `cart.status` 不得从 `cancelled` 回到 `active`；`checked_out` 只能由未来 Checkout 门面在 Quote 消费成功后写入。

## 5. 明确排除

- 不新增币种、不写 `approved_currency`。
- 不写 `fee_policy_*`、不写 `fee_line`、不调用 `gcos_fee_line_build`。
- 不写 `customer_order` / `order_item` / `order_access` / `payment` / `ledger` / `wallet`。
- 不改 `0013_quote_fee.sql` 中任何函数、触发器、权限或 owner。
- 不授予管理员身份绕过 RLS；不创建 SECURITY DEFINER 购物车门面（本轮无授权）。

## 6. 启用前置条件（尚未完成）

1. 创始人独立授权 `0014_cart` Migration 与对应 down 文件。
2. 确认 `product` 表存在且含 `status / amount_minor / pricing_currency / store_id`（当前 0004 已具备）。
3. 确认 `quote` / `quote_access` 相关 0013 增量补丁已按既有授权状态处理；本轮不假设其已上线。
4. 确认 `gcos_tenant_id()` 可用且 `gcos_app` 无 BYPASSRLS。
5. 将 `CartService` 端口绑定到 RLS 数据库适配器，替换非持久内存适配器。

**数据库运行态结论：未完成。本轮不存在任何已执行的 Cart SQL/Migration。**
