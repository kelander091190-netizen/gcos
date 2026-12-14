# 下一轮最多三个商业核心开发任务

以下任务按 `任务 1 → 任务 2 → 任务 3` 连续推进。共同原则：不依赖真实支付机构、不依赖生产环境、不读取真实凭证、不改冻结决策；所有运行态验证只能在本地隔离环境完成。

---

## 任务 1：Cart 生产持久化切换与 0014/0014a 本地隔离库验收

### 明确目标

把单商户 Cart 从进程内存适配器切换为 RLS 约束的 PostgreSQL 适配器，使购物车在进程重启和多实例条件下不丢失，并让 `CART-T1..T12` 在本地隔离库获得真实通过证据。

### 精确修改范围

```text
apps/api/src/cart/cart.module.ts
apps/api/src/cart/cart.postgres.ts
apps/api/src/cart/cart.postgres.integration.harness.ts（把可复用 DbCartCatalog/DbCartQuotes/DbCartRepository 提升为生产适配器）
apps/api/src/cart/cart.postgres.integration.test.ts（仅测试代码与门控修正）
infrastructure/db/0014a_cart_guard_fix.sql（仅在确认缺陷仍未关闭时最小修复）
infrastructure/db/0014_cart.sql（仅为与 0014a 对齐的最小必要修复）
相关 apps/api/src/cart/*.test.ts
```

不得顺带改动 Quote、Order、Payment、Webhook、FeeLine、Platform、Web 页面。

### 前置依赖

- 创始人另行授权在本地隔离 PostgreSQL 执行 Migration / 测试 fixture；
- 使用合成凭证与本地测试库，禁止生产库和真实 `.env`；
- 先确认当前 `0014a` 历史 FAIL 是否已由后续修复关闭；如果没有，才允许改 SQL。

### 验收标准

```text
1. CartModule 中不再出现 InMemoryCartCatalog / InMemoryCartQuotes / InMemoryCartRepository 作为生产 provider。
2. 同一租户/会话创建 Cart 后，重启 API 进程仍能读取同一 Cart。
3. 跨商户、跨 Quote、错误版本、重复提交全部 Fail-Closed。
4. CART-T1、T2、T3、T4、T10、T11、T12 在本地隔离库 PASS。
5. T8/T9 仍为 it.skip 时，报告必须说明为设计 N/A，不得计入 PASS。
6. Fixture 无 23505 store_tenant_active_uq 失败，无 USD 残留。
7. 源码中无真实凭证，测试日志无秘密字段。
```

### 自动化测试要求

- `pnpm --filter api test -- cart.postgres.integration.test.ts`，`RUN_DB_TESTS=1`；
- `cart.service.test.ts` 全量回归；
- `cart.domain.check.mjs` 静态领域检查；
- 新增静态断言：`cart.module.ts` 不包含 `InMemory` provider；
- 结果必须保存 stdout / exit code / 测试数量 / 跳过原因。

### 不允许触碰的范围

真实支付 Provider、Order 金额逻辑、Quote 状态语义、平台权限、冻结决策、真实凭证、生产数据库、历史备份。

---

## 任务 2：Quote → FeeLine → 买家费用披露闭环

### 明确目标

在创始人裁定费率规则后，把 Quote 的零费用骨架改为可配置费用计算，生成真实 FeeLine，并在 Quote 创建响应和买家可见视图中披露买家服务费与商户佣金。

### 精确修改范围

```text
apps/api/src/quote/quote.service.ts
apps/api/src/quote/quote.dto.ts
apps/api/src/quote/quote.controller.ts
packages/shared/src/fee-calculator.ts
packages/shared/src/quote-types.ts
packages/contracts/src/openapi.m1a2.yaml（仅同步已实现 DTO）
apps/api/src/quote/quote.service.test.ts
apps/api/src/quote/quote.controller.test.ts
packages/shared/src/fee-calculator.test.ts
```

`0013_quote_fee.sql` 的费率和批准币种数据初始化只允许通过独立授权任务处理；本任务不把费率数值硬编码进源码。

### 前置依赖

- 创始人书面裁定 `EXT-005` 费率规则；
- 本地隔离库已部署 `0013_quote_fee.sql` + `0013_quote_access_write.patch.sql`；
- `approved_currency` 已初始化，币种管理入口可用；
- `quote_same_currency_chk` 仍有效，除非另有 FX 决策。

### 验收标准

