# WG32-05 前端三端闭环实施报告（Phase32）

TASK_ID: `GCOS-PHASE32-TRANSACTION-ORDER-FULFILLMENT-PERSISTENCE-001`
实施角色: Agent 0 / team-lead 亲自接管（原 impl-fe 改派 E2E 脚本）
调查依据: `docs/internal-readiness/phase32/investigation/03_DATA_FRONTEND_LEGACY.md` §2

## 0. 结论

6 处静态假数据缺口（GAP-FE-01~06）全部处理：3 处接真实 API、3 处改为诚实的真实状态（无后端端点时拒绝伪造）。
`pnpm --filter @gcos/web typecheck` → exit 0。

## 1. 逐页处理（证据：源码行 + data-testid）

### GAP-FE-01 `apps/web/src/app/(buyer)/orders/page.tsx`
- 删除静态 `ORDERS[3]` 与假筛选控件 → 客户端组件接 `GET /buyer/orders`（BuyerSessionGuard）。
- 四态：loading(Skeleton)/error(+request_id+retry)/auth_required(登录引导)/empty/ready。
- 金额 `formatMoney(Number(amount_minor)/100, currency)`，仅展示服务端快照；`is_mock_payment` 标注"模拟支付"。
- 证据标记：`data-testid=orders-list / orders-auth-required / resource-loading / resource-error / resource-empty`。

### GAP-FE-02 `apps/web/src/app/(buyer)/order/[orderNo]/page.tsx`
- 删除静态商品/金额/文件/时间线 → 客户端组件凭 accessToken 查真实 `POST /public/orders/:orderNo/query`。
- 安全：guest 必须凭访问令牌（URL `?access_token=` / localStorage / 用户输入），仅凭订单号不可查看；令牌服务端校验。
- 下载走真实 `POST /public/orders/:orderNo/download-url`（15 分钟短时私有 URL）；未支付/授权失效由服务端拒绝并如实呈现。
- 证据标记：`data-testid=order-access-token / order-download / resource-loading / resource-error`。

### GAP-FE-03 `apps/web/src/app/(buyer)/refunds/page.tsx`
- 删除静态 2 条假退款 → 改为凭退款单号查真实 `GET /buyer/refunds/:refundId`（BuyerSession + buyerRef 归属）。
- 后端**无买家退款列表端点**，故不伪造列表（如实披露）。
- 保留 422 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING` 冻结语义说明；明确"案件/Provider/到账是不同事实"。
- 证据标记：`data-testid=refund-id-input / refund-detail / resource-error`。

### GAP-FE-04 `apps/web/src/app/(buyer)/cart/[cartId]/page.tsx`
- 删除静态 `ITEMS[2]` 与本地 state 假交互 → 内联真实购物车：`GET /buyer/carts/:cartId`、`PATCH .../items/:productId`（quantity+expectedVersion）、`DELETE .../items/:productId?expectedVersion=N`。
- 版本冲突 `CART_VERSION_CONFLICT` 自动重载，不用本地 state 冒充持久化。
- 金额来自服务端 `subtotalMinor`，前端不计算应付；结账以 prepare 结果为准。
- 证据标记：`data-testid=cart-items / cart-qty-* / cart-retry / resource-empty`。

### GAP-FE-05 `apps/web/src/app/dashboard/fulfillment/[orderNo]/page.tsx`
- 删除写死的 `currentIdx=2`、假时间线、假订单事实（Chen Yu/$1200/交付期限）→ 诚实 BLOCKED 态。
- 依据：`service_order`/`service_order_event` 依赖 Migration 0043，隔离运行库实测缺表，后端 `BLOCKED_MIGRATION_0043`，无履约读端点。页面明确披露，不伪造状态/事件/交付物。
- 证据标记：`data-testid=fulfillment-blocked`。

### GAP-FE-06 `apps/web/src/app/platform/(console)/reconciliation/page.tsx`
- 原 `financePage.title="财务与对账"` 未命中 REAL_ENDPOINTS → 回退静态 GMV/对账批次假数据。
- 修复：改用真实存在的 `GET /platform/ledger`（title「财务账本」，platform:ledger:read 只读审计账本）对应配置；三方差异对账端点未提供，明确 BLOCKED，不展示伪造批次。

## 2. 未闭合（如实披露）

- buyer 退款"列表"能力后端不存在，本页提供单号查询，非列表。
- 服务履约需 Migration 0043 授权执行 + 后端读端点后方可展示真实状态；本页保持 BLOCKED。
- 三方对账差异端点未提供；本页展示只读账本索引，非完整对账视图。
- 浏览器 E2E 由 `PHASE32_E2E_PLAN.md` / `scripts/phase32-commerce-e2e.mjs`（impl-fe）覆盖；隔离运行库缺 `checkout_attempt/quote_line/service_order` 表的场景将如实 BLOCKED。

## 3. 边界确认

- W3 单一引擎零改动（未碰 lib/w3、components/w3、checkout 入口、八个商品 Block）。
- 未改任何后端源码、Migration、冻结三哈希文件。
- 未改任何测试断言制造 PASS。
- 所有金额仅展示服务端返回值，未前端计算应付、未跨币种相加。