```text
1. QuoteService 不再硬编码 buyerPlatformFeeMinor=0 / merchantCommissionMinor=0 作为唯一结果。
2. 费用为零必须由明确 policy 状态决定，不能由代码缺省决定。
3. 每次非零费用 Quote 生成两条 FeeLine，且 fee_id 可追溯。
4. QuoteView 返回 buyer_fee / merchant_commission / buyer_total / merchant_net 的 minor-unit 字符串。
5. 五金额关系在 API 与 DB 双重校验通过。
6. 未批准币种、负费率、超上限金额、同币种不一致全部 Fail-Closed。
7. consume/replay 使用持久化快照，不重新计算费用。
```

### 自动化测试要求

- `fee-calculator.test.ts` 全量通过，覆盖 floor/round、币种、零费、REGION/GLOBAL 不叠加、五金额守恒；
- Quote live-PG 集成测试：create → consume → replay → history → revoke；
- 契约测试验证公开 DTO 与实现字段一致；
- 秘密扫描零命中；不调用任何 Provider。

### 不允许触碰的范围

Ledger、Wallet、Settlement、Payout、Refund、真实支付、订单创建逻辑、Migration 冻结正文、D-21～D-24、DL-01。

---

## 任务 3：CheckoutInput 消费与最小买家 Cart/Quote 页面

### 明确目标

把 Cart → Quote → Checkout 连成一条可在本地 Mock 环境演示并可自动化测试的商业主链，让 S2 的 Cart/Quote 投资不再停留在无入口的领域层。

### 精确修改范围

```text
apps/api/src/checkout/（新建 CheckoutService / Controller / DTO / module）
apps/api/src/cart/cart.controller.ts（仅暴露 checkout-ready 或引用，不改变 Cart 领域规则）
apps/api/src/order/order.service.ts（仅增加从 CheckoutInput 构建订单的受控入口，不改现有价格计算与 mockPay 语义）
apps/api/src/app.module.ts
apps/web/src/app/carts/page.tsx（新建）
apps/web/src/app/quotes/[token]/page.tsx（新建）
apps/web/src/lib/cart-api.ts（新建）
apps/web/src/lib/quote-api.ts（新建）
apps/web/src/app/checkout/[slug]/[productId]/page.tsx（仅保留旧路径兼容或明确跳转）
对应 checkout/cart/quote/order 测试文件
```

### 前置依赖

- 任务 1、任务 2 已完成；
- 本地隔离库可用；
- 仅使用 Mock 支付；真实 Provider 不在本任务范围内。

### 验收标准

```text
1. CheckoutInput 被唯一 CheckoutService 消费；全仓不再出现“无消费者”的只读交接注释。
2. 订单金额、币种、费用全部来自 Quote 持久化快照，不接受客户端传入价格。
3. 跨商户 Cart、过期/撤销 Quote、重复 nonce、已消费 Quote 全部 Fail-Closed。
4. 买家可从 Cart 页查看商品，创建/查看 Quote 凭证，并进入 Checkout。
5. Checkout 成功后生成旧订单结构可识别的 OrderNo、access token 与权益。
6. 不引入真实支付、不引入真实资金状态。
7. 页面级 E2E 覆盖：加购 → 查看 Cart → 创建 Quote → 打开 Quote 凭证 → Checkout → mockPay → 下载权益。
```

### 自动化测试要求

- CheckoutService 单元测试：输入校验、幂等、跨商户拒绝、Quote 快照权威；
- API 集成测试：本地隔离库 + 已部署 0013/0014；
- Web 页面级 E2E：新增 Playwright 最小链路测试；
- 现有 `order.service.test.ts` 回归；
- 失败用例必须保存 HTTP 状态、错误码与安全输出，不得输出 token 或凭证。

### 不允许触碰的范围

真实 Provider、Webhook 接收、退款、Ledger、结算/对账、KYC、风控、争议、生产环境、真实凭证、D-21～D-24、DL-01、历史备份。

---

## 本轮不建议优先启动的工作

1. 真实支付 Provider / Webhook / 退款：依赖外部账户、合规和验签体系，当前订单主链尚未闭合。
2. 结算提现与对账 UI：无 Ledger 与 Provider 结算数据源，先做 UI 会制造虚假能力。
3. 风控引擎与制裁筛查：缺业务规则和处置流程，前端状态色不应先扩张。
4. 多币种 FX：当前 Quote 同币种 CHECK 仍是安全边界，跨币种需要单独决策。
5. 多规格 / 库存 / 页面视觉精修：不解决首发交易闭环断点。
